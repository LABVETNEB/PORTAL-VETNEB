"use client";

import { FormEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  completeAdminMfaRecovery,
  requestAdminMfaLoginOptions,
  startAdminMfaRecovery,
  verifyAdminMfaLogin,
} from "@/lib/api";
import {
  createCredential,
  getAssertion,
  isWebAuthnSupported,
  WebAuthnError,
} from "@/lib/webauthn-browser";

type Mode = "authenticator" | "recovery" | "codes";

type AdminMfaChallengeProps = {
  onVerified: () => void;
  onRestart: () => void;
};

const RECOVERY_LABEL = "Autenticador de recuperación";

function describeFailure(error: unknown): string {
  if (error instanceof WebAuthnError) {
    if (error.kind === "unsupported") {
      return "Este navegador no admite llaves de acceso. Use uno actualizado.";
    }

    return error.kind === "cancelled"
      ? "La verificación se canceló. Intente nuevamente."
      : "No se pudo completar la verificación con el autenticador.";
  }

  return error instanceof Error
    ? error.message
    : "No se pudo verificar. Intente nuevamente.";
}

export function AdminMfaChallenge({
  onVerified,
  onRestart,
}: AdminMfaChallengeProps) {
  const [mode, setMode] = useState<Mode>("authenticator");
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function run(task: () => Promise<void>) {
    if (isBusy) {
      return;
    }

    setErrorMessage(null);
    setIsBusy(true);

    try {
      if (!isWebAuthnSupported()) {
        throw new WebAuthnError("unsupported");
      }

      await task();
    } catch (error) {
      setErrorMessage(describeFailure(error));
    } finally {
      setIsBusy(false);
    }
  }

  function verifyWithAuthenticator() {
    return run(async () => {
      const { options } = await requestAdminMfaLoginOptions();

      await verifyAdminMfaLogin(await getAssertion(options));
      onVerified();
    });
  }

  function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    return run(async () => {
      const { options } = await startAdminMfaRecovery(code);
      const registered = await completeAdminMfaRecovery(
        await createCredential(options),
        RECOVERY_LABEL,
      );

      setCode("");
      setRecoveryCodes(registered.recoveryCodes);
      setMode("codes");
    });
  }

  const error = errorMessage ? (
    <p className="clinical-alert-error px-3 py-2" role="alert">
      {errorMessage}
    </p>
  ) : null;

  if (mode === "codes") {
    return (
      <div className="space-y-4" data-admin-mfa-step="codes">
        <p className="text-sm text-muted-foreground">
          Registramos su autenticador nuevo y cerramos todas las sesiones
          anteriores. Guarde estos códigos de recuperación en un lugar seguro:
          se muestran una sola vez y cada uno sirve una vez.
        </p>
        <ul
          className="grid grid-cols-1 gap-1 rounded-lg border border-vetneb-line/80 p-3 font-mono text-sm"
          aria-label="Códigos de recuperación"
        >
          {recoveryCodes.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={saved}
            onChange={(event) => setSaved(event.target.checked)}
          />
          <span>Guardé los códigos de recuperación.</span>
        </label>
        <Button
          type="button"
          className="public-cta-primary w-full"
          disabled={!saved}
          onClick={onRestart}
        >
          Volver a iniciar sesión
        </Button>
      </div>
    );
  }

  if (mode === "recovery") {
    return (
      <form
        className="space-y-4"
        aria-label="Recuperación del segundo factor"
        data-admin-mfa-step="recovery"
        onSubmit={recover}
      >
        <p className="text-sm text-muted-foreground">
          Ingrese uno de sus códigos de recuperación. Luego registrará un
          autenticador nuevo y los anteriores dejarán de valer.
        </p>
        <div>
          <label htmlFor="mfa-recovery-code" className="field-label">
            Código de recuperación
          </label>
          <Input
            id="mfa-recovery-code"
            name="recovery-code"
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            required
            value={code}
            onChange={(event) => setCode(event.target.value)}
            disabled={isBusy}
            className="h-12 rounded-lg font-mono"
          />
        </div>
        {error}
        <Button
          type="submit"
          className="public-cta-primary w-full"
          disabled={isBusy || code.trim().length === 0}
          aria-busy={isBusy}
        >
          {isBusy ? "Verificando..." : "Registrar autenticador nuevo"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          disabled={isBusy}
          onClick={() => {
            setErrorMessage(null);
            setMode("authenticator");
          }}
        >
          Volver
        </Button>
      </form>
    );
  }

  return (
    <div className="space-y-4" data-admin-mfa-step="authenticator">
      <p className="text-sm text-muted-foreground">
        Confirme su identidad con el autenticador registrado: llave de
        seguridad, huella o la verificación de este dispositivo.
      </p>
      {error}
      <Button
        type="button"
        className="public-cta-primary w-full"
        disabled={isBusy}
        aria-busy={isBusy}
        autoFocus
        onClick={verifyWithAuthenticator}
      >
        {isBusy ? "Verificando..." : "Verificar con mi autenticador"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="w-full"
        disabled={isBusy}
        onClick={() => {
          setErrorMessage(null);
          setMode("recovery");
        }}
      >
        Perdí mi autenticador
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="w-full"
        disabled={isBusy}
        onClick={onRestart}
      >
        Cancelar
      </Button>
    </div>
  );
}
