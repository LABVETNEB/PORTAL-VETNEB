import { and, eq, sql } from "drizzle-orm";

import { db, pgClient } from "../../../db.ts";
import {
  clinicPublicAttention,
  clinicPublicProfiles,
  clinicPublicSearch,
  type ClinicOpeningSlot,
  type ClinicStaffMember,
  type NewClinicPublicAttention,
  clinics,
} from "../../../../drizzle/schema.ts";
import {
  HISTOPATHOLOGY_REPORT_STUDY_TYPE,
  PROFESSIONAL_BANK_ELIGIBILITY_DAYS,
} from "../domain/index.ts";
import {
  evaluateClinicPublicProfilePublication,
  type UpsertClinicPublicProfileInput,
} from "./public-professionals-mapping.ts";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const LAST_HISTOPATHOLOGY_REPORT_DELIVERED_AT_SQL = `(
  SELECT professional_bank_delivery_events.delivered_at
  FROM (
    SELECT report_delivery_history.created_at AS delivered_at
    FROM report_status_history report_delivery_history
    INNER JOIN reports professional_bank_reports
      ON professional_bank_reports.id = report_delivery_history.report_id
    WHERE professional_bank_reports.clinic_id = clinic_public_search.clinic_id
      AND professional_bank_reports.study_type = '${HISTOPATHOLOGY_REPORT_STUDY_TYPE}'
      AND report_delivery_history.changed_by_admin_user_id IS NOT NULL
      AND report_delivery_history.to_status IN ('uploaded', 'delivered')
    UNION ALL
    SELECT professional_bank_reports.status_changed_at AS delivered_at
    FROM reports professional_bank_reports
    WHERE professional_bank_reports.clinic_id = clinic_public_search.clinic_id
      AND professional_bank_reports.study_type = '${HISTOPATHOLOGY_REPORT_STUDY_TYPE}'
      AND professional_bank_reports.status_changed_by_admin_user_id IS NOT NULL
      AND professional_bank_reports.current_status IN ('uploaded', 'delivered')
  ) professional_bank_delivery_events
)`;

// D8: una clínica deshabilitada no aparece en el perfil ni en el buscador
// público. Se evalúa al consultar (no al sincronizar) para que deshabilitar y
// reactivar surtan efecto sin depender de una resincronización.
const CLINIC_NOT_DISABLED_SQL = `NOT EXISTS (
  SELECT 1 FROM clinics disabled_clinics
  WHERE disabled_clinics.id = clinic_public_search.clinic_id
    AND disabled_clinics.disabled_at IS NOT NULL
)`;
const CLINIC_NOT_DISABLED_DRIZZLE_SQL = sql.raw(CLINIC_NOT_DISABLED_SQL);

// "La última entrega cae en la ventana" equivale a "alguna entrega cae en la
// ventana". EXISTS corta en la primera y PostgreSQL usa la fecha como filtro de
// índice; con MAX se leía todo el historial de cada clínica.
const PROFESSIONAL_BANK_ELIGIBILITY_SQL = `EXISTS (
  SELECT 1 FROM ${LAST_HISTOPATHOLOGY_REPORT_DELIVERED_AT_SQL} professional_bank_deliveries
  WHERE professional_bank_deliveries.delivered_at >= NOW() - INTERVAL '${PROFESSIONAL_BANK_ELIGIBILITY_DAYS} days'
)`;
const PROFESSIONAL_BANK_ELIGIBILITY_DRIZZLE_SQL = sql.raw(
  PROFESSIONAL_BANK_ELIGIBILITY_SQL,
);

export const PUBLIC_PROFESSIONALS_NEARBY_RADIUS_KM = 100;

// Punto exacto que ya viene en el enlace de mapa de la ficha. El "@lat,lng" de
// Google queda afuera: es el centro de la pantalla, no el lugar marcado.
const MAP_POINT_SQL = String.raw`COALESCE(
  regexp_match(map_link, '!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)'),
  regexp_match(map_link, '[?&](?:q|query|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)', 'i'),
  regexp_match(map_link, '[?&]mlat=(-?\d{1,2}\.\d+)&mlon=(-?\d{1,3}\.\d+)')
)::double precision[]`;

