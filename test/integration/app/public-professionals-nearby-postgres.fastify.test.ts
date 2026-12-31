import assert from "node:assert/strict";
import test, { after } from "node:test";

import "dotenv/config";
import { eq, inArray, sql } from "drizzle-orm";
import Fastify from "fastify";

import { getMapPoint } from "../../../frontend/src/lib/geolocation.ts";
import { createMemoryRateLimitStore } from "../../../server/lib/rate-limit-store.ts";

process.env.NODE_ENV ??= "development";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";

const databaseUrl =
  process.env.SUPABASE_DB_URL?.trim() ?? process.env.DATABASE_URL?.trim();
const databaseTarget = databaseUrl ? new URL(databaseUrl) : undefined;

if (
  !databaseTarget ||
  !["localhost", "127.0.0.1"].includes(databaseTarget.hostname) ||
  databaseTarget.pathname !== "/portal_vetneb_ci"
) {
  throw new Error(
    "Requiere DATABASE_URL o SUPABASE_DB_URL para la DB aislada portal_vetneb_ci",
  );
}

process.env.DATABASE_URL = databaseUrl;
process.env.SUPABASE_DB_URL = databaseUrl;

const { db, pgClient, closeDbConnection } = await import("../../../server/db.ts");
after(closeDbConnection);

const { adminUsers, clinicPublicSearch, clinics, publicGuideDailyMetrics, reports } = await import(
  "../../../drizzle/schema.ts"
);
const { HISTOPATHOLOGY_REPORT_STUDY_TYPE } = await import(
  "../../../server/features/public-professionals/domain/index.ts"
);
const { publicProfessionalsNativeRoutes } = await import(
  "../../../server/routes/public-professionals.fastify.ts"
);

const { publicGuideNativeRoutes } = await import("../../../server/routes/public-guide.fastify.ts");
const publicProfiles = await import("../../../server/features/public-professionals/index.ts");
const { patchClinicPublicProfileCommand } = await import(
  "../../../server/features/clinics/clinic-public-profile-command-service.ts"
);

// Punto en medio del Atlántico Sur: ninguna otra ficha de la base cae cerca.
const maps = "https://www.google.com/maps";
const CLINICS = [
  ["a 22 km, enlace de Google con lugar marcado", `${maps}/place/X/@10,10,5z/data=!3m1!8m2!3d-45.2000000!4d-30.0000000`, true],
  ["a 1 km, enlace por coordenadas", `${maps}?q=-45.010000,-30.000000`, true],
  ["a 11 km, coma codificada", `${maps}?query=-45.100000%2C-30.000000`, true],
  ["a 33 km, OpenStreetMap", "https://www.openstreetmap.org/?mlat=-45.3000&mlon=-30.0000#map=17/1.0/1.0", true],
  ["a 222 km, fuera del radio", `${maps}?q=-47.000000,-30.000000`, true],
  ["sólo el centro de la pantalla", `${maps}/@-45.0000000,-30.0000000,17z`, false],
  ["enlace corto", "https://maps.app.goo.gl/abc123", false],
  ["sin enlace", null, false],
  ["no habilitada", `${maps}?q=-45.000000,-30.000000`, true],
] as const;

