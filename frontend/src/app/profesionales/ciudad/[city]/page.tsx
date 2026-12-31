import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { ProfesionalesSearchContent } from "@/components/public/ProfesionalesSearchContent";
import { getCityJsonLd, getCityLabel } from "@/lib/clinic-seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { readPublicDirectory, readPublicListing } from "@/lib/public-guide-server";
import { buildCityHref } from "@/lib/public-professionals";
import { createPageMetadata } from "@/lib/seo";

type CityPageProps = {
  params: Promise<{ city: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Only cities with clinics have a page: any other address answers 404. */
async function loadCity(slug: string) {
  const { cities } = await readPublicDirectory();
  const city = cities.find((entry) => entry.slug === slug);

  if (city) return city;

  // "villa-maria" becomes "villa-maria-cordoba" once its clinics load the province.
  const renamed = cities.filter((entry) => entry.slug.startsWith(`${slug}-`));

  if (renamed.length === 1) permanentRedirect(buildCityHref(renamed[0].slug));

  notFound();
}

export async function generateMetadata({ params }: CityPageProps): Promise<Metadata> {
  const city = await loadCity((await params).city);
  const label = getCityLabel(city);
  const count = city.count === 1 ? "Una clínica veterinaria verificada" : `${city.count} clínicas veterinarias verificadas`;

  return createPageMetadata(
    `Veterinarias en ${label}`,
    `${count} en ${label}: horarios, guardia, urgencias, especialidades y contacto directo.`,
    buildCityHref(city.slug),
  );
}

export default async function CityPage({ params, searchParams }: CityPageProps) {
  const city = await loadCity((await params).city);
  const { abierto, urgencias } = await searchParams;
  const [initialListing, { cities }] = await Promise.all([
    abierto || urgencias ? null : readPublicListing(city.slug),
    readPublicDirectory(),
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(getCityJsonLd(city, initialListing?.professionals ?? [])),
        }}
      />
      <ProfesionalesSearchContent
        key={city.slug}
        city={city}
        initialListing={initialListing}
        cities={cities.filter(({ slug }) => slug !== city.slug)}
      />
    </>
  );
}
