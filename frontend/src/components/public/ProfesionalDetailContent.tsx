"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ArrowLeft } from "lucide-react";

import { PublicLayout } from "@/components/layout/PublicLayout";
import {
  PublicExternalControl,
  PublicRouteControl,
} from "@/components/public/PublicRouteControl";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { SpecimenLens } from "@/components/public/SpecimenLens";
import {
  countGuideEvent,
  getPublicProfessional,
  type GuideEvent,
  type PublicDirectoryCity,
  type PublicProfessional,
} from "@/lib/api";
import { getOpenLabel, getScheduleRows } from "@/lib/clinic-attention";
import { getCityLabel } from "@/lib/clinic-seo";
import { HERO_INK } from "@/lib/public-ink-palettes";
import {
  buildCityHref,
  getPublicProfessionalLocation,
  isVerifiedPublicProfessional,
  parsePublicProfessionalClinicId,
} from "@/lib/public-professionals";
import { ROUTES } from "@/lib/routes";

type DetailState =
  | { status: "loading"; professional: null }
  | { status: "success"; professional: PublicProfessional }
  | { status: "error"; professional: null };

type ProfesionalDetailContentProps = {
  clinicId: string;
  /** Profile the server already read; null when it could not. */
  initialProfessional: PublicProfessional | null;
  city: PublicDirectoryCity | null;
};

function buildWhatsAppHref(phone: string) {
  return `https://wa.me/549${phone.replace(/\D/g, "")}`;
}

