import type { Metadata } from "next";

import { cn } from "@/lib/utils";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicScrollReveal } from "@/components/public/PublicScrollReveal";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { SpecimenJourneySection } from "@/components/public/SpecimenJourneySection";
import { SpecimenLens } from "@/components/public/SpecimenLens";
import { SpecimenReveal } from "@/components/public/SpecimenReveal";
import { HERO_INK } from "@/lib/public-ink-palettes";
import { createPageMetadata, getServicesJsonLd } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { ROUTES } from "@/lib/routes";

export const metadata: Metadata = createPageMetadata(
  "Servicio Patológico Veterinario: Histopatología, Citología y Hematología",
  "La anatomía patológica veterinaria integra estudio anatomopatológico, citológico y tinciones especiales para un diagnóstico integral con criterio clínico-patológico.",
  "/servicios",
);

const serviceCategories = [
  {
    id: "anatomopatologia",
    layout: "dominant" as const,
    title: "Estudio anatomopatológico de tejidos",
    image: "servicios-anatomopatologia" as const,
    href: "/histopatologia-veterinaria",
    linkLabel: "Ver histopatología veterinaria",
    description:
      "Evaluación de tejidos y órganos para estudiar motivos, desarrollo y consecuencias de enfermedades en pacientes veterinarios.",
    features: [
      "Recepción y procesamiento de muestras de tejidos",
      "Evaluación microscópica de lesiones histológicas",
      "Correlación anatomopatológica del caso clínico",
      "Informe diagnóstico con hallazgos relevantes",
      "Apoyo para decisiones terapéuticas",
      "Seguimiento del caso con el equipo tratante",
    ],
  },
  {
    id: "citologia",
    layout: "medium" as const,
    title: "Estudio citológico de muestras",
    image: "servicios-citologia" as const,
    href: "/citologia-veterinaria",
    linkLabel: "Ver citología veterinaria",
    description:
      "Análisis citológico de líquidos y punciones para valorar alteraciones celulares con un enfoque clínico-patológico.",
    features: [
      "Estudio citológico de líquidos y punciones",
      "Valoración celular orientada a diagnóstico",
      "Identificación de patrones inflamatorios y proliferativos",
      "Apoyo diagnóstico en lesiones de tejidos blandos",
      "Integración con antecedentes clínicos del paciente",
      "Informe citológico con conclusión profesional",
    ],
  },
  {
    id: "tinciones",
    layout: "medium" as const,
    title: "Tinciones especiales aplicadas",
    image: "servicios-tinciones" as const,
    href: "/laboratorio-patologico-veterinario",
    linkLabel: "Ver laboratorio patológico veterinario",
    description:
      "Aplicación de tinciones especiales para ampliar hallazgos histológicos y reforzar diagnósticos diferenciales.",
    features: [
      "Selección de técnicas según complejidad del caso",
      "Caracterización adicional de lesiones tisulares",
      "Soporte para diagnósticos diferenciales",
      "Complemento de histopatología y citopatología",
      "Mayor precisión frente a hallazgos complejos",
      "Registro diagnóstico trazable",
    ],
  },
  {
    id: "integral",
    layout: "connector" as const,
    title: "Diagnóstico integral interdisciplinario",
    image: "servicios-diagnostico-integral" as const,
    href: "/laboratorio-patologico-veterinario",
    linkLabel: "Ver laboratorio patológico veterinario",
    description:
      "Integración del análisis histológico y citológico con información clínica para construir un diagnóstico específico por paciente.",
    features: [
      "Integración de análisis histológico y citológico",
      "Trabajo conjunto con diagnóstico por imágenes",
      "Articulación con cirugía y clínica veterinaria",
      "Interconsulta profesional cuando el caso lo requiere",
      "Definición diagnóstica específica por paciente",
      "Orientación para tratamiento personalizado",
    ],
  },
  {
    id: "informes",
    layout: "connector" as const,
    title: "Informes y seguimiento",
    image: "servicios-informes" as const,
    href: "/informes-veterinarios",
    linkLabel: "Ver informes veterinarios",
    description:
      "Entrega y seguimiento de informes con comunicación continua para clínicas y profesionales durante todo el proceso diagnóstico.",
    features: [
      "Consulta de resultados de informes las 24 hs",
      "Seguimiento del estado del estudio en portal",
      "Comunicación directa para coordinación de muestras",
      "Priorización según complejidad diagnóstica",
      "Tiempos variables según necesidad del caso",
      "Entrega final con criterio profesional y responsable",
    ],
  },
];

