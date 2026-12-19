import { createHash, randomBytes } from "node:crypto";

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";

export const ADMIN_MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const ADMIN_MFA_CHALLENGE_MAX_ATTEMPTS = 5;
export const ADMIN_MFA_CHALLENGE_WINDOW_MS = 15 * 60 * 1000;
export const ADMIN_MFA_MAX_CHALLENGES_PER_WINDOW = 10;
export const ADMIN_MFA_MAX_CREDENTIALS = 10;

type ChallengePurpose = "login" | "register";

export type AdminMfaCredentialRecord = {
  id: number;
  credentialId: string;
  publicKey: string;
  signCount: number;
  transports: string | null;
  label: string;
  createdAt: Date;
  lastUsedAt: Date | null;
};

export type AdminMfaChallengeRecord = {
  id: number;
  adminUserId: number;
  sessionId: number | null;
  challenge: string;
};

export type AdminMfaRepository = {
  listActiveCredentials(adminUserId: number): Promise<AdminMfaCredentialRecord[]>;
  insertCredential(credential: {
    adminUserId: number;
    credentialId: string;
    publicKey: string;
    signCount: number;
    transports: string | null;
    backupEligible: boolean;
    backupState: boolean;
    label: string;
  }): Promise<number | null>;
  markCredentialUsed(input: {
    id: number;
    signCount: number;
    backupState: boolean;
    usedAt: Date;
  }): Promise<void>;
  // Cuenta e inserta como una sola operación; false si el cupo está agotado.
  createChallengeWithinLimit(
    challenge: {
      tokenDigest: string;
      adminUserId: number;
      purpose: ChallengePurpose;
      challenge: string;
      sessionId: number | null;
      createdAt: Date;
      expiresAt: Date;
    },
    limit: { since: Date; max: number },
  ): Promise<boolean>;
  findLiveChallenge(input: {
    tokenDigest: string;
    purpose: ChallengePurpose;
    now: Date;
    maxAttempts: number;
  }): Promise<AdminMfaChallengeRecord | null>;
  registerChallengeAttempt(id: number, maxAttempts: number): Promise<boolean>;
  consumeChallenge(id: number, consumedAt: Date): Promise<boolean>;
};

export type AdminMfaRelyingParty = {
  rpId: string;
  origins: readonly string[];
};

export type AdminMfaLoginStart =
  | { status: "not_required" }
  | { status: "unavailable" }
  | { status: "limited" }
  | { status: "challenge"; token: string };

function digest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function toBytes(value: string) {
  return new Uint8Array(Buffer.from(value, "base64url"));
}

function toDescriptor(credential: AdminMfaCredentialRecord) {
  return {
    id: credential.credentialId,
    transports: credential.transports?.split(","),
  };
}

