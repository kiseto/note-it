import { sql } from "drizzle-orm";
import { bigint, check, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { NOTE_COLORS, NOTE_DEFAULTS, NOTE_LIMITS, NOTE_STATUSES } from "./contracts/notes";

export const noteColor = pgEnum("note_color", NOTE_COLORS);
export const noteStatus = pgEnum("note_status", NOTE_STATUSES);

export const notes = pgTable("notes", {
  id: uuid().primaryKey(),
  title: text().notNull().default(NOTE_DEFAULTS.title),
  content: text().notNull().default(NOTE_DEFAULTS.content),
  color: noteColor().notNull().default(NOTE_DEFAULTS.color),
  status: noteStatus().notNull().default(NOTE_DEFAULTS.status),
  x: integer().notNull().default(NOTE_DEFAULTS.x),
  y: integer().notNull().default(NOTE_DEFAULTS.y),
  zIndex: bigint("z_index", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (note) => [
  check("notes_title_length", sql`char_length(${note.title}) <= ${sql.raw(String(NOTE_LIMITS.titleLength))}`),
  check("notes_content_length", sql`char_length(${note.content}) <= ${sql.raw(String(NOTE_LIMITS.contentLength))}`),
  check("notes_position_bounds", sql`
    ${note.x} between ${sql.raw(String(NOTE_LIMITS.coordinateMin))} and ${sql.raw(String(NOTE_LIMITS.coordinateMax))}
    and ${note.y} between ${sql.raw(String(NOTE_LIMITS.coordinateMin))} and ${sql.raw(String(NOTE_LIMITS.coordinateMax))}
  `),
  uniqueIndex("notes_z_index_key").on(note.zIndex),
]);
