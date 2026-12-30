import type { Metadata } from "next";

import { LegalDocument, type LegalSection } from "@/components/public/LegalDocument";
import { PublicExternalControl, PublicRouteControl } from "@/components/public/PublicRouteControl";
import { LAB } from "@/lib/lab-identity";
import { ROUTES } from "@/lib/routes";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata(
  "Términos y Condiciones de Uso",
  "Condiciones de uso de Portal VETNEB: cuentas, informes veterinarios, guía de clínicas, precios de referencia y marca registrada.",
  "/terminos",
);

const SECTIONS: readonly LegalSection[] = [
  {
    id: "servicio",
    title: "Qué es Portal VETNEB",
    body: (
      <p>
        Portal VETNEB es el sitio de {LAB.name}, laboratorio de patología veterinaria con domicilio en{" "}
        {LAB.streetAddress}, {LAB.city}, {LAB.province}. Permite a las clínicas y a los tutores seguir los estudios y
        ver los informes, y ofrece una guía pública de clínicas veterinarias. Al usarlo, acepta estas condiciones.
      </p>
    ),
  },
  {
    id: "cuentas",
    title: "Cuentas y códigos de acceso",
    body: (
      <ul>
        <li>Las cuentas de clínica las habilita el laboratorio después de verificar los datos.</li>
        <li>
          Su contraseña y su código de acceso son personales. Usted decide con quién los comparte y responde por lo que
          se haga con ellos. Si cree que otra persona los conoce, avísenos.
        </li>
        <li>
          Podemos suspender una cuenta si se usa para dañar el portal, para ver información ajena o con datos falsos.
        </li>
      </ul>
    ),
  },
  {
    id: "informes",
    title: "Informes de laboratorio",
    body: (
      <>
        <p>
          Cada informe describe lo observado en la muestra recibida. Es una ayuda para el diagnóstico: lo interpreta el
          profesional veterinario que atiende al animal, junto con su historia clínica y otros estudios. No reemplaza la
          consulta ni indica un tratamiento por sí mismo.
        </p>
        <p>
          Los informes con código QR pueden comprobarse en{" "}
          <PublicRouteControl href={ROUTES.verificar} variant="bare" className="public-text-link">
            Verificar un informe
          </PublicRouteControl>
          . El código confirma que el archivo fue emitido por el laboratorio y no fue modificado; no reemplaza la firma
          del profesional.
        </p>
      </>
    ),
  },
  {
    id: "guia",
    title: "Guía de clínicas veterinarias",
    body: (
      <>
        <p>
          Las clínicas de la guía trabajan con el laboratorio y cargan sus propios datos, horarios y equipo. Son
          independientes: el laboratorio no presta la atención, no la supervisa y no cobra por ella. Confirme los
          horarios antes de ir, sobre todo los feriados.
        </p>
        <p>Ante una urgencia, llame directamente a la clínica. El portal no recibe urgencias.</p>
      </>
    ),
  },
  {
    id: "precios",
    title: "Precios",
    body: (
      <p>
        Los precios publicados son de referencia y pueden cambiar. El valor final depende del estudio y de las técnicas
        que requiera la muestra, y lo confirma el laboratorio.
      </p>
    ),
  },
  {
    id: "marca",
    title: "Marca registrada y contenidos",
    body: (
      <p>
        {LAB.trademarkNotice} El nombre, el logo, los textos, las imágenes y el diseño del portal no pueden usarse sin
        autorización escrita. Las clínicas conservan los derechos sobre sus nombres, logos y fotos.
      </p>
    ),
  },
  {
    id: "uso",
    title: "Uso correcto del portal",
    body: (
      <p>
        No está permitido intentar entrar a cuentas ajenas, probar códigos al azar, copiar de forma masiva los datos de
        la guía, alterar informes ni interferir con el funcionamiento del sitio.
      </p>
    ),
  },
  {
    id: "disponibilidad",
    title: "Disponibilidad",
    body: (
      <p>
        Trabajamos para que el portal esté siempre disponible, pero puede haber interrupciones por mantenimiento o por
        fallas propias o de terceros. Si necesita un informe y el portal no responde, pídalo por{" "}
        <PublicExternalControl href={LAB.whatsAppHref} className="public-text-link">
          WhatsApp
        </PublicExternalControl>{" "}
        o email.
      </p>
    ),
  },
  {
    id: "datos-personales",
    title: "Datos personales",
    body: (
      <p>
        El uso de sus datos se explica en la{" "}
        <PublicRouteControl href={ROUTES.privacidad} variant="bare" className="public-text-link">
          Política de privacidad
        </PublicRouteControl>
        .
      </p>
    ),
  },
  {
    id: "ley",
    title: "Ley aplicable y cambios",
    body: (
      <p>
        Se aplican las leyes de la República Argentina. Nada de lo que dice esta página limita los derechos que la ley
        le reconoce como consumidor. Si modificamos estas condiciones, actualizaremos esta página y la fecha del
        comienzo.
      </p>
    ),
  },
];

export default function TerminosPage() {
  return (
    <LegalDocument
      title="Términos y condiciones"
      lead="Las reglas para usar el portal, en palabras simples."
      updatedAt="30 de diciembre de 2026"
      sections={SECTIONS}
    />
  );
}
