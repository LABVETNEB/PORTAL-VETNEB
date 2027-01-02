import assert from "node:assert/strict";
import test from "node:test";

import {
  buildProfessionalDetailHref,
  getPublicProfessionalLocation,
  isVerifiedPublicProfessional,
  parsePublicProfessionalClinicId,
  summarizePublicProfessional,
} from "../../../../frontend/src/lib/public-professionals.ts";
import {
  EMPTY_ATTENTION,
  getOpenLabel,
  getScheduleRows,
} from "../../../../frontend/src/lib/clinic-attention.ts";
import {
  buildMapLink,
  formatDistance,
  getDistanceKm,
  getMapPoint,
} from "../../../../frontend/src/lib/geolocation.ts";
import {
  findPlaces,
  getVisibleTiles,
  MAX_ZOOM,
  panView,
  zoomView,
} from "../../../../frontend/src/lib/map-location.ts";
import { buildCspDirectives } from "../../../../frontend/src/lib/security/csp-policy.ts";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";

const readSources = (name: string) =>
  buildCspDirectives().find((directive) => directive.startsWith(`${name} `))?.split(" ") ?? [];
const CONNECT_SOURCES = readSources("connect-src");
const IMAGE_SOURCES = readSources("img-src");

const PROFESIONALES_SEARCH_CONTENT_PATH =
  "frontend/src/components/public/ProfesionalesSearchContent.tsx";
const PROFESIONAL_DETAIL_CONTENT_PATH =
  "frontend/src/components/public/ProfesionalDetailContent.tsx";
const PUBLIC_PROFESSIONALS_HELPER_PATH =
  "frontend/src/lib/public-professionals.ts";
const PUBLIC_PROFESSIONALS_API_CLIENT_PATH = "frontend/src/lib/api.ts";
const PUBLIC_PROFESSIONALS_QUERY_SERVICE_PATH =
  "server/features/public-professionals/public-professionals-query-service.ts";

function extractSerializeProfessional(source: string) {
  const start = source.indexOf("export async function serializePublicProfessional(");
  assert.notEqual(start, -1, "serializePublicProfessional must exist");

  const end = source.indexOf("\nexport async function loadDefaultPublicProfessionalsQueryDeps", start);
  assert.notEqual(end, -1, "serializePublicProfessional block must be bounded");

  return source.slice(start, end);
}

test("public professionals api client keeps search and detail endpoint boundary", () => {
  const source = read(PUBLIC_PROFESSIONALS_API_CLIENT_PATH);

  assert.ok(source.includes("export async function searchPublicProfessionals("));
  assert.ok(source.includes("const query = new URLSearchParams();"));
  assert.ok(source.includes('query.set("q", params.query.trim());'));
  assert.ok(source.includes('query.set("limit", String(params.limit));'));
  assert.ok(source.includes('query.set("offset", String(params.offset));'));
  assert.ok(source.includes("const qs = query.toString();"));
  assert.ok(
    source.includes('`/api/public/professionals/search${qs ? `?${qs}` : ""}`'),
  );
  assert.ok(source.includes("export async function getPublicProfessional("));
  assert.ok(source.includes("clinicId: number,"));
  assert.ok(source.includes("`/api/public/professionals/${clinicId}`"));
});

