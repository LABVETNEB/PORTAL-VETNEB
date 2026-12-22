import { createHash, randomBytes, randomUUID } from "node:crypto";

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
export const ADMIN_MFA_RECOVERY_CODE_COUNT = 10;
export const ADMIN_MFA_STEP_UP_WINDOW_MS = 10 * 60 * 1000;

type ChallengePurpose = "login" | "register" | "recovery" | "step_up";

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
  countUnusedRecoveryCodes(adminUserId: number): Promise<number>;
  // Reemplaza el lote: los códigos sin usar del lote anterior quedan inválidos.
  replaceRecoveryCodes(input: {
    adminUserId: number;
    digests: string[];
    batchId: string;
    now: Date;
  }): Promise<void>;
  // Atómico: sólo un consumo concurrente del mismo código gana.
  consumeRecoveryCode(
    adminUserId: number,
    digest: string,
    now: Date,
  ): Promise<boolean>;
  revokeCredential(input: {
    adminUserId: number;
    credentialRowId: number;
    now: Date;
  }): Promise<"revoked" | "not_found" | "last_credential">;
  // Revoca credenciales y sesiones, inserta la nueva y regenera los códigos en
  // una sola transacción.
  completeRecovery(input: {
    adminUserId: number;
    credential: Parameters<AdminMfaRepository["insertCredential"]>[0];
    digests: string[];
    batchId: string;
    now: Date;
  }): Promise<number | null>;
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

export function newRecoveryCode(): string {
  return randomBytes(16).toString("hex").match(/.{4}/g)!.join("-");
}