export function createAdminMfaService(deps: {
  repository: AdminMfaRepository;
  relyingParty: AdminMfaRelyingParty | null;
}) {
  const { repository, relyingParty } = deps;

  async function openChallenge(input: {
    adminUserId: number;
    purpose: ChallengePurpose;
    sessionId: number | null;
    now: number;
  }): Promise<{ token: string; challenge: string } | null> {
    const token = randomBytes(32).toString("base64url");
    const challenge = randomBytes(32).toString("base64url");

    const created = await repository.createChallengeWithinLimit(
      {
        tokenDigest: digest(token),
        adminUserId: input.adminUserId,
        purpose: input.purpose,
        challenge,
        sessionId: input.sessionId,
        createdAt: new Date(input.now),
        expiresAt: new Date(input.now + ADMIN_MFA_CHALLENGE_TTL_MS),
      },
      {
        since: new Date(input.now - ADMIN_MFA_CHALLENGE_WINDOW_MS),
        max: ADMIN_MFA_MAX_CHALLENGES_PER_WINDOW,
      },
    );

    return created ? { token, challenge } : null;
  }

  function findChallenge(token: string, purpose: ChallengePurpose, now: number) {
    return repository.findLiveChallenge({
      tokenDigest: digest(token),
      purpose,
      now: new Date(now),
      maxAttempts: ADMIN_MFA_CHALLENGE_MAX_ATTEMPTS,
    });
  }

  return {
    isConfigured: () => relyingParty !== null,

    listCredentials: (adminUserId: number) =>
      repository.listActiveCredentials(adminUserId),

    // Una cuenta con credencial nunca cae a un solo factor: sin RP configurado
    // el login falla cerrado.
    async startLogin(
      adminUserId: number,
      now: number,
    ): Promise<AdminMfaLoginStart> {
      const credentials = await repository.listActiveCredentials(adminUserId);

      if (credentials.length === 0) {
        return { status: "not_required" };
      }

      if (!relyingParty) {
        return { status: "unavailable" };
      }

      const opened = await openChallenge({
        adminUserId,
        purpose: "login",
        sessionId: null,
        now,
      });

      return opened
        ? { status: "challenge", token: opened.token }
        : { status: "limited" };
    },

    findLoginChallenge: (token: string, now: number) =>
      findChallenge(token, "login", now),

    async loginOptions(challenge: AdminMfaChallengeRecord) {
      if (!relyingParty) {
        return null;
      }

      const credentials = await repository.listActiveCredentials(
        challenge.adminUserId,
      );

      return generateAuthenticationOptions({
        rpID: relyingParty.rpId,
        challenge: toBytes(challenge.challenge),
        allowCredentials: credentials.map(toDescriptor),
        userVerification: "required",
      });
    },

    async verifyLogin(input: {
      challenge: AdminMfaChallengeRecord;
      response: AuthenticationResponseJSON | undefined;
      now: number;
    }): Promise<{ credentialRowId: number } | null> {
      const { challenge, response, now } = input;

      if (
        !relyingParty ||
        !(await repository.registerChallengeAttempt(
          challenge.id,
          ADMIN_MFA_CHALLENGE_MAX_ATTEMPTS,
        )) ||
        !response
      ) {
        return null;
      }

      const credential = (
        await repository.listActiveCredentials(challenge.adminUserId)
      ).find((candidate) => candidate.credentialId === response.id);

      if (!credential) {
        return null;
      }

      let verification;

      try {
        verification = await verifyAuthenticationResponse({
          response,
          expectedChallenge: challenge.challenge,
          expectedOrigin: [...relyingParty.origins],
          expectedRPID: relyingParty.rpId,
          requireUserVerification: true,
          credential: {
            id: credential.credentialId,
            publicKey: toBytes(credential.publicKey),
            counter: credential.signCount,
          },
        });
      } catch {
        return null;
      }

      if (
        !verification.verified ||
        !(await repository.consumeChallenge(challenge.id, new Date(now)))
      ) {
        return null;
      }

      await repository.markCredentialUsed({
        id: credential.id,
        signCount: verification.authenticationInfo.newCounter,
        backupState: verification.authenticationInfo.credentialBackedUp,
        usedAt: new Date(now),
      });

      return { credentialRowId: credential.id };
    },

    async registrationOptions(input: {
      adminUserId: number;
      username: string;
      sessionId: number;
      now: number;
    }) {
      if (!relyingParty) {
        return null;
      }

      const credentials = await repository.listActiveCredentials(
        input.adminUserId,
      );

      if (credentials.length >= ADMIN_MFA_MAX_CREDENTIALS) {
        return null;
      }

      const opened = await openChallenge({
        adminUserId: input.adminUserId,
        purpose: "register",
        sessionId: input.sessionId,
        now: input.now,
      });

      if (!opened) {
        return null;
      }

      const options = await generateRegistrationOptions({
        rpName: "Portal VETNEB",
        rpID: relyingParty.rpId,
        userName: input.username,
        userID: new Uint8Array(Buffer.from(`admin:${input.adminUserId}`)),
        challenge: toBytes(opened.challenge),
        attestationType: "none",
        excludeCredentials: credentials.map(toDescriptor),
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "required",
        },
      });

      return { token: opened.token, options };
    },

    async verifyRegistration(input: {
      token: string;
      adminUserId: number;
      sessionId: number;
      response: RegistrationResponseJSON | undefined;
      label: string;
      now: number;
    }): Promise<{ credentialRowId: number } | null> {
      const challenge = await findChallenge(input.token, "register", input.now);

      if (
        !relyingParty ||
        !challenge ||
        challenge.adminUserId !== input.adminUserId ||
        challenge.sessionId !== input.sessionId ||
        !(await repository.registerChallengeAttempt(
          challenge.id,
          ADMIN_MFA_CHALLENGE_MAX_ATTEMPTS,
        )) ||
        !input.response
      ) {
        return null;
      }

      let verification;

      try {
        verification = await verifyRegistrationResponse({
          response: input.response,
          expectedChallenge: challenge.challenge,
          expectedOrigin: [...relyingParty.origins],
          expectedRPID: relyingParty.rpId,
          requireUserVerification: true,
        });
      } catch {
        return null;
      }

      if (
        !verification.verified ||
        !(await repository.consumeChallenge(challenge.id, new Date(input.now)))
      ) {
        return null;
      }

      const { credential, credentialDeviceType, credentialBackedUp } =
        verification.registrationInfo;
      const credentialRowId = await repository.insertCredential({
        adminUserId: input.adminUserId,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString("base64url"),
        signCount: credential.counter,
        transports: credential.transports?.join(",").slice(0, 120) ?? null,
        backupEligible: credentialDeviceType === "multiDevice",
        backupState: credentialBackedUp,
        label: input.label,
      });

      return credentialRowId === null ? null : { credentialRowId };
    },
  };
}

export type AdminMfaService = ReturnType<typeof createAdminMfaService>;
