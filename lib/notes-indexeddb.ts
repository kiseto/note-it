import Dexie, { type ObservabilitySet, type Table } from "dexie";

import { NOTE_DEFAULTS, type NoteDTO } from "./contracts/notes";
import { NotesBackupError, type NotesBackupService } from "./contracts/notes-backup";
import { NotesStorageError, type NotesStorage } from "./contracts/notes-storage";
import {
  createNoteInput,
  noteFieldErrors,
  noteId,
  storedNote,
  updateNoteInput,
} from "./contracts/notes-validation";

import { analyzeBackup, makeBackupExport, parseBackupBytes } from "./notes-backup-validation";

const DATABASE_NAME = "note-it";
const SCHEMA_VERSION = 1;
const NATIVE_VERSION = SCHEMA_VERSION * 10; // Dexie expresses versions in tenths.
const NOTES_PART = `idb://${DATABASE_NAME}/notes/`;

function browserStorageError(error: unknown): NotesStorageError {
  if (error instanceof NotesStorageError) return error;
  const name = error instanceof Error ? error.name : undefined;
  if (name === "QuotaExceededError") {
    return new NotesStorageError("Browser storage is full. Free up space and try again.", "STORAGE_UNAVAILABLE");
  }
  if (name === "VersionError") {
    return new NotesStorageError("This version of Note It! cannot open your stored notes. Open a newer version and try again.", "STORAGE_UNAVAILABLE");
  }
  return new NotesStorageError("Browser storage could not complete the operation. Try again.", "STORAGE_UNAVAILABLE");
}

function readStoredNote(value: unknown): NoteDTO {
  const result = storedNote.safeParse(value);
  if (result.success) return result.data;

  throw new NotesStorageError("A stored note could not be read.", "INTERNAL_ERROR");
}

function keyFor(id: string): string {
  const result = noteId.safeParse(id);
  if (!result.success) {
    throw new NotesStorageError("Note ID must be a valid UUID.", "BAD_REQUEST");
  }
  return result.data.toLowerCase();
}

async function nextStackPosition(notes: Table<NoteDTO, string>): Promise<number> {
  const last = await notes.orderBy("zIndex").last();
  const next = last === undefined ? 1 : Math.max(0, readStoredNote(last).zIndex) + 1;
  if (!Number.isSafeInteger(next)) {
    throw new NotesStorageError("There is no available stacking position for this note.", "INTERNAL_ERROR");
  }
  return next;
}

/** Notify the workspace after Dexie commits notes in this origin, including from other tabs. */
export function observeIndexedDbNotes(onChange: () => void): () => void {
  const handleMutation = (parts: ObservabilitySet) => {
    if (Object.keys(parts).some((part) => part.startsWith(NOTES_PART))) onChange();
  };
  Dexie.on("storagemutated", handleMutation);
  return () => Dexie.on.storagemutated.unsubscribe(handleMutation);
}

function createNotesDatabaseRunner() {
  let database: Dexie | undefined;
  let opening: Promise<Dexie> | undefined;

  function openDatabase(): Promise<Dexie> {
    if (database?.isOpen()) return Promise.resolve(database);
    if (opening) return opening;

    if (!database) {
      const browserFactory = globalThis.indexedDB;
      if (!browserFactory) throw new NotesStorageError("IndexedDB is unavailable in this browser.", "STORAGE_UNAVAILABLE");
      const indexedDB = {
        databases: browserFactory.databases?.bind(browserFactory),
        open(name: string, version?: number) {
          // Disallow Dexie's implicit reopen and schema repair if the declared version cannot be used.
          if (name === DATABASE_NAME && version !== NATIVE_VERSION) {
            throw new DOMException("Unsupported notes database version.", "VersionError");
          }
          return browserFactory.open(name, version);
        },
      };
      database = new Dexie(DATABASE_NAME, { autoOpen: false, indexedDB });
      database.version(SCHEMA_VERSION).stores({ notes: "id, &zIndex" });
    }

    const db = database;
    let onBlocked: () => void;
    const blocked = new Promise<never>((_resolve, reject) => {
      onBlocked = () => reject(new NotesStorageError(
        "Close other Note It! tabs to finish opening browser storage, then try again.",
        "STORAGE_UNAVAILABLE",
      ));
      db.on("blocked", onBlocked);
    });

    // A blocked browser request can finish after the other tab releases the upgrade lock.
    const attempt = Promise.resolve().then(() => db.open()).finally(() => {
      db.on.blocked.unsubscribe(onBlocked);
      opening = undefined;
    });
    opening = Promise.race([attempt, blocked]);
    return opening;
  }

  async function run<T>(
    operation: (db: Dexie, notes: Table<NoteDTO, string>) => Promise<T>,
    signal?: AbortSignal,
    mapError: (error: unknown) => Error = browserStorageError,
  ): Promise<T> {
    signal?.throwIfAborted();
    let db: Dexie;
    try {
      db = await openDatabase();
    } catch (error) {
      throw mapError(error);
    }
    signal?.throwIfAborted();
    try {
      return await operation(db, db.table<NoteDTO, string>("notes"));
    } catch (error) {
      throw mapError(error);
    }
  }

  return run;
}

