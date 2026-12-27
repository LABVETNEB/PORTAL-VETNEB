"use client";

import { FormEvent, useState } from "react";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicPillArrow } from "@/components/public/PublicPill";
import {
  PublicExternalControl,
  PublicRouteControl,
} from "@/components/public/PublicRouteControl";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { Input } from "@/components/ui/input";
import {
  PUBLIC_API_CONFIGURATION_ERROR_MESSAGE,
  submitContactMessage,
} from "@/lib/api";
import { HERO_INK } from "@/lib/public-ink-palettes";
import { ROUTES } from "@/lib/routes";

const WHATSAPP_HREF = "https://wa.me/5493534138946";

const contactInfo = [
  {
    label: "WhatsApp",
    value: "3534138946",
    href: WHATSAPP_HREF,
  },
  {
    label: "Email",
    value: "lab.vetneb@gmail.com",
    href: "mailto:lab.vetneb@gmail.com",
  },
  {
    label: "Ubicación",
    value: "Villa María, Córdoba, Argentina",
    href: null,
  },
];

export function ContactoContent() {
  const [nombre, setNombre] = useState("");
  const [apellido, setApellido] = useState("");
  const [email, setEmail] = useState("");
  const [clinica, setClinica] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function clearFeedbackMessages() {
    setErrorMessage(null);
    setSuccessMessage(null);
    setWarningMessage(null);
  }

  function resolveContactSubmitErrorMessage(error: unknown) {
    const fallbackMessage = "No se pudo enviar el mensaje. Intente nuevamente.";

    if (!(error instanceof Error)) {
      return fallbackMessage;
    }

    const normalizedMessage = error.message.trim();

    if (!normalizedMessage) {
      return fallbackMessage;
    }

    if (normalizedMessage === PUBLIC_API_CONFIGURATION_ERROR_MESSAGE) {
      return normalizedMessage;
    }

    const normalizedMessageLower = normalizedMessage.toLowerCase();

    if (
      normalizedMessageLower === "failed to fetch" ||
      normalizedMessageLower === "fetch failed" ||
      normalizedMessageLower.includes("networkerror")
    ) {
      return "No se pudo contactar al servidor. Verifique la conexión o intente nuevamente.";
    }

    return normalizedMessage;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    clearFeedbackMessages();
    setIsSubmitting(true);

    try {
      const fullName = [nombre.trim(), apellido.trim()]
        .filter(Boolean)
        .join(" ");

      const response = await submitContactMessage({
        name: fullName,
        email: email.trim(),
        clinicName: clinica.trim() || null,
        message: mensaje.trim(),
      });

      if (response.sent === false || response.reason === "smtp_disabled") {
        setWarningMessage(response.message);
      } else if (response.sent === true) {
        setSuccessMessage(response.message);
        setNombre("");
        setApellido("");
        setEmail("");
        setClinica("");
        setMensaje("");
      }
    } catch (error) {
      setErrorMessage(resolveContactSubmitErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <PublicLayout>
      <section
        className="public-secondary-hero-surface public-ink-hero"
        aria-labelledby="contact-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.contacto} />
        <div className="public-ink-hero-text">
          <h1 id="contact-page-title">Contacto</h1>
          <p className="public-ink-hero-lead">
            ¿Desea registrar su clínica, coordinar envío de muestras o resolver
            consultas sobre informes? Comuníquese con nuestro equipo.
          </p>
        </div>
      </section>

      <section
        className="public-section"
        aria-labelledby="contact-intent-heading"
        data-contact-intent-router
      >
        <div className="public-section-head">
          <p className="public-kicker">Contacto</p>
          <h2 id="contact-intent-heading" className="public-title">
            Comuníquese con nuestro equipo
          </h2>
        </div>

        <nav className="public-grid" aria-label="Contacto según su consulta">
          <PublicRouteControl
            href="#contact-form"
            variant="bare"
            className="public-card public-card-navy public-intent"
            data-contact-intent="clinic-registration"
            data-contact-target="#contact-form"
          >
            <span className="public-kicker">Clínica veterinaria</span>
            <span className="public-card-heading">Registrar clínica / solicitar acceso</span>
            <span className="public-intent-copy">Indíquelo en su mensaje.</span>
            <PublicPillArrow />
          </PublicRouteControl>

          <PublicExternalControl
            href={WHATSAPP_HREF}
            className="public-card public-intent"
            aria-label="Coordinar envío de muestras por WhatsApp"
            data-contact-intent="sample-shipping"
            data-contact-target={WHATSAPP_HREF}
          >
            <span className="public-kicker">Envío coordinado</span>
            <span className="public-card-heading">Coordinar envío de muestras</span>
            <span className="public-intent-copy">
              El envío debe coordinarse previamente vía Web o WhatsApp.
            </span>
            <PublicPillArrow />
          </PublicExternalControl>

          <PublicRouteControl
            href={ROUTES.particulares}
            variant="bare"
            className="public-card public-intent"
            data-contact-intent="tutor-code"
            data-contact-target={ROUTES.particulares}
          >
            <span className="public-kicker">Particulares</span>
            <span className="public-card-heading">Tutor con código</span>
            <span className="public-intent-copy">
              El tutor del animal puede acceder con código privado.
            </span>
            <PublicPillArrow />
          </PublicRouteControl>

          <PublicRouteControl
            href="#contact-form"
            variant="bare"
            className="public-card public-intent"
            data-contact-intent="general-inquiry"
            data-contact-target="#contact-form"
          >
            <span className="public-kicker">Contacto</span>
            <span className="public-card-heading">Consulta general</span>
            <span className="public-intent-copy">
              Complete el formulario con su consulta clínica o institucional.
            </span>
            <PublicPillArrow />
          </PublicRouteControl>
        </nav>
      </section>

      <div className="public-section public-section-white">
        <div className="public-duo">
          <section id="contact-form" aria-labelledby="contact-form-heading">
            <h2 id="contact-form-heading" className="public-subtitle">
              Envíenos un mensaje
            </h2>
            <p className="public-copy-block">
              Complete el formulario con su consulta clínica o
              institucional. Nuestro equipo responderá por el canal
              indicado para coordinar próximos pasos.
            </p>

            <form
              className="public-form"
              aria-label="Formulario de contacto"
              onSubmit={handleSubmit}
            >
              <div className="public-form-pair">
                <div>
                  <label htmlFor="nombre" className="field-label">
                    Nombre
                  </label>
                  <Input
                    id="nombre"
                    type="text"
                    placeholder="Su nombre"
                    autoComplete="given-name"
                    required
                    value={nombre}
                    onChange={(event) => {
                      clearFeedbackMessages();
                      setNombre(event.target.value);
                    }}
                    disabled={isSubmitting}
                    suppressHydrationWarning
                  />
                </div>
                <div>
                  <label htmlFor="apellido" className="field-label">
                    Apellido
                  </label>
                  <Input
                    id="apellido"
                    type="text"
                    placeholder="Su apellido"
                    autoComplete="family-name"
                    value={apellido}
                    onChange={(event) => {
                      clearFeedbackMessages();
                      setApellido(event.target.value);
                    }}
                    disabled={isSubmitting}
                    suppressHydrationWarning
                  />
                </div>
              </div>
              <div>
                <label htmlFor="email" className="field-label">
                  Email
                </label>
                <Input
                  id="email"
                  type="email"
                  placeholder="su@email.com"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => {
                    clearFeedbackMessages();
                    setEmail(event.target.value);
                  }}
                  disabled={isSubmitting}
                  suppressHydrationWarning
                />
              </div>
              <div>
                <label htmlFor="clinica" className="field-label">
                  Nombre de la clínica (opcional)
                </label>
                <Input
                  id="clinica"
                  type="text"
                  placeholder="Clínica Veterinaria..."
                  autoComplete="organization"
                  value={clinica}
                  onChange={(event) => {
                    clearFeedbackMessages();
                    setClinica(event.target.value);
                  }}
                  disabled={isSubmitting}
                  suppressHydrationWarning
                />
              </div>
              <div>
                <label htmlFor="mensaje" className="field-label">
                  Mensaje
                </label>
                <textarea
                  id="mensaje"
                  rows={5}
                  placeholder="Describa su consulta o solicitud de acceso, e incluya tipo de muestra cuando corresponda..."
                  className="field-textarea"
                  required
                  minLength={10}
                  value={mensaje}
                  onChange={(event) => {
                    clearFeedbackMessages();
                    setMensaje(event.target.value);
                  }}
                  disabled={isSubmitting}
                  suppressHydrationWarning
                />
              </div>

              {errorMessage ? (
                <p
                  className="clinical-alert-error px-3 py-2"
                  role="alert"
                >
                  {errorMessage}
                </p>
              ) : null}

              {successMessage ? (
                <p
                  className="clinical-alert-success px-3 py-2"
                  role="status"
                  aria-live="polite"
                >
                  {successMessage}
                </p>
              ) : null}

              {warningMessage ? (
                <p
                  className="clinical-alert-warning px-3 py-2"
                  role="status"
                  aria-live="polite"
                >
                  {warningMessage}
                </p>
              ) : null}

              <button
                type="submit"
                className="public-pill"
                disabled={isSubmitting}
                aria-busy={isSubmitting}
              >
                {isSubmitting ? "Enviando mensaje..." : "Enviar mensaje"}
                <PublicPillArrow />
              </button>
            </form>
          </section>

          <section aria-labelledby="contact-info-heading">
            <h2 id="contact-info-heading" className="public-subtitle">
              Información de contacto
            </h2>
            <p className="public-copy-block">
              Canales oficiales para coordinación de muestras, seguimiento
              e integración.
            </p>

            <dl className="public-data">
              {contactInfo.map((info) => (
                <div key={info.label}>
                  <dt>{info.label}</dt>
                  <dd>
                    {info.href ? (
                      <PublicExternalControl
                        href={info.href}
                        target={info.href.startsWith("http") ? "_blank" : "_self"}
                        className="public-text-link hover:text-primary"
                      >
                        {info.value}
                      </PublicExternalControl>
                    ) : (
                      info.value
                    )}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="public-card public-card-teal public-contact-hint">
              <h3>¿Es una clínica veterinaria?</h3>
              <p>
                Si desea registrar su clínica en Portal VETNEB, indíquelo en
                su mensaje. Nuestro equipo se pondrá en contacto para
                configurar su acceso y explicarle el proceso de integración,
                trazabilidad y seguimiento de informes.
              </p>
            </div>
          </section>
        </div>
      </div>
    </PublicLayout>
  );
}
