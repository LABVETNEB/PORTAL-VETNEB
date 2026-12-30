import { cache } from "react";
import { headers } from "next/headers";

import {
  getPublicDirectory,
  getPublicProfessional,
  searchPublicProfessionals,
  type PublicProfessional,
} from "@/lib/api";
import { ApiResponseError } from "@/lib/api-error";
import {
  parsePublicProfessionalClinicId,
  PUBLIC_PROFESSIONALS_PAGE_SIZE,
} from "@/lib/public-professionals";
import { pickClientIpHeaders } from "@/lib/security/client-ip-signing";

const READ_TIMEOUT_MS = 3000;
const DIRECTORY_REVALIDATE_SECONDS = 600;

/** The visitor's IP travels as proxy.ts signed it, so the read counts against their own quota. */
async function getVisitorReadOptions(): Promise<RequestInit> {
  return {
    cache: "no-store",
    headers: pickClientIpHeaders(await headers()),
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  };
}

/**
 * The profile, once per request for the page and its metadata: "missing" when it
 * does not exist and null when it could not be read, so the browser tries again.
 */
export const readPublicProfile = cache(
  async (value: string): Promise<PublicProfessional | "missing" | null> => {
    const clinicId = parsePublicProfessionalClinicId(value);

    if (clinicId === null) return "missing";

    try {
      return (await getPublicProfessional(clinicId, await getVisitorReadOptions())).professional;
    } catch (error) {
      return error instanceof ApiResponseError && error.status === 404 ? "missing" : null;
    }
  },
);

export type PublicListing = { professionals: PublicProfessional[]; total: number };

/** The first clinics of the guide or of one city; null when they could not be read. */
export async function readPublicListing(city?: string): Promise<PublicListing | null> {
  try {
    const { professionals, total } = await searchPublicProfessionals(
      { city, limit: PUBLIC_PROFESSIONALS_PAGE_SIZE, offset: 0 },
      await getVisitorReadOptions(),
    );

    return { professionals, total };
  } catch {
    return null;
  }
}

/** Shared by every visitor, so the frontend server keeps it for ten minutes. */
export const readPublicDirectory = cache(() =>
  getPublicDirectory({
    next: { revalidate: DIRECTORY_REVALIDATE_SECONDS },
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  }),
);
