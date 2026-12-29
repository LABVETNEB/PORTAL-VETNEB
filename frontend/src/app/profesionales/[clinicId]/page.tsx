import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProfesionalDetailContent } from "@/components/public/ProfesionalDetailContent";
import { getPublicProfessional } from "@/lib/api";
import { ApiResponseError } from "@/lib/api-error";
import { parsePublicProfessionalClinicId } from "@/lib/public-professionals";
import { createPageMetadata } from "@/lib/seo";

type ProfesionalesDetailPageProps = {
  params: Promise<{
    clinicId: string;
  }>;
};

/**
 * A profile that does not exist answers 404. Any other failure (API down, rate
 * limit, timeout) still renders the page, and the client reports it.
 */
async function assertProfessionalExists(value: string) {
  const clinicId = parsePublicProfessionalClinicId(value);

  if (clinicId === null) notFound();

  try {
    await getPublicProfessional(clinicId, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
  } catch (error) {
    if (error instanceof ApiResponseError && error.status === 404) notFound();
  }
}

export async function generateMetadata({
  params,
}: ProfesionalesDetailPageProps): Promise<Metadata> {
  const { clinicId } = await params;

  return createPageMetadata(
    "Perfil profesional veterinario",
    "Detalle público de profesional o clínica veterinaria vinculada a VETNEB.",
    `/profesionales/${encodeURIComponent(clinicId)}`,
  );
}

export default async function ProfesionalesDetailPage({
  params,
}: ProfesionalesDetailPageProps) {
  const { clinicId } = await params;
  await assertProfessionalExists(clinicId);

  return (
    <Suspense fallback={null}>
      <ProfesionalDetailContent clinicId={clinicId} />
    </Suspense>
  );
}
