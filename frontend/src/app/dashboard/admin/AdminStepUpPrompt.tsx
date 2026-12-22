"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ModuleDialog } from "@/components/dashboard/ModuleDialog";
import { Button } from "@/components/ui/button";
import { registerAdminStepUpHandler } from "@/lib/admin-step-up";
import { requestAdminStepUpOptions, verifyAdminStepUp } from "@/lib/api";
import {
  getAssertion,
  isWebAuthnSupported,
  WebAuthnError,
} from "@/lib/webauthn-browser";

function describeFailure(error: unknown): string {
  if (error instanceof WebAuthnError) {
    if (error.kind === "unsupported") {
      return "Este navegador no admite llaves de acceso. Use uno actualizado.";
    }

    return error.kind === "cancelled"
      ? "La verificación se canceló. Intente nuevamente."
      : "No se pudo completar la verificación con el autenticador.";
  }

  return error instanceof Error ? error.message : "No se pudo verificar.";
}

// Diálogo superpuesto: no ocupa lugar en el layout del dashboard. Atiende los
// pedidos de reconfirmación del cliente HTTP y devuelve si se logró.
export function AdminStepUpPrompt() {
  const [open, setOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const settle = useRef<((confirmed: boolean) => void) | null>(null);

  const finish = useCallback((confirmed: boolean) => {
    settle.current?.(confirmed);
    settle.current = null;
    setOpen(false);
    setErrorMessage(null);
  }, []);

  useEffect(
    () =>
      registerAdminStepUpHandler(
        () =>
          new Promise<boolean>((resolve) => {
            settle.current = resolve;
            setErrorMessage(null);
            setOpen(true);
          }),
      ),
    [],
  );

  // Si el componente se desmonta con un pedido abierto, no queda colgado.
  useEffect(() => () => settle.current?.(false), []);

  async function confirm() {
    if (isBusy) {
      return;
    }

    setErrorMessage(null);
    setIsBusy(true);

    try {
      if (!isWebAuthnSupported()) {
        throw new WebAuthnError("unsupported");
      }

      const { options } = await requestAdminStepUpOptions();

      await verifyAdminStepUp(await getAssertion(options));
      finish(true);
    } catch (error) {
      setErrorMessage(describeFailure(error));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <ModuleDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          finish(false);
        }
      }}
      title="Confirme su identidad"
      description="Esta acción necesita que vuelva a usar su autenticador."
      busy={isBusy}
      footer={
        <>
          <Button type="button" variant="ghost" disabled={isBusy} onClick={() => finish(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={isBusy}
            aria-busy={isBusy || undefined}
            onClick={confirm}
          >
            {isBusy ? "Verificando..." : "Confirmar con mi autenticador"}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm" data-admin-step-up="true">
        <p className="text-muted-foreground">
          Por seguridad, las acciones destructivas piden una verificación reciente.
          Al confirmar, la acción se reintenta sola.
        </p>
        {errorMessage ? (
          <p className="clinical-alert-error px-3 py-2" role="alert">
            {errorMessage}
          </p>
        ) : null}
      </div>
    </ModuleDialog>
  );
}
