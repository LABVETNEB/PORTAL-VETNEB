-- Código de autenticidad de cada informe y suscripciones a los avisos de la app
-- instalada. Sólo tablas nuevas: ninguna columna ni fila existente cambia.

-- El código impreso en el QR y la huella SHA-256 del archivo entregado.
CREATE TABLE IF NOT EXISTS "report_seals" (
  "report_id" integer PRIMARY KEY
    REFERENCES "reports" ("id") ON DELETE CASCADE,
  "code" varchar(20) NOT NULL UNIQUE,
  "sha256" varchar(64) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Un navegador que pidió avisos. Pertenece a un usuario de clínica o a un código
-- de particular, nunca a los dos; se borra junto con su dueño.
CREATE TABLE IF NOT EXISTS "push_subscriptions" (
  "id" serial PRIMARY KEY,
  "endpoint" varchar(1000) NOT NULL UNIQUE,
  "p256dh" varchar(120) NOT NULL,
  "auth" varchar(40) NOT NULL,
  "clinic_user_id" integer REFERENCES "clinic_users" ("id") ON DELETE CASCADE,
  "particular_token_id" integer REFERENCES "particular_tokens" ("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "push_subscriptions_single_owner_chk"
    CHECK (num_nonnulls("clinic_user_id", "particular_token_id") = 1)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "push_subscriptions_clinic_user_id_idx"
  ON "push_subscriptions" ("clinic_user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "push_subscriptions_particular_token_id_idx"
  ON "push_subscriptions" ("particular_token_id");

-- Rollback (manual, documentado en docs/implementation/report-seals-push-alerts.md).
-- Antes hay que volver a la versión anterior del backend. Los QR ya impresos dejan
-- de verificarse y los avisos activados se pierden.
--   DROP TABLE IF EXISTS "push_subscriptions";
--   DROP TABLE IF EXISTS "report_seals";
