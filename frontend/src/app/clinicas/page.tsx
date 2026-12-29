import type { Metadata } from "next";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";
import { PublicScrollReveal } from "@/components/public/PublicScrollReveal";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { SpecimenLens } from "@/components/public/SpecimenLens";
import { SpecimenReveal } from "@/components/public/SpecimenReveal";
import { HERO_INK } from "@/lib/public-ink-palettes";
import { createPageMetadata, getClinicasPageJsonLd } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { ACCESS_REQUEST_HREF, ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

export const metadata: Metadata = createPageMetadata(
  "Portal para Clínicas Veterinarias",
  "Acceso al portal de gestión para clínicas veterinarias. Informes, seguimiento de estudios, logística y auditoría desde un único lugar.",
  "/clinicas",
);

const featureModules = [
  {
    id: "informes",
    label: "Informes",
    features: [
      {
        image: "clinicas-recepcion-informes" as const,
        title: "Recepción de informes",
        description:
          "Los informes diagnósticos de cada estudio están disponibles en el portal de la clínica, con notificación cuando están listos.",
      },
      {
        image: "clinicas-busqueda" as const,
        title: "Búsqueda avanzada",
        description:
          "Encontrá informes por paciente, tipo de estudio, fecha o estado. Filtros orientados a la operación diaria de alto volumen.",
      },
    ],
  },
  {
    id: "operacion",
    label: "Operación",
    features: [
      {
        image: "clinicas-logistica" as const,
        title: "Seguimiento de logística",
        description:
          "Consultá el estado de las muestras derivadas y las visitas coordinadas con tu clínica. Trazabilidad en cada etapa.",
      },
      {
        image: "clinicas-acceso-seguro" as const,
        title: "Acceso seguro y auditado",
        description:
          "Cada acceso a informes queda registrado. Control sobre quién accede a qué información y cuándo.",
      },
    ],
  },
  {
    id: "gestion",
    label: "Gestión",
    features: [
      {
        image: "clinicas-usuarios" as const,
        title: "Gestión de usuarios",
        description:
          "Administrá los usuarios de tu clínica con roles diferenciados: propietario y personal de clínica.",
      },
      {
        image: "clinicas-perfil-publico" as const,
        title: "Perfil público",
        description:
          "Mantené actualizado el perfil público de tu clínica en el directorio de Portal VETNEB.",
      },
    ],
  },
];

const operationSteps = [
  {
    step: 1,
    title: "Coordinás la derivación",
    detail:
      "Acordás con el equipo VETNEB el tipo de estudio y los datos básicos del caso antes del envío.",
    tag: "Coordinación previa",
  },
  {
    step: 2,
    title: "Enviás la muestra con los datos del caso",
    detail:
      "El material se remite fijado según el protocolo del laboratorio, con los datos identificatorios del caso.",
    tag: "Envío coordinado",
  },
  {
    step: 3,
    title: "VETNEB registra la recepción",
    detail:
      "Al ingresar al laboratorio, la muestra queda registrada y asignada bajo un código de caso. El estado puede consultarse desde el portal.",
    tag: "Trazabilidad",
  },
  {
    step: 4,
    title: "Procesamos y evaluamos el material",
    detail:
      "El médico veterinario patólogo examina el tejido o la muestra citológica e integra los datos clínicos para emitir el diagnóstico.",
    tag: "Evaluación profesional",
  },
  {
    step: 5,
    title: "Tu clínica recibe el informe digital",
    detail:
      "El informe diagnóstico queda disponible en el portal de la clínica. Acceso directo, trazable y disponible las 24 hs.",
    tag: "Informe en portal",
  },
];

const onboardingSteps = [
  {
    number: "01",
    title: "Solicitar acceso",
    description:
      "Completá el formulario de contacto para registrar tu clínica en Portal VETNEB.",
  },
  {
    number: "02",
    title: "Configurar la cuenta",
    description:
      "Recibí tus credenciales y configurá los usuarios de tu equipo con los roles apropiados.",
  },
  {
    number: "03",
    title: "Acceder a los informes",
    description:
      "Desde el dashboard privado, accedé a todos los informes y estudios de tu clínica.",
  },
  {
    number: "04",
    title: "Gestionar la operación",
    description:
      "Usá las herramientas de seguimiento, logística y auditoría para optimizar tu práctica.",
  },
];

export default function ClinicasPage() {
  const jsonLd = getClinicasPageJsonLd();

  return (
    <PublicLayout>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <section
        className="public-secondary-hero-surface public-ink-hero"
        aria-labelledby="clinicas-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.clinicas} />
        <div className="public-ink-hero-text">
          <h1 id="clinicas-page-title">Portal para clínicas veterinarias</h1>
          <p className="public-ink-hero-lead">
            Coordinación de derivaciones, trazabilidad de muestras e informes
            diagnósticos digitales. Un portal operativo para clínicas veterinarias
            que trabajan con VETNEB.
          </p>
          <div className="public-actions">
            <PublicRouteControl
              href={ROUTES.login}
              variant="bare"
              className="public-pill public-pill-light"
            >
              Acceder al portal
              <PublicPillArrow />
            </PublicRouteControl>
            <PublicRouteControl
              href={ACCESS_REQUEST_HREF}
              variant="bare"
              className="public-pill public-pill-line"
            >
              Solicitar acceso
              <PublicPillArrow />
            </PublicRouteControl>
          </div>
        </div>
      </section>

      <div className="public-soft-canvas">
        {/* Capacidades del portal agrupadas en 3 módulos de producto */}
        <section className="public-section" aria-labelledby="clinicas-features-heading">
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="clinicas-features-heading" className="public-title">
                Todo lo que necesita su clínica
              </h2>
              <p className="public-lead">
                Un sistema visualmente claro, trazable y preparado para trabajo
                diario de alto volumen.
              </p>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal variant="cards" staggerChildren>
            <div className="public-modules">
              {featureModules.map((module, moduleIndex) => {
                const moduleHeadingId = `clinicas-module-${module.id}`;
                const isLeadModule = moduleIndex === 0;

                return (
                  <section
                    key={module.id}
                    data-scroll-reveal-item
                    data-clinic-module={module.id}
                    aria-labelledby={moduleHeadingId}
                    className={cn("public-module", isLeadModule && "public-module-lead")}
                  >
                    <h3 id={moduleHeadingId}>{module.label}</h3>
                    <div className="public-grid">
                      {module.features.map((feature) => {
                        const featureHeadingId = `clinicas-feature-${feature.title.toLowerCase().replace(/\s+/g, "-")}`;

                        return (
                          <article key={feature.title} aria-labelledby={featureHeadingId}>
                            <SpecimenReveal name={feature.image} className="public-card">
                              <div className="public-card-top">
                                <h4 id={featureHeadingId}>{feature.title}</h4>
                                <SpecimenLens name={feature.image} />
                              </div>
                              <p className="public-card-end">{feature.description}</p>
                            </SpecimenReveal>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </PublicScrollReveal>
        </section>

        {/* Cómo opera tu clínica con VETNEB */}
        <section
          className="public-section public-section-white"
          aria-labelledby="clinicas-operations-heading"
        >
          <div className="public-path">
            <div className="public-path-aside">
              <PublicScrollReveal variant="section">
                <p className="public-kicker">Flujo operativo</p>
                <h2 id="clinicas-operations-heading" className="public-title">
                  Cómo opera tu clínica con VETNEB
                </h2>
                <p className="public-lead">
                  Un proceso claro desde la coordinación de la derivación hasta la
                  entrega del informe diagnóstico digital. Sin fricciones, con
                  trazabilidad en cada etapa.
                </p>
              </PublicScrollReveal>
            </div>

            <ol
              aria-label="Pasos operativos de derivación con VETNEB"
              className="public-steps public-steps-trail"
            >
              {operationSteps.map((step) => (
                <li key={step.step} data-clinic-op-step={step.step}>
                  <span
                    data-clinic-op-step-number
                    className="public-steps-number"
                    aria-hidden="true"
                  >
                    {step.step}
                  </span>
                  <div data-clinic-op-step-content>
                    <h3>{step.title}</h3>
                    <p>{step.detail}</p>
                    {step.tag && <span className="public-chip">{step.tag}</span>}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Cómo comenzar */}
        <section
          className="public-section public-section-mint"
          aria-labelledby="clinicas-onboarding-heading"
        >
          <PublicScrollReveal variant="section">
            <div className="public-section-head">
              <h2 id="clinicas-onboarding-heading" className="public-title">
                Cómo comenzar
              </h2>
            </div>
          </PublicScrollReveal>

          <PublicScrollReveal variant="cards" staggerChildren>
            <ol
              aria-label="Pasos para comenzar con Portal VETNEB"
              className="public-steps public-steps-row"
            >
              {onboardingSteps.map((step, index) => (
                <li
                  key={step.number}
                  data-scroll-reveal-item
                  data-clinic-onboarding-step={step.number}
                  aria-labelledby={`clinicas-step-${step.number}`}
                >
                  <span className="public-steps-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <h3 id={`clinicas-step-${step.number}`}>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </PublicScrollReveal>

          <PublicScrollReveal variant="minimal">
            <section
              className="public-card public-card-bar"
              aria-labelledby="clinicas-secure-access-heading"
            >
              <div>
                <h3 id="clinicas-secure-access-heading">Acceso clínico seguro</h3>
                <p>Credenciales separadas del acceso particular por token.</p>
              </div>
              <PublicRouteControl
                href={ROUTES.login}
                variant="bare"
                className="public-pill"
              >
                Ingresar
                <PublicPillArrow />
              </PublicRouteControl>
            </section>
          </PublicScrollReveal>
        </section>
      </div>

      {/* CTA para clínicas */}
      <section
        className="public-section public-section-dark"
        aria-labelledby="clinicas-conversion-heading"
      >
        <PublicScrollReveal variant="section">
          <div className="public-solo">
            <h2 id="clinicas-conversion-heading" className="public-title">
              Sumá tu clínica a VETNEB
            </h2>
            <p className="public-lead">
              Coordiná derivaciones, seguí el estado de los estudios y accedé a los
              informes desde tu portal. Consultanos para gestionar el alta de tu
              clínica.
            </p>
            <div className="public-actions">
              <PublicRouteControl
                href={ROUTES.contacto}
                variant="bare"
                className="public-pill public-pill-light"
              >
                Coordiná una derivación
                <PublicPillArrow />
              </PublicRouteControl>
              <PublicRouteControl
                href={ACCESS_REQUEST_HREF}
                variant="bare"
                className="public-pill public-pill-line"
              >
                Consultar alta de clínica
                <PublicPillArrow />
              </PublicRouteControl>
            </div>
          </div>
        </PublicScrollReveal>
      </section>
    </PublicLayout>
  );
}
