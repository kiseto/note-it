import { sql } from "drizzle-orm";
import { bigint, boolean, check, customType, date, integer, jsonb, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { types } from "pg";

import { NOTE_COLORS, NOTE_DEFAULTS, NOTE_LIMITS, NOTE_PRIORITIES, NOTE_STATUSES, type NoteChecklistItem } from "./contracts/notes";

export const noteColor = pgEnum("note_color", NOTE_COLORS);
export const noteStatus = pgEnum("note_status", NOTE_STATUSES);
export const notePriority = pgEnum("note_priority", NOTE_PRIORITIES);

const parseTimestamp = types.getTypeParser(types.builtins.TIMESTAMPTZ);
const yearZeroOffset = Date.UTC(2000, 0, 1) - Date.parse("0000-01-01T00:00:00.000Z");
const noteTimestamp = customType<{ data: Date; driverData: string }>({
  dataType: () => "timestamp with time zone",
  fromDriver(value) {
    if (value.startsWith("0001-") && value.endsWith(" BC")) {
      // pg initially reads year zero as 1900 and loses February 29.
      // Year 2000 has the same Gregorian calendar as year zero.
      const shifted = parseTimestamp(`2000${value.slice(4, -3)}`);
      return new Date(shifted.getTime() - yearZeroOffset);
    }
    return parseTimestamp(value);
  },
  toDriver(value) {
    const canonical = value.toISOString();
    // PostgreSQL's calendar represents ISO year zero as 1 BC.
    if (canonical.startsWith("0000-")) return `0001${canonical.slice(4, 10)} ${canonical.slice(11, -1)}+00 BC`;
    return canonical;
  },
});

export const notes = pgTable("notes", {
  id: uuid().primaryKey(),
  title: text().notNull().default(NOTE_DEFAULTS.title),
  content: text().notNull().default(NOTE_DEFAULTS.content),
  color: noteColor().notNull().default(NOTE_DEFAULTS.color),
  status: noteStatus(),
  priority: notePriority(),
  // The Drizzle node-postgres adapter returns DATE values as text.
  date: date({ mode: "string" }),
  checklist: jsonb("checklist").$type<NoteChecklistItem[]>().notNull().default(sql`'[]'::jsonb`),
  width: integer("width"),
  height: integer("height"),
  isMinimized: boolean("is_minimized").notNull().default(NOTE_DEFAULTS.isMinimized),
  x: integer().notNull().default(NOTE_DEFAULTS.x),
  y: integer().notNull().default(NOTE_DEFAULTS.y),
  zIndex: bigint("z_index", { mode: "number" }).notNull(),
  createdAt: noteTimestamp("created_at").notNull().default(sql`now()`),
  updatedAt: noteTimestamp("updated_at").notNull().default(sql`now()`),
}, (note) => [
  check("notes_priority_requires_status", sql`${note.priority} is null or ${note.status} is not null`),
  check("notes_title_length", sql`char_length(${note.title}) <= ${sql.raw(String(NOTE_LIMITS.titleLength))}`),
  check("notes_content_length", sql`char_length(${note.content}) <= ${sql.raw(String(NOTE_LIMITS.contentLength))}`),
  check("notes_checklist_bounds", sql`jsonb_typeof(${note.checklist}) = 'array' and jsonb_array_length(${note.checklist}) <= ${sql.raw(String(NOTE_LIMITS.checklistMaxItems))}`),
  check("notes_width_bounds", sql`${note.width} is null or ${note.width} between ${sql.raw(String(NOTE_LIMITS.widthMin))} and ${sql.raw(String(NOTE_LIMITS.widthMax))}`),
  check("notes_height_bounds", sql`${note.height} is null or ${note.height} between ${sql.raw(String(NOTE_LIMITS.heightMin))} and ${sql.raw(String(NOTE_LIMITS.heightMax))}`),
  check("notes_position_bounds", sql`
    ${note.x} between ${sql.raw(String(NOTE_LIMITS.coordinateMin))} and ${sql.raw(String(NOTE_LIMITS.coordinateMax))}
    and ${note.y} between ${sql.raw(String(NOTE_LIMITS.coordinateMin))} and ${sql.raw(String(NOTE_LIMITS.coordinateMax))}
  `),
  uniqueIndex("notes_z_index_key").on(note.zIndex),
]);

export const noteTombstones = pgTable("note_tombstones", {
  id: uuid().primaryKey(),
});
