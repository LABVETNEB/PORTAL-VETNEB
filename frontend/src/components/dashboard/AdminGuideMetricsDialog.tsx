"use client";

import { useState } from "react";
import { ChartColumn } from "lucide-react";
import { ModuleDialog } from "@/components/dashboard/ModuleDialog";
import { Button } from "@/components/ui/button";
import { getAdminGuideMetrics, type GuideMetricsSummary } from "@/lib/api";

const EVENT_LABELS: Array<[GuideMetricsSummary["events"][number]["event"], string]> = [
  ["profile_view", "Visitas a fichas"],
  ["contact_whatsapp", "Contactos por WhatsApp"],
  ["contact_phone", "Llamadas a urgencias"],
  ["contact_email", "Contactos por email"],
  ["contact_map", "Aperturas del mapa"],
  ["search", "Búsquedas con resultados"],
  ["search_empty", "Búsquedas sin resultados"],
  ["nearby", "Búsquedas por cercanía"],
  ["nearby_empty", "Cercanía sin clínicas"],
  ["city_view", "Visitas a páginas de ciudad"],
];

/** What people look for in the public guide, so the network grows where it is missing. */
export function AdminGuideMetricsDialog() {
  const [isOpen, setIsOpen] = useState(false);
  const [metrics, setMetrics] = useState<GuideMetricsSummary | null>(null);
  const [hasError, setHasError] = useState(false);

  function handleOpenChange(open: boolean) {
    setIsOpen(open);
    if (!open) return;

    setHasError(false);
    getAdminGuideMetrics().then(setMetrics, () => setHasError(true));
  }

  return (
    <ModuleDialog
      open={isOpen}
      onOpenChange={handleOpenChange}
      scrollableBody
      title="Guía pública"
      description={`Actividad de los últimos ${metrics?.days ?? 30} días, sin datos de los visitantes.`}
      trigger={
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 shrink-0"
          aria-label="Ver la actividad de la guía pública"
        >
          <ChartColumn aria-hidden="true" />
          <span className="max-md:hidden">Guía pública</span>
        </Button>
      }
    >
      {hasError ? (
        <p role="alert" className="text-sm text-destructive">
          No se pudo cargar la actividad. Cierre y vuelva a abrir para intentar de nuevo.
        </p>
      ) : !metrics ? (
        <p role="status" className="text-sm text-muted-foreground">
          Cargando la actividad...
        </p>
      ) : (
        // Focusable so a keyboard user can scroll the body when it overflows.
        <dl tabIndex={0} aria-label="Actividad de la guía pública" className="grid gap-3 rounded-sm">
          {EVENT_LABELS.map(([event, label]) => {
            const entry = metrics.events.find((item) => item.event === event);

            return (
              <div key={event} className="text-sm">
                <dt className="flex justify-between gap-3 font-semibold text-vetneb-ink">
                  {label}
                  <span className="tabular-nums">{entry?.total ?? 0}</span>
                </dt>
                {entry?.subjects.map(({ subject, clinicName, total }) => (
                  <dd key={subject} className="flex justify-between gap-3 text-xs text-muted-foreground">
                    <span className="min-w-0 break-words">{clinicName ?? subject}</span>
                    <span className="tabular-nums">{total}</span>
                  </dd>
                ))}
              </div>
            );
          })}
        </dl>
      )}
    </ModuleDialog>
  );
}