test("la búsqueda cercana ordena por distancia y respeta radio, punto exacto y habilitación", async (t) => {
  const marker = `nearby-${process.pid}-${Date.now()}`;
  const clinicIds: number[] = [];
  let adminId: number | undefined;

  t.after(async () => {
    try {
      if (clinicIds.length > 0) {
        await db.delete(reports).where(inArray(reports.clinicId, clinicIds));
        await db.delete(clinics).where(inArray(clinics.id, clinicIds));
      }
    } finally {
      if (adminId) await db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    }
  });

  const [admin] = await db
    .insert(adminUsers)
    .values({ username: marker, passwordHash: "synthetic" })
    .returning();
  adminId = admin.id;

  for (const [index, [displayName, mapLink]] of CLINICS.entries()) {
    // `clinics.clinic_id` is a legacy NOT NULL column the Drizzle schema does not declare.
    const [{ id }] = await pgClient<Array<{ id: number }>>`
      insert into clinics (clinic_id, name) values (${`${marker}-${index}`}, ${displayName}) returning id`;
    clinicIds.push(id);
    await db.insert(clinicPublicSearch).values({
      clinicId: id,
      displayName,
      mapLink,
      isPublic: true,
      isSearchEligible: true,
      searchText: displayName,
    });
    if (displayName !== "no habilitada") {
      await db.insert(reports).values({
        clinicId: id,
        studyType: HISTOPATHOLOGY_REPORT_STUDY_TYPE,
        storagePath: `${marker}/${index}`,
        statusChangedByAdminUserId: adminId,
      });
    }
  }

  const app = Fastify();
  t.after(() => app.close());
  await app.register(publicProfessionalsNativeRoutes, {
    prefix: "/p",
    createSignedStorageUrl: async () => null,
    searchRateLimitStore: createMemoryRateLimitStore(),
    detailRateLimitStore: createMemoryRateLimitStore(),
  });
  const search = async (qs: string) => {
    const response = await app.inject(`/p/search?${qs}`);
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };

  const nearby = await search("lat=-45&lng=-30");
  assert.deepEqual(
    nearby.professionals.map((row: { displayName: string }) => row.displayName),
    [CLINICS[1][0], CLINICS[2][0], CLINICS[0][0], CLINICS[3][0]],
  );
  assert.equal(nearby.total, 4);
  assert.deepEqual(nearby.professionals[0].mapPoint, { lat: -45.01, lng: -30 });

  const secondPage = await search("lat=-45&lng=-30&limit=1&offset=1");
  assert.equal(secondPage.professionals[0].displayName, CLINICS[2][0]);
  assert.equal(secondPage.total, 4);

  const filtered = await search("lat=-45&lng=-30&q=OpenStreetMap");
  assert.deepEqual(
    filtered.professionals.map((row: { displayName: string }) => row.displayName),
    [CLINICS[3][0]],
  );

  // El panel avisa con la misma regla que usa la base.
  for (const [displayName, mapLink, isLocated] of CLINICS) {
    assert.equal(getMapPoint(mapLink ?? "") !== null, isLocated, displayName);
  }
});

const ORIGIN = "http://localhost:3000";
const marker = `guia${process.pid}${Date.now().toString(36)}`;

/** Día y hora de Argentina corridos `hours` horas, como los escribe una clínica. */
function argentinaClock(hours: number) {
  const local = new Date(Date.now() - 3 * 3_600_000 + hours * 3_600_000);
  return { day: local.getUTCDay() || 7, time: local.toISOString().slice(11, 16) };
}

function shift(from: number, to: number) {
  const open = argentinaClock(from);
  return { day: open.day, open: open.time, close: argentinaClock(to).time };
}

const FORM = {
  specialtyText: "Clínica general de pequeños animales",
  servicesText: "Consultas, vacunas y cirugías programadas",
  aboutText: "Atención de perros y gatos con turno previo o por orden de llegada.",
  phone: "3534123456",
  email: "clinica@example.com",
  country: "Argentina",
  isPublic: true,
};

const GUIDE_CLINICS = {
  abierta: {
    locality: `Villa ${marker}, Córdoba`,
    attention: { openingHours: [shift(-1, 1)], staff: [{ name: "Ana Prueba", specialty: "Cardiología" }] },
  },
  cerrada: {
    locality: `VILLA ${marker.toUpperCase()}`,
    attention: { province: "Córdoba", openingHours: [shift(2, 4)], handlesEmergencies: true },
  },
  guardia: {
    locality: "Palermo",
    attention: { province: "Ciudad Autónoma de Buenos Aires", isOpen24h: true },
  },
  sinDatos: { locality: `Pueblo ${marker}`, attention: undefined },
} as const;

