import type { PublicDirectoryCity, PublicProfessional } from "@/lib/api";
import { getMapPoint } from "./geolocation";
import {
  buildCityHref,
  buildProfessionalDetailHref,
  formatPlaceName,
  getPublicProfessionalLocation,
  summarizePublicProfessional,
} from "./public-professionals";
import { buildCanonicalUrl, SITE_URL } from "./seo";

const MAX_DESCRIPTION_LENGTH = 160;
const SCHEMA_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function getCityLabel(city: Pick<PublicDirectoryCity, "name" | "province">) {
  const name = formatPlaceName(city.name);

  return city.province && formatPlaceName(city.province) !== name
    ? `${name}, ${formatPlaceName(city.province)}`
    : name;
}

/** "Clínica Norte — Veterinaria en Rosario, Santa Fe", without repeating the word in the name. */
export function getClinicTitle(professional: PublicProfessional) {
  const location = getPublicProfessionalLocation(professional);
  const kind = /veterinari/i.test(professional.displayName) ? "" : "Veterinaria";
  const detail = [kind, location].filter(Boolean).join(kind && location ? " en " : "");

  return detail ? `${professional.displayName} — ${detail}` : professional.displayName;
}

export function getClinicDescription(professional: PublicProfessional) {
  const { attention } = professional;
  const text = [
    attention?.isOpen24h
      ? "Guardia 24 horas."
      : attention?.handlesEmergencies
        ? "Atiende urgencias."
        : null,
    summarizePublicProfessional(professional),
    "Horarios, contacto y ubicación.",
  ]
    .filter(Boolean)
    .join(" ");

  return text.length > MAX_DESCRIPTION_LENGTH ? `${text.slice(0, MAX_DESCRIPTION_LENGTH - 1).trimEnd()}…` : text;
}

function getBreadcrumb(steps: Array<{ name: string; path: string }>) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [{ name: "Inicio", path: "/" }, { name: "Veterinarias", path: "/profesionales" }, ...steps].map(
      ({ name, path }, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name,
        item: buildCanonicalUrl(path),
      }),
    ),
  };
}

/** Only what the clinic published. The photo is left out: its address expires. */
export function getClinicJsonLd(professional: PublicProfessional, city: PublicDirectoryCity | null) {
  const url = buildCanonicalUrl(buildProfessionalDetailHref(professional.clinicId));
  const { attention } = professional;
  const point = getMapPoint(professional.mapLink ?? "");
  const [locality, provinceInLocality] = (professional.locality ?? "").split(",").map(formatPlaceName);
  const allDay = { "@type": "OpeningHoursSpecification", dayOfWeek: SCHEMA_DAYS, opens: "00:00", closes: "23:59" };

  return {
    "@context": "https://schema.org",
    "@graph": [
      getBreadcrumb([
        ...(city ? [{ name: getCityLabel(city), path: buildCityHref(city.slug) }] : []),
        { name: professional.displayName, path: buildProfessionalDetailHref(professional.clinicId) },
      ]),
      {
        "@type": "VeterinaryCare",
        "@id": `${url}#clinica`,
        name: professional.displayName,
        url,
        description: professional.aboutText ?? undefined,
        telephone: professional.phone ?? undefined,
        email: professional.email ?? undefined,
        address: {
          "@type": "PostalAddress",
          streetAddress: professional.publicAddress ?? undefined,
          addressLocality: locality || undefined,
          addressRegion: attention?.province ?? (provinceInLocality || undefined),
          addressCountry: professional.country ?? undefined,
        },
        geo: point ? { "@type": "GeoCoordinates", latitude: point.lat, longitude: point.lng } : undefined,
        hasMap: professional.mapLink ?? undefined,
        openingHoursSpecification: attention?.isOpen24h
          ? [allDay]
          : attention?.openingHours.map(({ day, open, close }) => ({
              "@type": "OpeningHoursSpecification",
              dayOfWeek: SCHEMA_DAYS[day - 1],
              opens: open,
              closes: close,
            })),
        employee: attention?.staff.map(({ name, specialty }) => ({
          "@type": "Person",
          name,
          jobTitle: specialty || undefined,
        })),
      },
    ],
  };
}

export function getCityJsonLd(city: PublicDirectoryCity, professionals: PublicProfessional[]) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      getBreadcrumb([{ name: getCityLabel(city), path: buildCityHref(city.slug) }]),
      {
        "@type": "ItemList",
        numberOfItems: city.count,
        itemListElement: professionals.map(({ clinicId, displayName }, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: displayName,
          url: `${SITE_URL}${buildProfessionalDetailHref(clinicId)}`,
        })),
      },
    ],
  };
}
