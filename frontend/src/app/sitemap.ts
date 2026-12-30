import type { MetadataRoute } from "next";
import { buildCityHref, buildProfessionalDetailHref } from "@/lib/public-professionals";
import { readPublicDirectory } from "@/lib/public-guide-server";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

/**
 * Without the directory it fails on purpose: search engines keep the previous
 * sitemap, while one without clinics would tell them the profiles are gone.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { cities, clinics } = await readPublicDirectory();
  const now = new Date();

  return [
    {
      url: SITE_URL,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${SITE_URL}/servicios`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/laboratorio-patologico-veterinario`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.89,
    },
    {
      url: `${SITE_URL}/histopatologia-veterinaria`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.88,
    },
    {
      url: `${SITE_URL}/citologia-veterinaria`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.88,
    },
    {
      url: `${SITE_URL}/informes-veterinarios`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.84,
    },
    {
      url: `${SITE_URL}/clinicas`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.85,
    },
    {
      url: `${SITE_URL}/profesionales`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/contacto`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${SITE_URL}/precios`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.65,
    },
    ...["/verificar", "/privacidad", "/terminos"].map((path) => ({
      url: `${SITE_URL}${path}`,
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
    ...cities.map(({ slug }) => ({
      url: `${SITE_URL}${buildCityHref(slug)}`,
      changeFrequency: "weekly" as const,
      priority: 0.75,
    })),
    ...clinics.map(({ clinicId, updatedAt }) => ({
      url: `${SITE_URL}${buildProfessionalDetailHref(clinicId)}`,
      lastModified: new Date(updatedAt),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
}
