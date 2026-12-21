import { ENV } from "../../lib/env.ts";
import { createAccountDisableService } from "./application/account-disable-service.ts";
import { accountDisableRepository } from "./infrastructure/account-disable-repository.ts";

export * from "./application/account-disable-service.ts";

export function createDefaultAccountDisableService() {
  return createAccountDisableService({
    repository: accountDisableRepository,
    mfaRequired: ENV.adminMfaRequired,
  });
}
