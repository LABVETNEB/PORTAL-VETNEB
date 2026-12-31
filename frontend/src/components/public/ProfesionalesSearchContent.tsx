"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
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
  countGuideEvent,
  searchPublicProfessionals,
  type PublicDirectoryCity,
  type PublicProfessional,
} from "@/lib/api";
import { getOpenLabel } from "@/lib/clinic-attention";
import { getCityLabel } from "@/lib/clinic-seo";
import {
  formatDistance,
  getCurrentPosition,
  getDistanceKm,
  isPermissionDenied,
  type GeoPoint,
} from "@/lib/geolocation";
import { HERO_INK } from "@/lib/public-ink-palettes";
import type { PublicListing } from "@/lib/public-guide-server";
import {
  buildCityHref,
  buildProfessionalDetailHref,
  getPublicProfessionalLocation,
  isVerifiedPublicProfessional,
  PUBLIC_PROFESSIONALS_PAGE_SIZE,
  summarizePublicProfessional,
} from "@/lib/public-professionals";
import { ROUTES } from "@/lib/routes";

const FALLBACK_IMAGES = ["perfil-1", "perfil-2", "perfil-3"] as const;

const MAX_CITY_LINKS = 60;

// In memory only, so coming back from a profile keeps the nearby results.
let lastPoint: GeoPoint | null = null;

function sortByDistance(professionals: PublicProfessional[], point: GeoPoint) {
  const distance = ({ mapPoint }: PublicProfessional) =>
    mapPoint ? getDistanceKm(point, mapPoint) : Infinity;

  return [...professionals].sort((a, b) => distance(a) - distance(b));
}

type SearchState =
  | { status: "loading"; professionals: PublicProfessional[]; total: number }
  | { status: "success"; professionals: PublicProfessional[]; total: number }
  | { status: "error"; professionals: PublicProfessional[]; total: number };

type ProfesionalesSearchContentProps = {
  /** First clinics, read by the server; null when it could not or there is a search. */
  initialListing: PublicListing | null;
  cities: PublicDirectoryCity[];
  /** Turns the guide into the page of one city. */
  city?: PublicDirectoryCity;
};

