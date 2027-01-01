"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";
import Image from "next/image";
import { LocateFixed, MapPin, Minus, Plus, Search } from "lucide-react";
import { ClinicLocationVectorMap } from "@/components/dashboard/ClinicLocationVectorMap";
import { ModuleDialog } from "@/components/dashboard/ModuleDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getCurrentPosition, isPermissionDenied, type GeoPoint } from "@/lib/geolocation";
import {
  ARGENTINA_VIEW,
  findPlaces,
  getVisibleTiles,
  MAX_ZOOM,
  MIN_ZOOM,
  panView,
  STREET_ZOOM,
  zoomView,
  type FoundPlace,
  type MapView,
} from "@/lib/map-location";

const TAP_TOLERANCE_PX = 6;
const KEY_STEP_PX = 40;
const WHEEL_STEP = 80;
const PRECISE_METERS = 100;

const KEY_MOVES: Record<string, (view: MapView) => MapView> = {
  ArrowLeft: (view) => panView(view, -KEY_STEP_PX, 0),
  ArrowRight: (view) => panView(view, KEY_STEP_PX, 0),
  ArrowUp: (view) => panView(view, 0, -KEY_STEP_PX),
  ArrowDown: (view) => panView(view, 0, KEY_STEP_PX),
  "+": (view) => zoomView(view, 1),
  "-": (view) => zoomView(view, -1),
};

type LocationMapProps = {
  view: MapView;
  onViewChange: (change: (view: MapView) => MapView) => void;
};

/** The pin stays in the middle and the map moves under it. */
function LocationMap({ view, onViewChange }: LocationMapProps) {
  const surface = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ moved: 0, spread: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hasTileError, setHasTileError] = useState(false);
  // Without WebGL, or without the vector map's server, the map is made of images.
  const [isRaster, setIsRaster] = useState(false);
  const showRaster = useCallback(() => setIsRaster(true), []);

  useEffect(() => {
    const element = surface.current;
    if (!element) return;

    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);

    // Not passive: a trackpad pinch would zoom the whole page.
    let wheel = 0;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      wheel += event.deltaY;
      if (Math.abs(wheel) < WHEEL_STEP) return;
      const step = -Math.sign(wheel);
      wheel = 0;
      onViewChange((current) => zoomView(current, step));
    };
    element.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      observer.disconnect();
      element.removeEventListener("wheel", handleWheel);
    };
  }, [onViewChange]);

  function getSpread() {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    gesture.current = {
      moved: pointers.current.size > 1 ? Infinity : 0,
      spread: getSpread(),
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;

    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.current.size === 1) {
      const dx = previous.x - event.clientX;
      const dy = previous.y - event.clientY;
      gesture.current.moved += Math.abs(dx) + Math.abs(dy);
      onViewChange((current) => panView(current, dx, dy));
      return;
    }

    const spread = getSpread();
    const ratio = spread / (gesture.current.spread || spread || 1);

    if (ratio > 1.5 || ratio < 0.67) {
      gesture.current.spread = spread;
      onViewChange((current) => zoomView(current, ratio > 1 ? 1 : -1));
    }
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    if (event.type !== "pointerup" || gesture.current.moved > TAP_TOLERANCE_PX) return;

    // A tap brings that place under the pin.
    const box = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - box.left - box.width / 2;
    const dy = event.clientY - box.top - box.height / 2;
    onViewChange((current) => panView(current, dx, dy));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const move = KEY_MOVES[event.key];
    if (!move) return;
    event.preventDefault();
    onViewChange(move);
  }

  return (
    <div className="relative h-[22rem] min-h-0 shrink overflow-hidden rounded-lg border border-vetneb-line bg-muted">
      <div
        ref={surface}
        role="application"
        tabIndex={0}
        aria-label="Mapa. Muévalo con las flechas y acérquelo con más y menos."
        data-clinic-location-map="true"
        data-map-zoom={view.zoom}
        data-map-engine={isRaster ? "raster" : "vector"}
        className="absolute inset-0 cursor-grab touch-none overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={handleKeyDown}
      >
        {isRaster ? (
          getVisibleTiles(view, size.width, size.height).map((tile) => (
            <Image
              key={tile.url}
              src={tile.url}
              alt=""
              width={256}
              height={256}
              unoptimized
              loading="eager"
              draggable={false}
              className="pointer-events-none absolute max-w-none select-none"
              style={{ left: tile.left, top: tile.top }}
              onLoad={() => setHasTileError(false)}
              onError={() => setHasTileError(true)}
            />
          ))
        ) : (
          <ClinicLocationVectorMap view={view} onFail={showRaster} />
        )}
      </div>
      <MapPin
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-full fill-vetneb-teal text-white drop-shadow-md"
      />
      <div className="absolute right-2 top-2 grid gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Acercar"
          disabled={view.zoom >= MAX_ZOOM}
          onClick={() => onViewChange((current) => zoomView(current, 1))}
        >
          <Plus aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Alejar"
          disabled={view.zoom <= MIN_ZOOM}
          onClick={() => onViewChange((current) => zoomView(current, -1))}
        >
          <Minus aria-hidden="true" />
        </Button>
      </div>
      {hasTileError ? (
        <p role="alert" className="absolute inset-x-2 top-2 mr-12 rounded-md bg-card px-3 py-2 text-xs text-destructive">
          No se pudo cargar el mapa. Revise la conexión.
        </p>
      ) : null}
      <span className="pointer-events-none absolute bottom-0 left-0 rounded-tr-md bg-card/90 px-1.5 py-0.5 text-xs text-foreground">
        {isRaster ? "" : "OpenFreeMap © OpenMapTiles "}© openstreetmap.org/copyright
      </span>
    </div>
  );
}

