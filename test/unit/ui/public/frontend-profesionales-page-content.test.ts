import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";
import { descendants, evaluate, parseTsx } from "../dashboard/dashboard-source-oracle.ts";

const PROFESIONALES_PAGE_PATH = "frontend/src/app/profesionales/page.tsx";
const PROFESIONALES_SEARCH_CONTENT_PATH =
  "frontend/src/components/public/ProfesionalesSearchContent.tsx";
const PROFESIONAL_DETAIL_CONTENT_PATH =
  "frontend/src/components/public/ProfesionalDetailContent.tsx";
const PROFESIONALES_DETAIL_PAGE_PATH =
  "frontend/src/app/profesionales/[clinicId]/page.tsx";
const API_PATH = "frontend/src/lib/api.ts";

test("profesionales page defines metadata and delegates to search content", () => {
  const source = read(PROFESIONALES_PAGE_PATH);

  assert.ok(source.includes('import type { Metadata } from "next";'));
  assert.ok(source.includes('import { ProfesionalesSearchContent } from "@/components/public/ProfesionalesSearchContent";'));
  assert.ok(source.includes('import { createPageMetadata, getProfessionalsPageJsonLd } from "@/lib/seo";'));
  assert.ok(source.includes("export const metadata: Metadata = createPageMetadata("));
  assert.ok(source.includes('"Veterinarias cerca de usted: horarios, guardia y especialistas"'));
  assert.ok(source.includes('"Guía de clínicas veterinarias verificadas en Argentina.'));
  assert.ok(source.includes('"/profesionales"'));
  assert.equal(source.includes("Suspense"), false, "the clinics must be readable without JavaScript");
  assert.ok(source.includes("<ProfesionalesSearchContent initialListing={initialListing} cities={cities} />"));
});

test("profesionales search content is framed as a guide for pet owners", () => {
  const source = read(PROFESIONALES_SEARCH_CONTENT_PATH);

  assert.ok(source.includes('"use client";'));
  assert.ok(source.includes('import { PublicLayout } from "@/components/layout/PublicLayout";'));
  assert.ok(source.includes("<PublicLayout showFaq={false}>"));
  assert.ok(source.includes("Encuentre una veterinaria cerca de usted."));
  assert.ok(source.includes("Clínicas y especialistas verificados, con horarios, guardia y contacto directo."));
  assert.ok(source.includes("¿Qué necesita su mascota?"));
  assert.ok(source.includes("VETNEB verifica cada clínica que aparece en esta guía."));
  assert.ok(source.includes('placeholder="Ciudad, especialidad o nombre"'));
  assert.ok(source.includes('aria-label="Buscar una clínica veterinaria"'));
  assert.equal(source.includes("laboratorio"), false);
  assert.ok(source.includes('type="search"'));
  assert.equal(source.includes("minLength"), false);
  assert.equal(source.includes("minlength"), false);
  assert.ok(source.includes('name="q"'));
  assert.equal(source.includes("Herramientas para el profesional"), false);
  assert.equal(source.includes("Especialidades atendidas"), false);
  assert.equal(source.includes("const benefits = ["), false);
  assert.equal(source.includes("const specialties = ["), false);
});

test("profesionales public copy avoids marketplace and commercial directory language", () => {
  const source = read(PROFESIONALES_SEARCH_CONTENT_PATH);
  const forbiddenVisibleCopy = [
    "marketplace",
    "directorio",
    "reviews",
    "reseñas",
    "opiniones",
    "ranking",
    "calificaciones",
    "estrellas",
    "telemedicina",
    "reservas online",
    "directorio de veterinarios",
    "encontrá al mejor veterinario",
    "mejores veterinarios",
    "buscá veterinario",
    "busca veterinario",
    "anuncios",
    "publicidad paga",
    "destacados",
  ];

  for (const forbidden of forbiddenVisibleCopy) {
    assert.equal(
      source.toLowerCase().includes(forbidden),
      false,
      `copy visible de /profesionales no debe incluir ${forbidden}`,
    );
  }
});

test("profesionales search content uses free text query and approximate backend search helper", () => {
  const source = read(PROFESIONALES_SEARCH_CONTENT_PATH);
  const apiSource = read(API_PATH);

  assert.ok(source.includes("useSearchParams"));
  assert.ok(source.includes("router.push(`${ROUTES.profesionales}${params.size ? `?${params}` : \"\"}`)"));
  assert.ok(source.includes("searchPublicProfessionals("));
  assert.ok(source.includes("query: currentQuery"));
  assert.ok(source.includes("limit: PUBLIC_PROFESSIONALS_PAGE_SIZE"));
  assert.ok(source.includes('{ cache: "no-store" }'));
  assert.ok(source.includes("openNow,"));
  assert.ok(source.includes("emergencies,"));
  assert.ok(source.includes("router.push(`${ROUTES.profesionales}${params.size ? `?${params}` : \"\"}`)"));
  assert.ok(apiSource.includes("export async function searchPublicProfessionals("));
  assert.ok(apiSource.includes("export async function getPublicProfessional("));
  assert.ok(apiSource.includes("q"));
  assert.ok(apiSource.includes("/api/public/professionals/search"));
  assert.ok(apiSource.includes("/api/public/professionals/${clinicId}"));
});