const specimenJourneyStages = [
  {
    step: 1,
    title: "Toma y fijación",
    detail: "La muestra se incorpora inmediatamente en formol al 10%. Especímenes grandes requieren cortes para mejor permeabilidad.",
    protocol: "Fijación 48–72 h recomendada",
  },
  {
    step: 2,
    title: "Envío coordinado",
    detail: "La muestra fijada se envía en bolsa tipo ziploc. El envío debe coordinarse previamente vía Web o WhatsApp.",
    protocol: "Coordinar antes del despacho",
  },
  {
    step: 3,
    title: "Recepción y procesamiento",
    detail: "Identificación de la muestra, inclusión histológica y preparación de cortes para evaluación microscópica.",
  },
  {
    step: 4,
    title: "Evaluación diagnóstica",
    detail: "El médico veterinario patólogo examina el tejido o la muestra citológica e integra los datos clínicos del caso.",
  },
  {
    step: 5,
    title: "Informe digital y acceso",
    detail: "El informe diagnóstico queda disponible en el portal para la clínica. El tutor del animal puede acceder con código privado.",
    protocol: "Hasta 15 días hábiles desde recepción",
  },
];

export default function ServiciosPage() {
  const jsonLd = getServicesJsonLd();

  return (
    <PublicLayout>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <section
        className="public-secondary-hero-surface public-ink-hero"
        aria-labelledby="services-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.servicios} />
        <div className="public-ink-hero-text">
          <h1 id="services-page-title">Servicio patológico veterinario</h1>
          <p className="public-ink-hero-lead">
            La anatomía patológica veterinaria integra evaluación microscópica,
            trazabilidad de muestras e informes clínicos para orientar
            decisiones diagnósticas con respaldo profesional.
          </p>
        </div>
      </section>

      <div className="public-soft-canvas">
        <section
          className="public-section"
          aria-labelledby="services-categories-heading"
        >
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="services-categories-heading" className="public-title">
                Estudios diagnósticos con criterio clínico-patológico
              </h2>
              <p className="public-lead">
                Unificamos histopatología, citología, técnicas complementarias e
                informes trazables para acompañar decisiones clínicas en cada
                etapa del caso.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal variant="cards" staggerChildren>
            <div className="public-grid" data-services-diagnostic-bento="true">
              {serviceCategories.map((service) => {
                const serviceHeadingId = `service-card-${service.id}-title`;
                const isDominant = service.layout === "dominant";

                return (
                  <article
                    key={service.id}
                    id={service.id}
                    data-scroll-reveal-item
                    data-service-layout={service.layout}
                    aria-labelledby={serviceHeadingId}
                    className={cn(isDominant && "public-grid-wide")}
                  >
                    <SpecimenReveal
                      name={service.image}
                      className={cn(
                        "public-card",
                        isDominant && "public-card-wide public-card-navy",
                      )}
                    >
                      <div className="public-card-top">
                        <div>
                          {isDominant && <p className="public-kicker">Servicio principal</p>}
                          <h3 id={serviceHeadingId}>{service.title}</h3>
                        </div>
                        <SpecimenLens name={service.image} />
                      </div>
                      <p>{service.description}</p>
                      <ul className="public-feature-list">
                        {service.features.map((feature) => (
                          <li key={feature}>{feature}</li>
                        ))}
                      </ul>
                      <PublicRouteControl
                        href={service.href}
                        variant="bare"
                        className="public-card-link"
                      >
                        <span className="sr-only">{service.linkLabel}</span>
                        <span aria-hidden="true">Ver más</span>
                        <PublicPillArrow />
                      </PublicRouteControl>
                    </SpecimenReveal>
                  </article>
                );
              })}
            </div>
          </PublicScrollReveal>
        </section>

        <section
          className="public-section public-section-mint"
          aria-labelledby="services-coordination-heading"
          data-services-composed-band="coordination-integral"
        >
          <div className="public-duo">
            <PublicScrollReveal variant="section">
              <h2 id="services-coordination-heading" className="public-title">
                Coordinación diagnóstica para clínicas y profesionales
              </h2>
              <p className="public-lead">
                Coordinamos recepción de muestras, priorización por complejidad y
                entrega de informes trazables. Los tiempos se ajustan al criterio
                diagnóstico y a las necesidades clínicas de cada caso.
              </p>
              <div className="public-actions">
                <PublicRouteControl
                  href={ROUTES.contacto}
                  variant="bare"
                  className="public-pill"
                >
                  Solicitar coordinación diagnóstica
                  <PublicPillArrow />
                </PublicRouteControl>
                <PublicRouteControl
                  href={ROUTES.clinicas}
                  variant="bare"
                  className="public-pill public-pill-line"
                >
                  Conocer solución para clínicas
                  <PublicPillArrow />
                </PublicRouteControl>
              </div>
            </PublicScrollReveal>

            <PublicScrollReveal variant="minimal">
              <h2 id="services-integral-heading" className="public-subtitle">
                Diagnóstico integral para medicina veterinaria
              </h2>
              <p className="public-copy-block">
                El diagnóstico anatomopatológico veterinario requiere integrar no
                sólo el análisis de tejido y citología, sino también el
                conocimiento clínico global de cada paciente. Esta articulación
                permite enriquecer la lectura diagnóstica junto con otras áreas
                de práctica veterinaria.
              </p>
              <p className="public-copy-block">
                Nuestro objetivo es colaborar de forma permanente con equipos
                quirúrgicos y clínicos, estudiando tejidos extirpados y muestras
                de punción para construir diagnósticos específicos y apoyar
                planes de tratamiento personalizados.
              </p>
            </PublicScrollReveal>
          </div>
        </section>

        <section
          className="public-section public-section-dark"
          aria-labelledby="services-specimen-journey-heading"
        >
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <p className="public-kicker">Trazabilidad</p>
              <h2 id="services-specimen-journey-heading" className="public-title">
                Recorrido de la muestra
              </h2>
              <p className="public-lead">
                Cada muestra sigue un protocolo definido desde la toma hasta
                la entrega del informe. El proceso incluye coordinación previa,
                fijación en formol al 10%, procesamiento histológico y evaluación
                microscópica especializada.
              </p>
            </div>
          </PublicScrollReveal>

          <SpecimenJourneySection stages={specimenJourneyStages} />
        </section>

        <section
          className="public-section public-section-white"
          data-services-composed-band="considerations-values"
        >
          <PublicScrollReveal variant="section">
            <div className="public-duo">
              <article aria-labelledby="services-considerations-heading">
                <h2 id="services-considerations-heading" className="public-subtitle">
                  Para tener en cuenta
                </h2>
                <p className="public-copy-block">
                  El estudio anatomopatológico requiere integrar datos clínicos con
                  la evaluación histológica y citológica realizada por el médico
                  veterinario patólogo en microscopía.
                </p>
                <p className="public-copy-block">
                  No se trata de un diagnóstico automatizado, por lo que los
                  tiempos son variables según complejidad y técnicas
                  complementarias requeridas. En ciertos casos se requiere
                  interconsulta profesional para alcanzar mayor precisión
                  diagnóstica.
                </p>
              </article>

              <article aria-labelledby="services-values-heading">
                <h2 id="services-values-heading" className="public-subtitle">
                  Valores que guían el servicio
                </h2>
                <p className="public-copy-block">
                  Basamos nuestro trabajo en compromiso, seriedad, respeto,
                  responsabilidad, confianza, diálogo, criterio clínico y ética
                  profesional. Queremos ser un laboratorio de anatomía
                  patológica veterinaria confiable, comprometido con la calidad
                  diagnóstica y con el bienestar animal en cada caso que
                  recibimos.
                </p>
              </article>
            </div>
          </PublicScrollReveal>
        </section>
      </div>
    </PublicLayout>
  );
}
