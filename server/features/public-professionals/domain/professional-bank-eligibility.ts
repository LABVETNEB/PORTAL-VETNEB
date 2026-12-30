export const PROFESSIONAL_BANK_ELIGIBILITY_DAYS = 90;
export const HISTOPATHOLOGY_REPORT_STUDY_TYPE = "histopatologia" as const;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export type ProfessionalBankReportDeliveryCandidate = {
  studyType?: string | null;
  deliveredAt?: Date | string | number | null;
  deliveredByAdmin?: boolean | null;
};

export function isHistopathologyReport(input: {
  studyType?: string | null;
}): boolean {
  return input.studyType === HISTOPATHOLOGY_REPORT_STUDY_TYPE;
}

function normalizeDate(value: Date | string | number | null | undefined): Date | null {
  if (value == null) {
    return null;
  }

  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MILLISECONDS_PER_DAY);
}

export function getProfessionalBankEligibilityWindow(now: Date) {
  return {
    now,
    deliveredFrom: addDays(now, -PROFESSIONAL_BANK_ELIGIBILITY_DAYS),
  };
}

export function getEligibleUntil(lastDeliveredAt: Date): Date {
  return addDays(lastDeliveredAt, PROFESSIONAL_BANK_ELIGIBILITY_DAYS);
}

export function isProfessionalBankEligible(
  lastDeliveredAt: Date | string | number | null | undefined,
  now: Date,
): boolean {
  const deliveredAt = normalizeDate(lastDeliveredAt);

  if (!deliveredAt) {
    return false;
  }

  const { deliveredFrom } = getProfessionalBankEligibilityWindow(now);
  return deliveredAt.getTime() >= deliveredFrom.getTime();
}

export function getLastHistopathologyReportDeliveredAt(
  reports: readonly ProfessionalBankReportDeliveryCandidate[],
): Date | null {
  let latest: Date | null = null;

  for (const report of reports) {
    if (!report.deliveredByAdmin || !isHistopathologyReport(report)) {
      continue;
    }

    const deliveredAt = normalizeDate(report.deliveredAt);

    if (!deliveredAt) {
      continue;
    }

    if (!latest || deliveredAt.getTime() > latest.getTime()) {
      latest = deliveredAt;
    }
  }

  return latest;
}

export function getProfessionalBankEligibility(
  reports: readonly ProfessionalBankReportDeliveryCandidate[],
  now: Date,
) {
  const lastHistopathologyReportDeliveredAt =
    getLastHistopathologyReportDeliveredAt(reports);
  const eligible = isProfessionalBankEligible(
    lastHistopathologyReportDeliveredAt,
    now,
  );

  return {
    eligible,
    lastHistopathologyReportDeliveredAt,
    eligibleUntil: lastHistopathologyReportDeliveredAt
      ? getEligibleUntil(lastHistopathologyReportDeliveredAt)
      : null,
  };
}