// La distancia se resuelve primero, en una subconsulta cerrada (OFFSET 0): así la
// elegibilidad, que es lo caro, sólo se evalúa para las clínicas cercanas.
function buildNearbySourceSql(latIndex: number, lngIndex: number) {
  return `(
        SELECT located.*, distance.km
        FROM (
          SELECT *, ${MAP_POINT_SQL} AS point
          FROM clinic_public_search
          WHERE is_public AND is_search_eligible AND map_link IS NOT NULL
          OFFSET 0
        ) located
        CROSS JOIN LATERAL (
          SELECT 12742 * asin(least(1, sqrt(
            sin(radians(point[1] - $${latIndex}::double precision) / 2) ^ 2 +
            cos(radians($${latIndex}::double precision)) * cos(radians(point[1])) *
            sin(radians(point[2] - $${lngIndex}::double precision) / 2) ^ 2
          ))) AS km
        ) distance
        WHERE distance.km <= ${PUBLIC_PROFESSIONALS_NEARBY_RADIUS_KM}
        OFFSET 0
      ) clinic_public_search`;
}

// La página de una ciudad se identifica con este texto y con ningún otro: "Villa
// María, Córdoba" es "villa-maria-cordoba". En la Ciudad Autónoma la localidad es el
// barrio, así que todas sus clínicas comparten una página.
const CITY_NAME_SQL = `CASE WHEN province = 'Ciudad Autónoma de Buenos Aires' THEN province
  ELSE trim(split_part(COALESCE(locality, ''), ',', 1)) END`;
const CITY_PROVINCE_SQL = `COALESCE(province, NULLIF(trim(split_part(COALESCE(locality, ''), ',', 2)), ''))`;
export const CITY_SLUG_SQL = `trim(both '-' from regexp_replace(
  lower(immutable_unaccent(concat_ws(' ', ${CITY_NAME_SQL}, NULLIF(${CITY_PROVINCE_SQL}, ${CITY_NAME_SQL})))),
  '[^a-z0-9]+', '-', 'g'
))`;

// Hora de Argentina. Un cierre menor o igual a la apertura es del día siguiente.
const OPEN_NOW_SQL = `(is_open_24h OR EXISTS (
  SELECT 1
  FROM jsonb_to_recordset(opening_hours) AS slot(day int, open text, close text)
  CROSS JOIN LATERAL (SELECT now() AT TIME ZONE 'America/Argentina/Buenos_Aires' AS local_now) clock
  CROSS JOIN LATERAL (
    SELECT to_char(local_now, 'HH24:MI') AS clock_time, extract(isodow FROM local_now)::int AS today
  ) moment
  WHERE (slot.day = today AND clock_time >= slot.open AND (clock_time < slot.close OR slot.close <= slot.open))
    OR (slot.day = (today + 5) % 7 + 1 AND slot.close <= slot.open AND clock_time < slot.close)
))`;

type SearchPublicProfessionalsParams = {
  query?: string;
  locality?: string;
  country?: string;
  city?: string;
  openNow?: boolean;
  emergencies?: boolean;
  near?: { lat: number; lng: number };
  limit?: number;
  offset?: number;
};

type PublicProfessionalRow = {
  clinicId: number;
  displayName: string;
  avatarStoragePath: string | null;
  aboutText: string | null;
  specialtyText: string | null;
  servicesText: string | null;
  email: string | null;
  phone: string | null;
  publicAddress: string | null;
  mapLink: string | null;
  locality: string | null;
  country: string | null;
  isPublic: boolean;
  isSearchEligible: boolean;
  profileQualityScore: number;
  updatedAt: Date;
  rank: number;
  similarity: number;
  score: number;
  mapPoint?: [lat: number, lng: number];
  province: string | null;
  /** Nulo cuando la clínica todavía no cargó sus datos de atención. */
  openingHours: ClinicOpeningSlot[] | null;
  handlesEmergencies: boolean | null;
  isOpen24h: boolean | null;
  emergencyPhone: string | null;
  staff: ClinicStaffMember[] | null;
};

