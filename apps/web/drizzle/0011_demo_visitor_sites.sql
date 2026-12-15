CREATE TABLE IF NOT EXISTS "demo_visitor_sites" (
  "site_id" uuid PRIMARY KEY NOT NULL REFERENCES "sites"("id") ON DELETE CASCADE,
  "session_id" text NOT NULL,
  "ip_hash" text,
  "audits_used" integer DEFAULT 0 NOT NULL,
  "uptime_checks_used" integer DEFAULT 0 NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "demo_visitor_sites_session_idx" ON "demo_visitor_sites" ("session_id");
CREATE INDEX IF NOT EXISTS "demo_visitor_sites_expires_idx" ON "demo_visitor_sites" ("expires_at");
