import { z } from "zod";

import {
  HIDDEN_NOTES_API_BASE,
  HIDDEN_NOTES_ERROR_CODES,
  HiddenNotesStorageError,
  type CreateHiddenNoteRequest,
  type HiddenNotesErrorCode,
  type HiddenNotesStorage,
  type HiddenVaultMetadata,
  type HiddenVaultStatus,
  type MoveHiddenNoteToMainRequest,
  type MoveMainNoteToHiddenRequest,
  type ResetHiddenVaultOptions,
  type SetupHiddenVaultRequest,
  type StoredHiddenNoteRecord,
  type UpdateHiddenNoteRequest,
  type UpdateHiddenVaultRequest,
} from "./contracts/hidden-notes";
import {
  createHiddenNoteInput,
  hiddenVaultStatusSchema,
  moveHiddenNoteToMainInput,
  moveMainNoteToHiddenInput,
  setupHiddenVaultInput,
  storedHiddenNoteRecordSchema,
  storedHiddenVaultMetadataSchema,
  updateHiddenNoteInput,
  updateHiddenVaultInput,
} from "./contracts/hidden-notes-validation";
import type { NoteDTO } from "./contracts/notes";
import type { NotesStorageProvider } from "./contracts/notes-storage";
import { noteFieldErrors, noteId, storedNote } from "./contracts/notes-validation";
import { createIndexedDbHiddenNotesStorage } from "./notes-indexeddb";

export class HiddenNotesApiError extends HiddenNotesStorageError {
  readonly status: number;
  readonly isNetworkError: boolean;

  constructor(options: {
    status: number;
    code: HiddenNotesErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
    isNetworkError?: boolean;
  }) {
    super(
      options.message,
      options.code === HIDDEN_NOTES_ERROR_CODES.DATABASE_UNAVAILABLE
        ? "STORAGE_UNAVAILABLE"
        : options.code,
      options.fieldErrors,
    );
    this.name = "HiddenNotesApiError";
    this.status = options.status;
    this.isNetworkError = options.isNetworkError ?? false;
  }
}

const wireError = z.object({
  error: z.object({
    code: z.string().optional(),
    message: z.string().optional(),
    fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
  }),
});

const vaultStatusResponse = z.object({ data: hiddenVaultStatusSchema });
const vaultMetadataResponse = z.object({ data: storedHiddenVaultMetadataSchema });
const vaultResetResponse = z.object({
  data: z.strictObject({ reset: z.literal(true) }),
});
const hiddenNoteResponse = z.object({ data: storedHiddenNoteRecordSchema });
const hiddenNoteDeleteResponse = z.object({
  data: z.object({ id: noteId }),
});
const rawHiddenNoteListResponse = z.object({
  data: z.array(z.unknown()),
});
const moveHiddenToMainResponse = z.object({ data: storedNote });

function isErrorCode(value: unknown): value is HiddenNotesErrorCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(HIDDEN_NOTES_ERROR_CODES, value)
  );
}

function fallbackCodeForStatus(status: number): HiddenNotesErrorCode {
  switch (status) {
    case 400:
      return HIDDEN_NOTES_ERROR_CODES.BAD_REQUEST;
    case 404:
      return HIDDEN_NOTES_ERROR_CODES.NOT_FOUND;
    case 409:
      return HIDDEN_NOTES_ERROR_CODES.VAULT_CONFLICT;
    case 410:
      return HIDDEN_NOTES_ERROR_CODES.NOTE_DELETED;
    case 412:
      return HIDDEN_NOTES_ERROR_CODES.VAULT_NOT_CONFIGURED;
    case 422:
      return HIDDEN_NOTES_ERROR_CODES.VALIDATION_ERROR;
    case 503:
      return HIDDEN_NOTES_ERROR_CODES.DATABASE_UNAVAILABLE;
    default:
      return HIDDEN_NOTES_ERROR_CODES.INTERNAL_ERROR;
  }
}

