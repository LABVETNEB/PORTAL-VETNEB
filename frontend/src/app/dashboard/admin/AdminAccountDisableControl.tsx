"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { disableAdminAccount, enableAdminAccount } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";
import {
  ACCOUNT_DISABLE_REASON_CODES,
  type AccountDisableKind,
  type AccountDisableReasonCode,
} from "@/types";

const REASON_LABELS: Record<AccountDisableReasonCode, string> = {
  security_incident: "Incidente de seguridad",
  offboarding: "Baja del personal",
  billing: "Facturación",
  requested: "A pedido del titular",
  other: "Otro",
};

function reasonLabel(code: string | null | undefined) {
  return code && code in REASON_LABELS
    ? REASON_LABELS[code as AccountDisableReasonCode]
    : "Sin motivo registrado";
}

type Props = {
  kind: AccountDisableKind;
  id: number;
  /** Nombre que se muestra en las confirmaciones y los mensajes. */
  label: string;
  disabledAt?: string | null;
  disabledReasonCode?: string | null;
  /** Se invoca tras un cambio confirmado por el servidor. */
  onChanged?: (next: {
    disabledAt: string | null;
    disabledReasonCode: string | null;
  }) => void;
};

function describeError(error: unknown) {
  return error instanceof Error && error.message
    ? error.message
    : "No se pudo completar la operación.";
}

// Estado local sembrado con el dato del listado y actualizado sólo con la
// respuesta del servidor: la interfaz nunca asume el resultado.
export function AdminAccountDisableControl({
  kind,
  id,
  label,
  disabledAt: initialDisabledAt,
  disabledReasonCode: initialReason,
  onChanged,
}: Props) {
  const [disabledAt, setDisabledAt] = useState(initialDisabledAt ?? null);
  const [reason, setReason] = useState<string | null>(initialReason ?? null);
  const [choice, setChoice] = useState<AccountDisableReasonCode>("offboarding");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const selectId = `account-disable-reason-${kind}-${id}`;
  const isDisabled = disabledAt !== null;
  // «Sin consultar» (undefined) no habilita acciones: sin estado no se decide.
  const stateKnown = initialDisabledAt !== undefined;

  async function handleDisable() {
    if (busy) return;
    const confirmed = window.confirm(
      `¿Deshabilitar ${label}? Se cerrarán sus sesiones y no podrá ingresar hasta que se reactive. Queda registrado en auditoría.`,
    );
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await disableAdminAccount(kind, id, choice);
      const now = new Date().toISOString();
      setDisabledAt(now);
      setReason(choice);
      setNotice(
        `${label} quedó deshabilitada. Sesiones cerradas: ${result.sessionsRevoked}.${
          result.warning === "last_clinic_owner"
            ? " Atención: era el último propietario de la clínica."
            : ""
        }`,
      );
      onChanged?.({ disabledAt: now, disabledReasonCode: choice });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleEnable() {
    if (busy) return;
    const confirmed = window.confirm(
      `¿Reactivar ${label}? Las sesiones cerradas no se restauran. Queda registrado en auditoría.`,
    );
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await enableAdminAccount(kind, id);
      setDisabledAt(null);
      setReason(null);
      setNotice(`${label} fue reactivada.`);
      onChanged?.({ disabledAt: null, disabledReasonCode: null });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  if (!stateKnown) return null;

  return (
    <section aria-label="Estado de la cuenta" className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        Estado de la cuenta
      </p>
      <p className="text-sm" data-account-state={isDisabled ? "disabled" : "active"}>
        {isDisabled
          ? `Deshabilitada el ${formatDateTime(disabledAt)} · ${reasonLabel(reason)}`
          : "Activa"}
      </p>
      {isDisabled && reason === "security_incident" && kind !== "clinic" ? (
        <p className="text-xs text-muted-foreground">
          Deshabilitada por incidente de seguridad: no se reactiva desde aquí.
          Primero hay que restablecer las credenciales.
        </p>
      ) : isDisabled ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          aria-busy={busy ? true : undefined}
          onClick={() => void handleEnable()}
        >
          {busy ? "Reactivando..." : "Reactivar cuenta"}
        </Button>
      ) : (
        <div className="space-y-2">
          <label htmlFor={selectId} className="text-xs text-muted-foreground">
            Motivo
          </label>
          <Select
            id={selectId}
            value={choice}
            disabled={busy}
            onChange={(event) =>
              setChoice(event.target.value as AccountDisableReasonCode)
            }
          >
            {ACCOUNT_DISABLE_REASON_CODES.map((code) => (
              <option key={code} value={code}>
                {REASON_LABELS[code]}
              </option>
            ))}
          </Select>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={busy}
            aria-busy={busy ? true : undefined}
            onClick={() => void handleDisable()}
          >
            {busy ? "Deshabilitando..." : "Deshabilitar cuenta"}
          </Button>
        </div>
      )}
      {error ? (
        <div role="alert" className="clinical-alert-error">
          {error}
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="text-xs text-muted-foreground">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
