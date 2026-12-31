import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";

const REPORT_DOWNLOAD_BUTTON_PATH = "frontend/src/components/dashboard/ReportDownloadButton.tsx";

test("report file actions are client-side and keep typed props", () => {
  const source = read(REPORT_DOWNLOAD_BUTTON_PATH);

  assert.ok(source.includes('"use client";'));
  assert.ok(source.includes('import { useId, useState } from "react";'));
  assert.ok(source.includes("getReportDownloadUrl, getReportPreviewUrl"));
  assert.ok(source.includes('import { Download, Eye } from "lucide-react";'));
  assert.ok(source.includes("type ReportFileActionsProps = {"));
  assert.ok(source.includes("reportId: number | null;"));
  assert.ok(source.includes("hasFile?: boolean;"));
  assert.ok(source.includes('scope?: "clinic" | "admin";'));
  assert.ok(source.includes('align?: "start" | "end";'));
});

test("report file actions block unavailable or duplicate requests", () => {
  const source = read(REPORT_DOWNLOAD_BUTTON_PATH);

  assert.ok(source.includes("const [loadingAction, setLoadingAction] = useState<ReportAction | null>(null);"));
  assert.ok(source.includes("const [errorMessage, setErrorMessage] = useState<string | null>(null);"));
  assert.ok(source.includes("async function openReport(action: ReportAction, trigger?: HTMLElement)"));
  assert.ok(source.includes('if (!isAvailable || isLoading || typeof reportId !== "number") {'));
  assert.ok(source.includes("return;"));
  assert.ok(source.includes("setErrorMessage(null);"));
  assert.ok(source.includes("setLoadingAction(action);"));
  assert.ok(source.includes('if (action === "preview" && onPreview && trigger)'));
  assert.ok(source.includes('if (action === "download" && onDownload)'));
});

test("report file actions retrieve preview/download URLs and open them safely", () => {
  const source = read(REPORT_DOWNLOAD_BUTTON_PATH);

  assert.ok(source.includes('await getReportPreviewUrl(reportId, { scope })'));
  assert.ok(source.includes('await getReportDownloadUrl(reportId, { scope })'));
  assert.ok(source.includes("Informe no disponible para visualizar."));
  assert.ok(source.includes("Informe no disponible para descarga."));
  assert.ok(source.includes('window.open(url, "_blank", "noopener,noreferrer");'));
  assert.ok(source.includes("No se pudo obtener el enlace de visualización."));
  assert.ok(source.includes("No se pudo obtener el enlace de descarga."));
  assert.ok(source.includes("setLoadingAction(null);"));
});

test("report file actions render labels titles disabled and alert state", () => {
  const source = read(REPORT_DOWNLOAD_BUTTON_PATH);

  assert.ok(source.includes('disabled={!isAvailable || isLoading}'));
  assert.ok(source.includes('title={isAvailable ? "Ver informe" : unavailableTitle}'));
  assert.ok(source.includes('title={isAvailable ? "Descargar informe" : unavailableTitle}'));
  assert.ok(source.includes('isLoading'));
  assert.ok(source.includes('"Abriendo..."'));
  assert.ok(source.includes('"Preparando..."'));
  assert.ok(source.includes('hasFile'));
  assert.ok(source.includes('"Ver informe"'));
  assert.ok(source.includes('"Descargar"'));
  assert.ok(source.includes('"Archivo no disponible."'));
  assert.ok(source.includes("errorMessage ? ("));
  assert.ok(source.includes('role="alert"'));
  assert.ok(source.includes("{errorMessage}"));
  assert.ok(source.includes("export function ReportDownloadButton("));
});

test("apiFetch wrapper uses credentials include by default", () => {
  const API_PATH = "frontend/src/lib/api.ts";
  const source = read(API_PATH);

  assert.ok(
    source.includes('credentials: options.credentials ?? "include"'),
    'apiFetch must default credentials to "include" for admin session cookie',
  );
});
