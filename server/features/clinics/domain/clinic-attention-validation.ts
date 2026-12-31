// Clinics · domain · horarios, guardia, urgencias y equipo de la ficha pública.

export type ClinicOpeningSlot = { day: number; open: string; close: string };
export type ClinicStaffMember = { name: string; specialty: string };

export type ClinicAttentionPatch = {
  province?: string | null;
  openingHours?: ClinicOpeningSlot[];
  handlesEmergencies?: boolean;
  isOpen24h?: boolean;
  emergencyPhone?: string | null;
  staff?: ClinicStaffMember[];
};

type Result = { ok: true; data: ClinicAttentionPatch } | { ok: false; error: string };

const PROVINCES = new Set([
  "Buenos Aires",
  "Catamarca",
  "Chaco",
  "Chubut",
  "Ciudad Autónoma de Buenos Aires",
  "Córdoba",
  "Corrientes",
  "Entre Ríos",
  "Formosa",
  "Jujuy",
  "La Pampa",
  "La Rioja",
  "Mendoza",
  "Misiones",
  "Neuquén",
  "Río Negro",
  "Salta",
  "San Juan",
  "San Luis",
  "Santa Cruz",
  "Santa Fe",
  "Santiago del Estero",
  "Tierra del Fuego",
  "Tucumán",
]);

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_SLOTS_PER_DAY = 2;
const MAX_STAFF = 12;
const MAX_STAFF_TEXT = 80;
const PHONE = /^[+\d][\d\s()/.-]{5,49}$/;

const fail = (error: string): Result => ({ ok: false, error });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Un cierre menor o igual a la apertura es del día siguiente: 20:00 a 02:00. */
function closesNextDay(slot: ClinicOpeningSlot) {
  return slot.close <= slot.open;
}

function parseOpeningHours(value: unknown): ClinicOpeningSlot[] | string {
  if (!Array.isArray(value)) return "Los horarios de atención no son válidos.";

  const slots: ClinicOpeningSlot[] = [];

  for (const item of value) {
    if (!isRecord(item)) return "Los horarios de atención no son válidos.";
    const { day, open, close } = item;

    if (!Number.isInteger(day) || (day as number) < 1 || (day as number) > 7) {
      return "Los horarios de atención no son válidos.";
    }
    if (typeof open !== "string" || typeof close !== "string" || !TIME.test(open) || !TIME.test(close)) {
      return "Complete la hora de apertura y la de cierre de cada día marcado.";
    }
    if (open === close) return "La hora de apertura y la de cierre no pueden ser iguales.";
    slots.push({ day: day as number, open, close });
  }

  slots.sort((a, b) => a.day - b.day || a.open.localeCompare(b.open));

  for (const [index, slot] of slots.entries()) {
    const next = slots[index + 1];

    if (next?.day === slot.day && (closesNextDay(slot) || next.open < slot.close)) {
      return "Los dos turnos de un mismo día no pueden superponerse.";
    }
    if (slots[index + MAX_SLOTS_PER_DAY]?.day === slot.day) {
      return "Puede cargar hasta dos turnos por día.";
    }
  }

  return slots;
}

function parseStaff(value: unknown): ClinicStaffMember[] | string {
  if (!Array.isArray(value)) return "El equipo de la clínica no es válido.";

  const staff: ClinicStaffMember[] = [];

  for (const item of value) {
    if (!isRecord(item) || typeof item.name !== "string") {
      return "El equipo de la clínica no es válido.";
    }
    const name = item.name.trim().replace(/\s+/g, " ").slice(0, MAX_STAFF_TEXT);
    const specialty =
      typeof item.specialty === "string"
        ? item.specialty.trim().replace(/\s+/g, " ").slice(0, MAX_STAFF_TEXT)
        : "";

    if (!name && !specialty) continue;
    if (!name) return "Escriba el nombre de cada profesional del equipo.";
    staff.push({ name, specialty });
  }

  return staff.length > MAX_STAFF
    ? `Puede cargar hasta ${MAX_STAFF} profesionales en el equipo.`
    : staff;
}

function parseText(value: unknown) {
  return typeof value === "string" ? value.trim() || null : value === null ? null : undefined;
}

/** Sólo devuelve lo que vino en el pedido: lo demás queda como estaba guardado. */
export function parseClinicAttentionPatch(value: unknown): Result {
  if (value === undefined) return { ok: true, data: {} };
  if (!isRecord(value)) return fail("Los datos de atención no son válidos.");

  const data: ClinicAttentionPatch = {};
  const province = parseText(value.province);
  const emergencyPhone = parseText(value.emergencyPhone);

  if (province !== undefined) {
    if (province !== null && !PROVINCES.has(province)) return fail("Seleccione una provincia de la lista.");
    data.province = province;
  }

  if (emergencyPhone !== undefined) {
    if (emergencyPhone !== null && !PHONE.test(emergencyPhone)) {
      return fail("El teléfono de urgencias sólo puede tener números, espacios y signos.");
    }
    data.emergencyPhone = emergencyPhone;
  }

  if (typeof value.handlesEmergencies === "boolean") data.handlesEmergencies = value.handlesEmergencies;
  if (typeof value.isOpen24h === "boolean") data.isOpen24h = value.isOpen24h;

  if (value.openingHours !== undefined) {
    const openingHours = parseOpeningHours(value.openingHours);
    if (typeof openingHours === "string") return fail(openingHours);
    data.openingHours = openingHours;
  }

  if (value.staff !== undefined) {
    const staff = parseStaff(value.staff);
    if (typeof staff === "string") return fail(staff);
    data.staff = staff;
  }

  return { ok: true, data };
}
