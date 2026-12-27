CREATE TYPE "public"."note_priority" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
ALTER TABLE "notes" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "notes" ALTER COLUMN "status" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "priority" "note_priority";--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "date" date;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_priority_requires_status" CHECK ("notes"."priority" is null or "notes"."status" is not null);