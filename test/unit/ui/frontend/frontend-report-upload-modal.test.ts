import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";
import { parseTsx } from "../dashboard/dashboard-source-oracle.ts";
import { functionNamed, runSource } from "../admin/source-function-runner.ts";

const UPLOAD_PANEL_PATH = "frontend/src/app/dashboard/admin/AdminReportsUploadPanel.tsx";
const INFORMES_PAGE_PATH = "frontend/src/app/dashboard/informes/page.tsx";
const ADMIN_PAGE_PATH = "frontend/src/app/dashboard/admin/page.tsx";
const ADMIN_CARD_PATH =
  "frontend/src/app/dashboard/admin/AdminParticularTokensCard.tsx";

type UploadScenario = {
  file?: string;
  clinicId?: number;
  tokenId?: string;
  patientName?: string;
  uploadDate?: string;
  isSubmitting?: boolean;
  failure?: unknown;
};

// Runs the panel's own submit handler and returns, in order, what it did.
async function submitUpload(source: string, scenario: UploadScenario) {
  const log: string[] = [];
  const sent: Array<[string, unknown]> = [];
  const handleUpload = runSource<(event: unknown) => Promise<void>>(
    functionNamed(parseTsx(source, UPLOAD_PANEL_PATH), "handleUpload"),
    {
      selectedClinic: scenario.clinicId === undefined ? null : { clinicId: scenario.clinicId },
      isSubmitting: scenario.isSubmitting ?? false,
      fileInputRef: { current: { files: scenario.file ? [scenario.file] : [] } },
      patientName: scenario.patientName ?? "",
      studyType: "citologia",
      uploadDate: scenario.uploadDate ?? "",
      particularTokenId: scenario.tokenId ?? "",
      FormData: class {
        append(name: string, value: unknown) {
          sent.push([name, value]);
        }
      },
      Error,
      setErrorMessage: (message: string | null) => log.push(`error: ${message}`),
      setIsSubmitting: (busy: boolean) => log.push(`busy: ${busy}`),
      uploadAdminReport: async () => {
        log.push("upload");
        if (scenario.failure !== undefined) throw scenario.failure;
        return { message: "Informe subido." };
      },
      resetForm: () => log.push("reset"),
      onOpenChange: (open: boolean) => log.push(`open: ${open}`),
      onUploaded: (message: string) => log.push(`uploaded: ${message}`),
    },
  );

  await handleUpload({ preventDefault: () => log.push("prevented") });
  return { log, sent };
}

test("report upload sends the clinic, the file and the study type, and closes on success", async () => {
  const { log, sent } = await submitUpload(read(UPLOAD_PANEL_PATH), { file: "informe.pdf", clinicId: 42 });

  assert.deepEqual(sent, [
    ["clinicId", "42"],
    ["file", "informe.pdf"],
    ["studyType", "citologia"],
  ]);
  assert.deepEqual(log, [
    "prevented",
    "busy: true",
    "error: null",
    "upload",
    "reset",
    "open: false",
    "uploaded: Informe subido.",
    "busy: false",
  ]);
});

test("report upload sends the optional fields only when they are filled in", async () => {
  const source = read(UPLOAD_PANEL_PATH);
  const { sent } = await submitUpload(source, {
    file: "informe.pdf",
    clinicId: 42,
    tokenId: "7",
    patientName: "  Luna  ",
    uploadDate: "2026-12-31",
  });

  assert.deepEqual(sent, [
    ["clinicId", "42"],
    ["file", "informe.pdf"],
    ["patientName", "Luna"],
    ["studyType", "citologia"],
    ["uploadDate", "2026-12-31"],
    ["particularTokenId", "7"],
  ]);

  // Mutation: a token field sent without a selected token must be noticed.
  const ungated = source.replace("if (particularTokenId) {", () => "if (true) {");
  assert.notEqual(ungated, source);
  const mutated = await submitUpload(ungated, { file: "informe.pdf", clinicId: 42 });
  assert.deepEqual(mutated.sent.at(-1), ["particularTokenId", ""]);
});

test("report upload sends nothing without a clinic, without a file or while another upload runs", async () => {
  const source = read(UPLOAD_PANEL_PATH);

  assert.deepEqual((await submitUpload(source, { file: "informe.pdf" })).log, ["prevented"]);
  assert.deepEqual(
    (await submitUpload(source, { file: "informe.pdf", clinicId: 42, isSubmitting: true })).log,
    ["prevented"],
  );
  assert.deepEqual((await submitUpload(source, { clinicId: 42 })).log, [
    "prevented",
    "error: Seleccione un archivo PDF para subir.",
  ]);
});

