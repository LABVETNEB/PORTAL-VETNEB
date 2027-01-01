import type { StyleSpecification } from "maplibre-gl";

import { DARK_GRAY_THEME_MODE } from "./theme";

/** Its own chunk: only whoever opens the map downloads the library. */
export async function loadMapLibre() {
  const library = await import("maplibre-gl");
  library.setWorkerUrl(
    new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString(),
  );
  return library;
}

export async function loadMapStyle(signal: AbortSignal): Promise<StyleSpecification> {
  const theme = document.documentElement.dataset.theme === DARK_GRAY_THEME_MODE ? "dark" : "light";
  const response = await fetch(`/map/style-${theme}.json`, { signal });

  if (!response.ok) {
    throw new Error("The map style is not available");
  }

  const style = (await response.json()) as StyleSpecification;
  // MapLibre only takes absolute sprite addresses.
  return { ...style, sprite: new URL(String(style.sprite), window.location.origin).toString() };
}
