import { ENV } from "../../lib/env.ts";
import { createAdminMfaService } from "./application/admin-mfa-service.ts";
import { adminMfaRepository } from "./infrastructure/admin-mfa-repository.ts";

export * from "./application/admin-mfa-service.ts";

export function createDefaultAdminMfaService() {
  return createAdminMfaService({
    repository: adminMfaRepository,
    relyingParty: ENV.webauthn,
    required: ENV.adminMfaRequired,
  });
}
