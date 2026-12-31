import type { Metadata } from "next";

import { ReportVerifier } from "@/components/public/ReportVerifier";

export const metadata: Metadata = {
  title: "Verificar un informe",
  robots: { index: false, follow: false },
};

export default async function VerificarCodigoPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  return <ReportVerifier key={code} code={code} />;
}
