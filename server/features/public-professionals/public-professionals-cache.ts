import type { PublicProfessionalsQueryDeps } from "./public-professionals-query-service.ts";

// Caché por proceso del directorio público. También es la cota de demora con la
// que una clínica deshabilitada deja de verse (D8), por eso es corta.
export const PUBLIC_PROFESSIONALS_CACHE_TTL_MS = 60 * 1000;

const SEARCH_CACHE_MAX_ENTRIES = 500;
const DETAIL_CACHE_MAX_ENTRIES = 2_000;
const AVATAR_CACHE_MAX_ENTRIES = 5_000;

type CacheOptions = { ttlMs: number; maxEntries: number; now: () => number };

/** Los pedidos simultáneos de una clave comparten una carga; un fallo no se guarda. */
export function createReadThroughCache<T>(options: CacheOptions) {
  const entries = new Map<string, { value: Promise<T>; expiresAt: number }>();

  return function read(key: string, load: () => Promise<T>): Promise<T> {
    const now = options.now();
    const current = entries.get(key);

    if (current && current.expiresAt > now) {
      return current.value;
    }

    entries.delete(key);

    if (entries.size >= options.maxEntries) {
      const oldest = entries.keys().next().value;

      if (oldest !== undefined) {
        entries.delete(oldest);
      }
    }

    const entry = { value: load(), expiresAt: now + options.ttlMs };
    entries.set(key, entry);
    entry.value.catch(() => {
      if (entries.get(key) === entry) {
        entries.delete(key);
      }
    });

    return entry.value;
  };
}

/** `beforeSearch` y `beforeDetail` corren sólo cuando hay que consultar la base. */
export function withPublicProfessionalsCache(
  deps: PublicProfessionalsQueryDeps,
  options: {
    now?: () => number;
    beforeSearch: () => Promise<void>;
    beforeDetail: () => Promise<void>;
  },
): PublicProfessionalsQueryDeps {
  const shared = {
    ttlMs: PUBLIC_PROFESSIONALS_CACHE_TTL_MS,
    now: options.now ?? (() => Date.now()),
  };
  const readSearch = createReadThroughCache<
    Awaited<ReturnType<PublicProfessionalsQueryDeps["searchPublicProfessionals"]>>
  >({ ...shared, maxEntries: SEARCH_CACHE_MAX_ENTRIES });
  const readDetail = createReadThroughCache<
    Awaited<ReturnType<PublicProfessionalsQueryDeps["getPublicProfessionalByClinicId"]>>
  >({ ...shared, maxEntries: DETAIL_CACHE_MAX_ENTRIES });
  const readAvatarUrl = createReadThroughCache<string | null>({
    ...shared,
    maxEntries: AVATAR_CACHE_MAX_ENTRIES,
  });

  return {
    searchPublicProfessionals: (input) =>
      readSearch(
        JSON.stringify([
          input.query?.toLowerCase(),
          input.locality?.toLowerCase(),
          input.country?.toLowerCase(),
          input.city,
          input.openNow,
          input.emergencies,
          input.near?.lat,
          input.near?.lng,
          input.limit,
          input.offset,
        ]),
        async () => {
          await options.beforeSearch();
          return deps.searchPublicProfessionals(input);
        },
      ),
    getPublicProfessionalByClinicId: (clinicId) =>
      readDetail(String(clinicId), async () => {
        await options.beforeDetail();
        return deps.getPublicProfessionalByClinicId(clinicId);
      }),
    createSignedStorageUrl: (path) =>
      readAvatarUrl(path, async () => deps.createSignedStorageUrl(path)),
  };
}
