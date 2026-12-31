import { eq } from "drizzle-orm";

import { db } from "../../../db.ts";
import { clinics, reports, reportSeals } from "../../../../drizzle/schema.ts";
import type { ReportCommandTransaction } from "./report-command-repository.ts";
import { parseReportSealCode, type ReportSeal } from "./report-seal-code.ts";

export async function insertReportSealWithinTransaction(
  tx: Pick<ReportCommandTransaction, "insert">,
  reportId: number,
  seal: ReportSeal,
): Promise<void> {
  await tx.insert(reportSeals).values({ reportId, ...seal });
}

export async function insertReportSeal(reportId: number, seal: ReportSeal): Promise<void> {
  await insertReportSealWithinTransaction(db, reportId, seal);
}

/** Falla si la tabla todavía no existe en esta base. */
export async function probeReportSealStorage(): Promise<void> {
  await db.select({ reportId: reportSeals.reportId }).from(reportSeals).limit(1);
}

/** Lo mínimo para reconocer el informe: nunca paciente, tutor ni archivo. */
export async function findSealedReportByCode(value: string) {
  const code = parseReportSealCode(value);
  if (!code) return null;

  const rows = await db
    .select({
      clinicName: clinics.name,
      studyType: reports.studyType,
      issuedAt: reportSeals.createdAt,
      sha256: reportSeals.sha256,
    })
    .from(reportSeals)
    .innerJoin(reports, eq(reports.id, reportSeals.reportId))
    .innerJoin(clinics, eq(clinics.id, reports.clinicId))
    .where(eq(reportSeals.code, code))
    .limit(1);

  return rows[0] ?? null;
}

export type SealedReport = NonNullable<Awaited<ReturnType<typeof findSealedReportByCode>>>;
