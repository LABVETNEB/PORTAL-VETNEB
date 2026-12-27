import type { Metadata } from "next";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";
import { PublicScrollReveal } from "@/components/public/PublicScrollReveal";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { HERO_INK } from "@/lib/public-ink-palettes";
import {
  createPageMetadata,
  getDiagnosticServiceJsonLd,
} from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";

export const metadata: Metadata = createPageMetadata(
  "Histopatología Veterinaria | Servicio Histopatológico Veterinario",
  "Servicio de histopatología veterinaria para estudio anatomopatológico de tejidos, biopsias y órganos con interpretación microscópica y criterio clínico-patológico.",
  "/histopatologia-veterinaria",
);

const processSteps = [
  {
    title: "Recepción de tejidos y antecedentes",
    description:
      "La muestra se interpreta junto con la información clínica, localización anatómica, evolución y sospecha diagnóstica informada por el profesional.",
  },
  {
    title: "Procesamiento histológico",
    description:
      "El tejido se procesa para evaluación microscópica, preservando trazabilidad de la muestra y consistencia diagnóstica durante el circuito.",
  },
  {
    title: "Lectura anatomopatológica",
    description:
      "El análisis permite caracterizar lesiones, patrones inflamatorios, proliferativos o degenerativos y aportar hallazgos relevantes para el caso.",
  },
  {
    title: "Informe diagnóstico",
    description:
      "El resultado integra observaciones microscópicas con criterio clínico-patológico para orientar decisiones terapéuticas o interconsultas.",
  },
];

const useCases = [
  "Biopsias de piel y tejidos blandos",
  "Evaluación de órganos y lesiones quirúrgicas",
  "Caracterización microscópica de procesos inflamatorios",
  "Apoyo diagnóstico en lesiones proliferativas",
  "Correlación con antecedentes clínicos e imagenológicos",
  "Definición de diagnósticos diferenciales",
];

export default function HistopatologiaVeterinariaPage() {
  const jsonLd = getDiagnosticServiceJsonLd({
    path: "/histopatologia-veterinaria",
    name: "Histopatología veterinaria",
    serviceType: "Servicio histopatológico veterinario",
    description:
      "Servicio de histopatología veterinaria para estudio anatomopatológico de tejidos, biopsias y órganos con interpretación microscópica y criterio clínico-patológico.",
    knowsAbout: [
      "histopatología veterinaria",
      "servicio histopatológico veterinario",
      "estudio anatomopatológico veterinario",
      "biopsias veterinarias",
      "patología veterinaria",
    ],
  });

  return (
    <PublicLayout>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <section
        className="public-secondary-hero-surface public-ink-hero"
        aria-labelledby="histopathology-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.histopatologia} />
        <div className="public-ink-hero-text">
          <h1 id="histopathology-page-title">
            Histopatología veterinaria
          </h1>
          <p className="public-ink-hero-lead">
            Estudio anatomopatológico de tejidos, biopsias y órganos para
            caracterizar lesiones, integrar antecedentes clínicos y aportar
            precisión diagnóstica en medicina veterinaria.
          </p>
          <div className="public-actions">
            <PublicRouteControl
              href="/contacto"
              variant="bare"
              className="public-pill public-pill-light"
            >
              Solicitar coordinación diagnóstica
              <PublicPillArrow />
            </PublicRouteControl>
            <PublicRouteControl
              href="/servicios"
              variant="bare"
              className="public-pill public-pill-line"
            >
              Ver más servicios
              <PublicPillArrow />
            </PublicRouteControl>
          </div>
        </div>
      </section>

      <div className="public-soft-canvas">
        <section className="public-section" aria-labelledby="histopathology-when-heading">
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="histopathology-when-heading" className="public-title">
                Cuándo solicitar histopatología veterinaria
              </h2>
              <p className="public-lead">
                La histopatología veterinaria es indicada cuando se requiere
                estudiar tejidos u órganos para comprender la naturaleza de una
                lesión, confirmar diagnósticos diferenciales o acompañar una
                decisión clínica con evidencia microscópica.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal variant="cards" staggerChildren>
            <ul className="public-uses">
              {useCases.map((useCase) => (
                <li key={useCase} data-scroll-reveal-item>
                  {useCase}
                </li>
              ))}
            </ul>
          </PublicScrollReveal>
        </section>

        <section className="public-section public-section-dark" aria-labelledby="histopathology-process-heading">
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="histopathology-process-heading" className="public-title">
                Proceso del servicio histopatológico veterinario
              </h2>
              <p className="public-lead">
                El circuito prioriza trazabilidad, interpretación profesional e
                integración con el contexto clínico de cada paciente.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal variant="cards" staggerChildren>
            <ol className="public-steps public-steps-row">
              {processSteps.map((step, index) => (
                <li key={step.title} data-scroll-reveal-item>
                  <span className="public-steps-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </PublicScrollReveal>
        </section>

        <section className="public-section public-section-mint" aria-labelledby="histopathology-value-heading">
          <PublicScrollReveal variant="minimal">
            <div className="public-solo">
              <h2 id="histopathology-value-heading" className="public-title">
                Diagnóstico anatomopatológico con criterio clínico
              </h2>
              <p className="public-lead">
                El estudio histopatológico veterinario no es un proceso
                automatizado. Requiere lectura microscópica, correlación con los
                antecedentes y comunicación profesional para construir una
                conclusión diagnóstica útil para el equipo tratante.
              </p>
              <div className="public-actions">
                <PublicRouteControl
                  href="/contacto"
                  variant="bare"
                  className="public-pill"
                >
                  Coordinar envío de muestras
                  <PublicPillArrow />
                </PublicRouteControl>
                <PublicRouteControl
                  href="/servicios"
                  variant="bare"
                  className="public-pill public-pill-line"
                >
                  Ver más servicios
                  <PublicPillArrow />
                </PublicRouteControl>
              </div>
            </div>
          </PublicScrollReveal>
        </section>

        <section className="public-section public-section-white" aria-labelledby="histopathology-related-heading">
          <PublicScrollReveal variant="minimal">
            <div className="public-duo">
              <h2 id="histopathology-related-heading" className="public-subtitle">
                Integración con otros estudios diagnósticos
              </h2>
              <p className="public-lead">
                La histopatología puede complementarse con citología,
                tinciones especiales, antecedentes clínicos e interconsulta
                profesional cuando la complejidad del caso lo requiere.
              </p>
            </div>
          </PublicScrollReveal>
        </section>
      </div>
    </PublicLayout>
  );
}
