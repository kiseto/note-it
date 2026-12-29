import Dexie, { type ObservabilitySet, type Table } from "dexie";

import { NOTE_DEFAULTS, type NoteDTO } from "./contracts/notes";
import {
  HiddenNotesStorageError,
  type HiddenNotesStorage,
} from "./contracts/hidden-notes";
import { NotesBackupError, type NotesBackupService } from "./contracts/notes-backup";
import { NotesStorageError, type NotesStorage } from "./contracts/notes-storage";
import {
  createNoteInput,
  noteFieldErrors,
  noteId,
  PRIORITY_REQUIRES_STATUS_MESSAGE,
  storedNote,
  updateNoteInput,
} from "./contracts/notes-validation";

import { analyzeBackup, makeBackupExport, parseBackupBytes } from "./notes-backup-validation";

const DATABASE_NAME = "note-it";
const SCHEMA_VERSION = 5;
const NATIVE_VERSION = SCHEMA_VERSION * 10; // Dexie expresses versions in tenths.
const TOMBSTONES = "noteTombstones";
const NOTES_PART = `idb://${DATABASE_NAME}/notes/`;
const TOMBSTONES_PART = `idb://${DATABASE_NAME}/${TOMBSTONES}/`;

function tombstonesTable(db: Dexie) {
  return db.table<{ id: string }, string>(TOMBSTONES);
}

async function requireActiveId(tombstones: ReturnType<typeof tombstonesTable>, id: string) {
  if (await tombstones.get(id)) {
    throw new NotesStorageError("Note was permanently deleted.", "NOTE_DELETED");
  }
}

function resolveBrowserErrorName(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth += 1) {
    if (
      current.name === "QuotaExceededError" ||
      current.name === "VersionError" ||
      current.name === "SecurityError"
    ) {
      return current.name;
    }
    const inner = (current as { inner?: unknown }).inner;
    if (!inner || inner === current) {
      return current.name;
    }
    current = inner;
  }
  return error instanceof Error ? error.name : undefined;
}

