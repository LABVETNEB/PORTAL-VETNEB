"use client";

import { FormEvent, useCallback, useEffect, useState, type ReactNode } from "react";

import { ModuleDialog } from "@/components/dashboard/ModuleDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  listAdminMfaCredentials,
  regenerateAdminMfaRecoveryCodes,
  requestAdminMfaRegistrationOptions,
  revokeAdminMfaCredential,
  verifyAdminMfaRegistration,
} from "@/lib/api";
import {
  createCredential,
  isWebAuthnSupported,
  WebAuthnError,
} from "@/lib/webauthn-browser";
import { formatDateTime } from "@/lib/utils";
import type { AdminMfaCredentialSummary } from "@/types";

type AdminMfaSecurityDialogProps = {
  trigger: ReactNode;
};

function describeFailure(error: unknown): string {
  if (error instanceof WebAuthnError) {
    if (error.kind === "unsupported") {
      return "Este navegador no admite llaves de acceso. Use uno actualizado.";
    }

    return error.kind === "cancelled"
      ? "El registro se canceló. Intente nuevamente."
      : "No se pudo completar el registro con el autenticador.";
  }

  return error instanceof Error ? error.message : "No se pudo completar la acción.";
}

export function AdminMfaSecurityDialog({ trigger }: AdminMfaSecurityDialogProps) {
  const [open, setOpen] = useState(false);
  const [credentials, setCredentials] = useState<AdminMfaCredentialSummary[] | null>(null);
  const [label, setLabel] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setCredentials((await listAdminMfaCredentials()).credentials);
    } catch (error) {
      setMessage({ kind: "error", text: describeFailure(error) });
    }
  }, []);

  useEffect(() => {
    if (open) {
      void load();
    }
  }, [open, load]);

  function handleOpenChange(next: boolean) {
    setOpen(next);

    if (!next) {
      // Nada de lo mostrado sobrevive al cierre: ni códigos ni contraseña.
      setRecoveryCodes([]);
      setPassword("");
      setLabel("");
      setMessage(null);
      setCredentials(null);
    }
  }

  async function run(task: () => Promise<void>) {
    if (isBusy) {
      return;
    }

    setMessage(null);
    setIsBusy(true);

    try {
      await task();
    } catch (error) {
      setMessage({ kind: "error", text: describeFailure(error) });
    } finally {
      setIsBusy(false);
    }
  }

  function addAuthenticator(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    return run(async () => {
      if (!isWebAuthnSupported()) {
        throw new WebAuthnError("unsupported");
      }

      const { options } = await requestAdminMfaRegistrationOptions(password);

      setPassword("");

      const registered = await verifyAdminMfaRegistration(
        await createCredential(options),
        label.trim(),
      );

      setLabel("");
      setRecoveryCodes(registered.recoveryCodes ?? []);
      setMessage({ kind: "ok", text: "Autenticador registrado." });
      await load();
    });
  }

  function revoke(credential: AdminMfaCredentialSummary) {
    return run(async () => {
      await revokeAdminMfaCredential(credential.id);
      setMessage({ kind: "ok", text: `Se revocó «${credential.label}» y sus sesiones.` });
      await load();
    });
  }

  function regenerate() {
    return run(async () => {
      // Si la respuesta se pierde, el servidor ya reemplazó el lote: nunca se
      // deja a la vista uno que dejó de valer.
      setRecoveryCodes([]);
      setRecoveryCodes((await regenerateAdminMfaRecoveryCodes()).recoveryCodes);
      setMessage({ kind: "ok", text: "Códigos nuevos generados; los anteriores ya no sirven." });
    });
  }

  const count = credentials?.length ?? 0;

  return (
    <ModuleDialog
      open={open}
      onOpenChange={handleOpenChange}
      trigger={trigger}
      title="Seguridad de mi cuenta"
      description="Autenticadores y códigos de recuperación del segundo factor."
      busy={isBusy}
      scrollableBody
    >
      <div className="space-y-4 text-sm" data-admin-mfa-management="true">
        {credentials && count === 0 ? (
          <p className="clinical-alert-error px-3 py-2" role="status">
            Su cuenta sólo se protege con contraseña. Registre un autenticador.
          </p>
        ) : null}
        {count === 1 ? (
          <p className="clinical-alert-error px-3 py-2" role="status">
            Tiene un solo autenticador. Registre un respaldo para no quedar
            bloqueado si lo pierde.
          </p>
        ) : null}
        {message ? (
          <p
            className={message.kind === "error" ? "clinical-alert-error px-3 py-2" : "px-3 py-2 text-vetneb-teal"}
            role={message.kind === "error" ? "alert" : "status"}
          >
            {message.text}
          </p>
        ) : null}

        {recoveryCodes.length > 0 ? (
          <div className="space-y-2" data-admin-mfa-recovery-codes="true">
            <p className="text-muted-foreground">
              Guarde estos códigos en un lugar seguro. Se muestran una sola vez y
              cada uno sirve una vez.
            </p>
            <ul
              className="grid grid-cols-1 gap-1 rounded-lg border border-vetneb-line/80 p-3 font-mono text-xs"
              aria-label="Códigos de recuperación"
            >
              {recoveryCodes.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <Button type="button" variant="outline" size="sm" onClick={() => setRecoveryCodes([])}>
              Ya los guardé
            </Button>
          </div>
        ) : null}

        <ul className="space-y-2" aria-label="Autenticadores registrados">
          {(credentials ?? []).map((credential) => (
            <li
              key={credential.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-vetneb-line/80 px-3 py-2"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{credential.label}</span>
                <span className="block text-xs text-muted-foreground">
                  Alta {formatDateTime(credential.createdAt)}
                  {credential.lastUsedAt
                    ? ` · Último uso ${formatDateTime(credential.lastUsedAt)}`
                    : " · Sin usar"}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy || count < 2}
                title={count < 2 ? "No se puede revocar el último autenticador" : undefined}
                onClick={() => revoke(credential)}
              >
                Revocar
              </Button>
            </li>
          ))}
        </ul>

        <form className="space-y-2" aria-label="Agregar autenticador" onSubmit={addAuthenticator}>
          <label htmlFor="mfa-new-label" className="field-label">
            Nombre del autenticador
          </label>
          <Input
            id="mfa-new-label"
            value={label}
            maxLength={100}
            required
            disabled={isBusy}
            onChange={(event) => setLabel(event.target.value)}
          />
          <label htmlFor="mfa-new-password" className="field-label">
            Su contraseña
          </label>
          <Input
            id="mfa-new-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            disabled={isBusy}
            onChange={(event) => setPassword(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            disabled={isBusy || !label.trim() || !password}
            aria-busy={isBusy || undefined}
          >
            {isBusy ? "Registrando..." : "Agregar autenticador"}
          </Button>
        </form>

        {count > 0 ? (
          <Button type="button" variant="outline" size="sm" disabled={isBusy} onClick={regenerate}>
            Generar códigos de recuperación nuevos
          </Button>
        ) : null}
      </div>
    </ModuleDialog>
  );
}
