"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

type PublicCopyButtonProps = {
  /** What is copied, as read after "Copiar": "mail", "dirección". */
  label: string;
  value: string;
};

const FEEDBACK_MS = 1800;

export function PublicCopyButton({ label, value }: PublicCopyButtonProps) {
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), FEEDBACK_MS);

    return () => window.clearTimeout(timer);
  }, [feedback]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Copiado");
    } catch {
      setFeedback("No se pudo copiar");
    }
  };

  return (
    <span className="public-copy-control">
      <button type="button" aria-label={`Copiar ${label}`} title={`Copiar ${label}`} onClick={copy}>
        {feedback === "Copiado" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
      <span role="status">{feedback}</span>
    </span>
  );
}
