import { z } from "zod";

import {
  NOTE_ERROR_CODES,
  type CreateNoteRequest,
  type NoteDTO,
  type NoteErrorCode,
  type UpdateNoteRequest,
} from "./contracts/notes";
import { NotesStorageError, type NotesStorage } from "./contracts/notes-storage";
import { noteId, storedNote } from "./contracts/notes-validation";

export class NotesApiError extends NotesStorageError {
  readonly status: number;
  readonly isNetworkError: boolean;

  constructor(options: {
    status: number;
    code: NoteErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
    isNetworkError?: boolean;
  }) {
    super(
      options.message,
      options.code === NOTE_ERROR_CODES.DATABASE_UNAVAILABLE ? "STORAGE_UNAVAILABLE" : options.code,
      options.fieldErrors,
    );
    this.name = "NotesApiError";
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
const noteResponse = z.object({ data: storedNote });
const noteDeleteResponse = z.object({ data: z.object({ id: noteId }) });
const noteListResponse = z.object({
  data: z.array(storedNote).refine(
    (notes) => new Set(notes.map(({ id }) => id.toLowerCase())).size === notes.length,
  ),
});

function isErrorCode(value: unknown): value is NoteErrorCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(NOTE_ERROR_CODES, value)
  );
}

function fallbackCodeForStatus(status: number): NoteErrorCode {
  switch (status) {
    case 400:
      return NOTE_ERROR_CODES.BAD_REQUEST;
    case 404:
      return NOTE_ERROR_CODES.NOT_FOUND;
    case 410:
      return NOTE_ERROR_CODES.NOTE_DELETED;
    case 422:
      return NOTE_ERROR_CODES.VALIDATION_ERROR;
    case 503:
      return NOTE_ERROR_CODES.DATABASE_UNAVAILABLE;
    default:
      return NOTE_ERROR_CODES.INTERNAL_ERROR;
  }
}

function fallbackMessageForStatus(status: number): string {
  switch (status) {
    case 400:
      return "The request could not be processed.";
    case 404:
      return "The notes service or note could not be found.";
    case 410:
      return "This note was permanently deleted.";
    case 422:
      return "Some note fields are invalid.";
    case 503:
      return "Notes storage is temporarily unavailable. Try again in a moment.";
    default:
      return "Something went wrong while talking to the notes service.";
  }
}

async function parseErrorResponse(response: Response): Promise<NotesApiError> {
  const status = response.status;
  try {
    const parsed = wireError.safeParse(await response.json());
    if (parsed.success) {
      const { error } = parsed.data;
      const code = isErrorCode(error.code)
        ? error.code
        : fallbackCodeForStatus(status);
      const message =
        typeof error.message === "string" && error.message.trim().length > 0
          ? error.message
          : fallbackMessageForStatus(status);
      return new NotesApiError({
        status,
        code,
        message,
        fieldErrors: error.fieldErrors,
      });
    }
  } catch {
    // Response was not JSON (e.g. Next.js 404 HTML when API route is not yet wired)
  }

  const code = status === 404 ? NOTE_ERROR_CODES.DATABASE_UNAVAILABLE : fallbackCodeForStatus(status);
  const message =
    status === 404
      ? "The notes API endpoint is unavailable right now."
      : fallbackMessageForStatus(status);

  return new NotesApiError({ status, code, message });
}

async function requestJson<T>(
  input: string,
  init: RequestInit,
  schema: z.ZodType<T>,
  fetchImpl: typeof fetch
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
    throw new NotesApiError({
      status: 0,
      code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
      message: "Unable to reach the notes service. Check your connection and try again.",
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
  if (!parsed.success) throw invalidResponse(response.status);
  return parsed.data;
}

function invalidResponse(status: number) {
  return new NotesApiError({
    status,
    code: NOTE_ERROR_CODES.INTERNAL_ERROR,
    message: "Received an invalid response from the notes service.",
  });
}

function confirmationFor(id: string) {
  return noteResponse.refine(({ data }) => data.id.toLowerCase() === id.toLowerCase());
}

function deleteConfirmationFor(id: string) {
  const canonicalId = id.toLowerCase();
  return noteDeleteResponse.refine(
    ({ data }) => data.id === data.id.toLowerCase() && data.id === canonicalId
  );
}

export function createHttpNotesApi(fetchImpl: typeof fetch = fetch): NotesStorage {
  return {
    async listNotes(signal?: AbortSignal): Promise<NoteDTO[]> {
      const payload = await requestJson(
        "/api/notes",
        { method: "GET", signal },
        noteListResponse,
        fetchImpl
      );
      return payload.data;
    },

    async createNote(payload: CreateNoteRequest, signal?: AbortSignal): Promise<NoteDTO> {
      const response = await requestJson(
        "/api/notes",
        {
          method: "POST",
          body: JSON.stringify(payload),
          signal,
        },
        confirmationFor(payload.id),
        fetchImpl
      );
      return response.data;
    },

    async updateNote(
      id: string,
      payload: UpdateNoteRequest,
      signal?: AbortSignal
    ): Promise<NoteDTO> {
      const response = await requestJson(
        `/api/notes/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
          signal,
        },
        confirmationFor(id),
        fetchImpl
      );
      return response.data;
    },

    async deleteNote(id: string, signal?: AbortSignal): Promise<void> {
      await requestJson(
        `/api/notes/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
          signal,
        },
        deleteConfirmationFor(id),
        fetchImpl
      );
    },
  };
}

export const httpNotesApi = createHttpNotesApi();

export function formatManilaTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  try {
    return new Intl.DateTimeFormat("en-PH", {
      timeZone: "Asia/Manila",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ");
  }
}