export async function getClinicPublicProfileByClinicId(clinicId: number) {
  const result = await db
    .select({
      clinic: clinics,
      profile: clinicPublicProfiles,
      search: clinicPublicSearch,
      attention: clinicPublicAttention,
    })
    .from(clinics)
    .leftJoin(clinicPublicProfiles, eq(clinicPublicProfiles.clinicId, clinics.id))
    .leftJoin(clinicPublicSearch, eq(clinicPublicSearch.clinicId, clinics.id))
    .leftJoin(clinicPublicAttention, eq(clinicPublicAttention.clinicId, clinics.id))
    .where(eq(clinics.id, clinicId))
    .limit(1);

  return result[0];
}

export async function upsertClinicPublicProfile(
  clinicId: number,
  input: UpsertClinicPublicProfileInput,
) {
  const now = new Date();

  const result = await db
    .insert(clinicPublicProfiles)
    .values({
      clinicId,
      displayName: input.displayName ?? null,
      avatarStoragePath: input.avatarStoragePath ?? null,
      aboutText: input.aboutText ?? null,
      specialtyText: input.specialtyText ?? null,
      servicesText: input.servicesText ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      publicAddress: input.publicAddress ?? null,
      mapLink: input.mapLink ?? null,
      locality: input.locality ?? null,
      country: input.country ?? null,
      isPublic: input.isPublic ?? false,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: clinicPublicProfiles.clinicId,
      set: {
        displayName: input.displayName ?? null,
        avatarStoragePath: input.avatarStoragePath ?? null,
        aboutText: input.aboutText ?? null,
        specialtyText: input.specialtyText ?? null,
        servicesText: input.servicesText ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        publicAddress: input.publicAddress ?? null,
        mapLink: input.mapLink ?? null,
        locality: input.locality ?? null,
        country: input.country ?? null,
        isPublic: input.isPublic ?? false,
        updatedAt: now,
      },
    })
    .returning();

  return result[0];
}

export async function patchClinicPublicProfile(
  clinicId: number,
  input: UpsertClinicPublicProfileInput,
) {
  const existing = await db
    .select()
    .from(clinicPublicProfiles)
    .where(eq(clinicPublicProfiles.clinicId, clinicId))
    .limit(1);

  const current = existing[0];

  return upsertClinicPublicProfile(clinicId, {
    displayName: input.displayName ?? current?.displayName ?? null,
    avatarStoragePath: input.avatarStoragePath ?? current?.avatarStoragePath ?? null,
    aboutText: input.aboutText ?? current?.aboutText ?? null,
    specialtyText: input.specialtyText ?? current?.specialtyText ?? null,
    servicesText: input.servicesText ?? current?.servicesText ?? null,
    email: input.email ?? current?.email ?? null,
    phone: input.phone ?? current?.phone ?? null,
    publicAddress: input.publicAddress ?? current?.publicAddress ?? null,
    mapLink: input.mapLink ?? current?.mapLink ?? null,
    locality: input.locality ?? current?.locality ?? null,
    country: input.country ?? current?.country ?? null,
    isPublic: input.isPublic ?? current?.isPublic ?? false,
  });
}

export async function saveClinicPublicAttention(
  clinicId: number,
  input: Omit<NewClinicPublicAttention, "clinicId">,
) {
  const [attention] = await db
    .insert(clinicPublicAttention)
    .values({ clinicId, ...input })
    .onConflictDoUpdate({ target: clinicPublicAttention.clinicId, set: input })
    .returning();

  return attention;
}