export function ProfesionalDetailContent({
  clinicId,
  initialProfessional,
  city,
}: ProfesionalDetailContentProps) {
  const parsedClinicId = parsePublicProfessionalClinicId(clinicId);
  const [state, setState] = useState<DetailState>(
    initialProfessional
      ? { status: "success", professional: initialProfessional }
      : { status: "loading", professional: null },
  );

  useEffect(() => {
    if (initialProfessional) {
      return;
    }

    if (parsedClinicId === null) {
      setState({ status: "error", professional: null });
      return;
    }

    let isCurrent = true;

    setState({ status: "loading", professional: null });

    getPublicProfessional(parsedClinicId, { cache: "no-store" })
      .then((snapshot) => {
        if (!isCurrent) {
          return;
        }

        setState({
          status: "success",
          professional: snapshot.professional,
        });
      })
      .catch(() => {
        if (!isCurrent) {
          return;
        }

        setState({ status: "error", professional: null });
      });

    return () => {
      isCurrent = false;
    };
  }, [initialProfessional, parsedClinicId]);

  const professional = state.professional;
  const viewedClinicId = professional?.clinicId;

  useEffect(() => {
    if (viewedClinicId) countGuideEvent({ event: "profile_view", clinicId: viewedClinicId });
  }, [viewedClinicId]);

  const countContact = (event: Extract<GuideEvent, { clinicId: number }>["event"]) => () => {
    if (viewedClinicId) countGuideEvent({ event, clinicId: viewedClinicId });
  };
  const attention = professional?.attention;
  const openLabel = getOpenLabel(attention, new Date());
  const location = professional
    ? getPublicProfessionalLocation(professional)
    : null;
  const isVerified = professional
    ? isVerifiedPublicProfessional(professional)
    : false;

  return (
    <PublicLayout showFaq={false}>
      <section
        className="public-secondary-hero-surface public-ink-hero"
        aria-labelledby="professional-detail-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.profesionales} />
        <div className="public-ink-hero-text">
          <PublicRouteControl
            href={ROUTES.profesionales}
            variant="bare"
            className="public-back"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            Volver a la búsqueda
          </PublicRouteControl>
          <h1 id="professional-detail-page-title">
            {professional?.displayName ?? "Clínica veterinaria"}
          </h1>
          {location ? <p className="public-ink-hero-lead">{location}</p> : null}
        </div>
      </section>

      <section className="public-soft-canvas public-section">
        {state.status === "loading" ? (
          <p className="public-note">Cargando la ficha de la clínica...</p>
        ) : null}

        {state.status === "error" ? (
          <p className="public-note">
            No se pudo cargar la ficha de la clínica. Vuelva a la búsqueda e
            intente nuevamente.
          </p>
        ) : null}

        {state.status === "success" && professional ? (
          <article aria-labelledby="professional-detail-page-title">
            <div className="public-profile">
              {professional.avatarUrl ? (
                <Image
                  src={professional.avatarUrl}
                  alt={`Logo o avatar de ${professional.displayName}`}
                  width={180}
                  height={180}
                  className="public-avatar"
                  priority
                  unoptimized
                />
              ) : (
                <SpecimenLens
                  name="perfil-1"
                  className="professional-avatar-fallback"
                />
              )}
              <div>
                <p className="public-chips">
                  {openLabel ? (
                    // The minute can change between the server and the browser.
                    <span className="public-chip" data-open={openLabel.isOpen} suppressHydrationWarning>
                      {openLabel.label}
                    </span>
                  ) : null}
                  {attention?.handlesEmergencies ? (
                    <span className="public-chip">Atiende urgencias</span>
                  ) : null}
                  {isVerified ? <span className="public-chip">Clínica verificada</span> : null}
                </p>
                {professional.aboutText ? (
                  <p className="public-lead">{professional.aboutText}</p>
                ) : null}
                {isVerified ? (
                  <p className="public-copy-block">
                    Trabaja con VETNEB, el laboratorio de patología veterinaria que verifica las
                    clínicas de esta guía.
                  </p>
                ) : null}
              </div>
            </div>

            <div className="public-duo">
              <div className="public-profile-sections">
                {attention?.isOpen24h || attention?.openingHours.length ? (
                  <section aria-labelledby="professional-hours-heading">
                    <h2 id="professional-hours-heading" className="public-subtitle">
                      Horarios
                    </h2>
                    <dl className="public-data">
                      {attention.isOpen24h ? (
                        <div>
                          <dt>Guardia</dt>
                          <dd>Las 24 horas, todos los días</dd>
                        </div>
                      ) : null}
                      {attention.openingHours.length > 0
                        ? getScheduleRows(attention.openingHours).map(({ days, hours }) => (
                            <div key={days}>
                              <dt>{days}</dt>
                              <dd>{hours}</dd>
                            </div>
                          ))
                        : null}
                    </dl>
                    <p className="public-copy-block">En feriados, confirme el horario con la clínica.</p>
                  </section>
                ) : null}

                <section aria-labelledby="professional-care-heading">
                  <h2 id="professional-care-heading" className="public-subtitle">
                    Especialidades y servicios
                  </h2>
                  <dl className="public-data">
                    {professional.specialtyText ? (
                      <div>
                        <dt>Especialidades</dt>
                        <dd>{professional.specialtyText}</dd>
                      </div>
                    ) : null}
                    {professional.servicesText ? (
                      <div>
                        <dt>Servicios</dt>
                        <dd>{professional.servicesText}</dd>
                      </div>
                    ) : null}
                  </dl>
                </section>

                {attention?.staff.length ? (
                  <section aria-labelledby="professional-staff-heading">
                    <h2 id="professional-staff-heading" className="public-subtitle">
                      Equipo
                    </h2>
                    <dl className="public-data">
                      {attention.staff.map(({ name, specialty }) => (
                        <div key={`${name}-${specialty}`}>
                          <dt>{specialty || "Equipo veterinario"}</dt>
                          <dd>{name}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ) : null}
              </div>

              <div className="public-profile-sections">
                <section aria-labelledby="professional-contact-heading">
                  <h2 id="professional-contact-heading" className="public-subtitle">
                    Contacto
                  </h2>
                  <dl className="public-data">
                    {attention?.emergencyPhone ? (
                      <div>
                        <dt>Urgencias</dt>
                        <dd>
                          <PublicExternalControl
                            href={`tel:${attention.emergencyPhone.replace(/[^\d+]/g, "")}`}
                            target="_self"
                            className="public-text-link"
                            aria-label={`Llamar a las urgencias de ${professional.displayName}`}
                            onClick={countContact("contact_phone")}
                          >
                            {attention.emergencyPhone}
                          </PublicExternalControl>
                        </dd>
                      </div>
                    ) : null}
                    {professional.email ? (
                      <div>
                        <dt>Email</dt>
                        <dd>
                          <PublicExternalControl
                            href={`mailto:${professional.email}`}
                            target="_self"
                            className="public-text-link"
                            aria-label={`Enviar email a ${professional.displayName}`}
                            onClick={countContact("contact_email")}
                          >
                            {professional.email}
                          </PublicExternalControl>
                        </dd>
                      </div>
                    ) : null}
                    {professional.phone ? (
                      <div>
                        <dt>WhatsApp</dt>
                        <dd>
                          <PublicExternalControl
                            href={buildWhatsAppHref(professional.phone)}
                            target="_blank"
                            className="public-text-link"
                            aria-label={`Escribir por WhatsApp a ${professional.displayName}`}
                            onClick={countContact("contact_whatsapp")}
                          >
                            {professional.phone}
                          </PublicExternalControl>
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </section>

                <section aria-labelledby="professional-location-heading">
                  <h2 id="professional-location-heading" className="public-subtitle">
                    Ubicación
                  </h2>
                  <dl className="public-data">
                    {location ? (
                      <div>
                        <dt>Localidad</dt>
                        <dd>{location}</dd>
                      </div>
                    ) : null}
                    {professional.publicAddress ? (
                      <div>
                        <dt>Dirección</dt>
                        <dd>{professional.publicAddress}</dd>
                      </div>
                    ) : null}
                    {professional.mapLink ? (
                      <div>
                        <dt>Mapa</dt>
                        <dd>
                          <PublicExternalControl
                            href={professional.mapLink}
                            target="_blank"
                            className="public-text-link"
                            aria-label={`Abrir mapa de ${professional.displayName}`}
                            onClick={countContact("contact_map")}
                          >
                            Ver ubicación en mapa
                          </PublicExternalControl>
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                  {city ? (
                    <p className="public-copy-block">
                      <PublicRouteControl
                        href={buildCityHref(city.slug)}
                        variant="bare"
                        className="public-text-link"
                      >
                        Más veterinarias en {getCityLabel(city)}
                      </PublicRouteControl>
                    </p>
                  ) : null}
                </section>
              </div>
            </div>
          </article>
        ) : null}
      </section>
    </PublicLayout>
  );
}
