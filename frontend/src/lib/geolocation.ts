export type GeoPoint = { lat: number; lng: number };

const POSITION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15_000,
  // Always a fresh one: retrying after a rough position must not get it back.
  maximumAge: 0,
};

/** Asks the browser for the position. Call it from a click only: it opens the permission prompt. */
export function getCurrentPosition(): Promise<GeoPoint & { accuracyMeters: number }> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Geolocation is not available"));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({
          lat: coords.latitude,
          lng: coords.longitude,
          accuracyMeters: coords.accuracy,
        }),
      reject,
      POSITION_OPTIONS,
    );
  });
}

export function isPermissionDenied(error: unknown) {
  return (error as GeolocationPositionError | undefined)?.code === 1;
}

export function getDistanceKm(from: GeoPoint, to: GeoPoint) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const a =
    Math.sin(radians(to.lat - from.lat) / 2) ** 2 +
    Math.cos(radians(from.lat)) *
      Math.cos(radians(to.lat)) *
      Math.sin(radians(to.lng - from.lng) / 2) ** 2;

  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function formatDistance(km: number) {
  if (km < 1) {
    return "a menos de 1 km";
  }

  return `a ${km.toLocaleString("es-AR", { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
}

export function buildMapLink({ lat, lng }: GeoPoint) {
  return `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/** Mirrors MAP_POINT_SQL in the public-professionals repository. */
const MAP_POINT_PATTERNS = [
  /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  /[?&](?:q|query|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i,
  /[?&]mlat=(-?\d{1,2}\.\d+)&mlon=(-?\d{1,3}\.\d+)/,
];

export function getMapPoint(mapLink: string): GeoPoint | null {
  for (const pattern of MAP_POINT_PATTERNS) {
    const match = pattern.exec(mapLink);
    if (match) return { lat: Number(match[1]), lng: Number(match[2]) };
  }

  return null;
}
