import { sql } from "drizzle-orm";
import { bigint, boolean, check, customType, date, integer, jsonb, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { types } from "pg";

import type { EncryptedNoteEnvelope, HiddenVaultKdfParams, RsaOaepPublicKeyJwk } from "./contracts/hidden-notes";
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

export const hiddenVault = pgTable("hidden_vault", {
  id: text().primaryKey().default("default"),
  vaultId: uuid("vault_id").notNull(),
  version: integer().$type<1>().notNull(),
  keyVersion: bigint("key_version", { mode: "number" }).notNull().default(1),
  nextRevision: bigint("next_revision", { mode: "number" }).notNull().default(1),
  kdf: jsonb().$type<HiddenVaultKdfParams>().notNull(),
  wrappedVaultKey: text("wrapped_vault_key").notNull(),
  wrappedVaultKeyIv: text("wrapped_vault_key_iv").notNull(),
  verifier: text().notNull(),
  verifierIv: text("verifier_iv").notNull(),
  sealPublicKeyJwk: jsonb("seal_public_key_jwk").$type<RsaOaepPublicKeyJwk>().notNull(),
  wrappedSealPrivateKey: text("wrapped_seal_private_key").notNull(),
  wrappedSealPrivateKeyIv: text("wrapped_seal_private_key_iv").notNull(),
  createdAt: noteTimestamp("created_at").notNull().default(sql`now()`),
  updatedAt: noteTimestamp("updated_at").notNull().default(sql`now()`),
}, (vault) => [
  check("hidden_vault_singleton", sql`${vault.id} = 'default'`),
  check("hidden_vault_version", sql`${vault.version} = 1`),
  check("hidden_vault_key_version", sql`${vault.keyVersion} between 1 and 9007199254740991`),
  check("hidden_vault_next_revision", sql`${vault.nextRevision} between 1 and 9007199254740991`),
  check("hidden_vault_kdf_object", sql`jsonb_typeof(${vault.kdf}) = 'object'`),
  check("hidden_vault_public_key_object", sql`jsonb_typeof(${vault.sealPublicKeyJwk}) = 'object'`),
]);

export const hiddenNotes = pgTable("hidden_notes", {
  id: uuid().primaryKey(),
  envelope: jsonb().$type<EncryptedNoteEnvelope>().notNull(),
  zIndex: bigint("z_index", { mode: "number" }).notNull(),
  revision: bigint({ mode: "number" }).notNull().default(1),
  createdAt: noteTimestamp("created_at").notNull().default(sql`now()`),
  updatedAt: noteTimestamp("updated_at").notNull().default(sql`now()`),
}, (note) => [
  check("hidden_notes_z_index_bounds", sql`${note.zIndex} between 1 and 9007199254740991`),
  check("hidden_notes_revision_bounds", sql`${note.revision} between 1 and 9007199254740991`),
  check("hidden_notes_envelope_shape", sql`
    jsonb_typeof(${note.envelope}) = 'object'
    and ${note.envelope} ?& array['v', 'mode', 'iv', 'ciphertext']
    and ${note.envelope} - array['v', 'mode', 'iv', 'ciphertext', 'wrappedKey'] = '{}'::jsonb
    and ${note.envelope}->'v' = '1'::jsonb
    and jsonb_typeof(${note.envelope}->'iv') = 'string'
    and jsonb_typeof(${note.envelope}->'ciphertext') = 'string'
    and (
      (${note.envelope}->'mode' = '"vault"'::jsonb and not (${note.envelope} ? 'wrappedKey'))
      or (${note.envelope}->'mode' = '"sealed"'::jsonb and ${note.envelope} ? 'wrappedKey'
        and jsonb_typeof(${note.envelope}->'wrappedKey') = 'string')
    )
  `),
  uniqueIndex("hidden_notes_z_index_key").on(note.zIndex),
]);

export const hiddenMoveReceipts = pgTable("hidden_move_receipts", {
  operationId: uuid("operation_id").primaryKey(),
  vaultId: uuid("vault_id").notNull(),
  direction: text().$type<"to-hidden" | "to-main">().notNull(),
  noteId: uuid("note_id").notNull(),
  resultRecord: jsonb("result_record").$type<Record<string, unknown>>().notNull(),
  superseded: boolean().notNull().default(false),
  createdAt: noteTimestamp("created_at").notNull().default(sql`now()`),
}, (receipt) => [
  check("hidden_move_receipts_direction", sql`${receipt.direction} in ('to-hidden', 'to-main')`),
  check("hidden_move_receipts_result_object", sql`jsonb_typeof(${receipt.resultRecord}) = 'object'`),
]);
