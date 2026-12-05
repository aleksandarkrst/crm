-- The meeting page (CD-541): each meeting's minutes language (English or Srpski) and each send's PDF size.
-- Expand only: two nullable columns and a check that allows null, so the old code runs on it unchanged.
-- Was 0134 on the branch; renumbered after CD-540's 0134_internal_meetings. IF NOT EXISTS and the
-- DROP ... IF EXISTS let a database that already ran the old 0134 (the shared dev database) run this too.
ALTER TABLE "meeting_minutes" ADD COLUMN IF NOT EXISTS "language" text;--> statement-breakpoint
ALTER TABLE "meeting_minutes_sends" ADD COLUMN IF NOT EXISTS "pdf_bytes" integer;--> statement-breakpoint
ALTER TABLE "meeting_minutes" DROP CONSTRAINT IF EXISTS "meeting_minutes_language_ck";--> statement-breakpoint
ALTER TABLE "meeting_minutes" ADD CONSTRAINT "meeting_minutes_language_ck" CHECK ("meeting_minutes"."language" is null or "meeting_minutes"."language" in ('en', 'sr'));
