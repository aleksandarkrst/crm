ALTER TABLE "meeting_minutes" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "meeting_minutes_sends" ADD COLUMN "pdf_bytes" integer;--> statement-breakpoint
ALTER TABLE "meeting_minutes" ADD CONSTRAINT "meeting_minutes_language_ck" CHECK ("meeting_minutes"."language" is null or "meeting_minutes"."language" in ('en', 'sr'));