function fallbackMessageForStatus(status: number): string {
  switch (status) {
    case 400:
      return "The hidden notes request could not be processed.";
    case 404:
      return "The hidden notes service or note could not be found.";
    case 409:
      return "Hidden notes vault settings changed. Reload and try again.";
    case 410:
      return "Note was permanently deleted.";
    case 412:
      return "Set up a hidden notes password first.";
    case 422:
      return "Some hidden note fields are invalid.";
    case 503:
      return "Hidden notes storage is temporarily unavailable. Try again in a moment.";
    default:
      return "Something went wrong while talking to the hidden notes service.";
  }
}

async function parseErrorResponse(response: Response): Promise<HiddenNotesApiError> {
  const status = response.status;
  try {
    const parsed = wireError.safeParse(await response.json());
    if (parsed.success) {
      const { error } = parsed.data;
      const wireCode = error.code;
      const code =
        isErrorCode(wireCode) &&
        (wireCode !== HIDDEN_NOTES_ERROR_CODES.NOTE_DELETED || status === 410)
          ? wireCode
          : fallbackCodeForStatus(status);
      const message =
        typeof error.message === "string" && error.message.trim().length > 0
          ? error.message
          : fallbackMessageForStatus(status);
      return new HiddenNotesApiError({
        status,
        code,
        message,
        fieldErrors: error.fieldErrors,
      });
    }
  } catch {
    // Non-JSON response (for example Next.js 404 when Postgres mode is disabled)
  }

  const code =
    status === 404
      ? HIDDEN_NOTES_ERROR_CODES.DATABASE_UNAVAILABLE
      : fallbackCodeForStatus(status);
  const message =
    status === 404
      ? "The hidden notes API endpoint is unavailable right now."
      : fallbackMessageForStatus(status);

  return new HiddenNotesApiError({ status, code, message });
}

function invalidResponse(status: number): HiddenNotesApiError {
  return new HiddenNotesApiError({
    status,
    code: HIDDEN_NOTES_ERROR_CODES.INTERNAL_ERROR,
    message: "Received an invalid response from the hidden notes service.",
  });
}