test("TEST-GLOBAL-08 G06-P07 kills M-P07 when a later spread clears the typed search query", () => {
  const source = read(PROFESIONALES_SEARCH_CONTENT_PATH);
  const request = (candidate: string) => {
    const [call] = descendants(parseTsx(candidate, PROFESIONALES_SEARCH_CONTENT_PATH), ts.isCallExpression)
      .filter((node) => node.expression.getText() === "searchPublicProfessionals");
    assert.ok(call, "searchPublicProfessionals must be called");
    return evaluate(call.arguments[0], {
      currentQuery: "Cardiología",
      nearbyPoint: null,
      citySlug: "rosario-santa-fe",
      openNow: true,
      emergencies: false,
      offset: 0,
      PUBLIC_PROFESSIONALS_PAGE_SIZE: 12,
    });
  };

  const conditions = { near: null, city: "rosario-santa-fe", openNow: true, emergencies: false };

  assert.deepEqual(request(source), {
    ...conditions,
    query: "Cardiología",
    limit: 12,
    offset: 0,
  });
  const mutant = source.replace(
    "query: currentQuery,",
    "query: currentQuery, ...{ query: \"\" },",
  );
  assert.notEqual(mutant, source, "M-P07 must be applicable");
  assert.deepEqual(request(mutant), {
    ...conditions,
    query: "",
    limit: 12,
    offset: 0,
  }, "M-P07 sends an empty search query");
});

test("profesionales search content renders compact professional result cards", () => {
  const source = read(PROFESIONALES_SEARCH_CONTENT_PATH);

  assert.ok(source.includes("state.professionals.map((professional) =>"));
  assert.ok(source.includes("professional.displayName"));
  assert.ok(source.includes("professional.avatarUrl"));
  assert.ok(source.includes("professional-avatar-fallback"));
  assert.ok(source.includes("getPublicProfessionalLocation(professional)"));
  assert.ok(source.includes("summarizePublicProfessional(professional)"));
  assert.ok(source.includes("isVerifiedPublicProfessional(professional)"));
  assert.ok(source.includes("buildProfessionalDetailHref("));
  assert.ok(source.includes("professional.clinicId"));
  assert.ok(source.includes("Ver la ficha de"));
  assert.equal(/<a\b/.test(source), false);
  assert.equal(source.includes("professional.aboutText"), false);
  assert.equal(source.includes("professional.email"), false);
  assert.equal(source.includes("professional.phone"), false);
  assert.equal(source.includes("professional.publicAddress"), false);
  assert.equal(source.includes("professional.mapLink"), false);
  assert.equal(source.includes("email"), false);
  assert.equal(source.includes("teléfono"), false);
  assert.equal(source.includes("Dirección"), false);
  assert.equal(source.includes("<PublicExternalControl"), false);
  assert.equal(source.includes("mailto:${professional.email}"), false);
  assert.equal(source.includes("https://wa.me/549"), false);
});

test("profesionales detail route renders selected professional data", () => {
  const pageSource = read(PROFESIONALES_DETAIL_PAGE_PATH);
  const detailSource = read(PROFESIONAL_DETAIL_CONTENT_PATH);

  assert.ok(pageSource.includes("ProfesionalDetailContent"));
  assert.ok(pageSource.includes("initialProfessional={professional}"));
  assert.ok(read("frontend/src/lib/public-guide-server.ts").includes("headers: pickClientIpHeaders(await headers())"));
  assert.ok(pageSource.includes("/profesionales/${encodeURIComponent(clinicId)}"));
  assert.ok(detailSource.includes("parsePublicProfessionalClinicId(clinicId)"));
  assert.ok(detailSource.includes("getPublicProfessional(parsedClinicId"));
  assert.ok(detailSource.includes("professional.displayName"));
  assert.ok(detailSource.includes("professional.aboutText"));
  assert.ok(detailSource.includes("professional.specialtyText"));
  assert.ok(detailSource.includes("professional.servicesText"));
  assert.ok(detailSource.includes("Trabaja con VETNEB, el laboratorio de patología veterinaria que verifica las"));
  for (const section of ["Horarios", "Equipo", "Urgencias", "En feriados, confirme el horario con la clínica."]) {
    assert.ok(detailSource.includes(section), section);
  }
  assert.ok(detailSource.includes("professional.publicAddress"));
  assert.ok(detailSource.includes("professional.mapLink"));
  assert.ok(detailSource.includes("mailto:${professional.email}"));
  assert.ok(detailSource.includes("buildWhatsAppHref(professional.phone)"));
  assert.ok(detailSource.includes("Ver ubicación en mapa"));
  assert.equal(/<a\b/.test(detailSource), false);
});

test("profesionales page remains public and avoids private route literals", () => {
  const pageSource = read(PROFESIONALES_PAGE_PATH);
  const contentSource = read(PROFESIONALES_SEARCH_CONTENT_PATH);
  const detailSource = read(PROFESIONAL_DETAIL_CONTENT_PATH);
  const combined = [pageSource, contentSource, detailSource].join("\n");
  const forbiddenPublicUiMarkers = [
    "storagePath",
    "signedUrl",
    "token",
    "cookie",
    "session",
    "service_role",
  ];

  assert.equal(combined.includes('"/dashboard"'), false);
  assert.equal(combined.includes("admin_session_id"), false);

  for (const marker of forbiddenPublicUiMarkers) {
    assert.equal(
      combined.includes(marker),
      false,
      `UI pública de profesionales no debe exponer ${marker}`,
    );
  }
});