export async function syncClinicPublicSearch(clinicId: number) {
  const data = await getClinicPublicProfileByClinicId(clinicId);

  if (!data?.clinic) {
    return null;
  }

  const now = new Date();
  const snapshot = evaluateClinicPublicProfilePublication({
    clinic: data.clinic,
    profile: data.profile,
    attention: data.attention,
  });

  const result = await db
    .insert(clinicPublicSearch)
    .values({
      clinicId,
      displayName: snapshot.displayName,
      avatarStoragePath: snapshot.avatarStoragePath,
      aboutText: snapshot.aboutText,
      specialtyText: snapshot.specialtyText,
      servicesText: snapshot.servicesText,
      email: snapshot.email,
      phone: snapshot.phone,
      publicAddress: snapshot.publicAddress,
      mapLink: snapshot.mapLink,
      locality: snapshot.locality,
      country: snapshot.country,
      isPublic: snapshot.isPublic,
      hasRequiredPublicFields: snapshot.hasRequiredPublicFields,
      isSearchEligible: snapshot.isSearchEligible,
      profileQualityScore: snapshot.qualityScore,
      searchText: snapshot.searchText,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: clinicPublicSearch.clinicId,
      set: {
        displayName: snapshot.displayName,
        avatarStoragePath: snapshot.avatarStoragePath,
        aboutText: snapshot.aboutText,
        specialtyText: snapshot.specialtyText,
        servicesText: snapshot.servicesText,
        email: snapshot.email,
        phone: snapshot.phone,
        publicAddress: snapshot.publicAddress,
        mapLink: snapshot.mapLink,
        locality: snapshot.locality,
        country: snapshot.country,
        isPublic: snapshot.isPublic,
        hasRequiredPublicFields: snapshot.hasRequiredPublicFields,
        isSearchEligible: snapshot.isSearchEligible,
        profileQualityScore: snapshot.qualityScore,
        searchText: snapshot.searchText,
        updatedAt: now,
      },
    })
    .returning();

  return result[0];
}

export async function removeClinicPublicAvatar(clinicId: number) {
  const current = await db
    .select({ profile: clinicPublicProfiles })
    .from(clinicPublicProfiles)
    .where(eq(clinicPublicProfiles.clinicId, clinicId))
    .limit(1);

  const existing = current[0]?.profile ?? null;

  if (!existing) {
    return {
      previousAvatarStoragePath: null,
      profile: await upsertClinicPublicProfile(clinicId, {
        avatarStoragePath: null,
      }),
    };
  }

  const result = await db
    .update(clinicPublicProfiles)
    .set({
      avatarStoragePath: null,
      updatedAt: new Date(),
    })
    .where(eq(clinicPublicProfiles.clinicId, clinicId))
    .returning();

  return {
    previousAvatarStoragePath: existing.avatarStoragePath ?? null,
    profile: result[0] ?? existing,
  };
}

export async function getPublicProfessionalByClinicId(clinicId: number) {
  const result = await db
    .select({ search: clinicPublicSearch, attention: clinicPublicAttention })
    .from(clinicPublicSearch)
    .leftJoin(clinicPublicAttention, eq(clinicPublicAttention.clinicId, clinicPublicSearch.clinicId))
    .where(
      and(
        eq(clinicPublicSearch.clinicId, clinicId),
        eq(clinicPublicSearch.isPublic, true),
        CLINIC_NOT_DISABLED_DRIZZLE_SQL,
        eq(clinicPublicSearch.isSearchEligible, true),
        PROFESSIONAL_BANK_ELIGIBILITY_DRIZZLE_SQL,
      ),
    )
    .limit(1);

  return result[0] ? { ...result[0].attention, ...result[0].search } : null;
}

/** Todas las clínicas visibles con su ciudad, para el mapa del sitio y las páginas por ciudad. */
export async function listPublicDirectory() {
  return pgClient.unsafe<
    Array<{ clinicId: number; updatedAt: Date; slug: string; city: string; province: string | null }>
  >(`
    SELECT
      clinic_id AS "clinicId",
      updated_at AS "updatedAt",
      ${CITY_SLUG_SQL} AS slug,
      ${CITY_NAME_SQL} AS city,
      ${CITY_PROVINCE_SQL} AS province
    FROM clinic_public_search
    LEFT JOIN clinic_public_attention USING (clinic_id)
    WHERE is_public = true
      AND is_search_eligible = true
      AND ${CLINIC_NOT_DISABLED_SQL}
      AND ${PROFESSIONAL_BANK_ELIGIBILITY_SQL}
    ORDER BY clinic_id
  `);
}

function normalizeLimit(limit?: number) {
  if (!Number.isInteger(limit) || !limit || limit <= 0) {
    return DEFAULT_LIMIT;
  }

  return Math.min(limit, MAX_LIMIT);
}

