import { ENV } from "../../../lib/env.ts";
import { logWarn, serializeError } from "../../../lib/logger.ts";
import {
  createReportSealCode,
  formatReportSealCode,
  hashReportFile,
  insertReportSeal,
  probeReportSealStorage,
  sealReportPdf,
  type ReportSeal,
} from "../infrastructure/index.ts";

export type SealedReportFile = { file: Buffer; seal: ReportSeal };

export type ReportSealerDependencies = {
  publicOrigin: string | undefined;
  maxFileBytes: number;
  probeStorage: () => Promise<void>;
  sealPdf: typeof sealReportPdf;
};

const ISSUE_DATE = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/**
 * Un informe sin sello se entrega igual: el QR es un agregado y nunca impide la
 * subida. Sin dirección pública, sin tabla o con un archivo que no admite cambios,
 * el archivo original sigue su camino.
 */
export function createReportSealer(dependencies: ReportSealerDependencies) {
  let isStorageReady = false;

  function skip(reason: string) {
    logWarn("REPORT_SEAL_SKIPPED", { reason });
    return null;
  }

  return async (input: {
    file: Buffer;
    mimeType: string;
    now: Date;
  }): Promise<SealedReportFile | null> => {
    if (input.mimeType !== "application/pdf") return null;
    if (!dependencies.publicOrigin) return skip("public_origin_missing");

    if (!isStorageReady) {
      try {
        await dependencies.probeStorage();
        isStorageReady = true;
      } catch (error) {
        return skip(`storage_${serializeError(error).name}`);
      }
    }

    const code = createReportSealCode();
    const verifyPage = `${dependencies.publicOrigin}/verificar`;
    const file = await dependencies.sealPdf(input.file, {
      verifyUrl: `${verifyPage}/${code}`,
      verifyPage: verifyPage.replace(/^https?:\/\//, ""),
      code: formatReportSealCode(code),
      issuedOn: ISSUE_DATE.format(input.now),
    });

    if (!file) return skip("pdf_not_rewritable");
    // Pasado el límite, el portal ya no podría abrir el archivo entregado.
    if (file.length > dependencies.maxFileBytes) return skip("file_too_large");

    return { file, seal: { code, sha256: hashReportFile(file) } };
  };
}

export const sealUploadedReport = createReportSealer({
  // Sólo la dirección explícita: un QR impreso con otra no se puede corregir.
  publicOrigin: ENV.publicSiteUrl,
  maxFileBytes: ENV.maxUploadFileSizeMb * 1024 * 1024,
  probeStorage: probeReportSealStorage,
  sealPdf: sealReportPdf,
});

export const registerReportSeal = insertReportSeal;
