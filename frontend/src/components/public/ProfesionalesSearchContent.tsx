"use client";

import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";
import { PublicScrollReveal } from "@/components/public/PublicScrollReveal";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { SpecimenLens } from "@/components/public/SpecimenLens";
import { SpecimenReveal } from "@/components/public/SpecimenReveal";
import {
  searchPublicProfessionals,
  type PublicProfessional,
} from "@/lib/api";
import { HERO_INK } from "@/lib/public-ink-palettes";
import {
  buildProfessionalDetailHref,
  getPublicProfessionalLocation,
  isVerifiedPublicProfessional,
  PUBLIC_PROFESSIONALS_PAGE_SIZE,
  summarizePublicProfessional,
} from "@/lib/public-professionals";
import { ROUTES } from "@/lib/routes";

const FALLBACK_IMAGES = ["perfil-1", "perfil-2", "perfil-3"] as const;

type SearchState =
  | { status: "idle"; professionals: PublicProfessional[]; total: number }
  | { status: "loading"; professionals: PublicProfessional[]; total: number }
  | { status: "success"; professionals: PublicProfessional[]; total: number }
  | { status: "error"; professionals: PublicProfessional[]; total: number };

export function ProfesionalesSearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentQuery = searchParams.get("q")?.trim() ?? "";
  const [query, setQuery] = useState(currentQuery);
  const [state, setState] = useState<SearchState>({
    status: "idle",
    professionals: [],
    total: 0,
  });

  useEffect(() => {
    setQuery(currentQuery);

    if (!currentQuery) {
      setState({ status: "idle", professionals: [], total: 0 });
      return;
    }

    let isCurrent = true;

    setState((previous) => ({
      status: "loading",
      professionals: previous.professionals,
      total: previous.total,
    }));

    searchPublicProfessionals(
      {
        query: currentQuery,
        limit: PUBLIC_PROFESSIONALS_PAGE_SIZE,
        offset: 0,
      },
      { cache: "no-store" },
    )
      .then((snapshot) => {
        if (!isCurrent) {
          return;
        }

        setState({
          status: "success",
          professionals: snapshot.professionals,
          total: snapshot.total,
        });
      })
      .catch(() => {
        if (!isCurrent) {
          return;
        }

        setState({ status: "error", professionals: [], total: 0 });
      });

    return () => {
      isCurrent = false;
    };
  }, [currentQuery]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextQuery = query.trim();
    const params = new URLSearchParams();

    if (nextQuery) {
      params.set("q", nextQuery);
    }

    router.push(`${ROUTES.profesionales}${params.size ? `?${params}` : ""}`);
  }

  return (
    <PublicLayout>
      <section
        className="public-secondary-hero-surface public-ink-hero public-ink-hero-long"
        aria-labelledby="professionals-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.profesionales} />
        <div className="public-ink-hero-text">
          <h1 id="professionals-page-title">
            Clínicas y profesionales verificados que trabajan con VETNEB.
          </h1>
          <p className="public-ink-hero-lead">
            Cada ficha fue revisada y confirmada por el laboratorio.
          </p>
        </div>
      </section>

      <section
        className="public-soft-canvas public-section"
        aria-labelledby="professionals-search-heading"
      >
        <PublicScrollReveal variant="section">
          <div className="public-section-head">
            <h2 id="professionals-search-heading" className="public-title">
              Consultar la red verificada
            </h2>
            <p className="public-lead">
              Ingrese texto libre, incluso una sola letra. La consulta
              admite coincidencias por nombre, especialidad, servicios,
              localidad, país o descripción para ubicar perfiles
              institucionales dentro de la red VETNEB.
            </p>
          </div>
        </PublicScrollReveal>

        <form
          className="public-search"
          aria-label="Consulta de la red profesional"
          onSubmit={handleSubmit}
        >
          <label htmlFor="professional-search" className="sr-only">
            Consultar profesional
          </label>
          <input
            id="professional-search"
            name="q"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Nombre, especialidad, localidad o dato operativo de la red"
          />
          <button type="submit" className="public-pill">
            Consultar
            <PublicPillArrow />
          </button>
        </form>

        <section
          className="public-results"
          aria-labelledby="professionals-results-heading"
          aria-live="polite"
        >
          <h2 id="professionals-results-heading" className="sr-only">
            Resultados de la búsqueda profesional
          </h2>
          {!currentQuery ? (
            <p className="public-note">
              Realice una consulta para revisar clínicas y profesionales
              verificados de la red VETNEB.
            </p>
          ) : null}

          {state.status === "loading" ? (
            <p className="public-note">
              Consultando la red de profesionales vinculados a VETNEB...
            </p>
          ) : null}

          {state.status === "error" ? (
            <p className="clinical-alert-error public-note">
              No se pudo realizar la búsqueda. Intente nuevamente.
            </p>
          ) : null}

          {state.status === "success" && state.professionals.length === 0 ? (
            <p className="public-note">
              No se encontraron profesionales para “{currentQuery}”. Revise
              la ortografía o pruebe otro dato de búsqueda.
            </p>
          ) : null}

          {state.status === "success" && state.professionals.length > 0 ? (
            <div>
              <p className="public-results-count">
                {state.total} resultado(s) para “{currentQuery}”. Seleccione
                un perfil para ver la ficha institucional y sus datos de
                coordinación clínica.
              </p>
              <div className="public-rows">
                {state.professionals.map((professional) => {
                  const location = getPublicProfessionalLocation(professional);
                  const summary = summarizePublicProfessional(professional);
                  const isVerified = isVerifiedPublicProfessional(professional);
                  const fallbackImage =
                    FALLBACK_IMAGES[professional.clinicId % FALLBACK_IMAGES.length];

                  return (
                    <article key={professional.clinicId}>
                      <SpecimenReveal
                        name={fallbackImage}
                        className="public-row public-row-person"
                      >
                        {professional.avatarUrl ? (
                          <Image
                            src={professional.avatarUrl}
                            alt={`Logo o avatar de ${professional.displayName}`}
                            width={88}
                            height={88}
                            className="public-avatar"
                            loading="lazy"
                            unoptimized
                          />
                        ) : (
                          <SpecimenLens
                            name={fallbackImage}
                            className="professional-avatar-fallback"
                          />
                        )}
                        <div>
                          <h3>{professional.displayName}</h3>
                          {location ? <p>{location}</p> : null}
                          {isVerified ? (
                            <span className="public-chip">Perfil verificado</span>
                          ) : null}
                        </div>
                        <p>{summary}</p>
                        <PublicRouteControl
                          href={buildProfessionalDetailHref(
                            professional.clinicId,
                          )}
                          variant="bare"
                          aria-label={`Abrir detalle del perfil ${professional.displayName}`}
                        >
                          <PublicPillArrow />
                        </PublicRouteControl>
                      </SpecimenReveal>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : null}
        </section>
      </section>
    </PublicLayout>
  );
}
