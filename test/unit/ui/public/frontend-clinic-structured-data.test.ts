import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const LIB = pathToFileURL(resolve(import.meta.dirname, "../../../../frontend/src/lib")).href;
const SIBLINGS = new Set(["./geolocation", "./public-professionals", "./seo", "@/lib/lab-identity"]);

// The frontend imports its siblings without an extension, which Node cannot resolve.
registerHooks({
  resolve: (specifier, context, nextResolve) =>
    nextResolve(
      context.parentURL?.startsWith(`${LIB}/`) && SIBLINGS.has(specifier)
        ? `${specifier.replace("@/lib/", "./")}.ts`
        : specifier,
      context,
    ),
});

const { getCityJsonLd, getCityLabel, getClinicDescription, getClinicJsonLd, getClinicTitle } = await import(
  `${LIB}/clinic-seo.ts`
);

const CLINIC = {
  clinicId: 7,
  displayName: "Clínica Norte",
  avatarUrl: "https://storage.example/firmada",
  specialtyText: "Cardiología",
  servicesText: null,
  email: null,
  phone: "3534123456",
  publicAddress: "San Martín 100",
  mapLink: "https://www.google.com/maps?q=-32.407500,-63.240200",
  locality: "VILLA MARIA",
  country: "ARGENTINA",
  aboutText: null,
  updatedAt: "2026-12-01T00:00:00.000Z",
  relevance: { rank: 0, similarity: 0, score: 0 },
  profileQualityScore: 90,
};
const CITY = { slug: "villa-maria-cordoba", name: "VILLA MARIA", province: "Córdoba", count: 2 };
const ATTENTION = {
  province: "Córdoba",
  openingHours: [{ day: 1, open: "08:00", close: "12:00" }],
  handlesEmergencies: true,
  isOpen24h: false,
  emergencyPhone: null,
  staff: [{ name: "Ana Prueba", specialty: "Cardiología" }],
};

const read = (value: object) => JSON.parse(JSON.stringify(value))["@graph"];

test("the title says the name and the place, without repeating what the name already says", () => {
  assert.equal(getClinicTitle(CLINIC), "Clínica Norte — Veterinaria en Villa Maria");
  assert.equal(
    getClinicTitle({ ...CLINIC, displayName: "Veterinaria Norte", attention: ATTENTION }),
    "Veterinaria Norte — Villa Maria, Córdoba",
  );
  assert.equal(getClinicDescription(CLINIC), "Cardiología Horarios, contacto y ubicación.");
  assert.ok(getClinicDescription({ ...CLINIC, attention: ATTENTION }).startsWith("Atiende urgencias."));
  assert.equal(getCityLabel(CITY), "Villa Maria, Córdoba");
  assert.equal(getCityLabel({ name: "Salta", province: "Salta" }), "Salta");
});

test("a clinic is described with what it published and nothing else", () => {
  const [breadcrumb, bare] = read(getClinicJsonLd(CLINIC, null));

  assert.deepEqual(breadcrumb.itemListElement.map(({ name }: { name: string }) => name), [
    "Inicio",
    "Veterinarias",
    "Clínica Norte",
  ]);
  assert.deepEqual(Object.keys(bare).sort(), [
    "@id",
    "@type",
    "address",
    "geo",
    "hasMap",
    "name",
    "telephone",
    "url",
  ]);
  assert.deepEqual(bare.geo, { "@type": "GeoCoordinates", latitude: -32.4075, longitude: -63.2402 });

  const [, full] = read(getClinicJsonLd({ ...CLINIC, attention: ATTENTION }, CITY));

  assert.equal(full["@type"], "VeterinaryCare");
  assert.equal(full.address.addressRegion, "Córdoba");
  assert.deepEqual(full.openingHoursSpecification, [
    { "@type": "OpeningHoursSpecification", dayOfWeek: "Monday", opens: "08:00", closes: "12:00" },
  ]);
  assert.deepEqual(full.employee, [{ "@type": "Person", name: "Ana Prueba", jobTitle: "Cardiología" }]);
  assert.equal(JSON.stringify(full).includes("firmada"), false, "a signed address expires");
});

test("a city page lists its clinics", () => {
  const [, list] = read(getCityJsonLd(CITY, [CLINIC]));

  assert.equal(list.numberOfItems, 2);
  assert.ok(list.itemListElement[0].url.endsWith("/profesionales/7"));
});
