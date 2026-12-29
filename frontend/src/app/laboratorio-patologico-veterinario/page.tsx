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
  "Laboratorio Patológico Veterinario | Anatomía Patológica Veterinaria",
  "Laboratorio patológico veterinario para diagnóstico integral con anatomía patológica veterinaria, histopatología, citología, tinciones especiales y criterio clínico-patológico.",
  "/laboratorio-patologico-veterinario",
);

const diagnosticAreas = [
  "Histopatología veterinaria para tejidos, órganos y biopsias",
  "Citología veterinaria y citopatología de muestras celulares",
  "Tinciones especiales para ampliar hallazgos microscópicos",
  "Hematología veterinaria y apoyo en diagnóstico hematológico",
  "Evaluación de hemoparásitos y procesos compatibles",
  "Integración de antecedentes clínicos con lectura microscópica",
];

/** Each study card on Inicio and Servicios lands on its own block. */
const labStudies = [
  {
    id: "tinciones-especiales",
    title: "Tinciones especiales",
    description:
      "Aplicación de tinciones especiales para ampliar hallazgos histológicos y reforzar diagnósticos diferenciales.",
  },
  {
    id: "diagnostico-integral",
    title: "Diagnóstico integral",
    description:
      "Integración de datos clínicos con evaluación histológica y citológica para orientar decisiones diagnósticas y terapéuticas.",
  },
];

const processSteps = [
  {
    title: "Recepción orientada al caso",
    description:
      "La muestra se interpreta junto con antecedentes, localización, evolución clínica y sospecha diagnóstica informada por el profesional.",
  },
  {
    title: "Evaluación patológica",
    description:
      "El laboratorio integra técnicas histológicas, citológicas o complementarias según el tipo de muestra y la complejidad diagnóstica.",
  },
  {
    title: "Correlación clínico-patológica",
    description:
      "Los hallazgos microscópicos se relacionan con el contexto del paciente para construir una conclusión útil para el equipo tratante.",
  },
  {
    title: "Informe trazable",
    description:
      "El resultado comunica observaciones, interpretación diagnóstica y consideraciones relevantes para seguimiento o estudios complementarios.",
  },
];

export default function LaboratorioPatologicoVeterinarioPage() {
  const jsonLd = getDiagnosticServiceJsonLd({
    path: "/laboratorio-patologico-veterinario",
    name: "Laboratorio patológico veterinario",
    serviceType: "Laboratorio de anatomía patológica veterinaria",
    description:
      "Laboratorio patológico veterinario para diagnóstico integral con anatomía patológica veterinaria, histopatología, citología, tinciones especiales y criterio clínico-patológico.",
    knowsAbout: [
      "laboratorio patológico veterinario",
      "anatomía patológica veterinaria",
      "histopatología veterinaria",
      "citología veterinaria",
      "citopatología veterinaria",
      "hematología veterinaria",
      "hemoparásitos veterinarios",
      "diagnóstico veterinario",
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
        aria-labelledby="pathology-lab-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.laboratorio} />
        <div className="public-ink-hero-text">
          <h1 id="pathology-lab-page-title">
            Laboratorio patológico veterinario
          </h1>
          <p className="public-ink-hero-lead">
            Diagnóstico integral para medicina veterinaria mediante evaluación
            histopatológica, citológica y técnicas complementarias con criterio
            clínico-patológico.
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
        <section className="public-section" aria-labelledby="pathology-lab-areas-heading">
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="pathology-lab-areas-heading" className="public-title">
                Áreas diagnósticas del laboratorio patológico veterinario
              </h2>
              <p className="public-lead">
                El laboratorio patológico veterinario reúne estudios de tejidos,
                muestras celulares y técnicas complementarias para aportar
                información diagnóstica específica en cada caso clínico.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal variant="cards" staggerChildren>
            <ul className="public-uses">
              {diagnosticAreas.map((area) => (
                <li key={area} data-scroll-reveal-item>
                  {area}
                </li>
              ))}
            </ul>
          </PublicScrollReveal>
        </section>

        <section className="public-section public-section-mint">
          <PublicScrollReveal variant="cards" staggerChildren>
            <div className="public-uses public-lab-studies">
              {labStudies.map((study) => (
                <article key={study.id} id={study.id} data-scroll-reveal-item>
                  <h2 className="public-subtitle">{study.title}</h2>
                  <p className="public-lead">{study.description}</p>
                </article>
              ))}
            </div>
          </PublicScrollReveal>
        </section>

        <section className="public-section public-section-dark" aria-labelledby="pathology-lab-process-heading">
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="pathology-lab-process-heading" className="public-title">
                Proceso diagnóstico con trazabilidad
              </h2>
              <p className="public-lead">
                El circuito prioriza muestras identificadas, interpretación
                profesional y comunicación clara para clínicas y profesionales.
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

        <section className="public-section public-section-mint" aria-labelledby="pathology-lab-value-heading">
          <PublicScrollReveal variant="minimal">
            <div className="public-solo">
              <h2 id="pathology-lab-value-heading" className="public-title">
                Diagnóstico integrado para equipos veterinarios
              </h2>
              <p className="public-lead">
                La anatomía patológica veterinaria aporta una mirada
                microscópica especializada que complementa la clínica, la
                cirugía, el diagnóstico por imágenes y el seguimiento del
                paciente. El objetivo es construir información diagnóstica útil
                para decisiones terapéuticas responsables.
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

        <section className="public-section public-section-white" aria-labelledby="pathology-lab-related-heading">
          <PublicScrollReveal variant="minimal">
            <div className="public-duo">
              <h2 id="pathology-lab-related-heading" className="public-subtitle">
                Servicios relacionados
              </h2>
              <div>
                <p className="public-lead">
                  El laboratorio articula histopatología, citología,
                  citopatología, hematología y evaluación de hemoparásitos
                  según la muestra recibida y la pregunta diagnóstica del
                  caso.
                </p>
                <div className="public-actions">
                  <PublicRouteControl
                    href="/servicios"
                    variant="bare"
                    className="public-pill public-pill-line"
                  >
                    Ver servicios relacionados
                    <PublicPillArrow />
                  </PublicRouteControl>
                </div>
              </div>
            </div>
          </PublicScrollReveal>
        </section>
      </div>
    </PublicLayout>
  );
}
