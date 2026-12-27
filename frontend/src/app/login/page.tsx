import { Suspense } from "react";
import type { Metadata } from "next";

import { createPageMetadata } from "@/lib/seo";
import { LoginContent } from "@/components/public/LoginContent";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { HERO_INK } from "@/lib/public-ink-palettes";
import "@/styles/public/shell.css";
import "@/styles/public/pages.css";

export const metadata: Metadata = {
  ...createPageMetadata(
    "Iniciar sesión — Portal VETNEB",
    "Acceda al portal privado de Portal VETNEB para gestionar informes, estudios y logística veterinaria.",
    "/login",
  ),
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <div className="public-shell public-login">
      <SpecimenInkCanvas {...HERO_INK.login} />
      <Suspense fallback={null}>
        <LoginContent />
      </Suspense>
    </div>
  );
}