test("a failed report upload keeps the form open, explains the error and unlocks the form", async () => {
  const source = read(UPLOAD_PANEL_PATH);
  const failed = await submitUpload(source, {
    file: "informe.pdf",
    clinicId: 42,
    failure: "sin detalle",
  });

  assert.deepEqual(failed.log.slice(3), [
    "upload",
    "error: No se pudo subir el informe. Intente nuevamente.",
    "busy: false",
  ]);
});

test("report upload ignores a clinic search that a newer one replaced", async () => {
  const handler = functionNamed(parseTsx(read(UPLOAD_PANEL_PATH), UPLOAD_PANEL_PATH), "handleClinicSearch");

  for (const superseded of [false, true]) {
    const shown: unknown[] = [];
    const clinicRequestId = { current: 0 };
    const search = runSource<(event: unknown) => Promise<void>>(handler, {
      clinicQuery: " norte ",
      clinicRequestId,
      CLINIC_RESULT_LIMIT: 9,
      Error,
      setClinics: (clinics: unknown) => shown.push(clinics),
      setErrorMessage: () => undefined,
      setIsSearchingClinics: () => undefined,
      setSelectedClinic: () => undefined,
      setParticularTokens: () => undefined,
      setParticularTokenId: () => undefined,
      getAdminClinics: async ({ search: query }: { search: string }) => {
        if (superseded) clinicRequestId.current += 1;
        return { clinics: [query] };
      },
    });

    await search({ preventDefault: () => undefined });
    assert.deepEqual(shown, superseded ? [] : [["norte"]]);
  }
});

test("report upload keeps the file picker localized and restricted to PDF", () => {
  const source = read(UPLOAD_PANEL_PATH);

  assert.ok(source.includes('className="sr-only"'));
  assert.ok(source.includes('accept="application/pdf"'));
  assert.ok(source.includes('htmlFor="admin-report-file"'));
  assert.ok(source.includes("Sin archivo seleccionado"));
  assert.equal(source.includes("Choose File"), false);
  assert.equal(source.includes("No file chosen"), false);
});

test("report upload offers only the study types the backend accepts", () => {
  const source = read(UPLOAD_PANEL_PATH);

  // Legacy English slugs are rejected by the backend ("Tipo de estudio inválido").
  for (const rejected of ['"histopathology"', '"cytology"', '"immunohistochemistry"', '"special_stain"']) {
    assert.equal(source.includes(rejected), false, rejected);
  }
  assert.ok(source.includes("useState<string>(STUDY_TYPE_OPTIONS[0].value)"));
  assert.ok(source.includes("setStudyType(STUDY_TYPE_OPTIONS[0].value)"));
  assert.equal(source.includes('{ value: "", label: "Tipo de estudio" }'), false);
});

test("report upload announces errors and never creates tracking cases", () => {
  const source = read(UPLOAD_PANEL_PATH);

  assert.equal(source.split('role="alert"').length - 1, 2, "both steps announce their error");
  assert.ok(source.includes("aria-busy={isSubmitting}"));
  assert.equal(source.includes("createAdminStudyTrackingCase"), false);
});

test("frontend informes page does not expose admin report upload in clinic dashboard", () => {
  const source = read(INFORMES_PAGE_PATH);
  const removedSourceCopy = "Lectura clinic-" + "scoped conectada a";

  assert.equal(source.includes("AdminReportsUploadPanel"), false);
  assert.equal(source.includes("uploadAdminReport"), false);
  assert.equal(source.includes(removedSourceCopy), false);
  assert.equal(source.includes("dashboard administrador"), false);
});

test("frontend admin token workspace does not mount report upload", () => {
  const page = read(ADMIN_PAGE_PATH);
  const card = read(ADMIN_CARD_PATH);

  assert.ok(page.includes('id="admin-report-upload"'));
  assert.ok(page.includes("<AdminReportsCard />"));
  assert.equal(card.includes("AdminReportsUploadPanel"), false);
  assert.equal(card.includes("uploadAdminReport"), false);
  assert.equal(card.includes("triggerLabel={"), false);
  assert.equal(card.includes('"Subir informe para este token"'), false);
  assert.equal(card.includes('"Reemplazar informe"'), false);
  assert.equal(card.includes("presetParticularToken={token}"), false);
});
