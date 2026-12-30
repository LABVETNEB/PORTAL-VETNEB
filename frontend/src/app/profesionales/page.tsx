import type { Metadata } from "next";

import { ProfesionalesSearchContent } from "@/components/public/ProfesionalesSearchContent";
import { readPublicDirectory, readPublicListing } from "@/lib/public-guide-server";
import { createPageMetadata, getProfessionalsPageJsonLd } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";

export const metadata: Metadata = createPageMetadata(
  "Veterinarias cerca de usted: horarios, guardia y especialistas",
  "Guía de clínicas veterinarias verificadas en Argentina. Busque por ciudad, cercanía o especialidad y vea horarios, guardia, urgencias y contacto directo.",
  "/profesionales",
);

type ProfesionalesPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ProfesionalesPage({ searchParams }: ProfesionalesPageProps) {
  const { q, abierto, urgencias } = await searchParams;
  const professionalsPageJsonLd = getProfessionalsPageJsonLd();
  // A search is made by the browser; the plain page arrives with its first clinics.
  const [initialListing, cities] = await Promise.all([
    q || abierto || urgencias ? null : readPublicListing(),
    readPublicDirectory().then(
      (directory) => directory.cities,
      () => [],
    ),
  ]);

  // No streaming boundary here: the clinics must travel in the page itself, not in a hidden
  // block that only a script puts in place.
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(professionalsPageJsonLd),
        }}
      />
      <ProfesionalesSearchContent initialListing={initialListing} cities={cities} />
    </>
  );
}
