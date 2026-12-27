import type { Metadata } from "next";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";
import { PublicScrollReveal } from "@/components/public/PublicScrollReveal";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { SpecimenLens } from "@/components/public/SpecimenLens";
import { HERO_INK } from "@/lib/public-ink-palettes";
import {
  createPageMetadata,
  getDiagnosticServiceJsonLd,
} from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";

export const metadata: Metadata = createPageMetadata(
  "Informes Veterinarios | Resultados Veterinarios Online",
  "Consulta de informes veterinarios, resultados veterinarios online y trazabilidad de estudios veterinarios para seguimiento diagnóstico de casos patológicos veterinarios.",
  "/informes-veterinarios",
);

const consultationCards = [
  {
    title: "Consulta orientada al caso",
    image: "informes-consulta" as const,
    description:
      "Los informes veterinarios reúnen hallazgos, interpretación diagnóstica y contexto clínico para acompañar decisiones del equipo tratante.",
  },
  {
    title: "Seguimiento del estudio",
    image: "informes-seguimiento" as const,
    description:
      "El seguimiento de informes veterinarios permite reconocer el estado del proceso diagnóstico y no se presenta como consulta pública abierta de resultados privados.",
  },
  {
    title: "Comunicación responsable",
    image: "informes-comunicacion" as const,
    description:
      "La consulta de resultados veterinarios online debe sostener canales habilitados para cada clínica o profesional, con resguardo de la información del caso.",
  },
];

const traceabilitySteps = [
  {
    title: "Identificación del estudio",
    description:
      "Cada caso necesita vincular muestra, antecedentes y solicitud diagnóstica para sostener trazabilidad de estudios veterinarios desde el ingreso.",
  },
  {
    title: "Evaluación diagnóstica",
    description:
      "La lectura patológica integra hallazgos microscópicos, datos clínicos y técnicas complementarias cuando la complejidad del caso lo requiere.",
  },
  {
    title: "Informe trazable",
    description:
      "Los informes patológicos veterinarios comunican observaciones, interpretación y consideraciones de seguimiento con criterio profesional.",
  },
  {
    title: "Acompañamiento posterior",
    description:
      "El resultado puede orientar interconsultas, estudios complementarios o coordinación con el equipo veterinario responsable del paciente.",
  },
];

export default function InformesVeterinariosPage() {
  const jsonLd = getDiagnosticServiceJsonLd({
    path: "/informes-veterinarios",
    name: "Informes veterinarios",
    serviceType: "Consulta y seguimiento de informes veterinarios",
    description:
      "Consulta de informes veterinarios, resultados veterinarios online y trazabilidad de estudios veterinarios para acompañar el seguimiento diagnóstico de casos patológicos veterinarios.",
    knowsAbout: [
      "informes veterinarios",
      "resultados veterinarios online",
      "informes patológicos veterinarios",
      "consulta de informes veterinarios",
      "trazabilidad de estudios veterinarios",
      "seguimiento diagnóstico veterinario",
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
        aria-labelledby="diagnostic-reports-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.informes} />
        <div className="public-ink-hero-text">
          <h1 id="diagnostic-reports-page-title">
            Informes veterinarios
          </h1>
          <p className="public-ink-hero-lead">
            Resultados veterinarios online y seguimiento de informes patológicos
            veterinarios con trazabilidad diagnóstica, comunicación responsable y
            resguardo de la información clínica de cada caso.
          </p>
          <div className="public-actions">
            <PublicRouteControl
              href="/contacto"
              variant="bare"
              className="public-pill public-pill-light"
            >
              Consultar por informes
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
        <section className="public-section" aria-labelledby="reports-consultation-heading">
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="reports-consultation-heading" className="public-title">
                Consulta y seguimiento de informes veterinarios
              </h2>
              <p className="public-lead">
                La consulta de informes veterinarios permite acompañar el
                recorrido diagnóstico desde el estudio solicitado hasta la
                comunicación del resultado, sin convertir la información privada
                del paciente en contenido público.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal variant="cards" staggerChildren>
            <div className="public-cols">
              {consultationCards.map((card) => (
                <article key={card.title} data-scroll-reveal-item>
                  <SpecimenLens name={card.image} />
                  <h3>{card.title}</h3>
                  <p>{card.description}</p>
                </article>
              ))}
            </div>
          </PublicScrollReveal>
        </section>

        <section className="public-section public-section-dark" aria-labelledby="reports-traceability-heading">
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="reports-traceability-heading" className="public-title">
                Trazabilidad de estudios veterinarios
              </h2>
              <p className="public-lead">
                La trazabilidad de estudios veterinarios ordena el circuito del
                caso, conserva la relación entre muestra, antecedentes y lectura
                diagnóstica, y facilita consultas posteriores del equipo
                profesional.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal variant="cards" staggerChildren>
            <ol className="public-steps public-steps-row">
              {traceabilitySteps.map((step, index) => (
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

        <section className="public-section public-section-mint" aria-labelledby="reports-timing-heading">
          <PublicScrollReveal variant="minimal">
            <div className="public-solo">
              <h2 id="reports-timing-heading" className="public-title">
                Tiempos definidos por el caso y la complejidad diagnóstica
              </h2>
              <p className="public-lead">
                Los tiempos de elaboración y comunicación de resultados
                veterinarios online dependen del tipo de muestra, los
                antecedentes disponibles, la complejidad diagnóstica y la
                necesidad de técnicas complementarias o interconsulta
                profesional. Por eso no se presentan plazos exactos garantizados
                para todos los casos.
              </p>
              <div className="public-actions">
                <PublicRouteControl
                  href="/contacto"
                  variant="bare"
                  className="public-pill"
                >
                  Consultar por un caso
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

        <section className="public-section public-section-white" aria-labelledby="reports-related-heading">
          <PublicScrollReveal variant="minimal">
            <div className="public-duo">
              <h2 id="reports-related-heading" className="public-subtitle">
                Informes dentro del servicio diagnóstico
              </h2>
              <p className="public-lead">
                La consulta de informes veterinarios se integra con el
                servicio patológico veterinario, la histopatología,
                citología y técnicas complementarias según la pregunta
                diagnóstica del caso.
              </p>
            </div>
          </PublicScrollReveal>
        </section>
      </div>
    </PublicLayout>
  );
}