test("la guía pública encuentra por ciudad, horario, urgencias y especialista, y cuenta sin identificar", async (t) => {
  const ids = {} as Record<keyof typeof GUIDE_CLINICS, number>;
  let adminId: number | undefined;

  t.after(async () => {
    const clinicIds = Object.values(ids);
    await db.delete(publicGuideDailyMetrics).where(
      inArray(publicGuideDailyMetrics.subject, [...clinicIds.map(String), `villa-${marker}-cordoba`, marker]),
    );
    await db.delete(reports).where(inArray(reports.clinicId, clinicIds));
    await db.delete(clinics).where(inArray(clinics.id, clinicIds));
    if (adminId) await db.delete(adminUsers).where(eq(adminUsers.id, adminId));
  });

  const [admin] = await db
    .insert(adminUsers)
    .values({ username: marker, passwordHash: "synthetic" })
    .returning();
  adminId = admin.id;

  for (const [name, { locality, attention }] of Object.entries(GUIDE_CLINICS)) {
    // `clinics.clinic_id` is a legacy NOT NULL column the Drizzle schema does not declare.
    const [clinic] = await pgClient<Array<{ id: number; name: string }>>`
      insert into clinics (clinic_id, name) values (${`${marker}-${name}`}, ${`${marker} ${name}`}) returning id, name`;
    ids[name as keyof typeof GUIDE_CLINICS] = clinic.id;
    await db.insert(reports).values({
      clinicId: clinic.id,
      studyType: HISTOPATHOLOGY_REPORT_STUDY_TYPE,
      storagePath: `${marker}/${name}`,
      statusChangedByAdminUserId: adminId,
    });
    const saved = await patchClinicPublicProfileCommand(
      { clinicId: clinic.id, clinic, body: { ...FORM, locality, attention } },
      publicProfiles as never,
    );
    assert.ok(saved.ok, JSON.stringify(saved));
  }

  const app = Fastify();
  t.after(() => app.close());
  await app.register(publicProfessionalsNativeRoutes, {
    prefix: "/p",
    createSignedStorageUrl: async () => null,
    searchRateLimitStore: createMemoryRateLimitStore(),
    detailRateLimitStore: createMemoryRateLimitStore(),
  });
  await app.register(publicGuideNativeRoutes, {
    prefix: "/g",
    eventsRateLimitStore: createMemoryRateLimitStore(),
    eventsRateLimitMaxAttempts: 9,
  });

  const find = async (qs: string) => {
    const response = await app.inject(`/p/search?${qs}`);
    assert.equal(response.statusCode, 200, response.body);
    return (response.json().professionals as Array<{ clinicId: number }>)
      .map(({ clinicId }) => Object.entries(ids).find(([, id]) => id === clinicId)?.[0])
      .filter(Boolean)
      .sort();
  };

  // La misma ciudad escrita de dos maneras es una sola página.
  assert.deepEqual(await find(`city=villa-${marker}-cordoba`), ["abierta", "cerrada"]);
  assert.deepEqual(await find("city=ciudad-autonoma-de-buenos-aires"), ["guardia"]);
  assert.deepEqual(await find(`city=villa-${marker}`), []);

  assert.deepEqual(await find(`q=${marker}&open=1`), ["abierta", "guardia"]);
  assert.deepEqual(await find(`q=${marker}&emergencies=1`), ["cerrada", "guardia"]);
  assert.deepEqual(await find(`q=${marker}`), ["abierta", "cerrada", "guardia", "sinDatos"]);
  assert.deepEqual(await find(`q=cardiologia&city=villa-${marker}-cordoba`), ["abierta"]);

  // El límite distinto evita la respuesta guardada durante un minuto.
  // Un turno que cruza la medianoche sigue abierto hasta su cierre del día siguiente.
  for (const [closesIn, expected] of [
    [1, ["abierta", "cerrada"]],
    [-1, ["abierta"]],
  ] as const) {
    await publicProfiles.saveClinicPublicAttention(ids.cerrada, { openingHours: [shift(-20, closesIn)] });
    assert.deepEqual(await find(`city=villa-${marker}-cordoba&open=1&limit=${40 + closesIn}`), [...expected]);
  }

  const detail = (await app.inject(`/p/${ids.abierta}`)).json().professional;
  assert.deepEqual(detail.attention, {
    province: null,
    openingHours: GUIDE_CLINICS.abierta.attention.openingHours,
    handlesEmergencies: false,
    isOpen24h: false,
    emergencyPhone: null,
    staff: GUIDE_CLINICS.abierta.attention.staff,
  });

  const directory = await app.inject("/g/directory");
  assert.match(String(directory.headers["cache-control"]), /^public, max-age=60/);
  const { cities, clinics: listed } = directory.json();
  assert.deepEqual(
    cities.filter((city: { slug: string }) => city.slug.includes(marker)).map((city: object) => ({ ...city })),
    [
      { slug: `villa-${marker}-cordoba`, name: `Villa ${marker}`, province: "Córdoba", count: 2 },
      { slug: `pueblo-${marker}`, name: `Pueblo ${marker}`, province: null, count: 1 },
    ],
  );
  assert.deepEqual(
    listed.filter((row: { clinicId: number }) => Object.values(ids).includes(row.clinicId)).map(
      (row: { citySlug: string }) => row.citySlug,
    ),
    [
      `villa-${marker}-cordoba`,
      `villa-${marker}-cordoba`,
      "ciudad-autonoma-de-buenos-aires",
      `pueblo-${marker}`,
    ],
  );

  const send = async (payload: object, origin: string | null = ORIGIN) =>
    (
      await app.inject({
        method: "POST",
        url: "/g/events",
        payload,
        headers: origin ? { origin } : {},
      })
    ).statusCode;

  assert.equal(await send({ event: "search" }, null), 403);
  assert.equal(await send({ event: "search" }, "https://otro.example"), 403);
  assert.equal(await send({ event: "borrar" }), 400);
  assert.equal(await send({ event: "profile_view", clinicId: ids.abierta }), 200);
  assert.equal(await send({ event: "profile_view", clinicId: ids.abierta }), 200);
  assert.equal(await send({ event: "contact_whatsapp", clinicId: ids.abierta }), 200);
  assert.equal(await send({ event: "profile_view", clinicId: 2_147_483_647 }), 200);
  assert.equal(await send({ event: "city_view", city: `villa-${marker}-cordoba` }), 200);
  assert.equal(await send({ event: "city_view", city: `inventada-${marker}` }), 200);
  assert.equal(await send({ event: "search_empty", query: marker.replace(/\d/g, "") }), 200);

  assert.deepEqual(await publicProfiles.getClinicGuideMetrics(ids.abierta), {
    days: 30,
    profile_view: 2,
    contact_whatsapp: 1,
    contact_phone: 0,
    contact_email: 0,
    contact_map: 0,
  });

  const summary = await publicProfiles.getGuideMetricsSummary();
  const subjectsOf = (event: string) => summary.events.find((entry) => entry.event === event)?.subjects ?? [];
  assert.deepEqual(
    subjectsOf("profile_view").find(({ subject }) => subject === String(ids.abierta)),
    { subject: String(ids.abierta), clinicName: `${marker} abierta`, total: 2 },
  );
  assert.ok(subjectsOf("city_view").some(({ subject }) => subject === `villa-${marker}-cordoba`));
  assert.equal(subjectsOf("city_view").some(({ subject }) => subject.startsWith("inventada")), false);

  assert.equal(await send({ event: "search" }), 200);
  assert.equal(await send({ event: "search" }), 200);
  assert.equal(await send({ event: "search" }), 429);

  await db.execute(sql`delete from public_guide_daily_metrics where subject = ${marker.replace(/\d/g, "")}`);
});
