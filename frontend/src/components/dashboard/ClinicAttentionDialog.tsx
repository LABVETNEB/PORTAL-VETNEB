"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { ModuleDialog } from "@/components/dashboard/ModuleDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateClinicPublicProfile, type ClinicPublicProfile } from "@/lib/api";
import {
  EMPTY_ATTENTION,
  WEEKDAYS,
  type ClinicAttention,
  type ClinicOpeningSlot,
} from "@/lib/clinic-attention";

const MAX_STAFF = 12;
const MAX_SLOTS_PER_DAY = 2;
const FIRST_SLOT = { open: "09:00", close: "18:00" };

type ClinicAttentionDialogProps = {
  profile: ClinicPublicProfile;
  onSaved: (profile: ClinicPublicProfile, message: string) => void;
  onClose: () => void;
};

/** Each row holds the position of its slot in the whole list. */
function getDaySlots(openingHours: ClinicOpeningSlot[], day: number) {
  return openingHours
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.day === day);
}

export function ClinicAttentionDialog({ profile, onSaved, onClose }: ClinicAttentionDialogProps) {
  const [attention, setAttention] = useState<ClinicAttention>(profile.attention ?? EMPTY_ATTENTION);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { openingHours, staff } = attention;

  function update(changes: Partial<ClinicAttention>) {
    setAttention((current) => ({ ...current, ...changes }));
    setError(null);
  }

  function toggleDay(day: number) {
    const isOpen = openingHours.some((slot) => slot.day === day);
    // A day that opens starts with the hours of the closest previous open day.
    const model = [day - 1, day - 2, day - 3, day - 4, day - 5, day - 6]
      .map((previous) => openingHours.filter((slot) => slot.day === previous))
      .find((slots) => slots.length > 0) ?? [{ ...FIRST_SLOT, day }];

    update({
      openingHours: isOpen
        ? openingHours.filter((slot) => slot.day !== day)
        : [...openingHours, ...model.map((slot) => ({ ...slot, day }))],
    });
  }

  function updateSlot(index: number, changes: Partial<ClinicOpeningSlot>) {
    update({
      openingHours: openingHours.map((slot, position) =>
        position === index ? { ...slot, ...changes } : slot,
      ),
    });
  }

  function updateMember(index: number, changes: Partial<ClinicAttention["staff"][number]>) {
    update({
      staff: staff.map((member, position) =>
        position === index ? { ...member, ...changes } : member,
      ),
    });
  }

  async function handleSave() {
    setIsSaving(true);
    setError(null);

    try {
      const { profile: saved } = await updateClinicPublicProfile({
        attention: {
          openingHours,
          handlesEmergencies: attention.handlesEmergencies,
          isOpen24h: attention.isOpen24h,
          emergencyPhone: attention.emergencyPhone?.trim() || null,
          staff: staff.filter(({ name, specialty }) => name.trim() || specialty.trim()),
        },
      });

      // During a release the server may still be the previous one, which ignores this data.
      if (!saved.attention) {
        throw new Error("El portal se está actualizando. Intente de nuevo en unos minutos.");
      }

      onSaved(saved, "Horarios, guardia y equipo guardados.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudieron guardar los cambios.");
      setIsSaving(false);
    }
  }

  return (
    <ModuleDialog
      open
      scrollableBody
      busy={isSaving}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      title="Horarios, guardia y equipo"
      description="Se muestran en su ficha pública y en los filtros de la búsqueda."
      footer={
        <>
          {error ? (
            <p role="alert" className="mr-auto min-w-0 flex-1 text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="button" size="sm" onClick={handleSave} disabled={isSaving}>
            {isSaving ? "Guardando..." : "Guardar"}
          </Button>
        </>
      }
    >
      <fieldset disabled={isSaving} className="grid gap-1.5">
        <legend className="field-label">Horarios de atención</legend>
        {WEEKDAYS.map((label, position) => {
          const day = position + 1;
          const slots = getDaySlots(openingHours, day);

          return (
            <div key={day} className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1.5">
              <label className="flex w-28 items-center gap-2 text-sm">
                <input type="checkbox" checked={slots.length > 0} onChange={() => toggleDay(day)} />
                {label}
              </label>
              {slots.length === 0 ? (
                <span className="text-xs text-muted-foreground">Cerrado</span>
              ) : (
                <div className="grid gap-1.5">
                  {slots.map(({ slot, index }, turn) => (
                    <div key={index} className="flex items-center gap-1.5 text-xs">
                      <Input
                        type="time"
                        aria-label={`${label}: abre, turno ${turn + 1}`}
                        className="h-9 w-24 px-2 [&::-webkit-calendar-picker-indicator]:hidden"
                        value={slot.open}
                        onChange={(event) => updateSlot(index, { open: event.target.value })}
                      />
                      a
                      <Input
                        type="time"
                        aria-label={`${label}: cierra, turno ${turn + 1}`}
                        className="h-9 w-24 px-2 [&::-webkit-calendar-picker-indicator]:hidden"
                        value={slot.close}
                        onChange={(event) => updateSlot(index, { close: event.target.value })}
                      />
                      {turn > 0 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9"
                          aria-label={`${label}: quitar el segundo turno`}
                          onClick={() =>
                            update({
                              openingHours: openingHours.filter((_, position) => position !== index),
                            })
                          }
                        >
                          <X aria-hidden="true" />
                        </Button>
                      ) : slots.length < MAX_SLOTS_PER_DAY ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9"
                          aria-label={`${label}: agregar un segundo turno`}
                          onClick={() =>
                            update({ openingHours: [...openingHours, { day, open: "", close: "" }] })
                          }
                        >
                          <Plus aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </fieldset>

      <fieldset disabled={isSaving} className="mt-5 grid gap-2">
        <legend className="field-label">Guardia y urgencias</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={attention.isOpen24h}
            onChange={(event) =>
              update({
                isOpen24h: event.target.checked,
                handlesEmergencies: event.target.checked || attention.handlesEmergencies,
              })
            }
          />
          Guardia las 24 horas, todos los días
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={attention.handlesEmergencies}
            onChange={(event) => update({ handlesEmergencies: event.target.checked })}
          />
          Atiende urgencias
        </label>
        <label className="text-sm">
          Teléfono de urgencias
          <Input
            type="tel"
            maxLength={50}
            placeholder="Ej: 341 555 1234"
            value={attention.emergencyPhone ?? ""}
            onChange={(event) => update({ emergencyPhone: event.target.value })}
          />
        </label>
      </fieldset>

      <fieldset disabled={isSaving} className="mt-5 grid gap-2">
        <legend className="field-label">Equipo</legend>
        <p className="text-xs text-muted-foreground">
          Publique sólo a profesionales que lo hayan autorizado.
        </p>
        {staff.map((member, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <Input
              aria-label={`Nombre del integrante ${index + 1}`}
              placeholder="Nombre y apellido"
              maxLength={80}
              value={member.name}
              onChange={(event) => updateMember(index, { name: event.target.value })}
            />
            <Input
              aria-label={`Especialidad del integrante ${index + 1}`}
              placeholder="Especialidad"
              maxLength={80}
              value={member.specialty}
              onChange={(event) => updateMember(index, { specialty: event.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0"
              aria-label={`Quitar al integrante ${index + 1}`}
              onClick={() => update({ staff: staff.filter((_, position) => position !== index) })}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        ))}
        {staff.length < MAX_STAFF ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => update({ staff: [...staff, { name: "", specialty: "" }] })}
          >
            <Plus aria-hidden="true" />
            Agregar integrante
          </Button>
        ) : null}
      </fieldset>
    </ModuleDialog>
  );
}
