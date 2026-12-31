import type { Metadata } from "next";
import Image from "next/image";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicScrollReveal } from "@/components/public/PublicScrollReveal";
import {
  PublicExternalControl,
  PublicRouteControl,
} from "@/components/public/PublicRouteControl";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { SpecimenJourneySection } from "@/components/public/SpecimenJourneySection";
import { SpecimenLens } from "@/components/public/SpecimenLens";
import { SpecimenReveal } from "@/components/public/SpecimenReveal";
import { HERO_INK } from "@/lib/public-ink-palettes";
import { createPageMetadata } from "@/lib/seo";
import { ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

// Static import: the build publishes the file under a content-hashed URL, so
// the optimized hero can be cached long-term and still change with its bytes.
import heroImage from "../../public/images/hero-microscope-vetneb.webp";

export const metadata: Metadata = createPageMetadata(
  "Laboratorio Patológico Veterinario — Histopatología, Citología y Hematología",
  "La anatomía patológica veterinaria estudia los motivos, el desarrollo y las consecuencias de distintas enfermedades mediante el análisis de tejidos, órganos y muestras celulares. VETNEB integra histopatología, citología, citopatología, hematología, diagnóstico hematológico y hemoparásitos.",
  "/",
);

const services = [
  {
    title: "Estudio Anatomopatológico",
    image: "inicio-estudio-anatomopatologico" as const,
    href: "/histopatologia-veterinaria",
    description:
      "Estudio anatomopatológico de todo tipo de tejidos para caracterizar lesiones y aportar precisión diagnóstica en medicina veterinaria.",
  },
  {
    title: "Estudio Citológico",
    image: "inicio-estudio-citologico" as const,
    href: "/citologia-veterinaria",
    description:
      "Estudio citológico de muestras, líquidos y punciones para evaluar alteraciones celulares con criterio clínico-patológico.",
  },
  {
    title: "Tinciones Especiales",
    image: "inicio-tinciones-especiales" as const,
    href: "/laboratorio-patologico-veterinario#tinciones-especiales",
    description:
      "Estudios aplicados con tinciones especiales para ampliar hallazgos histológicos y reforzar diagnósticos diferenciales.",
  },
  {
    title: "Diagnóstico Integral",
    image: "inicio-diagnostico-integral" as const,
    href: "/laboratorio-patologico-veterinario#diagnostico-integral",
    description:
      "Integración de datos clínicos con evaluación histológica y citológica para orientar decisiones diagnósticas y terapéuticas.",
  },
];

const clinicalTrustItems = [
  {
    title: "Anatomía patológica veterinaria",
    image: "inicio-anatomia-patologica" as const,
    description: "Diagnóstico histopatológico y citológico como servicio central.",
  },
  {
    title: "Informes con acceso seguro",
    image: "inicio-informes-seguros" as const,
    description:
      "Entrega directa a clínicas y acceso privado por token para tutores.",
  },
  {
    title: "Red profesional verificada",
    image: "inicio-red-profesional" as const,
    description: "Clínicas y profesionales confirmados por el laboratorio.",
  },
  {
    title: "Flujo operativo claro",
    image: "inicio-flujo-operativo" as const,
    description:
      "Envío de muestra, análisis anatomopatológico e informe descargable.",
  },
];

const benefits = [
  {
    title: "Diagnóstico integral",
    items: [
      "Integramos hallazgos de tejidos y células con la información clínica de cada caso",
      "Articulamos el análisis con equipos de diagnóstico por imágenes y áreas quirúrgicas",
      "Priorizamos un diagnóstico específico para cada paciente veterinario",
      "Acompañamos la toma de decisiones terapéuticas con criterios anatomopatológicos",
    ],
  },
  {
    title: "Para tener en cuenta",
    items: [
      "Los tiempos pueden variar según la complejidad diagnóstica de cada muestra",
      "El análisis no es automatizado: requiere evaluación microscópica especializada",
      "En algunos casos se requieren tinciones especiales o interconsultas profesionales",
      "Seguimos trabajando en mejorar los tiempos de recepción, diagnóstico y entrega",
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
    detail: "La muestra fijada se envía en bolsa tipo ziploc, con los datos del caso y de la clínica. El envío debe coordinarse previamente vía Web o WhatsApp.",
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

export default function HomePage() {
  return (
    <PublicLayout>
      {/* Hero — evidence-first */}
      <section
        className="public-ink-hero public-home-hero"
        aria-labelledby="hero-heading"
      >
        <SpecimenInkCanvas {...HERO_INK.inicio} />
        <div className="public-home-scope">
          <Image
            src={heroImage}
            alt="Microscopio en laboratorio patológico veterinario"
            fill
            priority
            sizes="100vw"
            className="object-cover"
          />
        </div>

        <div className="public-ink-hero-text">
          <h1 id="hero-heading">VETNEB</h1>
          <p className="public-ink-hero-lead">
            Diagnóstico anatomopatológico veterinario con trazabilidad de informes
          </p>

          {/* Firma profesional */}
          <p className="public-home-sign">
            <strong>Dr. Nicolás E. Barbé</strong>
            Médico veterinario patólogo · Responsable de diagnóstico
          </p>
        </div>

        <div>
          {/* CTAs — action tiles */}
          <div className="public-hero-action-grid">
            <PublicRouteControl
              href={ROUTES.login}
              variant="bare"
              className="public-hero-action-tile"
            >
              <span className="public-hero-action-tile-label">Portal de informes</span>
              <span className="public-hero-action-tile-title">Acceder al portal</span>
              <PublicPillArrow />
              <span className="public-hero-action-tile-copy">
                Para clínicas y profesionales con acceso a VETNEB.
              </span>
            </PublicRouteControl>

            <PublicRouteControl
              href={ROUTES.particulares}
              variant="bare"
              className="public-hero-action-tile"
            >
              <span className="public-hero-action-tile-label">Particulares</span>
              <span className="public-hero-action-tile-title">Seguir con código</span>
              <PublicPillArrow />
              <span className="public-hero-action-tile-copy">
                Consultá el estado de tu muestra las 24 h con tu código privado.
              </span>
            </PublicRouteControl>
          </div>

          {/* Información operativa integrada al hero */}
          <div className="public-home-info">
            <p>
              Resultados disponibles las 24 hs · Atención de lunes a viernes de 8 a 17 h
            </p>
            <PublicExternalControl
              href="https://wa.me/5493534138946"
              target="_blank"
            >
              WhatsApp: 3534138946
            </PublicExternalControl>
          </div>
        </div>
      </section>

      <div className="public-soft-canvas">
        <section className="public-section" aria-labelledby="clinical-trust-heading">
          <PublicScrollReveal>
            <div className="public-section-head">
              <p className="public-kicker">Confianza clínica</p>
              <h2 id="clinical-trust-heading" className="public-title">
                Diagnóstico microscópico riguroso para la medicina veterinaria
              </h2>
              <p className="public-lead">
                Una plataforma operativa al servicio del laboratorio: estudios
                histopatológicos y citológicos, informes seguros y una red de
                clínicas verificadas.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal staggerChildren>
            <div className="public-cols">
              {clinicalTrustItems.map((item) => {
                const itemHeadingId = `home-clinical-trust-${item.title.toLowerCase().replace(/\s+/g, "-")}`;

                return (
                  <article
                    key={item.title}
                    data-scroll-reveal-item
                    aria-labelledby={itemHeadingId}
                  >
                    <SpecimenLens name={item.image} />
                    <h3 id={itemHeadingId}>{item.title}</h3>
                    <p>{item.description}</p>
                  </article>
                );
              })}
            </div>
          </PublicScrollReveal>
        </section>

        <section
          className="public-section public-section-mint lg:hidden"
          aria-labelledby="mobile-professionals-heading"
        >
          <div className="public-solo">
            <h2 id="mobile-professionals-heading" className="public-title">
              ¿Busca una veterinaria?
            </h2>
            <p className="public-lead">
              Encuentre clínicas verificadas por ciudad, cercanía o especialidad,
              con horarios, guardia y contacto directo.
            </p>
            <div className="public-actions">
              <PublicRouteControl
                href={ROUTES.profesionales}
                variant="bare"
                className="public-pill"
              >
                Buscar veterinarias
                <PublicPillArrow />
              </PublicRouteControl>
            </div>
          </div>
        </section>

        {/* Servicios principales */}
        <section
          className="public-section public-section-white"
          aria-labelledby="services-heading"
        >
          <PublicScrollReveal>
            <div className="public-section-head">
              <h2 id="services-heading" className="public-title">
                Servicios del laboratorio patológico veterinario
              </h2>
              <p className="public-lead">
                Cobertura diagnóstica con estudio anatomopatológico, citología,
                tinciones especiales e integración clínico-patológica para
                sostener decisiones con mayor confianza.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal staggerChildren>
            <div className="public-rows">
              {services.map((service) => {
                const serviceHeadingId = `home-service-${service.title.toLowerCase().replace(/\s+/g, "-")}`;
                const isFeatured = service.title === "Estudio Anatomopatológico";

                return (
                  <article
                    key={service.title}
                    data-scroll-reveal-item
                    aria-labelledby={serviceHeadingId}
                  >
                    <SpecimenReveal name={service.image} className="public-row">
                      <SpecimenLens name={service.image} />
                      <div>
                        {isFeatured && <p className="public-kicker">Servicio principal</p>}
                        <h3 id={serviceHeadingId}>{service.title}</h3>
                      </div>
                      <p>{service.description}</p>
                      <PublicRouteControl
                        href={service.href}
                        variant="bare"
                        aria-label={`Ver ${service.title}`}
                      >
                        <PublicPillArrow />
                      </PublicRouteControl>
                    </SpecimenReveal>
                  </article>
                );
              })}
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal>
            <div className="public-actions">
              <PublicRouteControl
                href={ROUTES.servicios}
                variant="bare"
                className="public-pill public-pill-line"
              >
                Ver todos los servicios
                <PublicPillArrow />
              </PublicRouteControl>
            </div>
          </PublicScrollReveal>
        </section>

        {/* Recorrido end-to-end — de la muestra al informe */}
        <section className="public-section" aria-labelledby="specimen-journey-heading">
          <div className="public-path">
            <div className="public-path-aside">
              <PublicScrollReveal>
                <p className="public-kicker">Cómo funciona</p>
                <h2 id="specimen-journey-heading" className="public-title">
                  Recorrido de la muestra
                </h2>
                <p className="public-lead">
                  Trabajar con VETNEB es simple: desde el envío de la muestra
                  hasta la entrega del informe, el flujo está pensado para
                  clínicas y profesionales veterinarios.
                </p>
                <p className="public-lead">
                  Cada etapa del proceso sigue el protocolo del laboratorio para
                  asegurar la trazabilidad del diagnóstico.
                </p>
                <div className="public-actions">
                  <PublicRouteControl
                    href={ROUTES.contacto}
                    variant="bare"
                    className="public-pill"
                  >
                    Contactanos para empezar
                    <PublicPillArrow />
                  </PublicRouteControl>
                </div>
              </PublicScrollReveal>
            </div>

            <SpecimenJourneySection
              stages={specimenJourneyStages}
              variant="timeline"
            />
          </div>
        </section>

        {/* Beneficios */}
        <section
          className="public-section public-section-tint"
          aria-labelledby="benefits-heading"
        >
          <PublicScrollReveal>
            <div className="public-section-head">
              <h2 id="benefits-heading" className="public-title">
                Trabajo interdisciplinario y criterio diagnóstico
              </h2>
              <p className="public-lead">
                Colaboramos de forma permanente con equipos clínicos para evaluar
                lesiones, integrar contexto médico y reforzar la confianza
                diagnóstica antes de definir conductas de tratamiento.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal staggerChildren>
            <div className="public-grid">
              {benefits.map((benefit, benefitIndex) => {
                const benefitHeadingId = `home-benefit-${benefit.title.toLowerCase().replace(/\s+/g, "-")}`;
                const isPrimaryBenefit = benefitIndex === 0;

                return (
                  <article
                    key={benefit.title}
                    data-scroll-reveal-item
                    aria-labelledby={benefitHeadingId}
                    className={cn("public-card", isPrimaryBenefit && "public-card-teal")}
                  >
                    <h3 id={benefitHeadingId}>{benefit.title}</h3>
                    <ul className="public-feature-list">
                      {benefit.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>
          </PublicScrollReveal>
        </section>

        {/* CTA final */}
        <section
          className="public-section public-section-dark"
          aria-labelledby="cta-heading"
        >
          <PublicScrollReveal>
            <div className="public-solo">
              <h2 id="cta-heading" className="public-title">
                Empezá a trabajar con VETNEB
              </h2>
              <p className="public-lead">
                Sumá a tu clínica a un flujo de diagnóstico anatomopatológico
                claro, seguro y pensado para la operación veterinaria.
              </p>
              <div className="public-actions">
                <PublicRouteControl
                  href={ROUTES.contacto}
                  variant="bare"
                  className="public-pill public-pill-light"
                >
                  Contactanos
                  <PublicPillArrow />
                </PublicRouteControl>
                <PublicRouteControl
                  href={ROUTES.servicios}
                  variant="bare"
                  className="public-pill public-pill-line"
                >
                  Ver servicios
                  <PublicPillArrow />
                </PublicRouteControl>
              </div>
            </div>
          </PublicScrollReveal>
        </section>
      </div>
    </PublicLayout>
  );
}
