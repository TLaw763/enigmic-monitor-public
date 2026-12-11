CREATE TABLE IF NOT EXISTS "site_groups" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "team_id" uuid NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "sites" ADD COLUMN IF NOT EXISTS "group_id" uuid REFERENCES "site_groups"("id") ON DELETE SET NULL;
