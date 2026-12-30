import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

import { PDFDocument, degrees } from "pdf-lib";

process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

const { createReportSealer } = await import(
  "../../../../server/features/reports/composition/report-seal-composition.ts"
);
const { createReportSealCode, formatReportSealCode, parseReportSealCode } = await import(
  "../../../../server/features/reports/infrastructure/report-seal-code.ts"
);
const { sealReportPdf } = await import(
  "../../../../server/features/reports/infrastructure/report-pdf-seal.ts"
);

const SEAL = {
  verifyUrl: "https://portal.example/verificar/0123456789ABCDEFGHJK",
  verifyPage: "portal.example/verificar",
  code: "01234-56789-ABCDE-FGHJK",
  issuedOn: "30/12/2026",
};

async function buildPdf(...pages: Array<[width: number, height: number, angle?: number]>) {
  const pdf = await PDFDocument.create();
  for (const [width, height, angle] of pages) {
    const page = pdf.addPage([width, height]);
    page.drawText("Informe sintetico", { x: 20, y: 20, size: 10 });
    page.setRotation(degrees(angle ?? 0));
  }
  return Buffer.from(await pdf.save());
}

test("el código del QR se reconoce como lo escribiría una persona y no se repite", () => {
  const codes = Array.from({ length: 500 }, createReportSealCode);

  assert.equal(new Set(codes).size, 500);
  for (const code of codes) assert.equal(parseReportSealCode(formatReportSealCode(code)), code);

  assert.equal(formatReportSealCode("0123456789ABCDEFGHJK"), "01234-56789-ABCDE-FGHJK");
  assert.equal(parseReportSealCode(" o1234 56789-abcde-fghjk "), "01234" + "56789ABCDEFGHJK");
  for (const value of [undefined, 7, "", "01234", "0123456789ABCDEFGHJKM", "0123456789ABCDEFGHJ%", "U".repeat(20)]) {
    assert.equal(parseReportSealCode(value), null);
  }
});

test("el sello agrega una franja a cada página sin tocar el contenido ni el giro", async () => {
  const original = await buildPdf([595, 842], [842, 595, 90], [595, 842, 180], [595, 842, 270]);
  const sealed = await sealReportPdf(original, SEAL);
  assert.ok(sealed);

  const before = (await PDFDocument.load(original)).getPages();
  const after = (await PDFDocument.load(sealed)).getPages();
  assert.deepEqual(
    after.map((page) => page.getRotation().angle),
    [0, 90, 180, 270],
  );
  after.forEach((page, index) => {
    const old = before[index].getMediaBox();
    const box = page.getMediaBox();
    const grown = [box.width - old.width, box.height - old.height].map(Math.round).sort((a, b) => a - b);
    assert.equal(grown[0], 0);
    assert.ok(grown[1] > 40, `página ${index}: ${grown[1]}`);
  });
});

test("un archivo que no se puede sellar vuelve como estaba", async () => {
  const signed = Buffer.concat([await buildPdf([595, 842]), Buffer.from("\n% /ByteRange [0 10 20 30]")]);

  for (const file of [Buffer.from("no es un pdf"), Buffer.from("%PDF-1.7\ntruncado"), signed]) {
    assert.equal(await sealReportPdf(file, SEAL), null);
  }
});

test("la huella corresponde al archivo entregado y ninguna falla frena la subida", async () => {
  const file = await buildPdf([595, 842]);
  const input = { file, mimeType: "application/pdf", now: new Date("2026-12-31T02:00:00.000Z") };
  const stamps: Array<Parameters<typeof sealReportPdf>[1]> = [];
  let probes = 0;
  const base = {
    publicOrigin: "https://portal.example",
    maxFileBytes: 1024 * 1024,
    probeStorage: async () => {
      probes += 1;
    },
    sealPdf: async (source: Buffer, stamp: Parameters<typeof sealReportPdf>[1]) => {
      stamps.push(stamp);
      return Buffer.concat([source, Buffer.from(stamp.code)]);
    },
  };

  const seal = createReportSealer(base);
  const first = await seal(input);
  assert.ok(first && (await seal(input)));
  assert.equal(probes, 1);
  assert.equal(first.seal.sha256, crypto.createHash("sha256").update(first.file).digest("hex"));
  assert.deepEqual(stamps[0], {
    verifyUrl: `https://portal.example/verificar/${first.seal.code}`,
    verifyPage: "portal.example/verificar",
    code: formatReportSealCode(first.seal.code),
    issuedOn: "30/12/2026",
  });

  const missingTable = async () => {
    throw new Error("relation does not exist");
  };
  assert.equal(await seal({ ...input, mimeType: "image/png" }), null);
  for (const change of [
    { publicOrigin: undefined },
    { probeStorage: missingTable },
    { sealPdf: async () => null },
    { maxFileBytes: 10 },
  ]) {
    assert.equal(await createReportSealer({ ...base, ...change })(input), null);
  }
});
