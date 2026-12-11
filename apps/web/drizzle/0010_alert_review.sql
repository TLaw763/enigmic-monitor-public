ALTER TABLE "vulnerability_alerts" ADD COLUMN IF NOT EXISTS "dismissed_at" timestamp with time zone;
ALTER TABLE "vulnerability_alerts" ADD COLUMN IF NOT EXISTS "dismissed_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "vulnerability_alerts" ADD COLUMN IF NOT EXISTS "dismiss_note" text;
