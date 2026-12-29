import Dexie, { type ObservabilitySet, type Table } from "dexie";
import type { z } from "zod";

import { NOTE_DEFAULTS, type NoteDTO } from "./contracts/notes";
import {
  computeNoteVersionToken,
  HiddenNotesStorageError,
  type HiddenNotesStorage,
  type HiddenVaultMetadata,
  type StoredHiddenNoteRecord,
} from "./contracts/hidden-notes";
import {
  createHiddenNoteInput,
  moveHiddenNoteToMainInput,
  moveMainNoteToHiddenInput,
  setupHiddenVaultInput,
  storedHiddenNoteRecordSchema,
  storedHiddenVaultMetadataSchema,
  updateHiddenNoteInput,
  updateHiddenVaultInput,
} from "./contracts/hidden-notes-validation";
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
const SCHEMA_VERSION = 6;
const NATIVE_VERSION = SCHEMA_VERSION * 10; // Dexie expresses versions in tenths.
const TOMBSTONES = "noteTombstones";
const HIDDEN_VAULT = "hiddenVault";
const HIDDEN_NOTES = "hiddenNotes";
const HIDDEN_MOVE_RECEIPTS = "hiddenMoveReceipts";
const VAULT_ID = "default";
const NOTES_PART = `idb://${DATABASE_NAME}/notes/`;
const TOMBSTONES_PART = `idb://${DATABASE_NAME}/${TOMBSTONES}/`;
const HIDDEN_VAULT_PART = `idb://${DATABASE_NAME}/${HIDDEN_VAULT}/`;
const HIDDEN_NOTES_PART = `idb://${DATABASE_NAME}/${HIDDEN_NOTES}/`;

type StoredVault = HiddenVaultMetadata & {
  id: typeof VAULT_ID;
  nextRevision: number;
};

interface StoredMoveReceipt {
  operationId: string;
  vaultId: string;
  direction: "to-hidden" | "to-main";
  noteId: string;
  resultRecord: StoredHiddenNoteRecord | NoteDTO | null;
  superseded?: boolean;
  createdAt: string;
}

const MAX_NOTE_TIMESTAMP_MS = Date.parse("9999-12-31T23:59:59.999Z");

