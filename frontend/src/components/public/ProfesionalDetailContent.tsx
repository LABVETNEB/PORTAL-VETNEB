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
  getPublicProfessional,
  type PublicProfessional,
} from "@/lib/api";
import { HERO_INK } from "@/lib/public-ink-palettes";
import {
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
};

function buildWhatsAppHref(phone: string) {
  return `https://wa.me/549${phone.replace(/\D/g, "")}`;
}

export function ProfesionalDetailContent({
  clinicId,
  initialProfessional,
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
  const location = professional
    ? getPublicProfessionalLocation(professional)
    : null;
  const isVerified = professional
    ? isVerifiedPublicProfessional(professional)
    : false;

  return (
    <PublicLayout>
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
          <h1 id="professional-detail-page-title">Perfil profesional</h1>
        </div>
      </section>

      <section className="public-soft-canvas public-section">
        {state.status === "loading" ? (
          <p className="public-note">Cargando detalle del perfil profesional...</p>
        ) : null}

        {state.status === "error" ? (
          <p className="public-note">
            No se pudo cargar el perfil profesional solicitado. Vuelva a la
            búsqueda e intente nuevamente.
          </p>
        ) : null}

        {state.status === "success" && professional ? (
          <article aria-labelledby="professional-detail-title">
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
                <h2 id="professional-detail-title" className="public-title">
                  {professional.displayName}
                </h2>
                {location ? <p className="public-lead">{location}</p> : null}
                {isVerified ? (
                  <span className="public-chip">Perfil verificado</span>
                ) : null}
                {professional.aboutText ? (
                  <p className="public-lead">{professional.aboutText}</p>
                ) : null}
              </div>
            </div>

            <div className="public-duo">
              <div className="public-profile-sections">
                <section aria-labelledby="professional-vetneb-relationship-heading">
                  <h2 id="professional-vetneb-relationship-heading" className="public-subtitle">
                    Relación con VETNEB
                  </h2>
                  <p className="public-copy-block">
                    Esta clínica trabaja con VETNEB para estudios de anatomía patológica veterinaria.
                  </p>
                </section>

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
              </div>

              <div className="public-profile-sections">
                <section aria-labelledby="professional-contact-heading">
                  <h2 id="professional-contact-heading" className="public-subtitle">
                    Responsable y contacto
                  </h2>
                  <dl className="public-data">
                    <div>
                      <dt>Responsable / perfil</dt>
                      <dd>{professional.displayName}</dd>
                    </div>
                    {professional.email ? (
                      <div>
                        <dt>Email</dt>
                        <dd>
                          <PublicExternalControl
                            href={`mailto:${professional.email}`}
                            target="_self"
                            className="public-text-link"
                            aria-label={`Enviar email a ${professional.displayName}`}
                          >
                            {professional.email}
                          </PublicExternalControl>
                        </dd>
                      </div>
                    ) : null}
                    {professional.phone ? (
                      <div>
                        <dt>Teléfono</dt>
                        <dd>
                          <PublicExternalControl
                            href={buildWhatsAppHref(professional.phone)}
                            target="_blank"
                            className="public-text-link"
                            aria-label={`Contactar por teléfono a ${professional.displayName}`}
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
                          >
                            Ver ubicación en mapa
                          </PublicExternalControl>
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </section>
              </div>
            </div>
          </article>
        ) : null}
      </section>
    </PublicLayout>
  );
}
