CREATE TYPE "public"."note_color" AS ENUM('yellow', 'peach', 'sage', 'lavender');--> statement-breakpoint
CREATE TYPE "public"."note_status" AS ENUM('todo', 'in_progress', 'done');--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"color" "note_color" DEFAULT 'yellow' NOT NULL,
	"status" "note_status" DEFAULT 'todo' NOT NULL,
	"x" integer DEFAULT 0 NOT NULL,
	"y" integer DEFAULT 0 NOT NULL,
	"z_index" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notes_title_length" CHECK (char_length("notes"."title") <= 120),
	CONSTRAINT "notes_content_length" CHECK (char_length("notes"."content") <= 10000),
	CONSTRAINT "notes_position_bounds" CHECK (
    "notes"."x" between 0 and 4096
    and "notes"."y" between 0 and 4096
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX "notes_z_index_key" ON "notes" USING btree ("z_index");