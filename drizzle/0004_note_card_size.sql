ALTER TABLE "notes" ADD COLUMN "width" integer;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "height" integer;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "is_minimized" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_width_bounds" CHECK ("notes"."width" is null or "notes"."width" between 220 and 680);--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_height_bounds" CHECK ("notes"."height" is null or "notes"."height" between 160 and 720);