export function recoveryDigest(code: unknown): string | null {
  const normalized =
    typeof code === "string" ? code.toLowerCase().replace(/[^0-9a-f]/g, "") : "";

  return normalized.length === 32
    ? createHash("sha256")
        .update(`admin-mfa-recovery\n${normalized}`)
        .digest("hex")
    : null;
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
  // MFA obligatorio: una cuenta sin credencial también pasa por el segundo
  // paso, donde sólo puede registrar un autenticador con un código del operador.
  required?: boolean;
}) {
  const { repository, relyingParty } = deps;
  const required = deps.required === true;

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

  async function openRegistration(input: {
    adminUserId: number;
    username: string;
    purpose: "register" | "recovery";
    sessionId: number | null;
    exclude: AdminMfaCredentialRecord[];
    now: number;
  }) {
    if (!relyingParty) {
      return null;
    }

    const opened = await openChallenge({
      adminUserId: input.adminUserId,
      purpose: input.purpose,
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
      excludeCredentials: input.exclude.map(toDescriptor),
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "required",
      },
    });

    return { token: opened.token, options };
  }

  // Gasta un intento, verifica la atestación y consume el desafío.
  async function verifyNewCredential(
    challenge: AdminMfaChallengeRecord,
    response: RegistrationResponseJSON | undefined,
    now: number,
  ) {
    if (
      !relyingParty ||
      !response ||
      !(await repository.registerChallengeAttempt(
        challenge.id,
        ADMIN_MFA_CHALLENGE_MAX_ATTEMPTS,
      ))
    ) {
      return null;
    }

    let verification;

    try {
      verification = await verifyRegistrationResponse({
        response,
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
      !(await repository.consumeChallenge(challenge.id, new Date(now)))
    ) {
      return null;
    }

    const { credential, credentialDeviceType, credentialBackedUp } =
      verification.registrationInfo;

    return {
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      signCount: credential.counter,
      transports: credential.transports?.join(",").slice(0, 120) ?? null,
      backupEligible: credentialDeviceType === "multiDevice",
      backupState: credentialBackedUp,
    };
  }

  async function replaceCodes(adminUserId: number, now: number) {
    const codes = Array.from(
      { length: ADMIN_MFA_RECOVERY_CODE_COUNT },
      newRecoveryCode,
    );

    await repository.replaceRecoveryCodes({
      adminUserId,
      digests: codes.map((code) => recoveryDigest(code)!),
      batchId: randomUUID(),
      now: new Date(now),
    });

    return codes;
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

      if (credentials.length === 0 && !required) {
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

    // Reconfirmar con una credencial ya registrada, dentro de la sesión actual.
    async startStepUp(input: {
      adminUserId: number;
      sessionId: number;
      now: number;
    }) {
      const credentials = await repository.listActiveCredentials(
        input.adminUserId,
      );

      if (!relyingParty || credentials.length === 0) {
        return null;
      }

      const opened = await openChallenge({
        adminUserId: input.adminUserId,
        purpose: "step_up",
        sessionId: input.sessionId,
        now: input.now,
      });

      if (!opened) {
        return null;
      }

      return {
        token: opened.token,
        options: await generateAuthenticationOptions({
          rpID: relyingParty.rpId,
          challenge: toBytes(opened.challenge),
          allowCredentials: credentials.map(toDescriptor),
          userVerification: "required",
        }),
      };
    },

    async findStepUpChallenge(token: string, sessionId: number, now: number) {
      const challenge = await findChallenge(token, "step_up", now);

      return challenge && challenge.sessionId === sessionId ? challenge : null;
    },

    // Una cuenta sin credencial no puede reconfirmar: no hay segundo factor
    // que exigir. Con credencial y sin RP configurado se falla cerrado.
    async stepUpRequirement(
      adminUserId: number,
      mfaVerifiedAt: Date | null | undefined,
      now: number,
    ): Promise<"satisfied" | "required"> {
      if ((await repository.listActiveCredentials(adminUserId)).length === 0) {
        return "satisfied";
      }

      const verifiedAt = mfaVerifiedAt?.getTime();

      return relyingParty &&
        verifiedAt !== undefined &&
        now - verifiedAt <= ADMIN_MFA_STEP_UP_WINDOW_MS
        ? "satisfied"
        : "required";
    },

    async loginOptions(challenge: AdminMfaChallengeRecord) {
      if (!relyingParty) {
        return null;
      }

      const credentials = await repository.listActiveCredentials(
        challenge.adminUserId,
      );

      if (credentials.length === 0) {
        return null;
      }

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

      return openRegistration({
        adminUserId: input.adminUserId,
        username: input.username,
        purpose: "register",
        sessionId: input.sessionId,
        exclude: credentials,
        now: input.now,
      });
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
        !challenge ||
        challenge.adminUserId !== input.adminUserId ||
        challenge.sessionId !== input.sessionId
      ) {
        return null;
      }

      const credential = await verifyNewCredential(
        challenge,
        input.response,
        input.now,
      );

      if (!credential) {
        return null;
      }

      const credentialRowId = await repository.insertCredential({
        ...credential,
        adminUserId: input.adminUserId,
        label: input.label,
      });

      return credentialRowId === null ? null : { credentialRowId };
    },

    // Con dos autenticadores y sin códigos vigentes se emite el primer lote.
    async issueInitialRecoveryCodes(adminUserId: number, now: number) {
      const credentials = await repository.listActiveCredentials(adminUserId);

      if (
        credentials.length < 2 ||
        (await repository.countUnusedRecoveryCodes(adminUserId)) > 0
      ) {
        return null;
      }

      return replaceCodes(adminUserId, now);
    },

    regenerateRecoveryCodes: (adminUserId: number, now: number) =>
      replaceCodes(adminUserId, now),

    revokeCredential: (input: {
      adminUserId: number;
      credentialRowId: number;
      now: number;
    }) =>
      repository.revokeCredential({
        adminUserId: input.adminUserId,
        credentialRowId: input.credentialRowId,
        now: new Date(input.now),
      }),

    // Gasta el código y entrega las opciones de registro de un autenticador
    // nuevo. No otorga sesión: la contraseña ya se probó en el login.
    async startRecovery(input: {
      challenge: AdminMfaChallengeRecord;
      username: string;
      code: unknown;
      now: number;
    }) {
      const digest = recoveryDigest(input.code);

      if (
        !relyingParty ||
        !digest ||
        !(await repository.consumeChallenge(
          input.challenge.id,
          new Date(input.now),
        )) ||
        !(await repository.consumeRecoveryCode(
          input.challenge.adminUserId,
          digest,
          new Date(input.now),
        ))
      ) {
        return null;
      }

      return openRegistration({
        adminUserId: input.challenge.adminUserId,
        username: input.username,
        purpose: "recovery",
        sessionId: null,
        exclude: [],
        now: input.now,
      });
    },

    findRecoveryChallenge: (token: string, now: number) =>
      findChallenge(token, "recovery", now),

    async completeRecovery(input: {
      challenge: AdminMfaChallengeRecord;
      response: RegistrationResponseJSON | undefined;
      label: string;
      now: number;
    }): Promise<{ recoveryCodes: string[] } | null> {
      const credential = await verifyNewCredential(
        input.challenge,
        input.response,
        input.now,
      );

      if (!credential) {
        return null;
      }

      const codes = Array.from(
        { length: ADMIN_MFA_RECOVERY_CODE_COUNT },
        newRecoveryCode,
      );
      const stored = await repository.completeRecovery({
        adminUserId: input.challenge.adminUserId,
        credential: {
          ...credential,
          adminUserId: input.challenge.adminUserId,
          label: input.label,
        },
        digests: codes.map((code) => recoveryDigest(code)!),
        batchId: randomUUID(),
        now: new Date(input.now),
      });

      return stored === null ? null : { recoveryCodes: codes };
    },
  };
}

export type AdminMfaService = ReturnType<typeof createAdminMfaService>;
