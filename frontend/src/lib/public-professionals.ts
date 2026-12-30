import type { ClinicAttention } from "./clinic-attention";

const PUBLIC_PROFESSIONALS_BASE_ROUTE = "/profesionales";
const PROFESSIONAL_SUMMARY_MAX_LENGTH = 170;

export const PUBLIC_PROFESSIONALS_PAGE_SIZE = 20;

export type PublicProfessionalDirectoryEntry = {
  clinicId: number;
  specialtyText: string | null;
  servicesText: string | null;
  locality: string | null;
  country: string | null;
  attention?: ClinicAttention;
  profileQualityScore: number | null;
};

function normalizeOptionalText(value: string | null | undefined) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

function truncateSummary(value: string, maxLength = PROFESSIONAL_SUMMARY_MAX_LENGTH) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 3).trimEnd()}...`;
}

export function buildProfessionalDetailHref(clinicId: number | string) {
  return `${PUBLIC_PROFESSIONALS_BASE_ROUTE}/${encodeURIComponent(String(clinicId))}`;
}

export function summarizePublicProfessional(
  professional: Pick<PublicProfessionalDirectoryEntry, "specialtyText" | "servicesText">,
) {
  const summary = [
    normalizeOptionalText(professional.specialtyText),
    normalizeOptionalText(professional.servicesText),
  ]
    .filter(Boolean)
    .join(" - ");

  return summary ? truncateSummary(summary) : null;
}

export function buildCityHref(slug: string) {
  return `${PUBLIC_PROFESSIONALS_BASE_ROUTE}/ciudad/${slug}`;
}

const SMALL_WORDS = new Set(["de", "del", "la", "las", "los", "y"]);

/** Many clinics type their town in capitals: "VILLA DEL ROSARIO" reads "Villa del Rosario". */
export function formatPlaceName(value: string) {
  const name = normalizeOptionalText(value);

  if (name.length <= 4 || name !== name.toLocaleUpperCase("es")) return name;

  return name
    .toLocaleLowerCase("es")
    .split(" ")
    .map((word, index) =>
      index > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toLocaleUpperCase("es") + word.slice(1),
    )
    .join(" ");
}

const isArgentina = (country: string) => /^(ar|arg|argentina)$/i.test(country);

/** Town, province and, only abroad, the country. */
export function getPublicProfessionalLocation(
  professional: Pick<PublicProfessionalDirectoryEntry, "locality" | "country" | "attention">,
) {
  const country = normalizeOptionalText(professional.country);
  const parts = [
    ...normalizeOptionalText(professional.locality).split(","),
    professional.attention?.province ?? "",
    isArgentina(country) ? "" : country,
  ]
    .map(formatPlaceName)
    .filter(Boolean);

  // "Rosario, santa fe" with its province loaded does not say it twice.
  const keys = parts.map((part) => part.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());

  return parts.filter((_, index) => !keys.includes(keys[index], index + 1)).join(", ") || null;
}

export function isVerifiedPublicProfessional(
  professional: Pick<PublicProfessionalDirectoryEntry, "profileQualityScore">,
) {
  return typeof professional.profileQualityScore === "number";
}

/** Largest id the `integer` column can hold; a longer one cannot exist. */
const MAX_CLINIC_ID = 2_147_483_647;

/** Plain decimal only, as in proxy.ts: "0123" or "0x7b" would be a second address of 123. */
export function parsePublicProfessionalClinicId(value: string) {
  const parsed = /^[1-9]\d*$/.test(value) ? Number(value) : null;

  return parsed !== null && parsed <= MAX_CLINIC_ID ? parsed : null;
}
