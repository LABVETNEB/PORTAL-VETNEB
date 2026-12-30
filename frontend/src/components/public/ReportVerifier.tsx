"use client";

import { useRouter } from "next/navigation";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useState } from "react";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";
import { Input } from "@/components/ui/input";
import { getSealedReport, type SealedReportSummary } from "@/lib/api";
import { LAB } from "@/lib/lab-identity";
import { ROUTES } from "@/lib/routes";
import { formatDate } from "@/lib/utils";

type VerificationState =
  | { status: "idle" | "loading" | "missing" | "error" }
  | { status: "found"; report: SealedReportSummary };

type FileCheck = "idle" | "checking" | "same" | "different" | "unreadable";

const FILE_CHECK_MESSAGES: Record<Exclude<FileCheck, "idle">, string> = {
  checking: "Comparando el archivo...",
  same: "Es el mismo archivo que entregó el laboratorio. Nadie lo modificó.",
  different:
    "Este archivo no es igual al que entregó el laboratorio. Puede ser otro informe o tener cambios. Pida el original a su clínica.",
  unreadable: "No se pudo leer el archivo. Intente nuevamente.",
};

async function hashFile(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function VerifiedReport({ report }: { report: SealedReportSummary }) {
  const [fileCheck, setFileCheck] = useState<FileCheck>("idle");

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setFileCheck("checking");

    try {
      setFileCheck((await hashFile(file)) === report.sha256 ? "same" : "different");
    } catch {
      setFileCheck("unreadable");
    }
  }

  return (
    <>
      <h2 className="public-subtitle">Informe emitido por {LAB.trademark}</h2>
      <dl className="public-verify-facts">
        <div>
          <dt>Clínica</dt>
          <dd>{report.clinicName}</dd>
        </div>
        {report.studyType ? (
          <div>
            <dt>Estudio</dt>
            <dd>{report.studyType}</dd>
          </div>
        ) : null}
        <div>
          <dt>Fecha de emisión</dt>
          <dd>{formatDate(report.issuedAt)}</dd>
        </div>
      </dl>
      <p>
        Compruebe que estos datos coincidan con los del informe que tiene en la mano. Para cuidar la privacidad, aquí
        no se muestran el paciente ni el resultado.
      </p>

      <div>
        <label htmlFor="verify-file" className="field-label">
          ¿Tiene el PDF? Compruebe que nadie lo haya cambiado
        </label>
        <input
          id="verify-file"
          type="file"
          accept="application/pdf"
          aria-describedby="verify-file-help"
          onChange={handleFile}
        />
        <p id="verify-file-help" className="public-form-note">
          El archivo se revisa en su equipo. No se envía a ningún lado.
        </p>
        <p
          role="status"
          className={fileCheck === "different" ? "public-field-error" : undefined}
        >
          {fileCheck === "idle" ? null : FILE_CHECK_MESSAGES[fileCheck]}
        </p>
      </div>
    </>
  );
}

/** Tells whether the laboratory issued a report, from the code printed next to its QR. */
export function ReportVerifier({ code }: { code?: string }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [state, setState] = useState<VerificationState>({ status: code ? "loading" : "idle" });

  const verify = useCallback(
    async (signal?: AbortSignal) => {
      if (!code) return;

      setState({ status: "loading" });

      try {
        const report = await getSealedReport(code, { signal });
        if (!signal?.aborted) setState(report ? { status: "found", report } : { status: "missing" });
      } catch {
        if (!signal?.aborted) setState({ status: "error" });
      }
    },
    [code],
  );

  useEffect(() => {
    const controller = new AbortController();
    void verify(controller.signal);
    return () => controller.abort();
  }, [verify]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = value.replace(/[^0-9a-z]/gi, "").toUpperCase();
    if (next) router.push(`${ROUTES.verificar}/${next}`);
  }

  return (
    <PublicLayout showFaq={false}>
      <section className="public-section public-verify" aria-labelledby="verify-title">
        <header>
          <h1 id="verify-title" className="public-title">
            Verificar un informe
          </h1>
          <p className="public-lead">
            Los informes de {LAB.trademark} llevan un código QR al pie. Sirve para comprobar que los emitió el
            laboratorio.
          </p>
        </header>

        <div aria-live="polite" aria-busy={state.status === "loading"} className="public-verify-result">
          {state.status === "loading" ? <p>Buscando el informe...</p> : null}
          {state.status === "found" ? <VerifiedReport report={state.report} /> : null}
          {state.status === "missing" ? (
            <>
              <h2 className="public-subtitle">No encontramos un informe con ese código</h2>
              <p>
                Revise que esté escrito igual que en el papel. Si está bien escrito, el informe puede no ser nuestro:{" "}
                <PublicRouteControl href={ROUTES.contacto} variant="bare" className="public-text-link">
                  consulte con el laboratorio
                </PublicRouteControl>
                .
              </p>
            </>
          ) : null}
          {state.status === "error" ? (
            <>
              <h2 className="public-subtitle">No se pudo consultar</h2>
              <p>Esto no dice nada sobre el informe. Espere un momento e intente otra vez.</p>
              <button type="button" className="public-pill" onClick={() => void verify()}>
                Intentar otra vez
                <PublicPillArrow />
              </button>
            </>
          ) : null}
        </div>

        <form className="public-form" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="verify-code" className="field-label">
              {code ? "Verificar otro código" : "Código del informe"}
            </label>
            <Input
              id="verify-code"
              name="codigo"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={40}
              required
            />
          </div>
          <button type="submit" className="public-pill">
            Verificar
            <PublicPillArrow />
          </button>
        </form>

        <p className="public-form-note">
          Los informes anteriores a este sistema no tienen código y siguen siendo válidos. La verificación confirma el
          origen del documento; no reemplaza la firma del profesional.
        </p>
      </section>
    </PublicLayout>
  );
}
