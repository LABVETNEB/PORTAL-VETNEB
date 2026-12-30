/** Lo que se cuenta de cada clínica: visitas a la ficha y contactos. */
export const CLINIC_GUIDE_EVENTS = [
  "profile_view",
  "contact_whatsapp",
  "contact_phone",
  "contact_email",
  "contact_map",
] as const;

const GENERAL_GUIDE_EVENTS = ["search", "nearby", "nearby_empty"] as const;

export type ClinicGuideEvent = (typeof CLINIC_GUIDE_EVENTS)[number];
export type GuideEventName =
  | ClinicGuideEvent
  | (typeof GENERAL_GUIDE_EVENTS)[number]
  | "search_empty"
  | "city_view";

/** `subject` es la clínica, la ciudad o el texto buscado; nunca un dato del visitante. */
export type GuideEvent = { event: GuideEventName; subject: string };

export const GUIDE_METRICS_DAYS = 30;

const MAX_QUERY_LENGTH = 60;
const CITY_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Un texto con números o arroba puede ser un teléfono o un correo: se cuenta sin guardarlo. */
function toEmptySearchSubject(query: unknown) {
  if (typeof query !== "string") return "";

  const text = query.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

  return text.length <= MAX_QUERY_LENGTH && !/[\d@]/.test(text) ? text : "";
}

export function parseGuideEvent(body: unknown): GuideEvent | null {
  if (typeof body !== "object" || body === null) return null;

  const { event, clinicId, city, query } = body as Record<string, unknown>;

  if (GENERAL_GUIDE_EVENTS.some((name) => name === event)) {
    return { event: event as GuideEventName, subject: "" };
  }
  if (event === "search_empty") {
    return { event, subject: toEmptySearchSubject(query) };
  }
  if (event === "city_view") {
    return typeof city === "string" && city.length <= 160 && CITY_SLUG.test(city)
      ? { event, subject: city }
      : null;
  }
  if (CLINIC_GUIDE_EVENTS.some((name) => name === event)) {
    return Number.isInteger(clinicId) && (clinicId as number) > 0 && (clinicId as number) <= 2_147_483_647
      ? { event: event as ClinicGuideEvent, subject: String(clinicId) }
      : null;
  }

  return null;
}
