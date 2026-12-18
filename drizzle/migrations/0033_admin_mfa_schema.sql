CREATE TABLE IF NOT EXISTS "admin_mfa_credentials" (
  "id" serial PRIMARY KEY NOT NULL,
  "admin_user_id" integer NOT NULL
    REFERENCES "admin_users" ("id") ON DELETE CASCADE,
  "credential_id" text NOT NULL,
  "public_key" text NOT NULL,
  "sign_count" bigint NOT NULL DEFAULT 0,
  "transports" varchar(120),
  "backup_eligible" boolean NOT NULL DEFAULT false,
  "backup_state" boolean NOT NULL DEFAULT false,
  "label" varchar(100) NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "last_used_at" timestamp,
  "revoked_at" timestamp,
  CONSTRAINT "admin_mfa_credentials_credential_id_unique" UNIQUE ("credential_id"),
  CONSTRAINT "admin_mfa_credentials_sign_count_check" CHECK (
    "sign_count" >= 0 AND "sign_count" <= 4294967295
  )
);

CREATE INDEX IF NOT EXISTS "admin_mfa_credentials_admin_user_id_idx"
  ON "admin_mfa_credentials" ("admin_user_id");

CREATE TABLE IF NOT EXISTS "admin_mfa_recovery_codes" (
  "id" serial PRIMARY KEY NOT NULL,
  "admin_user_id" integer NOT NULL
    REFERENCES "admin_users" ("id") ON DELETE CASCADE,
  "code_digest" varchar(64) NOT NULL,
  "batch_id" uuid NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "used_at" timestamp,
  CONSTRAINT "admin_mfa_recovery_codes_code_digest_unique" UNIQUE ("code_digest")
);

CREATE INDEX IF NOT EXISTS "admin_mfa_recovery_codes_admin_user_id_idx"
  ON "admin_mfa_recovery_codes" ("admin_user_id");

ALTER TABLE "admin_sessions"
  ADD COLUMN IF NOT EXISTS "mfa_verified_at" timestamp,
  ADD COLUMN IF NOT EXISTS "mfa_credential_id" integer
    REFERENCES "admin_mfa_credentials" ("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "step_up_at" timestamp;

CREATE TABLE IF NOT EXISTS "admin_auth_challenges" (
  "id" serial PRIMARY KEY NOT NULL,
  "token_digest" varchar(64) NOT NULL,
  "admin_user_id" integer NOT NULL
    REFERENCES "admin_users" ("id") ON DELETE CASCADE,
  "purpose" varchar(24) NOT NULL,
  "challenge" text NOT NULL,
  "session_id" integer
    REFERENCES "admin_sessions" ("id") ON DELETE CASCADE,
  "attempts" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "expires_at" timestamp NOT NULL,
  "consumed_at" timestamp,
  CONSTRAINT "admin_auth_challenges_token_digest_unique" UNIQUE ("token_digest"),
  CONSTRAINT "admin_auth_challenges_purpose_check" CHECK (
    "purpose" IN ('login', 'register', 'step_up', 'recovery', 'operator_enrollment')
  ),
  CONSTRAINT "admin_auth_challenges_attempts_check" CHECK ("attempts" >= 0)
);

CREATE INDEX IF NOT EXISTS "admin_auth_challenges_admin_user_id_idx"
  ON "admin_auth_challenges" ("admin_user_id");

CREATE INDEX IF NOT EXISTS "admin_auth_challenges_expires_at_idx"
  ON "admin_auth_challenges" ("expires_at");

-- Rollback (manual, documented in docs/implementation/PR-SEC-19b-admin-mfa-schema.md).
-- Order matters: drop dependents before the tables they reference.
--   DROP TABLE IF EXISTS "admin_auth_challenges";
--   ALTER TABLE "admin_sessions"
--     DROP COLUMN IF EXISTS "mfa_verified_at",
--     DROP COLUMN IF EXISTS "mfa_credential_id",
--     DROP COLUMN IF EXISTS "step_up_at";
--   DROP TABLE IF EXISTS "admin_mfa_recovery_codes";
--   DROP TABLE IF EXISTS "admin_mfa_credentials";
