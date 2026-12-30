import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { createMemoryRateLimitStore } from "../../../../server/lib/rate-limit-store.ts";
import {
  createReadThroughCache,
  PUBLIC_PROFESSIONALS_CACHE_TTL_MS,
} from "../../../../server/features/public-professionals/public-professionals-cache.ts";

process.env.NODE_ENV ??= "development";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

const { publicProfessionalsNativeRoutes } = await import(
  "../../../../server/routes/public-professionals.fastify.ts"
);

const PREFIX = "/api/public/professionals";

const row = (clinicId: number) => ({
  clinicId,
  displayName: `Clínica ${clinicId}`,
  avatarStoragePath: `avatars/${clinicId}.webp`,
  aboutText: null,
  specialtyText: null,
  servicesText: null,
  email: null,
  phone: null,
  locality: null,
  country: null,
  updatedAt: new Date(0),
});

async function buildApp(
  options: Partial<Parameters<typeof publicProfessionalsNativeRoutes>[1]> = {},
) {
  const clock = { now: 1_000_000 };
  const calls = { search: 0, detail: 0, sign: 0 };
  const app = Fastify();
  await app.register(publicProfessionalsNativeRoutes, {
    prefix: PREFIX,
    searchPublicProfessionals: async (input) => {
      calls.search += 1;
      return { rows: [row(1)], total: 1, limit: input.limit, offset: input.offset };
    },
    getPublicProfessionalByClinicId: async (clinicId) => {
      calls.detail += 1;
      return row(clinicId);
    },
    createSignedStorageUrl: async (path) => {
      calls.sign += 1;
      return `signed:${path}`;
    },
    searchRateLimitStore: createMemoryRateLimitStore(),
    detailRateLimitStore: createMemoryRateLimitStore(),
    now: () => clock.now,
    ...options,
  });
  let client = 0;
  const get = (path: string, remoteAddress?: string) => {
    client += 1;
    return app.inject({
      method: "GET",
      url: `${PREFIX}${path}`,
      remoteAddress: remoteAddress ?? `198.51.${client >> 8}.${client & 255}`,
    });
  };
  return { app, calls, clock, get };
}

test("la caché comparte cargas simultáneas, vence, se acota y no guarda fallos", async () => {
  const clock = { now: 0 };
  let loads = 0;
  const read = createReadThroughCache<number>({
    ttlMs: 10,
    maxEntries: 2,
    now: () => clock.now,
  });
  const load = async () => (loads += 1);

  assert.deepEqual(await Promise.all([read("a", load), read("a", load)]), [1, 1]);
  clock.now = 10;
  assert.equal(await read("a", load), 2, "venció");

  await read("b", load);
  await read("c", load);
  assert.equal(await read("a", load), 5, "la más vieja se descartó");

  await assert.rejects(
    read("x", async () => {
      throw new Error("falla");
    }),
  );
  assert.equal(await read("x", load), 6, "el fallo no quedó guardado");
});

test("miles de visitantes con la misma consulta usan la base y la firma una sola vez", async () => {
  const { app, calls, get } = await buildApp({ searchGlobalCeiling: 1, detailGlobalCeiling: 1 });

  try {
    for (let i = 0; i < 2_000; i += 1) {
      assert.equal((await get(i % 2 ? "/search?q=Rosario" : "/search?q=ROSARIO")).statusCode, 200);
      assert.equal((await get("/1")).statusCode, 200);
    }
    assert.deepEqual(calls, { search: 1, detail: 1, sign: 1 });
  } finally {
    await app.close();
  }
});

test("páginas, límites y filtros distintos no se mezclan, y los filtros devueltos son los pedidos", async () => {
  const { app, calls, get } = await buildApp();

  try {
    const paths = [
      "/search",
      "/search?offset=20",
      "/search?limit=5",
      "/search?q=rosario",
      "/search?locality=rosario",
      "/search?country=rosario",
    ];
    for (const path of paths) await get(path);
    assert.equal(calls.search, paths.length);

    const body = (await get("/search?q=ROSARIO")).json();
    assert.equal(calls.search, paths.length);
    assert.equal(body.filters.query, "ROSARIO");
  } finally {
    await app.close();
  }
});