function normalizeOffset(offset?: number) {
  if (!Number.isInteger(offset) || !offset || offset < 0) {
    return 0;
  }

  return offset;
}

function buildWeightedVectorSql() {
  return `(
    setweight(to_tsvector('simple', immutable_unaccent(COALESCE(display_name, ''))), 'A') ||
    setweight(to_tsvector('simple', immutable_unaccent(COALESCE(specialty_text, ''))), 'A') ||
    setweight(to_tsvector('simple', immutable_unaccent(COALESCE(locality, ''))), 'A') ||
    setweight(to_tsvector('simple', immutable_unaccent(COALESCE(country, ''))), 'A') ||
    setweight(to_tsvector('simple', immutable_unaccent(COALESCE(services_text, ''))), 'B') ||
    setweight(to_tsvector('simple', immutable_unaccent(COALESCE(about_text, ''))), 'C')
  )`;
}

export async function searchPublicProfessionals(
  params: SearchPublicProfessionalsParams,
) {
  const query = params.query?.trim() || "";
  const locality = params.locality?.trim() || "";
  const country = params.country?.trim() || "";
  const limit = normalizeLimit(params.limit);
  const offset = normalizeOffset(params.offset);

  const values: Array<string | number> = [];
  const conditions = [
    "is_public = true",
    "is_search_eligible = true",
    CLINIC_NOT_DISABLED_SQL,
    PROFESSIONAL_BANK_ELIGIBILITY_SQL,
  ];

  let queryIndex: number | null = null;
  let localityIndex: number | null = null;
  let countryIndex: number | null = null;

  if (query) {
    values.push(query);
    queryIndex = values.length;
    conditions.push(`(
      clinic_id IN (
        SELECT clinic_id FROM clinic_public_search
        WHERE ${buildWeightedVectorSql()} @@ websearch_to_tsquery('simple', immutable_unaccent($${queryIndex}))
      )
      OR to_tsvector('simple', immutable_unaccent(search_text)) @@ websearch_to_tsquery('simple', immutable_unaccent($${queryIndex}))
      OR immutable_unaccent(search_text) % immutable_unaccent($${queryIndex})
      OR immutable_unaccent(COALESCE(specialty_text, '')) % immutable_unaccent($${queryIndex})
      OR immutable_unaccent(COALESCE(locality, '')) % immutable_unaccent($${queryIndex})
      OR immutable_unaccent(COALESCE(country, '')) % immutable_unaccent($${queryIndex})
      OR immutable_unaccent(search_text) ILIKE '%' || immutable_unaccent($${queryIndex}) || '%'
    )`);
  }

  if (locality) {
    values.push(locality);
    localityIndex = values.length;
    conditions.push(`(
      locality IS NOT NULL AND (
        immutable_unaccent(locality) % immutable_unaccent($${localityIndex})
        OR immutable_unaccent(locality) ILIKE '%' || immutable_unaccent($${localityIndex}) || '%'
      )
    )`);
  }

  if (country) {
    values.push(country);
    countryIndex = values.length;
    conditions.push(`(
      country IS NOT NULL AND (
        immutable_unaccent(country) % immutable_unaccent($${countryIndex})
        OR immutable_unaccent(country) ILIKE '%' || immutable_unaccent($${countryIndex}) || '%'
      )
    )`);
  }

  if (params.city) {
    values.push(params.city);
    conditions.push(`${CITY_SLUG_SQL} = $${values.length}`);
  }

  if (params.openNow) {
    conditions.push(OPEN_NOW_SQL);
  }

  if (params.emergencies) {
    conditions.push("(handles_emergencies OR is_open_24h)");
  }

  let sourceSql = "clinic_public_search";

  if (params.near) {
    values.push(params.near.lat, params.near.lng);
    sourceSql = buildNearbySourceSql(values.length - 1, values.length);
  }

  sourceSql += " LEFT JOIN clinic_public_attention USING (clinic_id)";

  const whereSql = `WHERE ${conditions.join(" AND ")}`;

  const rankExpression = queryIndex
    ? `ts_rank_cd(
        ARRAY[0.1, 0.2, 0.5, 1.0]::real[],
        ${buildWeightedVectorSql()},
        websearch_to_tsquery('simple', immutable_unaccent($${queryIndex})),
        32
      )`
    : "0::real";

  const similarityExpression = queryIndex
    ? `greatest(
        similarity(immutable_unaccent(COALESCE(specialty_text, '')), immutable_unaccent($${queryIndex})) * 1.45,
        similarity(immutable_unaccent(COALESCE(locality, '')), immutable_unaccent($${queryIndex})) * 1.25,
        similarity(immutable_unaccent(COALESCE(country, '')), immutable_unaccent($${queryIndex})) * 1.15,
        similarity(immutable_unaccent(COALESCE(display_name, '')), immutable_unaccent($${queryIndex})) * 1.0,
        similarity(immutable_unaccent(COALESCE(services_text, '')), immutable_unaccent($${queryIndex})) * 0.85,
        similarity(immutable_unaccent(COALESCE(about_text, '')), immutable_unaccent($${queryIndex})) * 0.45
      )`
    : "0::real";

  const localityBoost = localityIndex
    ? `CASE
        WHEN immutable_unaccent(COALESCE(locality, '')) ILIKE immutable_unaccent($${localityIndex}) THEN 0.25
        WHEN immutable_unaccent(COALESCE(locality, '')) ILIKE '%' || immutable_unaccent($${localityIndex}) || '%' THEN 0.12
        ELSE 0
      END`
    : "0::real";

  const countryBoost = countryIndex
    ? `CASE
        WHEN immutable_unaccent(COALESCE(country, '')) ILIKE immutable_unaccent($${countryIndex}) THEN 0.18
        WHEN immutable_unaccent(COALESCE(country, '')) ILIKE '%' || immutable_unaccent($${countryIndex}) || '%' THEN 0.08
        ELSE 0
      END`
    : "0::real";

  const scoreExpression = queryIndex
    ? `(
        (${rankExpression} * 100.0) +
        (${similarityExpression} * 25.0) +
        (${localityBoost} * 100.0) +
        (${countryBoost} * 100.0) +
        (profile_quality_score * 0.4)
      )`
    : `(
        (${localityBoost} * 100.0) +
        (${countryBoost} * 100.0) +
        (profile_quality_score * 1.0)
      )`;

  const rows = await pgClient.unsafe<PublicProfessionalRow[]>(
    `
      SELECT
        clinic_id AS "clinicId",
        display_name AS "displayName",
        avatar_storage_path AS "avatarStoragePath",
        about_text AS "aboutText",
        specialty_text AS "specialtyText",
        services_text AS "servicesText",
        email,
        phone,
        public_address AS "publicAddress",
        map_link AS "mapLink",
        locality,
        country,
        is_public AS "isPublic",
        is_search_eligible AS "isSearchEligible",
        profile_quality_score AS "profileQualityScore",
        updated_at AS "updatedAt",
        province,
        opening_hours AS "openingHours",
        handles_emergencies AS "handlesEmergencies",
        is_open_24h AS "isOpen24h",
        emergency_phone AS "emergencyPhone",
        staff,
        ${rankExpression} AS rank,
        ${similarityExpression} AS similarity,
        ${scoreExpression} AS score
        ${params.near ? ', point AS "mapPoint"' : ""}
      FROM ${sourceSql}
      ${whereSql}
      ORDER BY
        ${params.near ? "km," : ""}
        score DESC,
        rank DESC,
        similarity DESC,
        profile_quality_score DESC,
        updated_at DESC,
        clinic_id DESC
      LIMIT $${values.length + 1}
      OFFSET $${values.length + 2}
    `,
    [...values, limit, offset],
  );

  const countRows = await pgClient.unsafe<Array<{ total: string | number }>>(
    `
      SELECT count(*)::int AS total
      FROM ${sourceSql}
      ${whereSql}
    `,
    values,
  );

  return {
    rows,
    total: Number(countRows[0]?.total ?? 0),
    limit,
    offset,
  };
}
