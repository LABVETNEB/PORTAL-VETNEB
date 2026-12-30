import crypto from "node:crypto";

// Base32 de Crockford: sin I, L, O ni U, que se confunden al copiar de un papel.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 20;
const CODE_PATTERN = new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`);

export type ReportSeal = { code: string; sha256: string };

/** 100 bits al azar: no se puede adivinar ni deducir de otro informe. */
export function createReportSealCode(): string {
  return Array.from(crypto.randomBytes(CODE_LENGTH), (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

/** Acepta el código como lo escribiría una persona; `null` si no puede ser uno. */
export function parseReportSealCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 64) return null;

  const code = value.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");

  return CODE_PATTERN.test(code) ? code : null;
}

export function formatReportSealCode(code: string): string {
  return code.match(/.{1,5}/g)?.join("-") ?? code;
}

export function hashReportFile(file: Uint8Array): string {
  return crypto.createHash("sha256").update(file).digest("hex");
}
