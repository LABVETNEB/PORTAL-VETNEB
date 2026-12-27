"use client";

import { useEffect, useState } from "react";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";
import { SpecimenInkCanvas } from "@/components/public/SpecimenInkCanvas";
import { getPublicPricing, type PublicPricingCategory } from "@/lib/api";
import { HERO_INK } from "@/lib/public-ink-palettes";
import {
  getCachedPublicPricingSnapshot,
  setCachedPublicPricingSnapshot,
} from "@/lib/public-pricing-cache";

const CATEGORY_PRIORITY = new Map<string, number>([
  ["CITOLOGÍAS", 0],
  ["HISTOPATOLOGÍAS", 1],
]);

type PricingState =
  | { status: "loading"; categories: PublicPricingCategory[] }
  | { status: "success"; categories: PublicPricingCategory[] }
  | { status: "error"; categories: PublicPricingCategory[] };

function normalizePriceLabel(priceLabel: string | null | undefined): string {
  const normalizedPriceLabel = priceLabel?.trim();
  return normalizedPriceLabel ? normalizedPriceLabel : "Consultar";
}

function hasPricingItems(categories: PublicPricingCategory[]): boolean {
  return categories.some((category) => category.items.length > 0);
}

function hasConsultarItems(categories: PublicPricingCategory[]): boolean {
  return categories.some((cat) =>
    cat.items.some((item) => normalizePriceLabel(item.priceLabel) === "Consultar"),
  );
}

function toSemanticId(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "categoria"
  );
}

function sortPricingCategories(
  categories: PublicPricingCategory[],
): PublicPricingCategory[] {
  return categories
    .map((category, index) => ({ category, index }))
    .sort((a, b) => {
      const aPriority = CATEGORY_PRIORITY.get(a.category.category);
      const bPriority = CATEGORY_PRIORITY.get(b.category.category);

      if (aPriority !== undefined && bPriority !== undefined) {
        return aPriority - bPriority;
      }

      if (aPriority !== undefined) {
        return -1;
      }

      if (bPriority !== undefined) {
        return 1;
      }

      return a.index - b.index;
    })
    .map((entry) => entry.category);
}

function PricingSkeletonGrid() {
  return (
    <div data-pricing-skeleton="true">
      <p className="sr-only">Cargando precios disponibles...</p>
      <div className="public-grid" aria-hidden="true">
        {[0, 1].map((i) => (
          <div key={i} className="public-card">
            <div className="clinical-skeleton h-12 w-2/3 rounded-xl" />
            {[0, 1, 2, 3].map((j) => (
              <div key={j} className="clinical-skeleton mt-5 h-10 w-full rounded-xl" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PreciosContent() {
  const [state, setState] = useState<PricingState>({
    status: "loading",
    categories: [],
  });

  useEffect(() => {
    let isCurrent = true;

    async function loadPricing() {
      try {
        const cachedSnapshot = getCachedPublicPricingSnapshot();
        const pricingSnapshot =
          cachedSnapshot ??
          (await getPublicPricing(
            { cache: "no-store" },
            { throwOnError: true },
          ));

        if (!cachedSnapshot && pricingSnapshot.success) {
          setCachedPublicPricingSnapshot(pricingSnapshot);
        }

        if (!isCurrent) {
          return;
        }

        setState({
          status: "success",
          categories: sortPricingCategories(pricingSnapshot.categories),
        });
      } catch {
        if (!isCurrent) {
          return;
        }

        setState({ status: "error", categories: [] });
      }
    }

    void loadPricing();

    return () => {
      isCurrent = false;
    };
  }, []);

  const pricingCategories = state.categories;
  const pricingLoadError = state.status === "error";

  return (
    <PublicLayout>
      <section
        className="public-secondary-hero-surface public-ink-hero"
        aria-labelledby="pricing-page-title"
      >
        <SpecimenInkCanvas {...HERO_INK.precios} />
        <div className="public-ink-hero-text">
          <p className="public-ink-hero-kicker">Histopatología · Citología</p>
          <h1 id="pricing-page-title">Lista de precios</h1>
          <p className="public-ink-hero-lead">
            Valores de referencia para la coordinación de estudios
            anatomopatológicos. Los estudios sin valor definido se coordinan
            por contacto.
          </p>
          <div className="public-actions">
            <PublicRouteControl
              href="/contacto"
              variant="bare"
              className="public-pill public-pill-light"
            >
              Consultar por un estudio
              <PublicPillArrow />
            </PublicRouteControl>
          </div>
        </div>
      </section>

      <section className="public-section" aria-labelledby="pricing-catalog-heading">
        <h2 id="pricing-catalog-heading" className="sr-only">
          Catálogo público de precios por categoría
        </h2>

        {state.status === "loading" ? (
          <PricingSkeletonGrid />
        ) : pricingLoadError ? (
          <p role="alert" className="public-note">
            No se pudieron cargar los precios. Intente nuevamente.
          </p>
        ) : hasPricingItems(pricingCategories) ? (
          <>
            <div className="public-included">
              <p className="public-subtitle">Incluido en cada estudio</p>
              <ul className="public-feature-list">
                {[
                  "Informe diagnóstico digital",
                  "Acceso al portal para consulta del caso",
                  "Seguimiento disponible según complejidad del caso",
                ].map((value) => (
                  <li key={value}>{value}</li>
                ))}
              </ul>
            </div>

            <div className="public-grid">
              {pricingCategories.map((category) => {
                const categoryHeadingId = `pricing-category-${toSemanticId(category.category)}`;

                return (
                  <article
                    key={category.category}
                    aria-labelledby={categoryHeadingId}
                    className="public-card"
                  >
                    <h3 id={categoryHeadingId} className="public-subtitle">
                      {category.category}
                    </h3>

                    <div className="public-price-list">
                      {category.items.map((item) => (
                        <div key={item.id} className="public-price">
                          <p>{item.studyName}</p>
                          <p className="public-price-value">
                            {normalizePriceLabel(item.priceLabel)}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="public-actions">
                      <PublicRouteControl
                        href="/contacto"
                        variant="bare"
                        className="public-pill"
                      >
                        Consultar este estudio
                        <PublicPillArrow />
                      </PublicRouteControl>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        ) : (
          <p className="public-note">No hay precios disponibles.</p>
        )}
      </section>

      {hasConsultarItems(pricingCategories) && (
        <section
          className="public-section public-section-mint"
          aria-labelledby="pricing-consult-heading"
        >
          <h2 id="pricing-consult-heading" className="public-title">
            Estudios con valor a Consultar
          </h2>
          <p className="public-lead">
            El precio depende de la complejidad, las tinciones especiales
            requeridas o la coordinación previa con el laboratorio.
          </p>
          <div className="public-actions">
            <PublicRouteControl
              href="/contacto"
              variant="bare"
              className="public-pill"
            >
              Coordinar por contacto
              <PublicPillArrow />
            </PublicRouteControl>
          </div>
        </section>
      )}
    </PublicLayout>
  );
}
