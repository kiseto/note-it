import { z } from "zod";

import { checklistsEqual, NOTE_DEFAULTS, NOTE_LIMITS, NOTE_STATUSES, type NoteDTO } from "./contracts/notes";
import {
  NOTES_BACKUP_FORMAT,
  NOTES_BACKUP_MAX_BYTES,
  NOTES_BACKUP_SUPPORTED_VERSIONS,
  NOTES_BACKUP_VERSION,
  NotesBackupError,
  type NotesBackupPreview,
  type NotesBackupRestoreResult,
  type NotesBackupV4,
} from "./contracts/notes-backup";
import { noteId, storedNoteShape } from "./contracts/notes-validation";

export class MalformedNotesBackupError extends NotesBackupError {
  constructor() {
    super("INVALID_BACKUP", "The backup must contain valid UTF-8 JSON.");
  }
}

function withinCodePointLimit(value: string, limit: number) {
  if (value.length <= limit) return true;
  let length = 0;
  for (let index = 0; index < value.length; index++) {
    if (++length > limit) return false;
    if (value.charCodeAt(index) >= 0xd800 && value.charCodeAt(index) <= 0xdbff) index++;
  }
  return true;
}

function boundedText(limit: number) {
  return z.string().refine((value) =>
    value.isWellFormed() && !value.includes("\0") && withinCodePointLimit(value, limit),
  );
}

const canonicalId = noteId.refine((value) => value === value.toLowerCase());
const timestamp = z.iso.datetime({ precision: 3 }).refine((value) =>
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value,
);
const backupNoteFields = z.strictObject({
  ...storedNoteShape,
  title: boundedText(NOTE_LIMITS.titleLength),
  content: boundedText(NOTE_LIMITS.contentLength),
  checklist: storedNoteShape.checklist.refine((items) =>
    items.every(({ text }) => withinCodePointLimit(text, NOTE_LIMITS.checklistItemLength)),
  ),
  createdAt: timestamp,
  updatedAt: timestamp,
});
const priorityRequiresStatus = ({ status, priority }: Pick<NoteDTO, "status" | "priority">) =>
  status !== null || priority === null;
const cardSizeDefaults = {
  width: NOTE_DEFAULTS.width,
  height: NOTE_DEFAULTS.height,
  isMinimized: NOTE_DEFAULTS.isMinimized,
};
const backupNoteV4 = backupNoteFields.refine(priorityRequiresStatus);
const legacyBackupNote = backupNoteFields.omit({ width: true, height: true, isMinimized: true });
const backupNoteV3 = legacyBackupNote.refine(priorityRequiresStatus)
  .transform((note): NoteDTO => ({ ...note, ...cardSizeDefaults }));
const backupNoteV2 = legacyBackupNote.omit({ checklist: true }).refine(priorityRequiresStatus)
  .transform((note): NoteDTO => ({ ...note, checklist: [], ...cardSizeDefaults }));
const backupNoteV1 = legacyBackupNote
  .omit({ priority: true, date: true, checklist: true })
  .extend({ status: z.enum(NOTE_STATUSES) })
  .transform((note): NoteDTO => ({ ...note, priority: null, date: null, checklist: [], ...cardSizeDefaults }));
const backupNoteSchemas = { 1: backupNoteV1, 2: backupNoteV2, 3: backupNoteV3, 4: backupNoteV4 };
const documentHeader = z.strictObject({
  format: z.literal(NOTES_BACKUP_FORMAT),
  version: z.int(),
  notes: z.unknown(),
});

function validatedDocument(value: unknown, isExport = false): NotesBackupV4 {
  const header = documentHeader.safeParse(value);
  if (!header.success) throw invalidBackup();
  const { version, notes: records } = header.data;
  const supportedVersion = NOTES_BACKUP_SUPPORTED_VERSIONS.find((supported) => supported === version);
  if (supportedVersion === undefined ||
      (isExport && version !== NOTES_BACKUP_VERSION)) {
    throw new NotesBackupError("UNSUPPORTED_VERSION", "This backup version is not supported.");
  }
  if (!Array.isArray(records)) throw invalidBackup();
  const recordSchema = backupNoteSchemas[supportedVersion];

  const notes: NoteDTO[] = [];
  const ids = new Set<string>();
  const positions = new Set<number>();
  for (const record of records) {
    const parsed = recordSchema.safeParse(record);
    if (!parsed.success) throw invalidBackup();
    const note = parsed.data;
    const id = note.id.toLowerCase();
    const position = note.zIndex;
    const checklist = note.checklist.map((item) => ({ ...item, id: item.id.toLowerCase() }));
    if (isExport && (note.id !== id || !checklistsEqual(note.checklist, checklist))) throw invalidBackup();
    if (ids.has(id)) throw new NotesBackupError("DUPLICATE_ID", "The backup contains a duplicate note ID.");
    if (positions.has(position)) {
      throw new NotesBackupError("DUPLICATE_STACKING", "The backup contains a duplicate stacking position.");
    }
    ids.add(id);
    positions.add(position);
    notes.push({ ...note, id, checklist });
  }
  return { format: NOTES_BACKUP_FORMAT, version: NOTES_BACKUP_VERSION, notes };
}