test("public professionals UI keeps generic copy for rate-limited fetch failures", () => {
  const searchSource = read(PROFESIONALES_SEARCH_CONTENT_PATH);
  const detailSource = read(PROFESIONAL_DETAIL_CONTENT_PATH);

  assert.ok(searchSource.includes(".catch(() => {"));
  assert.ok(
    searchSource.includes(
      'setState({ status: "error", professionals: [], total: 0 });',
    ),
  );
  assert.ok(
    searchSource.includes(
      "No se pudo realizar la búsqueda. Intente nuevamente.",
    ),
  );
  assert.equal(
    searchSource.includes(
      "Demasiadas consultas al directorio público. Intente más tarde.",
    ),
    false,
  );

  assert.ok(detailSource.includes(".catch(() => {"));
  assert.ok(
    detailSource.includes('setState({ status: "error", professional: null });'),
  );
  assert.ok(
    detailSource.includes("No se pudo cargar la ficha de la clínica."),
  );
  assert.equal(
    detailSource.includes(
      "Demasiadas consultas al perfil público. Intente más tarde.",
    ),
    false,
  );

  for (const rawErrorMarker of [
    "body.message",
    "data.message",
    "json.message",
    "error.message",
    "stack",
    "RateLimit",
  ]) {
    assert.equal(searchSource.includes(rawErrorMarker), false);
    assert.equal(detailSource.includes(rawErrorMarker), false);
  }
});
test("public professionals listing renders compact cards without contact detail payload", () => {
  const source = read(PROFESIONALES_SEARCH_CONTENT_PATH);

  assert.ok(source.includes("Encuentre una veterinaria cerca de usted."));
  assert.ok(source.includes("state.professionals.map((professional) =>"));
  assert.ok(source.includes("key={professional.clinicId}"));
  assert.ok(source.includes("professional.displayName"));
  assert.ok(source.includes("professional.avatarUrl"));
  assert.ok(source.includes("professional-avatar-fallback"));
  assert.ok(source.includes("summarizePublicProfessional(professional)"));
  assert.ok(source.includes("getPublicProfessionalLocation(professional)"));
  assert.ok(source.includes("isVerifiedPublicProfessional(professional)"));
  assert.equal(source.includes("professional.aboutText"), false);
  assert.equal(source.includes("professional.email"), false);
  assert.equal(source.includes("professional.phone"), false);
  assert.equal(source.includes("professional.publicAddress"), false);
  assert.equal(source.includes("professional.mapLink"), false);
  assert.equal(source.includes("email"), false);
  assert.equal(source.includes("teléfono"), false);
  assert.equal(source.includes("Dirección"), false);
});

test("public professionals listing has stable local avatar fallback", () => {
  const source = read(PROFESIONALES_SEARCH_CONTENT_PATH);

  assert.ok(source.includes("professional-avatar-fallback"));
  assert.ok(source.includes("<SpecimenLens"));
  assert.ok(read("frontend/src/components/public/SpecimenLens.tsx").includes('aria-hidden="true"'));
  assert.equal(source.includes("https://"), false);
});

test("public professionals card navigation opens detail resolved by clinic id", () => {
  const searchSource = read(PROFESIONALES_SEARCH_CONTENT_PATH);
  const detailSource = read(PROFESIONAL_DETAIL_CONTENT_PATH);

  assert.ok(searchSource.includes("buildProfessionalDetailHref("));
  assert.ok(searchSource.includes("professional.clinicId"));
  assert.ok(searchSource.includes("Ver la ficha de"));
  assert.ok(detailSource.includes("parsePublicProfessionalClinicId(clinicId)"));
  assert.ok(detailSource.includes("getPublicProfessional(parsedClinicId"));
  assert.ok(detailSource.includes('{ cache: "no-store" }'));
  assert.ok(detailSource.includes("professional.specialtyText"));
  assert.ok(detailSource.includes("professional.servicesText"));
  assert.ok(detailSource.includes("professional.aboutText"));
  assert.ok(detailSource.includes("professional.publicAddress"));
  assert.ok(detailSource.includes("professional.mapLink"));
});

test("public professionals detail identity stays isolated for similar clinics", () => {
  const clinicA = {
    clinicId: 701,
    specialtyText: "Dermatopatologia veterinaria compartida",
    servicesText: "Biopsias cutaneas con informe exclusivo Rosario A",
    locality: "Rosario",
    country: "Argentina",
    profileQualityScore: 82,
  };
  const clinicB = {
    clinicId: 702,
    specialtyText: "Dermatopatologia veterinaria compartida",
    servicesText: "Biopsias cutaneas con informe exclusivo Rosario B",
    locality: "Rosario",
    country: "Argentina",
    profileQualityScore: 83,
  };
  const searchSource = read(PROFESIONALES_SEARCH_CONTENT_PATH);
  const detailSource = read(PROFESIONAL_DETAIL_CONTENT_PATH);

  assert.equal(buildProfessionalDetailHref(clinicA.clinicId), "/profesionales/701");
  assert.equal(buildProfessionalDetailHref(clinicB.clinicId), "/profesionales/702");
  assert.equal(parsePublicProfessionalClinicId("701"), 701);
  assert.equal(parsePublicProfessionalClinicId("702"), 702);
  assert.equal(parsePublicProfessionalClinicId("2147483647"), 2147483647);
  for (const value of ["2147483648", "0", "-1", "1.5", "no-valido", "0123", "0x7b", "1e2", "+5", " 5", "5.0", ""]) {
    assert.equal(parsePublicProfessionalClinicId(value), null, value);
  }
  assert.equal(getPublicProfessionalLocation(clinicA), "Rosario");
  assert.equal(getPublicProfessionalLocation({ ...clinicA, country: "Uruguay" }), "Rosario, Uruguay");
  assert.equal(
    getPublicProfessionalLocation({
      ...clinicA,
      locality: "VILLA DEL ROSARIO, CORDOBA",
      attention: { ...EMPTY_ATTENTION, province: "Córdoba" },
    }),
    "Villa del Rosario, Córdoba",
  );
  assert.equal(isVerifiedPublicProfessional(clinicA), true);
  assert.ok(summarizePublicProfessional(clinicA)?.includes("Rosario A"));
  assert.equal(summarizePublicProfessional(clinicA)?.includes("Rosario B"), false);
  assert.ok(summarizePublicProfessional(clinicB)?.includes("Rosario B"));
  assert.equal(summarizePublicProfessional(clinicB)?.includes("Rosario A"), false);
  assert.equal(searchSource.includes("key={index}"), false);
  assert.equal(searchSource.includes("selectedProfessional"), false);
  assert.ok(detailSource.includes("getPublicProfessional(parsedClinicId"));
});