function browserStorageError(error: unknown): NotesStorageError {
  if (error instanceof NotesStorageError) return error;
  const name = resolveBrowserErrorName(error);
  if (name === "QuotaExceededError") {
    return new NotesStorageError("Browser storage is full. Free up space and try again.", "STORAGE_UNAVAILABLE");
  }
  if (name === "VersionError") {
    return new NotesStorageError("This version of Note It! cannot open your stored notes. Open a newer version and try again.", "STORAGE_UNAVAILABLE");
  }
  if (name === "SecurityError") {
    return new NotesStorageError(
      "Browser storage is unavailable in this window. Check site storage settings and try again.",
      "STORAGE_UNAVAILABLE",
    );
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
    if (Object.keys(parts).some((part) => part.startsWith(NOTES_PART) || part.startsWith(TOMBSTONES_PART))) onChange();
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
      database.version(1).stores({ notes: "id, &zIndex" });
      database.version(2).stores({ [TOMBSTONES]: "id" });
      database.version(3).stores({}).upgrade(async (tx) => {
        await tx.table("notes").toCollection().modify({ priority: null, date: null });
      });
      database.version(4).stores({}).upgrade(async (tx) => {
        await tx.table("notes").toCollection().modify({ checklist: [] });
      });
      database.version(SCHEMA_VERSION).stores({}).upgrade(async (tx) => {
        await tx.table("notes").toCollection().modify({
          width: NOTE_DEFAULTS.width,
          height: NOTE_DEFAULTS.height,
          isMinimized: NOTE_DEFAULTS.isMinimized,
        });
      });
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
      return run((db, notes) => db.transaction("rw", [notes, tombstonesTable(db)], async () => {
        await requireActiveId(tombstonesTable(db), id);
        const existing = await notes.get(id);
        if (existing !== undefined) return readStoredNote(existing);

        const zIndex = await nextStackPosition(notes);
        const now = new Date().toISOString();
        // Undefined optional fields are valid input and still receive the create defaults.
        const { title, content, color, status, priority, date, checklist, width, height, isMinimized, x, y } = validated.data;
        const note: NoteDTO = {
          id,
          title: title ?? NOTE_DEFAULTS.title,
          content: content ?? NOTE_DEFAULTS.content,
          color: color ?? NOTE_DEFAULTS.color,
          status: status !== undefined ? status : NOTE_DEFAULTS.status,
          priority: priority !== undefined ? priority : NOTE_DEFAULTS.priority,
          date: date !== undefined ? date : NOTE_DEFAULTS.date,
          checklist: (checklist ?? []).map((item) => ({ ...item, id: item.id.toLowerCase() })),
          width: width ?? NOTE_DEFAULTS.width,
          height: height ?? NOTE_DEFAULTS.height,
          isMinimized: isMinimized ?? NOTE_DEFAULTS.isMinimized,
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
      return run((db, notes) => db.transaction("rw", [notes, tombstonesTable(db)], async () => {
        await requireActiveId(tombstonesTable(db), key);
        const existing = await notes.get(key);
        if (existing === undefined) throw new NotesStorageError("Note was not found.", "NOT_FOUND");

        const current = readStoredNote(existing);
        const { title, content, color, status, priority, date, checklist, width, height, isMinimized, x, y } = fields;
        const nextStatus = status !== undefined ? status : current.status;
        const nextPriority = priority !== undefined ? priority : current.priority;
        if (nextStatus === null && priority !== undefined && priority !== null) {
          throw new NotesStorageError("Check the note fields and try again.", "VALIDATION_ERROR", {
            priority: [PRIORITY_REQUIRES_STATUS_MESSAGE],
          });
        }
        const next: NoteDTO = {
          ...current,
          title: title ?? current.title,
          content: content ?? current.content,
          color: color ?? current.color,
          status: nextStatus,
          priority: nextStatus === null ? null : nextPriority,
          date: date !== undefined ? date : current.date,
          checklist: (checklist ?? current.checklist).map((item) => ({ ...item, id: item.id.toLowerCase() })),
          width: width !== undefined ? width : current.width,
          height: height !== undefined ? height : current.height,
          isMinimized: isMinimized ?? current.isMinimized,
          x: x ?? current.x,
          y: y ?? current.y,
          zIndex: bringToFront ? await nextStackPosition(notes) : current.zIndex,
          updatedAt: new Date().toISOString(),
        };
        await notes.put(next);
        return next;
      }), signal);
    },

    async deleteNote(id, signal) {
      const key = keyFor(id);
      return run((db, notes) => {
        const tombstones = tombstonesTable(db);
        return db.transaction("rw", [notes, tombstones], async () => {
          await tombstones.put({ id: key });
          await notes.delete(key);
        });
      }, signal);
    },
  };
}

function backupStorageError(error: unknown): NotesBackupError {
  if (error instanceof NotesBackupError) return error;
  const mapped = browserStorageError(error);
  const code = mapped.code === "STORAGE_UNAVAILABLE" ? "STORAGE_UNAVAILABLE" : "INTERNAL_ERROR";
  return new NotesBackupError(code, mapped.message);
}

async function analyzeStoredBackup(notes: Table<NoteDTO, string>, tombstones: ReturnType<typeof tombstonesTable>, incoming: NoteDTO[]) {
  const rows = await notes.toArray();
  const retired = await tombstones.bulkGet(incoming.map(({ id }) => id));
  return analyzeBackup(incoming, rows, new Set(retired.flatMap((row) => row ? [row.id] : [])));
}

export function createIndexedDbNotesBackup(): NotesBackupService {
  const run = createNotesDatabaseRunner();

  return {
    exportBackup() {
      return run(async (_db, notes) => makeBackupExport(await notes.toArray()), undefined, backupStorageError);
    },

    async previewBackup(bytes) {
      const backup = parseBackupBytes(bytes);
      return run((db, notes) => {
        const tombstones = tombstonesTable(db);
        return db.transaction("r", [notes, tombstones], async () =>
          (await analyzeStoredBackup(notes, tombstones, backup.notes)).preview,
        );
      }, undefined, backupStorageError);
    },

    async restoreBackup(bytes) {
      const backup = parseBackupBytes(bytes);
      return run((db, notes) => {
        const tombstones = tombstonesTable(db);
        return db.transaction("rw", [notes, tombstones], async () => {
          const { preview, additions } = await analyzeStoredBackup(notes, tombstones, backup.notes);
          if (preview.conflicts.length) return { status: "conflict", preview };
          if (additions.length) await notes.bulkAdd(additions);
          return { status: "restored", added: preview.added, unchanged: preview.unchanged };
        });
      }, undefined, backupStorageError);
    },
  };
}

/** Notify the workspace after Dexie commits hidden vault or hidden notes changes. */
export function observeIndexedDbHiddenNotes(_onChange: () => void): () => void {
  void _onChange;
  return () => {};
}

/** IndexedDB HiddenNotesStorage factory (Stage 0 stub; implemented by Codex in Dexie v6). */
export function createIndexedDbHiddenNotesStorage(): HiddenNotesStorage {
  const unavailable = () =>
    Promise.reject(
      new HiddenNotesStorageError(
        "IndexedDB hidden notes storage is not yet initialized.",
        "STORAGE_UNAVAILABLE",
      ),
    );
  return {
    getVaultStatus: unavailable,
    setupVault: unavailable,
    updateVault: unavailable,
    resetVault: unavailable,
    listHiddenNotes: unavailable,
    createHiddenNote: unavailable,
    updateHiddenNote: unavailable,
    deleteHiddenNote: unavailable,
    moveMainNoteToHidden: unavailable,
    moveHiddenNoteToMain: unavailable,
  };
}
