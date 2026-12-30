import {
  concatTransformationMatrix,
  fill,
  PDFDocument,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingRgbColor,
  StandardFonts,
} from "pdf-lib";
import { encode } from "uqr";

const STRIP_HEIGHT = 62;
const MARGIN = 28;
const QR_SIZE = 50;
const QR_INSET = (STRIP_HEIGHT - QR_SIZE) / 2;
const TEXT_X = MARGIN + QR_SIZE + 12;
const INK = rgb(0.05, 0.21, 0.31);
const SOFT_INK = rgb(0.29, 0.36, 0.41);
// Una firma digital cubre bytes exactos: reescribir el archivo la invalidaría.
const DIGITAL_SIGNATURE_MARK = "/ByteRange";
const MAX_PAGES = 200;

export type ReportPdfSealText = {
  verifyUrl: string;
  verifyPage: string;
  code: string;
  issuedOn: string;
};

type Matrix = [number, number, number, number, number, number];

/** La franja se agrega debajo de lo que se ve, también en páginas giradas. */
function extendPage(page: PDFPage) {
  const { x, y, width, height } = page.getCropBox();
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const visibleWidth = angle % 180 === 0 ? width : height;
  const scale = visibleWidth < 480 ? visibleWidth / 480 : Math.max(1, visibleWidth / 1000);
  const strip = STRIP_HEIGHT * scale;
  const [box, matrix]: [[number, number, number, number], Matrix] =
    angle === 90
      ? [[x, y, width + strip, height], [0, scale, -scale, 0, x + width + strip, y]]
      : angle === 180
        ? [[x, y, width, height + strip], [-scale, 0, 0, -scale, x + width, y + height + strip]]
        : angle === 270
          ? [[x - strip, y, width + strip, height], [0, -scale, scale, 0, x - strip, y + height]]
          : [[x, y - strip, width, height + strip], [scale, 0, 0, scale, x, y - strip]];

  page.setMediaBox(...box);
  page.setCropBox(...box);

  return { matrix, stripWidth: visibleWidth / scale };
}

function drawQr(page: PDFPage, rows: boolean[][]) {
  const unit = QR_SIZE / rows.length;

  page.pushOperators(setFillingRgbColor(0, 0, 0));
  rows.forEach((row, rowIndex) => {
    for (let start = 0; start < row.length; start += 1) {
      if (!row[start]) continue;
      let end = start;
      while (row[end]) end += 1;
      page.pushOperators(
        rectangle(
          MARGIN + start * unit,
          QR_INSET + QR_SIZE - (rowIndex + 1) * unit,
          (end - start) * unit,
          unit,
        ),
      );
      start = end;
    }
  });
  page.pushOperators(fill());
}

/**
 * Agrega a cada página una franja con el QR de verificación, sin tapar nada de lo
 * que ya estaba. Devuelve `null` si el PDF no se puede reescribir sin dañarlo:
 * cifrado, firmado digitalmente, ilegible o demasiado largo.
 */
export async function sealReportPdf(file: Buffer, text: ReportPdfSealText): Promise<Buffer | null> {
  if (file.includes(DIGITAL_SIGNATURE_MARK)) return null;

  try {
    return await stampPages(
      await PDFDocument.load(file, { updateMetadata: false, throwOnInvalidObject: true }),
      text,
    );
  } catch {
    return null;
  }
}

async function stampPages(document: PDFDocument, text: ReportPdfSealText): Promise<Buffer | null> {
  const pages = document.getPages();

  if (pages.length === 0 || pages.length > MAX_PAGES) return null;

  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const { data: rows } = encode(text.verifyUrl, { ecc: "M", border: 0 });

  pages.forEach((page, index) => {
    const { matrix, stripWidth } = extendPage(page);

    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
    page.drawRectangle({ x: 0, y: 0, width: stripWidth, height: STRIP_HEIGHT, color: rgb(1, 1, 1) });
    page.drawLine({
      start: { x: MARGIN, y: STRIP_HEIGHT - 1 },
      end: { x: stripWidth - MARGIN, y: STRIP_HEIGHT - 1 },
      thickness: 0.5,
      color: SOFT_INK,
    });
    drawQr(page, rows);
    page.drawText("VETNEB® · Informe verificable", { x: TEXT_X, y: 41, size: 10, font: bold, color: INK });
    page.drawText(`Escanee el código o entre en ${text.verifyPage}`, {
      x: TEXT_X,
      y: 27,
      size: 8.5,
      font: regular,
      color: INK,
    });
    page.drawText(`Código ${text.code}`, { x: TEXT_X, y: 13, size: 8.5, font: bold, color: INK });

    const footnote = `Registrado el ${text.issuedOn} · Página ${index + 1} de ${pages.length}`;
    page.drawText(footnote, {
      x: stripWidth - MARGIN - regular.widthOfTextAtSize(footnote, 7.5),
      y: 13,
      size: 7.5,
      font: regular,
      color: SOFT_INK,
    });
    page.pushOperators(popGraphicsState());
  });

  return Buffer.from(await document.save({ updateFieldAppearances: false }));
}
