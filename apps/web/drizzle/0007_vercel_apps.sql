ALTER TYPE "site_platform" ADD VALUE IF NOT EXISTS 'vercel' BEFORE 'generic';

ALTER TABLE "sites" ADD COLUMN IF NOT EXISTS "vercel_project" text;
