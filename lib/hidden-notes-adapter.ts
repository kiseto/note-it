import {
  computeNoteVersionToken,
  HiddenNotesStorageError,
  type HiddenNotePlaintext,
  type HiddenNotesStorage,
  type StoredHiddenNoteRecord,
} from "./contracts/hidden-notes";
import {
  NOTE_DEFAULTS,
  type CreateNoteRequest,
  type NoteChecklistItem,
  type NoteDTO,
  type UpdateNoteRequest,
} from "./contracts/notes";
import {
  NotesStorageError,
  type NotesStorage,
  type NotesStorageErrorCode,
} from "./contracts/notes-storage";
import {
  createNoteInput,
  noteFieldErrors,
  noteId,
  PRIORITY_REQUIRES_STATUS_MESSAGE,
  updateNoteInput,
} from "./contracts/notes-validation";
import {
  decryptHiddenNoteEnvelope,
  encryptHiddenNotePayload,
  HiddenVaultCryptoError,
  type HiddenVaultSessionKeys,
} from "./hidden-notes-crypto";

const MAX_UPDATE_CONFLICT_RETRIES = 3;

export interface EncryptedHiddenNotesAdapter extends NotesStorage {
  getRevision(id: string): number | undefined;
  /**
   * Returns the cached revision only when EVERY canonical field of the cached
   * decrypted note matches expectedNote (prevents pairing stale plaintext with a newer
   * revision even when timestamps collide at the max ISO date).
   */
  getConfirmedRevision(id: string, expectedNote: NoteDTO): number | undefined;
}

class HiddenNotesAdapterError extends NotesStorageError {
  readonly isNetworkError: boolean;

  constructor(
    message: string,
    code: NotesStorageErrorCode,
    fieldErrors?: Record<string, string[]>,
    isNetworkError = false,
  ) {
    super(message, code, fieldErrors);
    this.name = "HiddenNotesAdapterError";
    this.isNetworkError = isNetworkError;
  }
}

function cloneChecklist(items: readonly NoteChecklistItem[]): NoteChecklistItem[] {
  return items.map((item) => ({
    id: item.id.toLowerCase(),
    text: item.text,
    checked: item.checked,
  }));
}

function cloneNote(note: NoteDTO): NoteDTO {
  return {
    ...note,
    checklist: cloneChecklist(note.checklist),
  };
}

function mapHiddenError(error: unknown): Error {
  if (error instanceof DOMException && error.name === "AbortError") {
    return error;
  }
  if (error instanceof NotesStorageError) {
    return error;
  }
  if (error instanceof HiddenNotesStorageError) {
    const isNetworkError =
      "isNetworkError" in error &&
      (error as { isNetworkError?: unknown }).isNetworkError === true;
    let code: NotesStorageErrorCode;
    switch (error.code) {
      case "NOTE_DELETED":
      case "NOT_FOUND":
      case "VALIDATION_ERROR":
      case "BAD_REQUEST":
      case "STORAGE_UNAVAILABLE":
      case "INTERNAL_ERROR":
        code = error.code;
        break;
      case "VAULT_NOT_CONFIGURED":
      case "VAULT_ALREADY_EXISTS":
      case "VAULT_CONFLICT":
        code = "STORAGE_UNAVAILABLE";
        break;
    }
    return new HiddenNotesAdapterError(
      error.message,
      code,
      error.fieldErrors,
      isNetworkError,
    );
  }
  if (error instanceof HiddenVaultCryptoError) {
    switch (error.code) {
      case "INVALID_INPUT":
        return new NotesStorageError(error.message, "VALIDATION_ERROR");
      case "CRYPTO_UNAVAILABLE":
        return new NotesStorageError(error.message, "STORAGE_UNAVAILABLE");
      case "CORRUPTED_ENVELOPE":
      case "CORRUPTED_VAULT":
      case "INVALID_PASSWORD":
        return new NotesStorageError(error.message, "INTERNAL_ERROR");
    }
  }
  if (error instanceof Error) {
    return new NotesStorageError(
      error.message || "Could not process hidden note.",
      "INTERNAL_ERROR",
    );
  }
  return new NotesStorageError("Could not process hidden note.", "INTERNAL_ERROR");
}

