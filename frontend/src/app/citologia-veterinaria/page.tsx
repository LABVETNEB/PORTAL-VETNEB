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
  "Citología Veterinaria | Servicio Citológico y Citopatológico Veterinario",
  "Servicio de citología veterinaria y citopatología veterinaria para estudio citológico de muestras, líquidos y punciones con criterio clínico-patológico.",
  "/citologia-veterinaria",
);

const sampleTypes = [
  "Punciones con aguja fina",
  "Líquidos y muestras citológicas",
  "Lesiones cutáneas o subcutáneas",
  "Material de aspiración o impronta",
  "Evaluación celular orientada a diagnóstico",
  "Correlación con antecedentes clínicos",
];

const processSteps = [
  {
    title: "Recepción de la muestra",
    description:
      "El material se interpreta junto con datos clínicos, localización, evolución y motivo de consulta para orientar la lectura citológica.",
  },
  {
    title: "Evaluación celular",
    description:
      "Se valoran poblaciones celulares, patrones inflamatorios, criterios de atipia y hallazgos compatibles con diagnósticos diferenciales.",
  },
  {
    title: "Integración clínico-patológica",
    description:
      "El informe relaciona los hallazgos citológicos con el contexto del paciente y la sospecha clínica indicada por el profesional.",
  },
  {
    title: "Conclusión profesional",
    description:
      "La interpretación citológica aporta orientación diagnóstica, recomendaciones de seguimiento o necesidad de estudios complementarios.",
  },
];

export default function CitologiaVeterinariaPage() {
  const jsonLd = getDiagnosticServiceJsonLd({
    path: "/citologia-veterinaria",
    name: "Citología veterinaria",
    serviceType: "Servicio citológico veterinario",
    description:
      "Servicio de citología veterinaria y citopatología veterinaria para estudio citológico de muestras, líquidos y punciones con criterio clínico-patológico.",
    knowsAbout: [
      "citología veterinaria",
      "servicio citológico veterinario",
      "citopatología veterinaria",
      "servicio citopatológico veterinario",
      "diagnóstico citológico veterinario",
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
        aria-labelledby="cytology-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.citologia} />
        <div className="public-ink-hero-text">
          <h1 id="cytology-page-title">
            Citología veterinaria
          </h1>
          <p className="public-ink-hero-lead">
            Estudio citológico y citopatológico de muestras, líquidos y
            punciones para evaluar alteraciones celulares, orientar diagnósticos
            diferenciales y acompañar decisiones clínicas veterinarias.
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
        <section className="public-section" aria-labelledby="cytology-samples-heading">
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="cytology-samples-heading" className="public-title">
                Qué permite evaluar la citología veterinaria
              </h2>
              <p className="public-lead">
                La citología veterinaria permite valorar muestras celulares de
                forma orientativa y rápida, integrando hallazgos microscópicos
                con antecedentes clínicos y evolución del caso.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal variant="cards" staggerChildren>
            <ul className="public-uses">
              {sampleTypes.map((sampleType) => (
                <li key={sampleType} data-scroll-reveal-item>
                  {sampleType}
                </li>
              ))}
            </ul>
          </PublicScrollReveal>
        </section>

        <section className="public-section public-section-dark" aria-labelledby="cytology-process-heading">
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="cytology-process-heading" className="public-title">
                Proceso del servicio citológico veterinario
              </h2>
              <p className="public-lead">
                La lectura citológica se orienta a interpretar alteraciones
                celulares dentro del contexto clínico del paciente.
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

        <section className="public-section public-section-mint" aria-labelledby="cytology-value-heading">
          <PublicScrollReveal variant="minimal">
            <div className="public-solo">
              <h2 id="cytology-value-heading" className="public-title">
                Citopatología veterinaria con orientación clínica
              </h2>
              <p className="public-lead">
                El servicio citopatológico veterinario aporta información
                celular relevante para orientar diagnósticos diferenciales,
                definir seguimiento y decidir si corresponde complementar con
                histopatología u otras técnicas diagnósticas.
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

        <section className="public-section public-section-white" aria-labelledby="cytology-related-heading">
          <PublicScrollReveal variant="minimal">
            <div className="public-duo">
              <h2 id="cytology-related-heading" className="public-subtitle">
                Complemento diagnóstico interdisciplinario
              </h2>
              <p className="public-lead">
                La citología puede orientar decisiones iniciales y, según la
                complejidad del caso, complementarse con histopatología,
                tinciones especiales o interconsulta profesional.
              </p>
            </div>
          </PublicScrollReveal>
        </section>
      </div>
    </PublicLayout>
  );
}
