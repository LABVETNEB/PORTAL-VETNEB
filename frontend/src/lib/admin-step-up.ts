// Puente entre el cliente HTTP y el diálogo de reconfirmación: el cliente pide
// reconfirmar y quien tenga el diálogo montado responde con el resultado.
export const STEP_UP_REQUIRED_CODE = "mfa_step_up_required";
export const STEP_UP_CANCELLED_MESSAGE =
  "Se necesita reconfirmar con el autenticador para continuar.";

type StepUpHandler = () => Promise<boolean>;

let handler: StepUpHandler | null = null;
let inFlight: Promise<boolean> | null = null;

export function registerAdminStepUpHandler(next: StepUpHandler): () => void {
  handler = next;

  return () => {
    if (handler === next) {
      handler = null;
    }
  };
}

// Pedidos simultáneos comparten una sola reconfirmación.
export function requestAdminStepUp(): Promise<boolean> {
  if (!handler) {
    return Promise.resolve(false);
  }

  inFlight ??= handler()
    .catch(() => false)
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

export async function isStepUpRequiredResponse(
  response: Response,
): Promise<boolean> {
  try {
    const body = (await response.clone().json()) as { code?: unknown };

    return body.code === STEP_UP_REQUIRED_CODE;
  } catch {
    return false;
  }
}