export function ProfesionalesSearchContent({
  initialListing,
  cities,
  city,
}: ProfesionalesSearchContentProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentQuery = searchParams.get("q")?.trim() ?? "";
  const openNow = searchParams.get("abierto") === "1";
  const emergencies = searchParams.get("urgencias") === "1";
  const citySlug = city?.slug;
  const [query, setQuery] = useState(currentQuery);
  const [point, setPoint] = useState(lastPoint);
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const nearbyPoint =
    !currentQuery && searchParams.get("cerca") === "1" ? point : null;
  const isListing = !currentQuery && !nearbyPoint && !openNow && !emergencies;
  const listing = isListing ? initialListing : null;
  const [state, setState] = useState<SearchState>(
    listing
      ? { status: "success", ...listing }
      : { status: "loading", professionals: [], total: 0 },
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);

  const runSearch = useCallback(
    (offset: number) =>
      searchPublicProfessionals(
        {
          query: currentQuery,
          near: nearbyPoint,
          city: citySlug,
          openNow,
          emergencies,
          limit: PUBLIC_PROFESSIONALS_PAGE_SIZE,
          offset,
        },
        { cache: "no-store" },
      ).then((snapshot) => ({
        ...snapshot,
        professionals: nearbyPoint
          ? sortByDistance(snapshot.professionals, nearbyPoint)
          : snapshot.professionals,
      })),
    [citySlug, currentQuery, emergencies, nearbyPoint, openNow],
  );
  const latestSearch = useRef(runSearch);

  useEffect(() => {
    if (citySlug) countGuideEvent({ event: "city_view", city: citySlug });
  }, [citySlug]);

  useEffect(() => {
    latestSearch.current = runSearch;
    setQuery(currentQuery);
    setMoreError(false);

    if (listing) {
      setState({ status: "success", ...listing });
      return;
    }

    let isCurrent = true;

    setState((previous) => ({
      status: "loading",
      professionals: previous.professionals,
      total: previous.total,
    }));

    runSearch(0)
      .then((snapshot) => {
        if (!isCurrent) {
          return;
        }

        setState({
          status: "success",
          professionals: snapshot.professionals,
          total: snapshot.total,
        });

        if (nearbyPoint) {
          countGuideEvent({ event: snapshot.total > 0 ? "nearby" : "nearby_empty" });
        } else if (currentQuery) {
          countGuideEvent(
            snapshot.total > 0
              ? { event: "search" }
              : { event: "search_empty", query: currentQuery },
          );
        }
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
  }, [currentQuery, listing, nearbyPoint, runSearch]);

  /** Keeps the other conditions of the search in the address. */
  function buildHref(changes: { cerca?: boolean; abierto?: boolean; urgencias?: boolean }) {
    const params = new URLSearchParams();

    if (currentQuery && !changes.cerca) params.set("q", currentQuery);
    if (changes.cerca ?? Boolean(nearbyPoint)) params.set("cerca", "1");
    if (changes.abierto ?? openNow) params.set("abierto", "1");
    if (changes.urgencias ?? emergencies) params.set("urgencias", "1");

    const path = city && !changes.cerca ? buildCityHref(city.slug) : ROUTES.profesionales;

    return `${path}${params.size ? `?${params}` : ""}`;
  }

  async function handleMore() {
    setIsLoadingMore(true);
    setMoreError(false);

    try {
      const snapshot = await runSearch(state.professionals.length);

      if (latestSearch.current === runSearch) {
        setState(({ professionals }) => ({
          status: "success",
          professionals: [
            ...professionals,
            ...snapshot.professionals.filter(
              ({ clinicId }) => !professionals.some((shown) => shown.clinicId === clinicId),
            ),
          ],
          total: snapshot.total,
        }));
      }
    } catch {
      setMoreError(latestSearch.current === runSearch);
    } finally {
      setIsLoadingMore(false);
    }
  }

  async function handleNearby() {
    setIsLocating(true);
    setLocationError(null);

    try {
      const { lat, lng } = await getCurrentPosition();
      lastPoint = { lat, lng };
      setPoint(lastPoint);
      router.push(buildHref({ cerca: true }), { scroll: false });
    } catch (error) {
      setLocationError(
        isPermissionDenied(error)
          ? "El navegador no tiene permiso para usar su ubicación. Puede escribir su localidad en el buscador."
          : "No se pudo obtener su ubicación. Puede escribir su localidad en el buscador.",
      );
    } finally {
      setIsLocating(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setLocationError(null);
    const nextQuery = query.trim();
    const params = new URLSearchParams();

    if (nextQuery) {
      params.set("q", nextQuery);
    }
    if (openNow) params.set("abierto", "1");
    if (emergencies) params.set("urgencias", "1");

    router.push(`${ROUTES.profesionales}${params.size ? `?${params}` : ""}`);
  }

  const countLabel = state.total === 1 ? "1 clínica" : `${state.total} clínicas`;

  return (
    <PublicLayout showFaq={false}>
      <section
        className="public-secondary-hero-surface public-ink-hero"
        aria-labelledby="professionals-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.profesionales} />
        <div className="public-ink-hero-text">
          <h1 id="professionals-page-title">
            {city
              ? `Veterinarias en ${getCityLabel(city)}.`
              : "Encuentre una veterinaria cerca de usted."}
          </h1>
          <p className="public-ink-hero-lead">
            {city
              ? "Horarios, guardia, especialistas y contacto directo."
              : "Clínicas y especialistas verificados, con horarios, guardia y contacto directo."}
          </p>
        </div>
      </section>

      <section
        className="public-section public-section-tint"
        aria-labelledby="professionals-search-heading"
      >
        <PublicScrollReveal variant="section">
          <div className="public-section-head">
            <h2 id="professionals-search-heading" className="public-title">
              ¿Qué necesita su mascota?
            </h2>
            <p className="public-lead">
              Escriba una ciudad, una especialidad, un servicio o el nombre de la
              clínica. VETNEB verifica cada clínica que aparece en esta guía.
            </p>
          </div>
        </PublicScrollReveal>

        <form
          className="public-search"
          aria-label="Buscar una clínica veterinaria"
          onSubmit={handleSubmit}
        >
          <label htmlFor="professional-search" className="sr-only">
            Ciudad, especialidad o nombre
          </label>
          <input
            id="professional-search"
            name="q"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ciudad, especialidad o nombre"
          />
          <button type="submit" className="public-pill">
            Buscar
            <PublicPillArrow />
          </button>
        </form>

        <div className="public-nearby">
          <button
            type="button"
            className="public-pill"
            onClick={handleNearby}
            disabled={isLocating}
          >
            {isLocating ? "Buscando su ubicación..." : "Cerca de mí"}
            <span className="public-pill-icon" aria-hidden="true">
              <MapPin />
            </span>
          </button>
          <button
            type="button"
            className="public-filter"
            aria-pressed={openNow}
            onClick={() => router.push(buildHref({ abierto: !openNow }), { scroll: false })}
          >
            Abierto ahora
          </button>
          <button
            type="button"
            className="public-filter"
            aria-pressed={emergencies}
            onClick={() => router.push(buildHref({ urgencias: !emergencies }), { scroll: false })}
          >
            Urgencias
          </button>
          <p>Sólo se envía su zona aproximada, nunca su posición exacta.</p>
        </div>

        <section
          className="public-results"
          aria-labelledby="professionals-results-heading"
          aria-live="polite"
        >
          <h2 id="professionals-results-heading" className="sr-only">
            Clínicas encontradas
          </h2>
          {locationError ? (
            <p className="clinical-alert-error public-note">{locationError}</p>
          ) : null}

          {state.status === "loading" ? (
            <p className="public-note">
              Buscando clínicas...
            </p>
          ) : null}

          {state.status === "error" ? (
            <p className="clinical-alert-error public-note">
              No se pudo realizar la búsqueda. Intente nuevamente.
            </p>
          ) : null}

          {state.status === "success" && state.professionals.length === 0 ? (
            <p className="public-note">
              {openNow || emergencies
                ? "Ninguna clínica cumple todas las condiciones. Quite un filtro para ver más opciones."
                : nearbyPoint
                  ? "No hay clínicas de la guía con su punto en el mapa a menos de 100 km. Pruebe con el nombre de una localidad."
                  : currentQuery
                    ? `No se encontraron clínicas para “${currentQuery}”. Revise la ortografía o pruebe con otra ciudad o especialidad.`
                    : "Todavía no hay clínicas publicadas."}
            </p>
          ) : null}

          {state.status === "success" && state.professionals.length > 0 ? (
            <div>
              <p className="public-results-count">
                {nearbyPoint ? (
                  <>
                    {countLabel} a menos de 100 km. Las distancias son en línea recta.
                  </>
                ) : (
                  <>
                    {countLabel}
                    {currentQuery ? ` para “${currentQuery}”` : null}
                    {city ? ` en ${getCityLabel(city)}` : null}.
                  </>
                )}
              </p>
              <div className="public-rows">
                {state.professionals.map((professional) => {
                  const location = [
                    getPublicProfessionalLocation(professional),
                    nearbyPoint && professional.mapPoint
                      ? formatDistance(getDistanceKm(nearbyPoint, professional.mapPoint))
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const summary = summarizePublicProfessional(professional);
                  const isVerified = isVerifiedPublicProfessional(professional);
                  const openLabel = getOpenLabel(professional.attention, new Date());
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
                          <p className="public-chips">
                            {openLabel ? (
                              // The minute can change between the server and the browser.
                              <span
                                className="public-chip"
                                data-open={openLabel.isOpen}
                                suppressHydrationWarning
                              >
                                {openLabel.label}
                              </span>
                            ) : null}
                            {professional.attention?.handlesEmergencies ? (
                              <span className="public-chip">Urgencias</span>
                            ) : null}
                            {isVerified ? (
                              <span className="public-chip">Clínica verificada</span>
                            ) : null}
                          </p>
                        </div>
                        <p>{summary}</p>
                        <PublicRouteControl
                          href={buildProfessionalDetailHref(
                            professional.clinicId,
                          )}
                          variant="bare"
                          aria-label={`Ver la ficha de ${professional.displayName}`}
                        >
                          <PublicPillArrow />
                        </PublicRouteControl>
                      </SpecimenReveal>
                    </article>
                  );
                })}
              </div>
              {state.total > state.professionals.length ? (
                <button
                  type="button"
                  className="public-pill public-more"
                  onClick={handleMore}
                  disabled={isLoadingMore}
                >
                  {isLoadingMore ? "Cargando..." : "Ver más clínicas"}
                  <PublicPillArrow />
                </button>
              ) : null}
              {moreError ? (
                <p className="clinical-alert-error public-note">
                  No se pudieron cargar más clínicas. Intente nuevamente.
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      </section>

      {cities.length > 0 ? (
        <section className="public-section" aria-labelledby="professionals-cities-heading">
          <h2 id="professionals-cities-heading" className="public-subtitle">
            {city ? "Veterinarias en otras ciudades" : "Veterinarias por ciudad"}
          </h2>
          <ul className="public-cities">
            {cities.slice(0, MAX_CITY_LINKS).map((entry) => (
              <li key={entry.slug}>
                <PublicRouteControl
                  href={buildCityHref(entry.slug)}
                  variant="bare"
                  className="public-text-link"
                >
                  {getCityLabel(entry)}
                </PublicRouteControl>{" "}
                <span>{entry.count}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </PublicLayout>
  );
}