test("public professionals UI and API contracts avoid private public-surface leaks", () => {
  const publicUiSource = [
    read(PROFESIONALES_SEARCH_CONTENT_PATH),
    read(PROFESIONAL_DETAIL_CONTENT_PATH),
    read(PUBLIC_PROFESSIONALS_HELPER_PATH),
  ].join("\n");
  const serializePublicProfessional = extractSerializeProfessional(
    read(PUBLIC_PROFESSIONALS_QUERY_SERVICE_PATH),
  );
  const forbiddenPublicUiMarkers = [
    "avatarStoragePath",
    "storagePath",
    "storage_path",
    "downloadUrl",
    "previewUrl",
    "sessionToken",
    "tokenHash",
    "admin_session_id",
    "app_session_id",
    "particular_session_id",
    "dangerouslySetInnerHTML",
    "<script",
    "onclick=",
  ];

  for (const marker of forbiddenPublicUiMarkers) {
    assert.equal(
      publicUiSource.includes(marker),
      false,
      `public UI should not expose ${marker}`,
    );
  }

  assert.ok(serializePublicProfessional.includes("avatarUrl"));
  assert.equal(serializePublicProfessional.includes("avatarStoragePath:"), false);
  assert.equal(serializePublicProfessional.includes("storagePath"), false);
  assert.equal(serializePublicProfessional.includes("token"), false);
  assert.equal(serializePublicProfessional.includes("cookie"), false);
});

