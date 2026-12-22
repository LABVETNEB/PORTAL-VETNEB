-- PR-SEC-19h: estado de deshabilitación de cuentas. Sólo columnas nullable, sin
-- default ni backfill: toda fila existente queda activa (disabled_at IS NULL).
-- Ningún código lee estas columnas todavía (19i).

ALTER TABLE "admin_users"
  ADD COLUMN IF NOT EXISTS "disabled_at" timestamp,
  ADD COLUMN IF NOT EXISTS "disabled_by_admin_user_id" integer
    REFERENCES "admin_users" ("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "disabled_reason_code" varchar(32);

ALTER TABLE "clinic_users"
  ADD COLUMN IF NOT EXISTS "disabled_at" timestamp,
  ADD COLUMN IF NOT EXISTS "disabled_by_admin_user_id" integer
    REFERENCES "admin_users" ("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "disabled_reason_code" varchar(32);

ALTER TABLE "clinics"
  ADD COLUMN IF NOT EXISTS "disabled_at" timestamp,
  ADD COLUMN IF NOT EXISTS "disabled_by_admin_user_id" integer
    REFERENCES "admin_users" ("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "disabled_reason_code" varchar(32);

-- Motivo de código cerrado (sin texto libre). NOT VALID no revisa filas viejas,
-- que no tienen valor; las nuevas sí se validan.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'admin_users_disabled_reason_code_check'
  ) THEN
    ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_disabled_reason_code_check"
      CHECK ("disabled_reason_code" IS NULL OR "disabled_reason_code" IN
        ('security_incident', 'offboarding', 'billing', 'requested', 'other')) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clinic_users_disabled_reason_code_check'
  ) THEN
    ALTER TABLE "clinic_users" ADD CONSTRAINT "clinic_users_disabled_reason_code_check"
      CHECK ("disabled_reason_code" IS NULL OR "disabled_reason_code" IN
        ('security_incident', 'offboarding', 'billing', 'requested', 'other')) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clinics_disabled_reason_code_check'
  ) THEN
    ALTER TABLE "clinics" ADD CONSTRAINT "clinics_disabled_reason_code_check"
      CHECK ("disabled_reason_code" IS NULL OR "disabled_reason_code" IN
        ('security_incident', 'offboarding', 'billing', 'requested', 'other')) NOT VALID;
  END IF;
END $$;

-- Rollback (manual, documented in docs/implementation/PR-SEC-19h-account-disable-schema.md).
-- Antes de revertir con enforcement desplegado (19i) leer el ADR §9: revertir reactiva de
-- hecho las cuentas deshabilitadas.
--   ALTER TABLE "clinics"
--     DROP COLUMN IF EXISTS "disabled_reason_code",
--     DROP COLUMN IF EXISTS "disabled_by_admin_user_id",
--     DROP COLUMN IF EXISTS "disabled_at";
--   ALTER TABLE "clinic_users"
--     DROP COLUMN IF EXISTS "disabled_reason_code",
--     DROP COLUMN IF EXISTS "disabled_by_admin_user_id",
--     DROP COLUMN IF EXISTS "disabled_at";
--   ALTER TABLE "admin_users"
--     DROP COLUMN IF EXISTS "disabled_reason_code",
--     DROP COLUMN IF EXISTS "disabled_by_admin_user_id",
--     DROP COLUMN IF EXISTS "disabled_at";
