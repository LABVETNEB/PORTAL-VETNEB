import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProfesionalDetailContent } from "@/components/public/ProfesionalDetailContent";
import { getClinicDescription, getClinicJsonLd, getClinicTitle } from "@/lib/clinic-seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { readPublicDirectory, readPublicProfile } from "@/lib/public-guide-server";
import { createPageMetadata } from "@/lib/seo";

type ProfesionalesDetailPageProps = {
  params: Promise<{
    clinicId: string;
  }>;
};

export async function generateMetadata({
  params,
}: ProfesionalesDetailPageProps): Promise<Metadata> {
  const { clinicId } = await params;
  const professional = await readPublicProfile(clinicId);

  if (professional === "missing") notFound();

  return createPageMetadata(
    professional ? getClinicTitle(professional) : "Clínica veterinaria",
    professional
      ? getClinicDescription(professional)
      : "Horarios, contacto y ubicación de una clínica veterinaria verificada.",
    `/profesionales/${encodeURIComponent(clinicId)}`,
  );
}

/** The city page this clinic belongs to; without it the profile only loses that link. */
async function loadCity(clinicId: number) {
  try {
    const { cities, clinics } = await readPublicDirectory();
    const slug = clinics.find((clinic) => clinic.clinicId === clinicId)?.citySlug;

    return cities.find((city) => city.slug === slug) ?? null;
  } catch {
    return null;
  }
}

export default async function ProfesionalesDetailPage({
  params,
}: ProfesionalesDetailPageProps) {
  const { clinicId } = await params;
  const professional = await readPublicProfile(clinicId);

  if (professional === "missing") notFound();

  const city = professional ? await loadCity(professional.clinicId) : null;

  return (
    <>
      {professional ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(getClinicJsonLd(professional, city)),
          }}
        />
      ) : null}
      <ProfesionalDetailContent
        key={clinicId}
        clinicId={clinicId}
        initialProfessional={professional}
        city={city}
      />
    </>
  );
}
