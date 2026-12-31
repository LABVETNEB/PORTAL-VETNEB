import type { GeoPoint } from "./geolocation";

const TILE_SIZE = 256;
const MAX_LATITUDE = 85;
const GEOREF_URL = "https://apis.datos.gob.ar/georef/api";
const MAX_PLACES = 5;

export const MIN_ZOOM = 3;
export const MAX_ZOOM = 19;
/** From here on single streets and corners can be told apart. */
export const STREET_ZOOM = 16;

export type MapView = { center: GeoPoint; zoom: number };

export const ARGENTINA_VIEW: MapView = { center: { lat: -38.5, lng: -64 }, zoom: 4 };

const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

/** Web Mercator, in pixels of the whole world at that zoom. */
function project({ lat, lng }: GeoPoint, zoom: number) {
  const size = TILE_SIZE * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);

  return {
    x: ((lng + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

export function panView({ center, zoom }: MapView, dx: number, dy: number): MapView {
  const size = TILE_SIZE * 2 ** zoom;
  const from = project(center, zoom);
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - (2 * (from.y + dy)) / size)));

  return {
    zoom,
    center: {
      lat: clamp((latitude * 180) / Math.PI, MAX_LATITUDE),
      lng: clamp(((from.x + dx) / size) * 360 - 180, 180),
    },
  };
}

export function zoomView({ center, zoom }: MapView, step: number): MapView {
  return { center, zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom + step)) };
}

export function getVisibleTiles({ center, zoom }: MapView, width: number, height: number) {
  const middle = project(center, zoom);
  const left = middle.x - width / 2;
  const top = middle.y - height / 2;
  const count = 2 ** zoom;
  const tiles: Array<{ url: string; left: number; top: number }> = [];

  for (let y = Math.floor(top / TILE_SIZE); y * TILE_SIZE < top + height; y += 1) {
    for (let x = Math.floor(left / TILE_SIZE); x * TILE_SIZE < left + width; x += 1) {
      if (x >= 0 && y >= 0 && x < count && y < count) {
        tiles.push({
          url: `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`,
          left: Math.round(x * TILE_SIZE - left),
          top: Math.round(y * TILE_SIZE - top),
        });
      }
    }
  }

  return tiles;
}

export type FoundPlace = { label: string; view: MapView };

type GeorefPoint = { lat: number | null; lon: number | null } | null;

async function readGeoref<T>(resource: string, params: Record<string, string>): Promise<T[]> {
  const query = new URLSearchParams({ ...params, max: String(MAX_PLACES) });
  const response = await fetch(`${GEOREF_URL}/${resource}?${query}`);

  if (!response.ok) {
    throw new Error("Georef is not available");
  }

  return ((await response.json()) as Record<string, T[]>)[resource] ?? [];
}

function toPlace(label: string, point: GeorefPoint, zoom: number): FoundPlace[] {
  return point?.lat != null && point.lon != null
    ? [{ label, view: { center: { lat: point.lat, lng: point.lon }, zoom } }]
    : [];
}

/**
 * Argentina's official address service. The locality goes in its own field: written
 * inside the address it is ignored and the street is found in another province.
 */
export async function findPlaces(address: string, town: string): Promise<FoundPlace[]> {
  const street = address.split(",")[0].trim();
  const [locality, province] = town.split(",").map((part) => part.trim());
  const inProvince: Record<string, string> = province ? { provincia: province } : {};

  if (street && locality) {
    const found = await readGeoref<{ nomenclatura: string; ubicacion: GeorefPoint }>("direcciones", {
      direccion: street,
      localidad: locality,
      ...inProvince,
    });
    const places = found.flatMap((item) => toPlace(item.nomenclatura, item.ubicacion, 18));

    if (places.length > 0) return places;
  }

  if (!locality) return [];

  const towns = await readGeoref<{
    nombre: string;
    provincia: { nombre: string };
    centroide: GeorefPoint;
  }>("localidades", { nombre: locality, ...inProvince });

  return towns.flatMap((item) =>
    toPlace(`${item.nombre}, ${item.provincia.nombre}`, item.centroide, 14),
  );
}
