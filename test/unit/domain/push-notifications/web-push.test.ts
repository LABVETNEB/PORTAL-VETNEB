import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

import type { PushNotificationsDependencies } from "../../../../server/features/push-notifications/index.ts";

process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

const { createPushNotificationsService, parsePushEndpoint, parsePushSubscription } = await import(
  "../../../../server/features/push-notifications/index.ts"
);
const { createWebPushIdentity, encryptWebPushPayload, sendWebPush, signWebPushRequest } = await import(
  "../../../../server/features/push-notifications/infrastructure/web-push-client.ts"
);

// Ejemplo publicado en el apéndice A del RFC 8291.
const RFC = {
  payload: "When I grow up, I want to be a watermelon",
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  sender: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const KEYS = { p256dh: RFC.p256dh, auth: RFC.auth };
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/sintetico";
const IDENTITY = createWebPushIdentity(RFC.sender, "https://portal.example");
const NOW = Date.UTC(2026, 11, 30);

test("el contenido del aviso se cifra como en el ejemplo del RFC 8291", () => {
  const body = encryptWebPushPayload(RFC.payload, KEYS, {
    salt: Buffer.from(RFC.salt, "base64url"),
    privateKey: Buffer.from(RFC.sender, "base64url"),
  });

  assert.equal(body.toString("base64url"), RFC.body);
});

test("la firma identifica al portal ante el servicio de avisos y vence", () => {
  const header = signWebPushRequest(ENDPOINT, IDENTITY, NOW);
  const [, content, signature] = /^vapid t=([\w-]+\.[\w-]+)\.([\w-]+), k=[\w-]+$/.exec(header) ?? [];
  const claims = JSON.parse(Buffer.from(content.split(".")[1], "base64url").toString());

  assert.deepEqual(claims, {
    aud: "https://fcm.googleapis.com",
    exp: NOW / 1000 + 12 * 60 * 60,
    sub: "https://portal.example",
  });

  const point = Buffer.from(IDENTITY.publicKey, "base64url");
  const key = crypto.createPublicKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      x: point.subarray(1, 33).toString("base64url"),
      y: point.subarray(33).toString("base64url"),
    },
  });
  assert.ok(
    crypto.verify(
      "sha256",
      Buffer.from(content),
      { key, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    ),
  );
});

test("sólo se aceptan direcciones de los servicios de avisos de los navegadores", () => {
  for (const endpoint of [
    ENDPOINT,
    "https://updates.push.services.mozilla.com/wpush/v2/x",
    "https://web.push.apple.com/x",
    "https://db5p.notify.windows.com/w/?token=x",
  ]) {
    assert.deepEqual(parsePushSubscription({ endpoint, keys: KEYS, expirationTime: null }), {
      endpoint,
      ...KEYS,
    });
  }

  for (const endpoint of [
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://user@fcm.googleapis.com/x",
    "https://fcm.googleapis.com.example/x",
    "https://evilpush.apple.com/x",
    "https://127.0.0.1/x",
    "https://169.254.169.254/latest",
    `${ENDPOINT}/${"x".repeat(1000)}`,
    7,
    undefined,
  ]) {
    assert.equal(parsePushEndpoint({ endpoint }), null, String(endpoint).slice(0, 60));
  }

  for (const keys of [undefined, {}, { ...KEYS, auth: "corta" }, { ...KEYS, p256dh: `${RFC.auth}=` }]) {
    assert.equal(parsePushSubscription({ endpoint: ENDPOINT, keys }), null);
  }
});

test("cada respuesta del servicio de avisos tiene un solo resultado", async () => {
  const answer = async (respond: () => Response | Promise<Response>) => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const outcome = await sendWebPush({ endpoint: ENDPOINT, ...KEYS }, { payload: "{}", topic: "t" }, IDENTITY, {
      now: () => NOW,
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return respond();
      },
    });
    return { outcome, calls };
  };

  const sent = await answer(() => new Response(null, { status: 201 }));
  assert.equal(sent.outcome, "sent");
  assert.equal(sent.calls[0].url, ENDPOINT);
  assert.equal(sent.calls[0].init.redirect, "error");
  assert.equal(new Headers(sent.calls[0].init.headers).get("content-encoding"), "aes128gcm");

  for (const status of [404, 410]) {
    assert.equal((await answer(() => new Response("", { status }))).outcome, "gone");
  }
  assert.equal((await answer(() => new Response("", { status: 500 }))).outcome, "failed");
  assert.equal((await answer(() => Promise.reject(new Error("sin red")))).outcome, "failed");
});

test("al entregar un informe se avisa sin datos y se olvidan los navegadores dados de baja", async () => {
  const messages: string[] = [];
  const deleted: number[][] = [];
  const subscriptions = (["clinic", "particular", "clinic"] as const).map((audience, id) => ({
    id,
    audience,
    endpoint: `${ENDPOINT}/${id}`,
    ...KEYS,
  }));
  const dependencies: PushNotificationsDependencies = {
    identity: IDENTITY,
    now: () => NOW,
    hasPushSubscription: async () => false,
    savePushSubscription: async () => undefined,
    deletePushSubscription: async () => undefined,
    deletePushSubscriptionsById: async (ids) => void deleted.push(ids),
    listReportPushSubscriptions: async (input) => {
      assert.deepEqual(input, { clinicId: 7, reportId: 9, now: new Date(NOW) });
      return subscriptions;
    },
    send: async ({ endpoint }, { payload }) => {
      messages.push(payload);
      return endpoint.endsWith("2") ? "gone" : "sent";
    },
  };

  await createPushNotificationsService(dependencies).announceReport({ clinicId: 7, reportId: 9 });
  assert.deepEqual(messages.splice(0), ['{"kind":"report-clinic"}', '{"kind":"report-particular"}', '{"kind":"report-clinic"}']);
  assert.deepEqual(deleted, [[2]]);

  const silent = createPushNotificationsService({ ...dependencies, identity: null });
  await silent.announceReport({ clinicId: 7, reportId: 9 });
  assert.equal(silent.getPublicKey(), null);
  assert.deepEqual(messages, []);

  await createPushNotificationsService({
    ...dependencies,
    listReportPushSubscriptions: () => Promise.reject(new Error("sin tabla")),
  }).announceReport({ clinicId: 7, reportId: 9 });
});