async function requestJson<T>(
  input: string,
  init: RequestInit,
  schema: z.ZodType<T>,
  fetchImpl: typeof fetch,
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(input, {
      ...init,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new HiddenNotesApiError({
      status: 0,
      code: HIDDEN_NOTES_ERROR_CODES.DATABASE_UNAVAILABLE,
      message:
        "Unable to reach the hidden notes service. Check your connection and try again.",
      isNetworkError: true,
    });
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw invalidResponse(response.status);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw invalidResponse(response.status);
  }
  return parsed.data;
}

function canonicalNoteIdOrThrow(id: string): string {
  const parsed = noteId.safeParse(id);
  if (!parsed.success) {
    throw new HiddenNotesStorageError("Note ID must be a valid UUID.", "BAD_REQUEST");
  }
  return parsed.data.toLowerCase();
}

function confirmationForHiddenNote(id: string) {
  const canonicalId = id.toLowerCase();
  return hiddenNoteResponse.refine(
    ({ data }) => data.id.toLowerCase() === canonicalId,
  );
}

function confirmationForMainNote(id: string) {
  const canonicalId = id.toLowerCase();
  return moveHiddenToMainResponse.refine(
    ({ data }) => data.id.toLowerCase() === canonicalId,
  );
}

function deleteConfirmationFor(id: string) {
  const canonicalId = id.toLowerCase();
  return hiddenNoteDeleteResponse.refine(
    ({ data }) => data.id === data.id.toLowerCase() && data.id === canonicalId,
  );
}

export function createHttpHiddenNotesStorage(
  fetchImpl: typeof fetch = fetch,
  options?: { onMalformedRecords?: (count: number) => void },
): HiddenNotesStorage {
  return {
    async getVaultStatus(signal?: AbortSignal): Promise<HiddenVaultStatus> {
      const response = await requestJson(
        `${HIDDEN_NOTES_API_BASE}/vault`,
        { method: "GET", signal },
        vaultStatusResponse,
        fetchImpl,
      );
      return response.data;
    },

    async setupVault(
      payload: SetupHiddenVaultRequest,
      signal?: AbortSignal,
    ): Promise<HiddenVaultMetadata> {
      const validated = setupHiddenVaultInput.safeParse(payload);
      if (!validated.success) {
        throw new HiddenNotesStorageError(
          "Hidden vault setup payload is invalid.",
          "VALIDATION_ERROR",
          noteFieldErrors(validated.error),
        );
      }
      const response = await requestJson(
        `${HIDDEN_NOTES_API_BASE}/vault`,
        {
          method: "POST",
          body: JSON.stringify(validated.data),
          signal,
        },
        vaultMetadataResponse,
        fetchImpl,
      );
      return response.data;
    },

    async updateVault(
      payload: UpdateHiddenVaultRequest,
      signal?: AbortSignal,
    ): Promise<HiddenVaultMetadata> {
      const validated = updateHiddenVaultInput.safeParse(payload);
      if (!validated.success) {
        throw new HiddenNotesStorageError(
          "Hidden vault update payload is invalid.",
          "VALIDATION_ERROR",
          noteFieldErrors(validated.error),
        );
      }
      const response = await requestJson(
        `${HIDDEN_NOTES_API_BASE}/vault`,
        {
          method: "PATCH",
          body: JSON.stringify(validated.data),
          signal,
        },
        vaultMetadataResponse,
        fetchImpl,
      );
      return response.data;
    },

    async resetVault(
      resetOptions?: ResetHiddenVaultOptions,
      signal?: AbortSignal,
    ): Promise<void> {
      let url = `${HIDDEN_NOTES_API_BASE}/vault`;
      if (resetOptions?.expectedVaultId !== undefined) {
        const expectedVaultId = canonicalNoteIdOrThrow(resetOptions.expectedVaultId);
        url = `${url}?expectedVaultId=${encodeURIComponent(expectedVaultId)}`;
      }
      await requestJson(
        url,
        { method: "DELETE", signal },
        vaultResetResponse,
        fetchImpl,
      );
    },

    async listHiddenNotes(signal?: AbortSignal): Promise<StoredHiddenNoteRecord[]> {
      const response = await requestJson(
        HIDDEN_NOTES_API_BASE,
        { method: "GET", signal },
        rawHiddenNoteListResponse,
        fetchImpl,
      );
      const valid: StoredHiddenNoteRecord[] = [];
      const seenIds = new Set<string>();
      let malformedCount = 0;
      for (const item of response.data) {
        const parsed = storedHiddenNoteRecordSchema.safeParse(item);
        if (!parsed.success) {
          malformedCount += 1;
          continue;
        }
        const canonicalId = parsed.data.id.toLowerCase();
        if (seenIds.has(canonicalId)) {
          throw invalidResponse(200);
        }
        seenIds.add(canonicalId);
        valid.push({ ...parsed.data, id: canonicalId });
      }
      options?.onMalformedRecords?.(malformedCount);
      return valid;
    },

    async createHiddenNote(
      payload: CreateHiddenNoteRequest,
      signal?: AbortSignal,
    ): Promise<StoredHiddenNoteRecord> {
      const validated = createHiddenNoteInput.safeParse(payload);
      if (!validated.success) {
        const invalidId = validated.error.issues.some(({ path }) => path[0] === "id");
        throw new HiddenNotesStorageError(
          invalidId
            ? "Note ID must be a valid UUID."
            : "Encrypted hidden note payload is invalid.",
          invalidId ? "BAD_REQUEST" : "VALIDATION_ERROR",
          noteFieldErrors(validated.error),
        );
      }
      const response = await requestJson(
        HIDDEN_NOTES_API_BASE,
        {
          method: "POST",
          body: JSON.stringify(validated.data),
          signal,
        },
        confirmationForHiddenNote(validated.data.id),
        fetchImpl,
      );
      return response.data;
    },

    async updateHiddenNote(
      id: string,
      payload: UpdateHiddenNoteRequest,
      signal?: AbortSignal,
    ): Promise<StoredHiddenNoteRecord> {
      const key = canonicalNoteIdOrThrow(id);
      const validated = updateHiddenNoteInput.safeParse(payload);
      if (!validated.success) {
        throw new HiddenNotesStorageError(
          "Encrypted hidden note update payload is invalid.",
          "VALIDATION_ERROR",
          noteFieldErrors(validated.error),
        );
      }
      const response = await requestJson(
        `${HIDDEN_NOTES_API_BASE}/${encodeURIComponent(key)}`,
        {
          method: "PATCH",
          body: JSON.stringify(validated.data),
          signal,
        },
        confirmationForHiddenNote(key),
        fetchImpl,
      );
      return response.data;
    },

    async deleteHiddenNote(id: string, signal?: AbortSignal): Promise<void> {
      const key = canonicalNoteIdOrThrow(id);
      await requestJson(
        `${HIDDEN_NOTES_API_BASE}/${encodeURIComponent(key)}`,
        {
          method: "DELETE",
          signal,
        },
        deleteConfirmationFor(key),
        fetchImpl,
      );
    },

    async moveMainNoteToHidden(
      payload: MoveMainNoteToHiddenRequest,
      signal?: AbortSignal,
    ): Promise<StoredHiddenNoteRecord> {
      const validated = moveMainNoteToHiddenInput.safeParse(payload);
      if (!validated.success) {
        const invalidId = validated.error.issues.some(({ path }) => path[0] === "id");
        throw new HiddenNotesStorageError(
          invalidId
            ? "Note ID must be a valid UUID."
            : "Move to Hidden notes payload is invalid.",
          invalidId ? "BAD_REQUEST" : "VALIDATION_ERROR",
          noteFieldErrors(validated.error),
        );
      }
      const response = await requestJson(
        `${HIDDEN_NOTES_API_BASE}/move-from-main`,
        {
          method: "POST",
          body: JSON.stringify(validated.data),
          signal,
        },
        confirmationForHiddenNote(validated.data.id),
        fetchImpl,
      );
      return response.data;
    },

    async moveHiddenNoteToMain(
      payload: MoveHiddenNoteToMainRequest,
      signal?: AbortSignal,
    ): Promise<NoteDTO> {
      const validated = moveHiddenNoteToMainInput.safeParse(payload);
      if (!validated.success) {
        const invalidId = validated.error.issues.some(({ path }) => path[0] === "id");
        throw new HiddenNotesStorageError(
          invalidId
            ? "Note ID must be a valid UUID."
            : "Move to Main canvas payload is invalid.",
          invalidId ? "BAD_REQUEST" : "VALIDATION_ERROR",
          noteFieldErrors(validated.error),
        );
      }
      const response = await requestJson(
        `${HIDDEN_NOTES_API_BASE}/move-to-main`,
        {
          method: "POST",
          body: JSON.stringify(validated.data),
          signal,
        },
        confirmationForMainNote(validated.data.id),
        fetchImpl,
      );
      return response.data;
    },
  };
}

export const httpHiddenNotesStorage = createHttpHiddenNotesStorage();

export function createHiddenNotesStorage(
  provider: NotesStorageProvider,
  options?: { onMalformedRecords?: (count: number) => void },
): HiddenNotesStorage {
  return provider === "postgres"
    ? (options ? createHttpHiddenNotesStorage(fetch, options) : httpHiddenNotesStorage)
    : createIndexedDbHiddenNotesStorage(options);
}