test("un cambio de datos se ve al vencer la caché, en 60 segundos como máximo", async () => {
  let visible = true;
  const { app, clock, get } = await buildApp({
    getPublicProfessionalByClinicId: async (id) => (visible ? row(id) : null),
  });

  try {
    assert.equal(PUBLIC_PROFESSIONALS_CACHE_TTL_MS, 60_000);
    assert.equal((await get("/7")).statusCode, 200);
    visible = false;
    clock.now += PUBLIC_PROFESSIONALS_CACHE_TTL_MS;
    assert.equal((await get("/7")).statusCode, 404);
  } finally {
    await app.close();
  }
});

test("el límite por visitante sigue contando las respuestas servidas desde caché", async () => {
  const { app, get } = await buildApp({ searchRateLimitMaxAttempts: 2 });

  try {
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await get("/search", "192.0.2.9")).statusCode);
    assert.deepEqual(statuses, [200, 200, 429]);
  } finally {
    await app.close();
  }
});

test("sobre el techo se rechazan consultas nuevas con 429 y se sigue sirviendo la caché", async () => {
  const { app, calls, get } = await buildApp({ searchGlobalCeiling: 1 });

  try {
    assert.equal((await get("/search?q=a")).statusCode, 200);
    const limited = await get("/search?q=b");
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.headers["ratelimit-remaining"], "0");
    assert.equal(limited.json().success, false);
    assert.equal((await get("/search?q=a")).statusCode, 200);
    assert.equal(calls.search, 1);
  } finally {
    await app.close();
  }
});

test("si sólo falla el almacén del techo responde 503 sin consultar la base", async () => {
  const memory = createMemoryRateLimitStore();
  const { app, calls, get } = await buildApp({
    searchRateLimitStore: {
      ...memory,
      consume: (key, input) => {
        if (key.startsWith("ceiling:")) throw new Error("store down");
        return memory.consume!(key, input);
      },
    },
  });

  try {
    assert.equal((await get("/search")).statusCode, 503);
    assert.equal(calls.search, 0);
  } finally {
    await app.close();
  }
});

test("un error de la base llega al manejador de errores de la aplicación", async () => {
  const app = Fastify();
  app.setErrorHandler((_error, _request, reply) =>
    reply.code(500).send({ success: false, error: "Error interno" }),
  );
  await app.register(publicProfessionalsNativeRoutes, {
    prefix: PREFIX,
    searchPublicProfessionals: async () => {
      throw new Error("detalle privado");
    },
    getPublicProfessionalByClinicId: async () => null,
    createSignedStorageUrl: async (path) => path,
    searchRateLimitStore: createMemoryRateLimitStore(),
    detailRateLimitStore: createMemoryRateLimitStore(),
  });

  try {
    const response = await app.inject({ method: "GET", url: `${PREFIX}/search` });
    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.json(), { success: false, error: "Error interno" });
  } finally {
    await app.close();
  }
});

test("la búsqueda cercana redondea la ubicación, la separa en caché y rechaza valores inválidos", async () => {
  const points: unknown[] = [];
  const { app, get } = await buildApp({
    searchPublicProfessionals: async (input) => {
      points.push(input.near);
      return { rows: [row(1)], total: 1, limit: input.limit, offset: input.offset };
    },
  });

  try {
    await get("/search?lat=-34.60372&lng=-58.38159");
    await get("/search?lat=-34.6&lng=-58.38");
    await get("/search?lat=-31.42&lng=-64.18");
    await get("/search");
    assert.deepEqual(points, [
      { lat: -34.6, lng: -58.38 },
      { lat: -31.42, lng: -64.18 },
      undefined,
    ]);

    for (const query of ["lat=-34.6", "lat=x&lng=1", "lat=91&lng=0", "lat=0&lng=181", "lat=&lng="]) {
      const response = await get(`/search?${query}`);
      assert.equal(response.statusCode, 400, query);
    }
    assert.equal(points.length, 3);
  } finally {
    await app.close();
  }
});
