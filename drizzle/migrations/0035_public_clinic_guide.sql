-- Guía pública de clínicas: provincia, horarios, guardia, urgencias y equipo de
-- cada clínica, y contadores diarios anónimos de la guía. Sólo tablas nuevas y un
-- índice: ninguna columna ni fila existente cambia.

CREATE TABLE IF NOT EXISTS "clinic_public_attention" (
  "clinic_id" integer PRIMARY KEY
    REFERENCES "clinics" ("id") ON DELETE CASCADE,
  "province" varchar(60),
  "opening_hours" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "handles_emergencies" boolean DEFAULT false NOT NULL,
  "is_open_24h" boolean DEFAULT false NOT NULL,
  "emergency_phone" varchar(50),
  "staff" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
-- Un contador por día, evento y asunto. No guarda IP, cookie ni dato del visitante.
CREATE TABLE IF NOT EXISTS "public_guide_daily_metrics" (
  "day" date NOT NULL,
  "event" varchar(24) NOT NULL,
  "subject" varchar(160) DEFAULT '' NOT NULL,
  "count" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "public_guide_daily_metrics_pk" PRIMARY KEY ("day", "event", "subject")
);
--> statement-breakpoint
-- El equipo y las urgencias se buscan por palabra dentro del texto de la ficha.
CREATE INDEX IF NOT EXISTS "clinic_public_search_text_vector_idx"
  ON "clinic_public_search"
  USING gin (to_tsvector('simple', immutable_unaccent("search_text")));

-- Rollback (manual, documentado en docs/implementation/public-clinic-guide.md).
-- Antes hay que volver a la versión anterior del backend, que no lee estas tablas.
-- Se pierden los horarios, el equipo y los contadores cargados.
--   DROP INDEX IF EXISTS "clinic_public_search_text_vector_idx";
--   DROP TABLE IF EXISTS "public_guide_daily_metrics";
--   DROP TABLE IF EXISTS "clinic_public_attention";
