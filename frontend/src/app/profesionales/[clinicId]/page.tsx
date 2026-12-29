import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { ProfesionalDetailContent } from "@/components/public/ProfesionalDetailContent";
import { getPublicProfessional, type PublicProfessional } from "@/lib/api";
import { ApiResponseError } from "@/lib/api-error";
import { parsePublicProfessionalClinicId } from "@/lib/public-professionals";
import { pickClientIpHeaders } from "@/lib/security/client-ip-signing";
import { createPageMetadata } from "@/lib/seo";

type ProfesionalesDetailPageProps = {
  params: Promise<{
    clinicId: string;
  }>;
};

/**
 * Reads the profile once, on the server: one that does not exist answers 404 and
 * any other goes to the page, so the browser does not ask again. The visitor's IP
 * travels as the proxy signed it, so the read counts against their own
 * quota. Any other failure returns null and the client retries.
 */
async function loadProfessional(value: string): Promise<PublicProfessional | null> {
  const clinicId = parsePublicProfessionalClinicId(value);

  if (clinicId === null) notFound();

  try {
    const { professional } = await getPublicProfessional(clinicId, {
      cache: "no-store",
      headers: pickClientIpHeaders(await headers()),
      signal: AbortSignal.timeout(3000),
    });

    return professional;
  } catch (error) {
    if (error instanceof ApiResponseError && error.status === 404) notFound();

    return null;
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
  const professional = await loadProfessional(clinicId);

  return (
    <Suspense fallback={null}>
      <ProfesionalDetailContent
        key={clinicId}
        clinicId={clinicId}
        initialProfessional={professional}
      />
    </Suspense>
  );
}
