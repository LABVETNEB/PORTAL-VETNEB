import crypto from "node:crypto";

import type { PushSubscriptionKeys } from "../domain/index.ts";

const RECORD_SIZE = 4096;
const TTL_SECONDS = 3 * 24 * 60 * 60;
const TOKEN_LIFETIME_SECONDS = 12 * 60 * 60;
const SEND_TIMEOUT_MS = 10_000;

export type WebPushIdentity = { publicKey: string; privateKey: string; subject: string };

export type WebPushOutcome = "sent" | "gone" | "failed";

/** La clave pública se deduce de la privada: hay un solo secreto que configurar. */
export function createWebPushIdentity(privateKey: string, subject: string): WebPushIdentity {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(Buffer.from(privateKey, "base64url"));

  return { publicKey: ecdh.getPublicKey("base64url"), privateKey, subject };
}

function hkdf(secret: Uint8Array, salt: Uint8Array, info: string | Buffer, length: number) {
  return Buffer.from(crypto.hkdfSync("sha256", secret, salt, info, length));
}

/** RFC 8291: sólo el navegador que se suscribió puede leer el contenido. */
export function encryptWebPushPayload(
  payload: string,
  keys: Pick<PushSubscriptionKeys, "p256dh" | "auth">,
  random: { salt: Buffer; privateKey?: Buffer } = { salt: crypto.randomBytes(16) },
): Buffer {
  const receiverKey = Buffer.from(keys.p256dh, "base64url");
  const sender = crypto.createECDH("prime256v1");
  if (random.privateKey) sender.setPrivateKey(random.privateKey);
  else sender.generateKeys();

  const senderKey = sender.getPublicKey();
  const inputKey = hkdf(
    sender.computeSecret(receiverKey),
    Buffer.from(keys.auth, "base64url"),
    Buffer.concat([Buffer.from("WebPush: info\0"), receiverKey, senderKey]),
    32,
  );
  const contentKey = hkdf(inputKey, random.salt, "Content-Encoding: aes128gcm\0", 16);
  const nonce = hkdf(inputKey, random.salt, "Content-Encoding: nonce\0", 12);
  const cipher = crypto.createCipheriv("aes-128-gcm", contentKey, nonce);
  const header = Buffer.alloc(21);
  random.salt.copy(header);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(senderKey.length, 20);

  return Buffer.concat([
    header,
    senderKey,
    // 0x02 marca el último (y único) registro.
    cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

/** RFC 8292: identifica al portal ante el servicio de avisos del navegador. */
export function signWebPushRequest(endpoint: string, identity: WebPushIdentity, nowMs: number) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const content = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({
    aud: new URL(endpoint).origin,
    exp: Math.floor(nowMs / 1000) + TOKEN_LIFETIME_SECONDS,
    sub: identity.subject,
  })}`;
  const point = Buffer.from(identity.publicKey, "base64url");
  const key = crypto.createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      d: identity.privateKey,
      x: point.subarray(1, 33).toString("base64url"),
      y: point.subarray(33).toString("base64url"),
    },
  });
  const signature = crypto
    .sign("sha256", Buffer.from(content), { key, dsaEncoding: "ieee-p1363" })
    .toString("base64url");

  return `vapid t=${content}.${signature}, k=${identity.publicKey}`;
}

export async function sendWebPush(
  subscription: PushSubscriptionKeys,
  message: { payload: string; topic: string },
  identity: WebPushIdentity,
  dependencies: { fetch: typeof fetch; now: () => number } = { fetch, now: Date.now },
): Promise<WebPushOutcome> {
  try {
    const response = await dependencies.fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: signWebPushRequest(subscription.endpoint, identity, dependencies.now()),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(TTL_SECONDS),
        // Varios avisos iguales sin entregar se reducen a uno.
        Topic: message.topic,
        Urgency: "normal",
      },
      body: new Uint8Array(encryptWebPushPayload(message.payload, subscription)),
      redirect: "error",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });

    await response.body?.cancel();

    if (response.ok) return "sent";
    return response.status === 404 || response.status === 410 ? "gone" : "failed";
  } catch {
    return "failed";
  }
}