export function createIndexedDbNotesStorage(): NotesStorage {
  const run = createNotesDatabaseRunner();
  return {
    listNotes(signal) {
      return run(async (_db, notes) => {
        const rows = await notes.toArray();
        return rows.map(readStoredNote).sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
      }, signal);
    },

    async createNote(payload, signal) {
      const validated = createNoteInput.safeParse(payload);
      if (!validated.success) {
        const invalidId = validated.error.issues.some(({ path }) => path[0] === "id");
        throw new NotesStorageError(
          invalidId ? "Note ID must be a valid UUID." : "Check the note fields and try again.",
          invalidId ? "BAD_REQUEST" : "VALIDATION_ERROR",
          noteFieldErrors(validated.error),
        );
      }

      const id = keyFor(validated.data.id);
      return run((db, notes) => db.transaction("rw", notes, async () => {
        const existing = await notes.get(id);
        if (existing !== undefined) return readStoredNote(existing);

        const zIndex = await nextStackPosition(notes);
        const now = new Date().toISOString();
        // Undefined optional fields are valid input and still receive the create defaults.
        const { title, content, color, status, x, y } = validated.data;
        const note: NoteDTO = {
          id,
          title: title ?? NOTE_DEFAULTS.title,
          content: content ?? NOTE_DEFAULTS.content,
          color: color ?? NOTE_DEFAULTS.color,
          status: status ?? NOTE_DEFAULTS.status,
          x: x ?? NOTE_DEFAULTS.x,
          y: y ?? NOTE_DEFAULTS.y,
          zIndex,
          createdAt: now,
          updatedAt: now,
        };
        await notes.add(note);
        return note;
      }), signal);
    },

    async updateNote(id, payload, signal) {
      const key = keyFor(id);
      const validated = updateNoteInput.safeParse(payload);
      if (!validated.success) {
        throw new NotesStorageError(
          "Check the note fields and try again.",
          "VALIDATION_ERROR",
          noteFieldErrors(validated.error),
        );
      }

      const { bringToFront, ...fields } = validated.data;
      return run((db, notes) => db.transaction("rw", notes, async () => {
        const existing = await notes.get(key);
        if (existing === undefined) throw new NotesStorageError("Note was not found.", "NOT_FOUND");

        const current = readStoredNote(existing);
        const { title, content, color, status, x, y } = fields;
        const next: NoteDTO = {
          ...current,
          title: title ?? current.title,
          content: content ?? current.content,
          color: color ?? current.color,
          status: status ?? current.status,
          x: x ?? current.x,
          y: y ?? current.y,
          zIndex: bringToFront ? await nextStackPosition(notes) : current.zIndex,
          updatedAt: new Date().toISOString(),
        };
        await notes.put(next);
        return next;
      }), signal);
    },
  };
}

function backupStorageError(error: unknown): NotesBackupError {
  if (error instanceof NotesBackupError) return error;
  const mapped = browserStorageError(error);
  const code = mapped.code === "STORAGE_UNAVAILABLE" ? "STORAGE_UNAVAILABLE" : "INTERNAL_ERROR";
  return new NotesBackupError(code, mapped.message);
}

export function createIndexedDbNotesBackup(): NotesBackupService {
  const run = createNotesDatabaseRunner();

  return {
    exportBackup() {
      return run(async (_db, notes) => makeBackupExport(await notes.toArray()), undefined, backupStorageError);
    },

    async previewBackup(bytes) {
      const backup = parseBackupBytes(bytes);
      return run(async (_db, notes) => {
        return analyzeBackup(backup.notes, await notes.toArray()).preview;
      }, undefined, backupStorageError);
    },

    async restoreBackup(bytes) {
      const backup = parseBackupBytes(bytes);
      return run((db, notes) => db.transaction("rw", notes, async () => {
        const { preview, additions } = analyzeBackup(backup.notes, await notes.toArray());
        if (preview.conflicts.length) return { status: "conflict", preview };
        if (additions.length) await notes.bulkAdd(additions);
        return { status: "restored", added: preview.added, unchanged: preview.unchanged };
      }), undefined, backupStorageError);
    },
  };
}