function generateVaultUuid(): string {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID().toLowerCase();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

function nextMonotonicIso(previousIso: string): string {
  const prevMs = Date.parse(previousIso);
  const nowMs = Date.now();
  const candidate = Number.isFinite(prevMs) ? Math.max(nowMs, prevMs + 1) : nowMs;
  return new Date(Math.min(candidate, MAX_NOTE_TIMESTAMP_MS)).toISOString();
}

function tombstonesTable(db: Dexie) {
  return db.table<{ id: string }, string>(TOMBSTONES);
}

function hiddenNotesTable(db: Dexie) {
  return db.table<StoredHiddenNoteRecord, string>(HIDDEN_NOTES);
}

function hiddenMoveReceiptsTable(db: Dexie) {
  return db.table<StoredMoveReceipt, string>(HIDDEN_MOVE_RECEIPTS);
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

function buildMainNote(
  fields: Partial<Pick<NoteDTO, keyof typeof NOTE_DEFAULTS>>,
  id: string,
  zIndex: number,
  updatedAt: string,
  createdAt = updatedAt,
): NoteDTO {
  const { title, content, color, status, priority, date, checklist, width, height, isMinimized, x, y } = fields;
  return {
    id,
    title: title ?? NOTE_DEFAULTS.title,
    content: content ?? NOTE_DEFAULTS.content,
    color: color ?? NOTE_DEFAULTS.color,
    status: status ?? NOTE_DEFAULTS.status,
    priority: priority ?? NOTE_DEFAULTS.priority,
    date: date ?? NOTE_DEFAULTS.date,
    checklist: (checklist ?? NOTE_DEFAULTS.checklist).map((item) => ({ ...item, id: item.id.toLowerCase() })),
    width: width ?? NOTE_DEFAULTS.width,
    height: height ?? NOTE_DEFAULTS.height,
    isMinimized: isMinimized ?? NOTE_DEFAULTS.isMinimized,
    x: x ?? NOTE_DEFAULTS.x,
    y: y ?? NOTE_DEFAULTS.y,
    zIndex,
    createdAt,
    updatedAt,
  };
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
      database.version(5).stores({}).upgrade(async (tx) => {
        await tx.table("notes").toCollection().modify({
          width: NOTE_DEFAULTS.width,
          height: NOTE_DEFAULTS.height,
          isMinimized: NOTE_DEFAULTS.isMinimized,
        });
      });
      database.version(SCHEMA_VERSION).stores({
        [HIDDEN_VAULT]: "id",
        [HIDDEN_NOTES]: "id, &zIndex",
        [HIDDEN_MOVE_RECEIPTS]: "operationId",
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
      return run((db, notes) => {
        const tombstones = tombstonesTable(db);
        const hidden = hiddenNotesTable(db);
        return db.transaction("rw", [notes, tombstones, hidden], async () => {
          await requireActiveId(tombstones, id);
          if (await hidden.where("id").equals(id).count()) {
            throw new NotesStorageError("A hidden note already uses this ID.", "VALIDATION_ERROR");
          }
          const existing = await notes.get(id);
          if (existing !== undefined) return readStoredNote(existing);

          const zIndex = await nextStackPosition(notes);
          const note = buildMainNote(validated.data, id, zIndex, new Date().toISOString());
          await notes.add(note);
          return note;
        });
      }, signal);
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
          updatedAt: nextMonotonicIso(current.updatedAt),
        };
        await notes.put(next);
        return next;
      }), signal);
    },

    async deleteNote(id, signal) {
      const key = keyFor(id);
      return run((db, notes) => {
        const tombstones = tombstonesTable(db);
        const hidden = hiddenNotesTable(db);
        const receipts = hiddenMoveReceiptsTable(db);
        return db.transaction("rw", [notes, tombstones, hidden, receipts], async () => {
          if (await hidden.where("id").equals(key).count()) {
            throw new NotesStorageError("A hidden note already uses this ID.", "VALIDATION_ERROR");
          }
          await tombstones.put({ id: key });
          await receipts.filter((r) => r.noteId === key).delete();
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

async function analyzeStoredBackup(
  notes: Table<NoteDTO, string>,
  tombstones: ReturnType<typeof tombstonesTable>,
  hidden: ReturnType<typeof hiddenNotesTable>,
  incoming: NoteDTO[],
) {
  const rows = await notes.toArray();
  const ids = incoming.map(({ id }) => id);
  const retired = await tombstones.where("id").anyOf(ids).primaryKeys();
  const occupied = await hidden.where("id").anyOf(ids).primaryKeys();
  return analyzeBackup(incoming, rows, new Set([...retired, ...occupied]));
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
        const hidden = hiddenNotesTable(db);
        return db.transaction("r", [notes, tombstones, hidden], async () =>
          (await analyzeStoredBackup(notes, tombstones, hidden, backup.notes)).preview,
        );
      }, undefined, backupStorageError);
    },

    async restoreBackup(bytes) {
      const backup = parseBackupBytes(bytes);
      return run((db, notes) => {
        const tombstones = tombstonesTable(db);
        const hidden = hiddenNotesTable(db);
        return db.transaction("rw", [notes, tombstones, hidden], async () => {
          const { preview, additions } = await analyzeStoredBackup(notes, tombstones, hidden, backup.notes);
          if (preview.conflicts.length) return { status: "conflict", preview };
          if (additions.length) await notes.bulkAdd(additions);
          return { status: "restored", added: preview.added, unchanged: preview.unchanged };
        });
      }, undefined, backupStorageError);
    },
  };
}

/** Notify the workspace after Dexie commits hidden vault or hidden notes changes. */
export function observeIndexedDbHiddenNotes(onChange: () => void): () => void {
  const handleMutation = (parts: ObservabilitySet) => {
    if (Object.keys(parts).some((part) => part.startsWith(HIDDEN_VAULT_PART) || part.startsWith(HIDDEN_NOTES_PART))) onChange();
  };
  Dexie.on("storagemutated", handleMutation);
  return () => Dexie.on.storagemutated.unsubscribe(handleMutation);
}

function hiddenStorageError(error: unknown): HiddenNotesStorageError {
  if (error instanceof HiddenNotesStorageError) return error;
  const mapped = browserStorageError(error);
  return new HiddenNotesStorageError(mapped.message, mapped.code, mapped.fieldErrors);
}

function readHiddenInput<T extends z.ZodType>(schema: T, payload: unknown): z.output<T> {
  const result = schema.safeParse(payload);
  if (result.success) return result.data;

  if (result.error.issues.some(({ path }) => path[0] === "id") &&
      typeof payload === "object" && payload !== null && Object.hasOwn(payload, "id")) {
    throw new HiddenNotesStorageError("Note ID must be a valid UUID.", "BAD_REQUEST");
  }
  throw new HiddenNotesStorageError(
    "Check the hidden notes fields and try again.",
    "VALIDATION_ERROR",
    noteFieldErrors(result.error),
  );
}

function readHiddenNote(value: unknown): StoredHiddenNoteRecord {
  const result = storedHiddenNoteRecordSchema.safeParse(value);
  if (result.success) return { ...result.data, id: result.data.id.toLowerCase() };
  throw new HiddenNotesStorageError("A stored hidden note could not be read.", "INTERNAL_ERROR");
}

function readVault({ id, nextRevision, ...metadata }: StoredVault): HiddenVaultMetadata {
  void id;
  void nextRevision;
  const result = storedHiddenVaultMetadataSchema.safeParse(metadata);
  if (result.success) return { ...result.data, vaultId: result.data.vaultId.toLowerCase() };
  throw new HiddenNotesStorageError("The stored hidden notes vault could not be read.", "INTERNAL_ERROR");
}

async function allocateHiddenRevision(vaults: Table<StoredVault, string>): Promise<number> {
  const row = await vaults.get(VAULT_ID);
  if (!row) {
    throw new HiddenNotesStorageError("The hidden notes vault is not configured.", "VAULT_NOT_CONFIGURED");
  }
  const current = typeof row.nextRevision === "number" && Number.isSafeInteger(row.nextRevision) && row.nextRevision >= 1
    ? row.nextRevision
    : 1;
  const next = current + 1;
  if (!Number.isSafeInteger(next)) {
    throw new HiddenNotesStorageError("There is no available revision for this hidden note.", "INTERNAL_ERROR");
  }
  await vaults.put({ ...row, nextRevision: next });
  return current;
}

async function requireVault(
  vaults: Table<StoredVault, string>,
  options?: { expectedVaultId?: string; expectedKeyVersion?: number },
): Promise<{ row: StoredVault; metadata: HiddenVaultMetadata }> {
  const vault = await vaults.get(VAULT_ID);
  if (!vault) throw new HiddenNotesStorageError("The hidden notes vault is not configured.", "VAULT_NOT_CONFIGURED");
  const metadata = readVault(vault);
  if (
    options?.expectedVaultId !== undefined &&
    metadata.vaultId !== options.expectedVaultId.toLowerCase()
  ) {
    throw new HiddenNotesStorageError(
      "The hidden notes vault was replaced. Refresh and try again.",
      "VAULT_CONFLICT",
    );
  }
  if (options?.expectedKeyVersion !== undefined && metadata.keyVersion !== options.expectedKeyVersion) {
    throw new HiddenNotesStorageError("The hidden notes vault changed. Refresh and try again.", "VAULT_CONFLICT");
  }
  return { row: vault, metadata };
}

async function requireIdOffMain(notes: Table<NoteDTO, string>, id: string) {
  if (await notes.where("id").equals(id).count()) {
    throw new HiddenNotesStorageError("A main note already uses this ID.", "VAULT_CONFLICT");
  }
}

async function nextHiddenZIndex(hidden: ReturnType<typeof hiddenNotesTable>) {
  const last = (await hidden.orderBy("zIndex").reverse().firstKey()) ?? 0;
  const next = typeof last === "number" ? last + 1 : NaN;
  if (!Number.isSafeInteger(next)) {
    throw new HiddenNotesStorageError("There is no available stacking position for this note.", "INTERNAL_ERROR");
  }
  return next;
}

export function createIndexedDbHiddenNotesStorage(options?: {
  onMalformedRecords?: (count: number) => void;
}): HiddenNotesStorage {
  const run = createNotesDatabaseRunner();
  const runHidden = <T>(operation: (
    db: Dexie,
    main: Table<NoteDTO, string>,
    hidden: ReturnType<typeof hiddenNotesTable>,
    vaults: Table<StoredVault, string>,
    tombstones: ReturnType<typeof tombstonesTable>,
    receipts: ReturnType<typeof hiddenMoveReceiptsTable>,
  ) => Promise<T>, signal?: AbortSignal) =>
    run((db, notes) => operation(
      db,
      notes,
      hiddenNotesTable(db),
      db.table<StoredVault, string>(HIDDEN_VAULT),
      tombstonesTable(db),
      hiddenMoveReceiptsTable(db),
    ), signal, hiddenStorageError);

  return {
    getVaultStatus(signal) {
      return runHidden(async (_db, _main, _hidden, vaults) => {
        const row = await vaults.get(VAULT_ID);
        return row ? { configured: true, vault: readVault(row) } : { configured: false, vault: null };
      }, signal);
    },

    async setupVault(payload, signal) {
      const fields = readHiddenInput(setupHiddenVaultInput, payload);
      return runHidden((db, _main, _hidden, vaults) => db.transaction("rw", vaults, async () => {
        if (await vaults.get(VAULT_ID)) {
          throw new HiddenNotesStorageError("The hidden notes vault is already configured.", "VAULT_ALREADY_EXISTS");
        }
        const now = new Date().toISOString();
        const metadata: HiddenVaultMetadata = {
          ...fields,
          vaultId: generateVaultUuid(),
          keyVersion: 1,
          createdAt: now,
          updatedAt: now,
        };
        await vaults.add({ ...metadata, id: VAULT_ID, nextRevision: 1 });
        return metadata;
      }), signal);
    },

    async updateVault(payload, signal) {
      const { expectedVaultId, expectedKeyVersion, ...fields } = readHiddenInput(updateHiddenVaultInput, payload);
      return runHidden((db, _main, _hidden, vaults) => db.transaction("rw", vaults, async () => {
        const { row, metadata: current } = await requireVault(vaults, { expectedVaultId, expectedKeyVersion });
        const keyVersion = current.keyVersion + 1;
        if (!Number.isSafeInteger(keyVersion)) {
          throw new HiddenNotesStorageError("The vault key version cannot be incremented.", "INTERNAL_ERROR");
        }
        const metadata: HiddenVaultMetadata = {
          ...current,
          ...fields,
          keyVersion,
          updatedAt: nextMonotonicIso(current.updatedAt),
        };
        await vaults.put({
          ...metadata,
          id: VAULT_ID,
          nextRevision: row.nextRevision ?? 1,
        });
        return metadata;
      }), signal);
    },

    async resetVault(resetOptions, signal) {
      let expectedVaultId: string | undefined;
      if (resetOptions?.expectedVaultId !== undefined) {
        expectedVaultId = parseHiddenId(resetOptions.expectedVaultId);
      }
      return runHidden((db, _main, hidden, vaults, tombstones, receipts) =>
        db.transaction("rw", [hidden, vaults, tombstones, receipts], async () => {
          const current = await vaults.get(VAULT_ID);
          if (
            expectedVaultId !== undefined &&
            current &&
            readVault(current).vaultId !== expectedVaultId
          ) {
            throw new HiddenNotesStorageError(
              "Hidden notes were already reset and set up again in another tab.",
              "VAULT_CONFLICT",
            );
          }
          const ids = await hidden.toCollection().primaryKeys();
          if (ids.length) await tombstones.bulkPut(ids.map((id) => ({ id })));
          await receipts.clear();
          await hidden.clear();
          await vaults.delete(VAULT_ID);
        }), signal);
    },

    listHiddenNotes(signal) {
      return runHidden((db, _main, hidden, vaults) =>
        db.transaction("r", [hidden, vaults], async () => {
          if (!(await vaults.get(VAULT_ID))) {
            options?.onMalformedRecords?.(0);
            return [];
          }
          const rows = await hidden.toArray();
          const valid: StoredHiddenNoteRecord[] = [];
          let malformedCount = 0;
          for (const row of rows) {
            try {
              valid.push(readHiddenNote(row));
            } catch {
              malformedCount += 1;
            }
          }
          options?.onMalformedRecords?.(malformedCount);
          return valid.sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
        }), signal);
    },

    async createHiddenNote(payload, signal) {
      const { id, envelope, expectedVaultId } = readHiddenInput(createHiddenNoteInput, payload);
      const key = id.toLowerCase();
      if (envelope.mode === "vault") delete envelope.wrappedKey;
      return runHidden((db, main, hidden, vaults, tombstones) =>
        db.transaction("rw", [main, hidden, vaults, tombstones], async () => {
          await requireVault(vaults, { expectedVaultId });
          await requireActiveId(tombstones, key);
          await requireIdOffMain(main, key);
          const existing = await hidden.get(key);
          if (existing !== undefined) return readHiddenNote(existing);

          const zIndex = await nextHiddenZIndex(hidden);
          const revision = await allocateHiddenRevision(vaults);
          const now = new Date().toISOString();
          const record: StoredHiddenNoteRecord = {
            id: key,
            envelope,
            revision,
            zIndex,
            createdAt: now,
            updatedAt: now,
          };
          await hidden.add(record);
          return record;
        }), signal);
    },

    async updateHiddenNote(id, payload, signal) {
      const key = parseHiddenId(id);
      const { expectedVaultId, expectedRevision, envelope, bringToFront } = readHiddenInput(
        updateHiddenNoteInput,
        payload,
      );
      if (envelope?.mode === "vault") delete envelope.wrappedKey;
      return runHidden((db, _main, hidden, vaults, tombstones) =>
        db.transaction("rw", [hidden, vaults, tombstones], async () => {
          await requireVault(vaults, { expectedVaultId });
          await requireActiveId(tombstones, key);
          const existing = await hidden.get(key);
          if (existing === undefined) throw new HiddenNotesStorageError("Hidden note was not found.", "NOT_FOUND");
          const current = readHiddenNote(existing);
          if (expectedRevision !== undefined && current.revision !== expectedRevision) {
            throw new HiddenNotesStorageError(
              "This hidden note changed in another tab. Refresh and try again.",
              "VAULT_CONFLICT",
            );
          }

          const nextRevision = envelope !== undefined ? await allocateHiddenRevision(vaults) : current.revision;
          const record: StoredHiddenNoteRecord = {
            ...current,
            envelope: envelope ?? current.envelope,
            revision: nextRevision,
            zIndex: bringToFront ? await nextHiddenZIndex(hidden) : current.zIndex,
            updatedAt: nextMonotonicIso(current.updatedAt),
          };
          await hidden.put(record);
          return record;
        }), signal);
    },

    async deleteHiddenNote(id, signal) {
      const key = parseHiddenId(id);
      return runHidden((db, main, hidden, _vaults, tombstones, receipts) =>
        db.transaction("rw", [main, hidden, tombstones, receipts], async () => {
          await requireIdOffMain(main, key);
          await tombstones.put({ id: key });
          await receipts.filter((r) => r.noteId === key).delete();
          await hidden.delete(key);
        }), signal);
    },

    async moveMainNoteToHidden(payload, signal) {
      const {
        id,
        expectedVaultId,
        expectedKeyVersion,
        expectedSourceVersion,
        operationId,
        envelope,
      } = readHiddenInput(moveMainNoteToHiddenInput, payload);
      const key = id.toLowerCase();
      const normalizedOpId = operationId?.toLowerCase() ?? null;
      if (envelope.mode === "vault") delete envelope.wrappedKey;
      return runHidden((db, main, hidden, vaults, tombstones, receipts) =>
        db.transaction("rw", [main, hidden, vaults, tombstones, receipts], async () => {
          const { metadata: activeVault } = await requireVault(vaults, { expectedVaultId });

          // Check per-operation receipt BEFORE keyVersion/source checks so retries survive
          // password rotation and always return the ORIGINAL destination revision, while
          // rejecting receipts superseded by a later move back to Main or deletion.
          if (normalizedOpId) {
            const receipt = await receipts.get(normalizedOpId);
            if (
              receipt &&
              receipt.vaultId === activeVault.vaultId &&
              receipt.direction === "to-hidden" &&
              receipt.noteId === key
            ) {
              await requireActiveId(tombstones, key);
              if (receipt.superseded || (await hidden.get(key)) === undefined) {
                throw new HiddenNotesStorageError(
                  "This note has already moved again since that request completed.",
                  "VAULT_CONFLICT",
                );
              }
              return readHiddenNote(receipt.resultRecord);
            }
          }

          if (activeVault.keyVersion !== expectedKeyVersion) {
            throw new HiddenNotesStorageError(
              "The hidden notes vault changed. Refresh and try again.",
              "VAULT_CONFLICT",
            );
          }

          await requireActiveId(tombstones, key);
          const source = await main.get(key);
          if (source === undefined) {
            if (await hidden.where("id").equals(key).count()) {
              throw new HiddenNotesStorageError("A hidden note already uses this ID.", "VAULT_CONFLICT");
            }
            throw new HiddenNotesStorageError("Main note was not found.", "NOT_FOUND");
          }

          const storedSource = readStoredNote(source);
          if (computeNoteVersionToken(storedSource) !== expectedSourceVersion) {
            throw new HiddenNotesStorageError(
              "This note changed before it could be moved. Review the latest note and try again.",
              "VAULT_CONFLICT",
            );
          }

          const revision = await allocateHiddenRevision(vaults);
          const record: StoredHiddenNoteRecord = {
            id: key,
            envelope,
            revision,
            zIndex: await nextHiddenZIndex(hidden),
            createdAt: storedSource.createdAt,
            updatedAt: nextMonotonicIso(storedSource.updatedAt),
          };
          await main.delete(key);
          await receipts
            .filter((r) => r.noteId === key)
            .modify({ superseded: true, resultRecord: null });
          await hidden.add(record);
          if (normalizedOpId) {
            await receipts.put({
              operationId: normalizedOpId,
              vaultId: activeVault.vaultId,
              direction: "to-hidden",
              noteId: key,
              resultRecord: record,
              superseded: false,
              createdAt: record.updatedAt,
            });
          }
          return record;
        }), signal);
    },

    async moveHiddenNoteToMain(payload, signal) {
      const {
        id,
        note: fields,
        expectedVaultId,
        expectedSourceRevision,
        operationId,
      } = readHiddenInput(moveHiddenNoteToMainInput, payload);
      const key = id.toLowerCase();
      const normalizedOpId = operationId?.toLowerCase() ?? null;
      return runHidden((db, main, hidden, vaults, tombstones, receipts) =>
        db.transaction("rw", [main, hidden, vaults, tombstones, receipts], async () => {
          const { metadata: activeVault } = await requireVault(vaults, { expectedVaultId });

          if (normalizedOpId) {
            const receipt = await receipts.get(normalizedOpId);
            if (
              receipt &&
              receipt.vaultId === activeVault.vaultId &&
              receipt.direction === "to-main" &&
              receipt.noteId === key
            ) {
              await requireActiveId(tombstones, key);
              if (receipt.superseded || (await main.get(key)) === undefined) {
                throw new HiddenNotesStorageError(
                  "This note has already moved again since that request completed.",
                  "VAULT_CONFLICT",
                );
              }
              return readStoredNote(receipt.resultRecord);
            }
          }

          await requireActiveId(tombstones, key);
          const source = await hidden.get(key);
          if (source === undefined) {
            await requireIdOffMain(main, key);
            throw new HiddenNotesStorageError("Hidden note was not found.", "NOT_FOUND");
          }

          const storedSource = readHiddenNote(source);
          if (storedSource.revision !== expectedSourceRevision) {
            throw new HiddenNotesStorageError(
              "This hidden note changed before it could be moved. Review the latest note and try again.",
              "VAULT_CONFLICT",
            );
          }

          const zIndex = await nextStackPosition(main);
          const note = buildMainNote(
            fields,
            key,
            zIndex,
            nextMonotonicIso(storedSource.updatedAt),
            storedSource.createdAt,
          );
          await hidden.delete(key);
          await receipts
            .filter((r) => r.noteId === key)
            .modify({ superseded: true, resultRecord: null });
          await main.add(note);
          if (normalizedOpId) {
            await receipts.put({
              operationId: normalizedOpId,
              vaultId: activeVault.vaultId,
              direction: "to-main",
              noteId: key,
              resultRecord: note,
              superseded: false,
              createdAt: note.updatedAt,
            });
          }
          return note;
        }), signal);
    },
  };
}

function parseHiddenId(id: string) {
  try {
    return keyFor(id);
  } catch (error) {
    throw hiddenStorageError(error);
  }
}
