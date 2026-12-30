import type { Metadata } from "next";

import { ReportVerifier } from "@/components/public/ReportVerifier";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata(
  "Verificar un informe",
  "Compruebe que un informe de patología veterinaria fue emitido por VETNEB con el código impreso junto al QR.",
  "/verificar",
);

export default function VerificarPage() {
  return <ReportVerifier />;
}
