"use client";

import { useEffect, useRef } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { MapView } from "@/lib/map-location";
import { loadMapLibre, loadMapStyle } from "@/lib/maplibre-client";

const LOAD_TIMEOUT_MS = 10_000;
const ZOOM_ANIMATION_MS = 200;

/** MapLibre counts zoom over 512 px tiles; `MapView` counts it over 256 px ones. */
const toCamera = ({ center, zoom }: MapView) => ({ center, zoom: zoom - 1 });

type ClinicLocationVectorMapProps = {
  view: MapView;
  onFail: () => void;
};

/** Only draws `view`: the gestures stay with the surface above it. */
export function ClinicLocationVectorMap({ view, onFail }: ClinicLocationVectorMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const latestView = useRef(view);

  useEffect(() => {
    const element = container.current;
    if (!element) return;

    const request = new AbortController();
    const fail = () => {
      if (!request.signal.aborted) onFail();
    };
    const timer = window.setTimeout(fail, LOAD_TIMEOUT_MS);

    async function draw(target: HTMLDivElement) {
      const [library, style] = await Promise.all([loadMapLibre(), loadMapStyle(request.signal)]);
      if (request.signal.aborted) return;

      const created = new library.Map({
        container: target,
        style,
        ...toCamera(latestView.current),
        interactive: false,
        attributionControl: false,
      });
      map.current = created;
      created.on("error", fail);
      created.on("webglcontextlost", fail);
      created.once("load", () => window.clearTimeout(timer));
    }

    draw(element).catch(fail);

    return () => {
      request.abort();
      window.clearTimeout(timer);
      map.current?.remove();
      map.current = null;
    };
  }, [onFail]);

  useEffect(() => {
    const zoomChange = Math.abs(view.zoom - latestView.current.zoom);
    latestView.current = view;

    if (zoomChange === 1) {
      map.current?.easeTo({ ...toCamera(view), duration: ZOOM_ANIMATION_MS });
    } else {
      map.current?.jumpTo(toCamera(view));
    }
  }, [view]);

  return (
    <div
      ref={container}
      className="pointer-events-none absolute inset-0 overflow-hidden [&_canvas]:absolute [&_canvas]:inset-0"
    />
  );
}
