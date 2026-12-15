CREATE TABLE IF NOT EXISTS "page_timings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "run_id" uuid NOT NULL REFERENCES "audit_runs"("id") ON DELETE CASCADE,
  "url" text NOT NULL,
  "data" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "page_timings_run_id_idx" ON "page_timings" ("run_id");
