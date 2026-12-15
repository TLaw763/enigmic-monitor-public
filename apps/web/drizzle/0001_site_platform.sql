CREATE TYPE "public"."site_platform" AS ENUM('wordpress', 'webflow', 'generic');--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "platform" "site_platform" DEFAULT 'generic' NOT NULL;