function hasPlaintextPatchFields(
  fields: Omit<UpdateNoteRequest, "bringToFront">,
): boolean {
  return (
    fields.title !== undefined ||
    fields.content !== undefined ||
    fields.color !== undefined ||
    fields.status !== undefined ||
    fields.priority !== undefined ||
    fields.date !== undefined ||
    fields.checklist !== undefined ||
    fields.width !== undefined ||
    fields.height !== undefined ||
    fields.isMinimized !== undefined ||
    (fields.x !== undefined && fields.y !== undefined)
  );
}

interface CachedHiddenEntry {
  note: NoteDTO;
  revision: number;
}

/**
 * Wraps an encrypted HiddenNotesStorage into a standard NotesStorage backed by
 * in-memory unlocked session keys so NotesStore can manage the Hidden canvas directly.
 * Supports revision-checked field-level merges on concurrent updates and isolates
 * undecryptable envelopes without blocking healthy notes.
 */
export function createEncryptedHiddenNotesAdapter(
  storage: HiddenNotesStorage,
  getSessionKeys: () => HiddenVaultSessionKeys | null,
  options?: {
    onCorruptedNotesChange?: (count: number) => void;
  },
): EncryptedHiddenNotesAdapter {
  const cachedEntries = new Map<string, CachedHiddenEntry>();
  let lastVaultKey: CryptoKey | null = null;
  let lastVaultId: string | null = null;
  let cacheEpoch = 0;

  function requireSessionKeys(): HiddenVaultSessionKeys {
    const keys = getSessionKeys();
    if (!keys) {
      cachedEntries.clear();
      lastVaultKey = null;
      lastVaultId = null;
      throw new NotesStorageError("Hidden notes are locked.", "STORAGE_UNAVAILABLE");
    }
    if (
      (lastVaultKey !== null && lastVaultKey !== keys.vaultKey) ||
      (lastVaultId !== null && lastVaultId !== keys.vaultId)
    ) {
      cachedEntries.clear();
    }
    lastVaultKey = keys.vaultKey;
    lastVaultId = keys.vaultId;
    return keys;
  }

  function ensureStillUnlocked(expected: HiddenVaultSessionKeys): void {
    const current = getSessionKeys();
    if (!current || current.vaultId !== expected.vaultId) {
      cachedEntries.clear();
      lastVaultKey = null;
      lastVaultId = null;
      throw new NotesStorageError("Hidden notes are locked.", "STORAGE_UNAVAILABLE");
    }
  }

  async function decryptRecord(
    record: StoredHiddenNoteRecord,
    sessionKeys: HiddenVaultSessionKeys,
    options?: { updateCache?: boolean },
  ): Promise<CachedHiddenEntry> {
    const id = record.id.toLowerCase();
    const plaintext = await decryptHiddenNoteEnvelope(id, record.envelope, sessionKeys);
    ensureStillUnlocked(sessionKeys);
    const dto: NoteDTO = {
      id,
      ...plaintext,
      checklist: cloneChecklist(plaintext.checklist),
      zIndex: record.zIndex,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
    const entry: CachedHiddenEntry = { note: cloneNote(dto), revision: record.revision };
    if (options?.updateCache !== false) {
      cachedEntries.set(id, entry);
    }
    return { note: dto, revision: record.revision };
  }

  async function fetchFreshEntry(
    key: string,
    sessionKeys: HiddenVaultSessionKeys,
    signal?: AbortSignal,
  ): Promise<CachedHiddenEntry> {
    const records = await storage.listHiddenNotes(signal);
    ensureStillUnlocked(sessionKeys);
    const match = records.find((row) => row.id.toLowerCase() === key);
    if (!match) {
      cachedEntries.delete(key);
      throw new NotesStorageError("Note was not found.", "NOT_FOUND");
    }
    return decryptRecord(match, sessionKeys);
  }

  return {
    getRevision(id: string): number | undefined {
      return cachedEntries.get(id.toLowerCase())?.revision;
    },

    getConfirmedRevision(id: string, expectedNote: NoteDTO): number | undefined {
      const entry = cachedEntries.get(id.toLowerCase());
      if (!entry) {
        return undefined;
      }
      if (computeNoteVersionToken(entry.note) !== computeNoteVersionToken(expectedNote)) {
        return undefined;
      }
      return entry.revision;
    },

    async listNotes(signal?: AbortSignal): Promise<NoteDTO[]> {
      try {
        const sessionKeys = requireSessionKeys();
        const myEpoch = ++cacheEpoch;
        const records = await storage.listHiddenNotes(signal);
        ensureStillUnlocked(sessionKeys);

        const decryptedEntries: CachedHiddenEntry[] = [];
        let corruptedCount = 0;

        for (const record of records) {
          try {
            // Do not mutate cachedEntries mid-loop; swap atomically only after the whole
            // list finishes decrypting so NotesStore and cached revisions stay aligned.
            const entry = await decryptRecord(record, sessionKeys, { updateCache: false });
            decryptedEntries.push(entry);
          } catch (err) {
            // Re-throw lock/abort errors immediately; isolate per-record corruption
            if (
              (err instanceof DOMException && err.name === "AbortError") ||
              (err instanceof NotesStorageError && err.code === "STORAGE_UNAVAILABLE")
            ) {
              throw err;
            }
            corruptedCount += 1;
          }
        }

        ensureStillUnlocked(sessionKeys);
        // Never allow a superseded listNotes() to overwrite cache populated by a newer load or write.
        if (myEpoch === cacheEpoch) {
          cachedEntries.clear();
          for (const entry of decryptedEntries) {
            cachedEntries.set(entry.note.id, {
              note: cloneNote(entry.note),
              revision: entry.revision,
            });
          }
          options?.onCorruptedNotesChange?.(corruptedCount);
        }

        return decryptedEntries
          .map((entry) => entry.note)
          .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
      } catch (error) {
        throw mapHiddenError(error);
      }
    },

    async createNote(
      payload: CreateNoteRequest,
      signal?: AbortSignal,
    ): Promise<NoteDTO> {
      try {
        const sessionKeys = requireSessionKeys();
        const validated = createNoteInput.safeParse(payload);
        if (!validated.success) {
          const invalidId = validated.error.issues.some(({ path }) => path[0] === "id");
          throw new NotesStorageError(
            invalidId
              ? "Note ID must be a valid UUID."
              : "Check the note fields and try again.",
            invalidId ? "BAD_REQUEST" : "VALIDATION_ERROR",
            noteFieldErrors(validated.error),
          );
        }

        const data = validated.data;
        const id = data.id.toLowerCase();
        const plaintext: HiddenNotePlaintext = {
          title: data.title ?? NOTE_DEFAULTS.title,
          content: data.content ?? NOTE_DEFAULTS.content,
          color: data.color ?? NOTE_DEFAULTS.color,
          status: data.status !== undefined ? data.status : NOTE_DEFAULTS.status,
          priority:
            data.priority !== undefined ? data.priority : NOTE_DEFAULTS.priority,
          date: data.date !== undefined ? data.date : NOTE_DEFAULTS.date,
          checklist: cloneChecklist(data.checklist ?? []),
          width: data.width ?? NOTE_DEFAULTS.width,
          height: data.height ?? NOTE_DEFAULTS.height,
          isMinimized: data.isMinimized ?? NOTE_DEFAULTS.isMinimized,
          x: data.x ?? NOTE_DEFAULTS.x,
          y: data.y ?? NOTE_DEFAULTS.y,
        };

        const envelope = await encryptHiddenNotePayload(
          id,
          plaintext,
          sessionKeys.vaultKey,
        );
        ensureStillUnlocked(sessionKeys);
        const stored = await storage.createHiddenNote(
          { id, envelope, expectedVaultId: sessionKeys.vaultId },
          signal,
        );
        cacheEpoch += 1;
        const entry = await decryptRecord(stored, sessionKeys);
        return entry.note;
      } catch (error) {
        throw mapHiddenError(error);
      }
    },

    async updateNote(
      id: string,
      payload: UpdateNoteRequest,
      signal?: AbortSignal,
    ): Promise<NoteDTO> {
      try {
        const sessionKeys = requireSessionKeys();
        const parsedId = noteId.safeParse(id);
        if (!parsedId.success) {
          throw new NotesStorageError("Note ID must be a valid UUID.", "BAD_REQUEST");
        }
        const key = parsedId.data.toLowerCase();

        const validated = updateNoteInput.safeParse(payload);
        if (!validated.success) {
          throw new NotesStorageError(
            "Check the note fields and try again.",
            "VALIDATION_ERROR",
            noteFieldErrors(validated.error),
          );
        }

        const { bringToFront, ...fields } = validated.data;

        if (!hasPlaintextPatchFields(fields)) {
          const stored = await storage.updateHiddenNote(
            key,
            { expectedVaultId: sessionKeys.vaultId, bringToFront: true },
            signal,
          );
          cacheEpoch += 1;
          const entry = await decryptRecord(stored, sessionKeys);
          return entry.note;
        }

        let currentEntry = cachedEntries.get(key);
        for (let attempt = 0; attempt < MAX_UPDATE_CONFLICT_RETRIES; attempt += 1) {
          if (!currentEntry) {
            currentEntry = await fetchFreshEntry(key, sessionKeys, signal);
          }

          const current = currentEntry.note;
          const nextStatus =
            fields.status !== undefined ? fields.status : current.status;
          const nextPriority =
            fields.priority !== undefined ? fields.priority : current.priority;
          if (
            nextStatus === null &&
            fields.priority !== undefined &&
            fields.priority !== null
          ) {
            throw new NotesStorageError(
              "Check the note fields and try again.",
              "VALIDATION_ERROR",
              { priority: [PRIORITY_REQUIRES_STATUS_MESSAGE] },
            );
          }

          const nextPlaintext: HiddenNotePlaintext = {
            title: fields.title ?? current.title,
            content: fields.content ?? current.content,
            color: fields.color ?? current.color,
            status: nextStatus,
            priority: nextStatus === null ? null : nextPriority,
            date: fields.date !== undefined ? fields.date : current.date,
            checklist: cloneChecklist(fields.checklist ?? current.checklist),
            width: fields.width !== undefined ? fields.width : current.width,
            height: fields.height !== undefined ? fields.height : current.height,
            isMinimized: fields.isMinimized ?? current.isMinimized,
            x: fields.x ?? current.x,
            y: fields.y ?? current.y,
          };

          const envelope = await encryptHiddenNotePayload(
            key,
            nextPlaintext,
            sessionKeys.vaultKey,
          );
          ensureStillUnlocked(sessionKeys);

          try {
            const stored = await storage.updateHiddenNote(
              key,
              {
                expectedVaultId: sessionKeys.vaultId,
                expectedRevision: currentEntry.revision,
                envelope,
                ...(bringToFront ? { bringToFront: true as const } : {}),
              },
              signal,
            );
            cacheEpoch += 1;
            const updatedEntry = await decryptRecord(stored, sessionKeys);
            return updatedEntry.note;
          } catch (error) {
            if (
              error instanceof HiddenNotesStorageError &&
              error.code === "VAULT_CONFLICT" &&
              attempt + 1 < MAX_UPDATE_CONFLICT_RETRIES
            ) {
              // Check if the vault itself was replaced/reset vs a concurrent note revision bump
              const status = await storage.getVaultStatus(signal);
              ensureStillUnlocked(sessionKeys);
              if (
                !status.configured ||
                status.vault.vaultId.toLowerCase() !== sessionKeys.vaultId.toLowerCase()
              ) {
                throw error;
              }
              cachedEntries.delete(key);
              currentEntry = await fetchFreshEntry(key, sessionKeys, signal);
              continue;
            }
            throw error;
          }
        }

        throw new NotesStorageError(
          "This hidden note changed concurrently. Try saving again.",
          "STORAGE_UNAVAILABLE",
        );
      } catch (error) {
        throw mapHiddenError(error);
      }
    },

    async deleteNote(id: string, signal?: AbortSignal): Promise<void> {
      try {
        requireSessionKeys();
        const parsedId = noteId.safeParse(id);
        if (!parsedId.success) {
          throw new NotesStorageError("Note ID must be a valid UUID.", "BAD_REQUEST");
        }
        const key = parsedId.data.toLowerCase();
        await storage.deleteHiddenNote(key, signal);
        cacheEpoch += 1;
        cachedEntries.delete(key);
      } catch (error) {
        throw mapHiddenError(error);
      }
    },
  };
}
