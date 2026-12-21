import assert from "node:assert/strict";
import test from "node:test";

import {
  createCredential,
  getAssertion,
  isWebAuthnSupported,
  WebAuthnError,
} from "../../../../frontend/src/lib/webauthn-browser.ts";

async function failureKind(attempt: Promise<unknown>): Promise<string> {
  try {
    await attempt;
    return "resolved";
  } catch (error) {
    return error instanceof WebAuthnError ? error.kind : "other";
  }
}

type Globals = typeof globalThis & Record<string, unknown>;

function install(
  credentials: Partial<Record<"get" | "create", () => Promise<unknown>>>,
) {
  const scope = globalThis as Globals;
  const previous = {
    PublicKeyCredential: scope.PublicKeyCredential,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
  };

  scope.PublicKeyCredential = {
    parseRequestOptionsFromJSON: (options: unknown) => ({ parsed: options }),
    parseCreationOptionsFromJSON: (options: unknown) => ({ parsed: options }),
  } as never;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { credentials },
  });

  return () => {
    scope.PublicKeyCredential = previous.PublicKeyCredential;
    if (previous.navigator) {
      Object.defineProperty(globalThis, "navigator", previous.navigator);
    } else {
      delete (globalThis as Partial<Globals>).navigator;
    }
  };
}

test("sin la API nativa de WebAuthn no hay soporte y la ceremonia falla cerrada", async () => {
  const restore = install({});
  delete (globalThis as Partial<Globals>).PublicKeyCredential;

  try {
    assert.equal(isWebAuthnSupported(), false);
    assert.equal(await failureKind(getAssertion({})), "unsupported");
  } finally {
    restore();
  }
});

test("la ceremonia parsea las opciones y devuelve el JSON de la credencial", async () => {
  let received: unknown;
  const restore = install({
    get: async (...args: unknown[]) => {
      received = args[0];
      return { toJSON: () => ({ id: "cred" }) };
    },
  });

  try {
    assert.equal(isWebAuthnSupported(), true);
    assert.deepEqual(await getAssertion({ challenge: "c" }), { id: "cred" });
    assert.deepEqual(received, { publicKey: { parsed: { challenge: "c" } } });
  } finally {
    restore();
  }
});

test("cancelar el diálogo se distingue de un fallo", async () => {
  const restore = install({
    create: async () => {
      throw new DOMException("cancelado", "NotAllowedError");
    },
    get: async () => {
      throw new Error("otro");
    },
  });

  try {
    assert.equal(await failureKind(createCredential({})), "cancelled");
    assert.equal(await failureKind(getAssertion({})), "failed");
  } finally {
    restore();
  }
});