function invalidBackup() {
  return new NotesBackupError("INVALID_BACKUP", "The backup does not match the Note It! backup format.");
}

export function assertBackupSize(size: number) {
  if (size > NOTES_BACKUP_MAX_BYTES) {
    throw new NotesBackupError("BACKUP_TOO_LARGE", "The backup exceeds the 16 MiB limit.");
  }
}

export function parseBackupBytes(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>): NotesBackupV4 {
  assertBackupSize(bytes.byteLength);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    throw new MalformedNotesBackupError();
  }
  return validatedDocument(value);
}

function compareStack(a: NoteDTO, b: NoteDTO): number {
  return a.zIndex - b.zIndex || a.id.localeCompare(b.id);
}

export function validateBackupExport(value: unknown): NotesBackupV4 {
  const backup = validatedDocument(value, true);
  if (backup.notes.some((note, index, notes) => index > 0 && compareStack(notes[index - 1], note) > 0)) {
    throw invalidBackup();
  }
  assertBackupSize(new TextEncoder().encode(JSON.stringify(backup)).byteLength);
  return backup;
}

export function makeBackupExport(rows: NoteDTO[]): NotesBackupV4 {
  try {
    return validateBackupExport({
      format: NOTES_BACKUP_FORMAT,
      version: NOTES_BACKUP_VERSION,
      notes: rows.sort(compareStack),
    });
  } catch (error) {
    if (error instanceof NotesBackupError && error.code === "BACKUP_TOO_LARGE") throw error;
    throw new NotesBackupError("INTERNAL_ERROR", "Stored notes could not be exported as a valid backup.");
  }
}

const persistedFields = Object.keys(backupNoteFields.omit({ checklist: true }).shape) as (keyof Omit<NoteDTO, "checklist">)[];

export function analyzeBackup(incoming: NoteDTO[], existing: NoteDTO[], retired: ReadonlySet<string>) {
  const byId = new Map(existing.map((note) => [note.id.toLowerCase(), note]));
  const byPosition = new Map(existing.map((note) => [note.zIndex, note.id.toLowerCase()]));
  const additions: NoteDTO[] = [];
  const preview: NotesBackupPreview = { total: incoming.length, added: 0, unchanged: 0, conflicts: [] };

  for (const note of incoming) {
    const current = byId.get(note.id);
    const existingId = byPosition.get(note.zIndex);
    if (retired.has(note.id)) {
      preview.conflicts.push({ type: "id", id: note.id });
    } else if (current) {
      const canonical = { ...current, id: current.id.toLowerCase() };
      if (persistedFields.every((field) => note[field] === canonical[field]) &&
          checklistsEqual(note.checklist, current.checklist)) preview.unchanged++;
      else preview.conflicts.push({ type: "id", id: note.id });
    } else if (existingId !== undefined) {
      preview.conflicts.push({ type: "stacking", id: note.id, zIndex: note.zIndex, existingId });
    } else {
      additions.push(note);
    }
  }
  preview.added = additions.length;
  return { preview, additions };
}

const count = z.int().nonnegative();
const previewSchema = z.strictObject({
  total: count,
  added: count,
  unchanged: count,
  conflicts: z.array(z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("id"), id: canonicalId }),
    z.strictObject({ type: z.literal("stacking"), id: canonicalId, zIndex: z.int(), existingId: canonicalId }),
  ])),
});
const restoreSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("restored"), added: count, unchanged: count }),
  z.strictObject({ status: z.literal("conflict"), preview: previewSchema }),
]);

export function validateBackupPreview(value: unknown, backup: NotesBackupV4): NotesBackupPreview {
  const preview = previewSchema.parse(value);
  if (preview.total !== backup.notes.length ||
      preview.added + preview.unchanged + preview.conflicts.length !== preview.total) {
    throw invalidBackup();
  }
  const positions = new Map(backup.notes.map(({ id, zIndex }) => [id, zIndex]));
  for (const conflict of preview.conflicts) {
    const position = positions.get(conflict.id);
    if (position === undefined ||
        (conflict.type === "stacking" && (conflict.zIndex !== position || conflict.existingId === conflict.id))) {
      throw invalidBackup();
    }
    positions.delete(conflict.id);
  }
  return preview;
}

export function validateBackupRestore(value: unknown, backup: NotesBackupV4): NotesBackupRestoreResult {
  const result = restoreSchema.parse(value);
  if (result.status === "conflict") {
    if (result.preview.conflicts.length === 0) throw invalidBackup();
    validateBackupPreview(result.preview, backup);
  } else if (result.added + result.unchanged !== backup.notes.length) {
    throw invalidBackup();
  }
  return result;
}
