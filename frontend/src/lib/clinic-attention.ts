/** What a clinic publishes about its care: where, when and who. */
export type ClinicOpeningSlot = { day: number; open: string; close: string };
export type ClinicStaffMember = { name: string; specialty: string };

export type ClinicAttention = {
  province: string | null;
  openingHours: ClinicOpeningSlot[];
  handlesEmergencies: boolean;
  isOpen24h: boolean;
  emergencyPhone: string | null;
  staff: ClinicStaffMember[];
};

export const EMPTY_ATTENTION: ClinicAttention = {
  province: null,
  openingHours: [],
  handlesEmergencies: false,
  isOpen24h: false,
  emergencyPhone: null,
  staff: [],
};

/** Same list as PROVINCES in server/features/clinics/domain/clinic-attention-validation.ts. */
export const PROVINCES = [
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
];

/** ISO weekday n is WEEKDAYS[n - 1]. */
export const WEEKDAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

/** Argentina has one time zone, UTC-3, without daylight saving. */
function getArgentinaClock(now: Date) {
  const local = new Date(now.getTime() - 3 * 3_600_000);

  return { day: local.getUTCDay() || 7, time: local.toISOString().slice(11, 16) };
}

/** A closing time at or before the opening one belongs to the next day. */
const closesNextDay = ({ open, close }: ClinicOpeningSlot) => close <= open;

/** Null when the clinic has not published its hours. Mirrors OPEN_NOW_SQL in the backend. */
export function getOpenLabel(attention: ClinicAttention | undefined, now: Date) {
  if (attention?.isOpen24h) return { isOpen: true, label: "Guardia 24 h" };
  if (!attention?.openingHours.length) return null;

  const { day, time } = getArgentinaClock(now);
  const yesterday = ((day + 5) % 7) + 1;
  const current = attention.openingHours.find((slot) =>
    slot.day === day && time >= slot.open
      ? time < slot.close || closesNextDay(slot)
      : slot.day === yesterday && closesNextDay(slot) && time < slot.close,
  );

  return current
    ? { isOpen: true, label: `Abierto hasta las ${current.close}` }
    : { isOpen: false, label: "Cerrado ahora" };
}

/** One row per run of days with the same hours: "Lunes a viernes", "08:00 a 12:00 y 16:00 a 20:00". */
export function getScheduleRows(openingHours: ClinicOpeningSlot[]) {
  const rows: Array<{ from: number; to: number; hours: string }> = [];

  for (const [index] of WEEKDAYS.entries()) {
    const day = index + 1;
    const hours =
      openingHours
        .filter((slot) => slot.day === day)
        .map((slot) => `${slot.open} a ${slot.close}`)
        .join(" y ") || "Cerrado";
    const last = rows.at(-1);

    if (last?.hours === hours) last.to = day;
    else rows.push({ from: day, to: day, hours });
  }

  return rows.map(({ from, to, hours }) => {
    const first = WEEKDAYS[from - 1];
    const last = WEEKDAYS[to - 1].toLowerCase();
    const days = from === to ? first : `${first} ${to === from + 1 ? "y" : "a"} ${last}`;

    return { days, hours };
  });
}
