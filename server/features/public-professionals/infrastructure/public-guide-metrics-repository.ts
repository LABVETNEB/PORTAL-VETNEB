import { pgClient } from "../../../db.ts";
import {
  CLINIC_GUIDE_EVENTS,
  GUIDE_METRICS_DAYS,
  type ClinicGuideEvent,
  type GuideEvent,
  type GuideEventName,
} from "../domain/index.ts";
import { CITY_SLUG_SQL } from "./public-professionals-repository.ts";

const TODAY_SQL = "(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date";
const SINCE_SQL = `${TODAY_SQL} - ${GUIDE_METRICS_DAYS - 1}`;

// Tope de textos distintos por día: sin él, un visitante podría llenar la tabla.
const MAX_EMPTY_SEARCHES_PER_DAY = 500;
const SUMMARY_SUBJECTS = 10;

const PUBLISHED_CLINIC_SQL = `SELECT 1 FROM clinic_public_search
  LEFT JOIN clinic_public_attention USING (clinic_id)
  WHERE is_public AND is_search_eligible`;

function buildGuardSql({ event, subject }: GuideEvent) {
  if (event === "city_view") return `EXISTS (${PUBLISHED_CLINIC_SQL} AND ${CITY_SLUG_SQL} = $2)`;
  if (event === "search_empty") {
    return `(
      SELECT count(*) < ${MAX_EMPTY_SEARCHES_PER_DAY} OR bool_or(subject = $2)
      FROM public_guide_daily_metrics
      WHERE day = ${TODAY_SQL} AND event = 'search_empty'
    )`;
  }

  return subject ? `EXISTS (${PUBLISHED_CLINIC_SQL} AND clinic_id::text = $2)` : "true";
}

/** Suma uno al contador del día. Un asunto que no existe en la guía no se cuenta. */
export async function recordGuideEvent(input: GuideEvent) {
  await pgClient.unsafe(
    `INSERT INTO public_guide_daily_metrics AS metrics (day, event, subject, count)
     SELECT ${TODAY_SQL}, $1::text, $2::text, 1
     WHERE ${buildGuardSql(input)}
     ON CONFLICT (day, event, subject) DO UPDATE SET count = metrics.count + 1`,
    [input.event, input.subject],
  );
}

export type ClinicGuideMetrics = { days: number } & Record<ClinicGuideEvent, number>;

export async function getClinicGuideMetrics(clinicId: number): Promise<ClinicGuideMetrics> {
  const rows = await pgClient.unsafe<Array<{ event: ClinicGuideEvent; total: number }>>(
    `SELECT event, sum(count)::int AS total
     FROM public_guide_daily_metrics
     WHERE subject = $1 AND day >= ${SINCE_SQL}
       AND event IN (${CLINIC_GUIDE_EVENTS.map((event) => `'${event}'`).join(", ")})
     GROUP BY event`,
    [String(clinicId)],
  );
  const metrics = Object.fromEntries(CLINIC_GUIDE_EVENTS.map((event) => [event, 0]));

  for (const { event, total } of rows) metrics[event] = total;

  return { days: GUIDE_METRICS_DAYS, ...metrics } as ClinicGuideMetrics;
}

export type GuideMetricsSummary = {
  days: number;
  events: Array<{
    event: GuideEventName;
    total: number;
    subjects: Array<{ subject: string; clinicName: string | null; total: number }>;
  }>;
};

export async function getGuideMetricsSummary(): Promise<GuideMetricsSummary> {
  const rows = await pgClient.unsafe<
    Array<{
      event: GuideEventName;
      subject: string;
      total: number;
      eventTotal: number;
      clinicName: string | null;
    }>
  >(
    `SELECT event, subject, total, event_total AS "eventTotal", clinics.name AS "clinicName"
     FROM (
       SELECT event, subject, sum(count)::int AS total,
         (sum(sum(count)) OVER (PARTITION BY event))::int AS event_total,
         row_number() OVER (PARTITION BY event ORDER BY subject = '', sum(count) DESC, subject) AS position
       FROM public_guide_daily_metrics
       WHERE day >= ${SINCE_SQL}
       GROUP BY event, subject
     ) ranked
     LEFT JOIN clinics
       ON clinics.id::text = ranked.subject
       AND ranked.event IN (${CLINIC_GUIDE_EVENTS.map((event) => `'${event}'`).join(", ")})
     WHERE position <= ${SUMMARY_SUBJECTS}
     ORDER BY event, position`,
  );
  const events = new Map<GuideEventName, GuideMetricsSummary["events"][number]>();

  for (const { event, subject, total, eventTotal, clinicName } of rows) {
    const entry = events.get(event) ?? { event, total: eventTotal, subjects: [] };
    events.set(event, entry);
    if (subject) entry.subjects.push({ subject, clinicName, total });
  }

  return { days: GUIDE_METRICS_DAYS, events: [...events.values()] };
}
