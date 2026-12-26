-- Safe additive migration: add nullable JSONB preferences columns to Organization and User
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "preferences" JSONB;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "preferences" JSONB;