type ClinicLocationDialogProps = {
  initialPoint: GeoPoint | null;
  address: string;
  locality: string;
  onSelect: (point: GeoPoint) => void;
  onClose: () => void;
};

export function ClinicLocationDialog({
  initialPoint,
  address,
  locality,
  onSelect,
  onClose,
}: ClinicLocationDialogProps) {
  const [view, setView] = useState<MapView>(
    initialPoint ? { center: initialPoint, zoom: 18 } : ARGENTINA_VIEW,
  );
  const [street, setStreet] = useState(address);
  const [town, setTown] = useState(locality);
  const [places, setPlaces] = useState<FoundPlace[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const isStreetLevel = view.zoom >= STREET_ZOOM;

  function showPlace(place: FoundPlace) {
    setPlaces([]);
    setView(place.view);
    setMessage(null);
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // React bubbles this through the portal up to the profile form.
    event.stopPropagation();
    setIsBusy(true);
    setMessage(null);
    setPlaces([]);

    try {
      const found = await findPlaces(street, town);

      if (found.length === 1) {
        showPlace(found[0]);
      } else if (found.length === 0) {
        setMessage("No encontramos ese lugar. Revise la localidad o busque el punto en el mapa.");
      } else {
        setPlaces(found);
      }
    } catch {
      setMessage("La búsqueda no está disponible. Busque el punto en el mapa.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleUseLocation() {
    setIsBusy(true);
    setMessage(null);
    setPlaces([]);

    try {
      const { lat, lng, accuracyMeters } = await getCurrentPosition();
      const isPrecise = accuracyMeters <= PRECISE_METERS;
      setView({ center: { lat, lng }, zoom: isPrecise ? 18 : 14 });
      setMessage(isPrecise ? null : "La ubicación de este equipo es aproximada: ajuste el punto.");
    } catch (error) {
      setMessage(
        isPermissionDenied(error)
          ? "El navegador no tiene permiso para usar la ubicación."
          : "No se pudo obtener la ubicación.",
      );
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <ModuleDialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      title="Marcar la clínica en el mapa"
      footer={
        <>
          <Button type="button" variant="outline" size="sm" className="mr-auto" onClick={handleUseLocation} disabled={isBusy}>
            <LocateFixed aria-hidden="true" />
            Mi ubicación
          </Button>
          <Button type="button" size="sm" onClick={() => onSelect(view.center)} disabled={!isStreetLevel}>
            Usar este punto
          </Button>
        </>
      }
    >
      <form onSubmit={handleSearch} className="mb-3 flex shrink-0 gap-2">
        <Input
          aria-label="Calle y número"
          placeholder="Calle y número"
          value={street}
          onChange={(event) => setStreet(event.target.value)}
          className="min-w-0 flex-[3]"
        />
        <Input
          aria-label="Localidad"
          placeholder="Localidad"
          value={town}
          onChange={(event) => setTown(event.target.value)}
          className="min-w-0 flex-[2]"
        />
        <Button type="submit" variant="outline" size="icon" aria-label="Buscar dirección" className="shrink-0" disabled={isBusy || !town.trim()}>
          <Search aria-hidden="true" />
        </Button>
      </form>

      {places.length > 0 ? (
        <ul aria-label="Lugares encontrados" className="mb-3 grid shrink-0 gap-1">
          {places.map((place) => (
            <li key={`${place.label}-${place.view.center.lat}`}>
              <button
                type="button"
                onClick={() => showPlace(place)}
                className="w-full truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {place.label}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <LocationMap view={view} onViewChange={setView} />
      )}

      <p role="status" className="mt-2 shrink-0 text-xs text-muted-foreground">
        {message ??
          (places.length > 0
            ? "Elija el lugar correcto."
            : isStreetLevel
              ? "Arrastre el mapa hasta que el marcador quede en la entrada."
              : "Acerque el mapa hasta ver las calles.")}
      </p>
    </ModuleDialog>
  );
}
