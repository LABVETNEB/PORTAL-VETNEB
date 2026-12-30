import type { GuideEvent } from "./domain/index.ts";
import { createReadThroughCache } from "./public-professionals-cache.ts";

export const PUBLIC_DIRECTORY_CACHE_TTL_MS = 5 * 60 * 1000;

export type PublicDirectoryRow = {
  clinicId: number;
  updatedAt: Date;
  slug: string;
  city: string;
  province: string | null;
};

export type PublicDirectory = {
  cities: Array<{ slug: string; name: string; province: string | null; count: number }>;
  clinics: Array<{ clinicId: number; citySlug: string; updatedAt: Date }>;
};

export type PublicGuideServiceOverrides = {
  listPublicDirectory?: () => Promise<PublicDirectoryRow[]>;
  recordGuideEvent?: (event: GuideEvent) => Promise<void>;
  now?: () => number;
};

const loadRepository = () => import("./infrastructure/index.ts");

function buildDirectory(rows: PublicDirectoryRow[]): PublicDirectory {
  const cities = new Map<string, PublicDirectory["cities"][number]>();

  for (const { slug, city, province } of rows) {
    if (!slug) continue;
    const entry = cities.get(slug) ?? { slug, name: city, province, count: 0 };
    entry.count += 1;
    cities.set(slug, entry);
  }

  return {
    cities: [...cities.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name, "es"),
    ),
    clinics: rows.map(({ clinicId, slug, updatedAt }) => ({ clinicId, citySlug: slug, updatedAt })),
  };
}

export function createPublicGuideService(overrides: PublicGuideServiceOverrides) {
  const readDirectory = createReadThroughCache<PublicDirectory>({
    ttlMs: PUBLIC_DIRECTORY_CACHE_TTL_MS,
    maxEntries: 1,
    now: overrides.now ?? (() => Date.now()),
  });

  return {
    getDirectory: () =>
      readDirectory("directory", async () =>
        buildDirectory(
          await (overrides.listPublicDirectory ?? (await loadRepository()).listPublicDirectory)(),
        ),
      ),
    recordEvent: async (event: GuideEvent) =>
      (overrides.recordGuideEvent ?? (await loadRepository()).recordGuideEvent)(event),
  };
}
