// Ceremonias WebAuthn con la API nativa del navegador (sin dependencias).
type CredentialJson = { toJSON(): unknown };

export type WebAuthnFailure = "unsupported" | "cancelled" | "failed";

export class WebAuthnError extends Error {
  readonly kind: WebAuthnFailure;

  constructor(kind: WebAuthnFailure) {
    super(kind);
    this.name = "WebAuthnError";
    this.kind = kind;
  }
}

type WebAuthnApi = {
  parseRequestOptionsFromJSON?: (options: unknown) => unknown;
  parseCreationOptionsFromJSON?: (options: unknown) => unknown;
};

function readApi(): WebAuthnApi | null {
  const api = (globalThis as { PublicKeyCredential?: WebAuthnApi })
    .PublicKeyCredential;

  return api && typeof navigator !== "undefined" && navigator.credentials
    ? api
    : null;
}

export function isWebAuthnSupported(): boolean {
  const api = readApi();

  return Boolean(
    api?.parseRequestOptionsFromJSON && api.parseCreationOptionsFromJSON,
  );
}

async function ceremony(
  kind: "get" | "create",
  options: Record<string, unknown>,
): Promise<unknown> {
  const api = readApi();
  const parse =
    kind === "get"
      ? api?.parseRequestOptionsFromJSON
      : api?.parseCreationOptionsFromJSON;

  if (!api || !parse) {
    throw new WebAuthnError("unsupported");
  }

  try {
    const publicKey = parse.call(api, options);
    const credential = (await navigator.credentials[kind]({
      publicKey,
    } as never)) as unknown as CredentialJson | null;

    if (!credential || typeof credential.toJSON !== "function") {
      throw new WebAuthnError("failed");
    }

    return credential.toJSON();
  } catch (error) {
    if (error instanceof WebAuthnError) {
      throw error;
    }

    throw new WebAuthnError(
      error instanceof DOMException &&
        (error.name === "NotAllowedError" || error.name === "AbortError")
        ? "cancelled"
        : "failed",
    );
  }
}

export const getAssertion = (options: Record<string, unknown>) =>
  ceremony("get", options);

export const createCredential = (options: Record<string, unknown>) =>
  ceremony("create", options);