test("map helpers move the point, cover the view and search the street inside its town", async () => {
  const view = { center: { lat: -32.4135, lng: -63.2483 }, zoom: 18 };
  const back = panView(panView(view, 120, -80), -120, 80);
  assert.ok(Math.abs(back.center.lat - view.center.lat) < 1e-9);
  assert.ok(Math.abs(back.center.lng - view.center.lng) < 1e-9);
  assert.equal(zoomView(view, 9).zoom, MAX_ZOOM);

  const tiles = getVisibleTiles(view, 500, 300);
  assert.ok(Math.min(...tiles.map((tile) => tile.left)) <= 0);
  assert.ok(Math.max(...tiles.map((tile) => tile.left + 256)) >= 500);
  assert.ok(Math.min(...tiles.map((tile) => tile.top)) <= 0);
  assert.ok(Math.max(...tiles.map((tile) => tile.top + 256)) >= 300);
  for (const { origin } of tiles.map((tile) => new URL(tile.url))) {
    assert.ok(IMAGE_SOURCES.includes(origin), `${origin} is not in img-src`);
  }

  const urls: URL[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    urls.push(url);
    return Response.json(
      url.pathname.endsWith("/direcciones")
        ? { direcciones: [{ nomenclatura: "sin coordenadas", ubicacion: { lat: null, lon: null } }] }
        : {
            localidades: [
              { nombre: "Villa María", provincia: { nombre: "Buenos Aires" }, centroide: { lat: -34.88, lon: -60.34 } },
              { nombre: "Villa María", provincia: { nombre: "Córdoba" }, centroide: { lat: -32.41, lon: -63.24 } },
            ],
          },
    );
  };

  try {
    const places = await findPlaces("San Martín 500, Villa María", "Villa María");
    assert.deepEqual(places.map((place) => place.label), ["Villa María, Buenos Aires", "Villa María, Córdoba"]);
    assert.deepEqual(await findPlaces("San Martín 500", ""), []);
    assert.deepEqual(
      urls.map((url) => [url.searchParams.get("direccion"), url.searchParams.get("localidad")]),
      [["San Martín 500", "Villa María"], [null, null]],
    );
    for (const { origin } of urls) assert.ok(CONNECT_SOURCES.includes(origin), `${origin} is not in connect-src`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the map styles keep street numbers and veterinary clinics, and only the tiles are external", () => {
  for (const theme of ["light", "dark"]) {
    const source = read(`frontend/public/map/style-${theme}.json`);
    const style = JSON.parse(source) as {
      sprite: string;
      glyphs?: string;
      layers: Array<{ id: string; layout?: Record<string, unknown> }>;
    };
    const ids = style.layers.map((layer) => layer.id);

    assert.deepEqual(source.match(/https?:\/\/[^"\s]+/g), ["https://tiles.openfreemap.org/planet"]);
    assert.ok(CONNECT_SOURCES.includes("https://tiles.openfreemap.org"));
    assert.equal(style.sprite, `/map/sprite-${theme}`);
    // Without glyphs MapLibre writes with the font of the page.
    assert.equal(style.glyphs, undefined);
    for (const { id, layout } of style.layers) {
      if (layout?.["text-field"]) assert.deepEqual(layout["text-font"], ["Inter", "sans-serif"], id);
    }
    // MapLibre gives room to the last layers first: a number never hides a street name.
    assert.ok(ids.includes("house-number"));
    assert.ok(ids.indexOf("house-number") < ids.indexOf("road-name-minor"));
    assert.equal(ids.at(-1), "veterinary");
  }
});

test("nearby helpers measure, label and build a point the server can read back", () => {
  const obelisco = { lat: -34.6037, lng: -58.3816 };
  const cordoba = { lat: -31.4201, lng: -64.1888 };

  assert.equal(Math.round(getDistanceKm(obelisco, cordoba)), 647);
  assert.equal(getDistanceKm(obelisco, obelisco), 0);
  assert.deepEqual([0.4, 3.44, 25.6].map(formatDistance), [
    "a menos de 1 km",
    "a 3,4 km",
    "a 26 km",
  ]);
  assert.equal(buildMapLink(cordoba), "https://www.google.com/maps?q=-31.420100,-64.188800");
  assert.deepEqual(getMapPoint(buildMapLink(cordoba)), cordoba);
  assert.equal(getMapPoint("https://maps.app.goo.gl/abc123"), null);
});

test("the guide says in Argentina time whether a clinic is open", () => {
  const attention = {
    ...EMPTY_ATTENTION,
    openingHours: [
      { day: 1, open: "08:00", close: "12:00" },
      { day: 1, open: "16:00", close: "20:00" },
      { day: 7, open: "20:00", close: "02:00" },
    ],
  };
  // 2026-12-28 is a Monday; Argentina is three hours behind UTC.
  const label = (utc: string) => getOpenLabel(attention, new Date(utc))?.label;

  assert.equal(label("2026-12-28T11:00:00Z"), "Abierto hasta las 12:00");
  assert.equal(label("2026-12-28T15:00:00Z"), "Cerrado ahora");
  assert.equal(label("2026-12-28T22:59:00Z"), "Abierto hasta las 20:00");
  assert.equal(label("2026-12-28T02:00:00Z"), "Abierto hasta las 02:00", "Sunday night");
  assert.equal(label("2026-12-28T04:59:00Z"), "Abierto hasta las 02:00", "after midnight");
  assert.equal(label("2026-12-28T05:00:00Z"), "Cerrado ahora");
  assert.equal(getOpenLabel(EMPTY_ATTENTION, new Date()), null);
  assert.equal(getOpenLabel(undefined, new Date()), null);
  assert.equal(getOpenLabel({ ...attention, isOpen24h: true }, new Date())?.label, "Guardia 24 h");
});

test("the weekly schedule groups the days with the same hours", () => {
  const weekdays = [1, 2, 3, 4, 5].flatMap((day) => [
    { day, open: "08:00", close: "12:00" },
    { day, open: "16:00", close: "20:00" },
  ]);

  assert.deepEqual(getScheduleRows([...weekdays, { day: 6, open: "09:00", close: "13:00" }]), [
    { days: "Lunes a viernes", hours: "08:00 a 12:00 y 16:00 a 20:00" },
    { days: "Sábado", hours: "09:00 a 13:00" },
    { days: "Domingo", hours: "Cerrado" },
  ]);
});
