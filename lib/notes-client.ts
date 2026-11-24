import {
  NOTE_COLORS,
  NOTE_ERROR_CODES,
  NOTE_LIMITS,
  NOTE_STATUSES,
  type CreateNoteRequest,
  type NoteColor,
  type NoteDTO,
  type NoteErrorCode,
  type NoteErrorResponse,
  type NoteListResponse,
  type NoteResponse,
  type NoteStatus,
  type UpdateNoteRequest,
} from "./contracts/notes";

export interface NotesApiAdapter {
  listNotes: (signal?: AbortSignal) => Promise<NoteDTO[]>;
  createNote: (payload: CreateNoteRequest, signal?: AbortSignal) => Promise<NoteDTO>;
  updateNote: (
    id: string,
    payload: UpdateNoteRequest,
    signal?: AbortSignal
  ) => Promise<NoteDTO>;
}

export class NotesApiError extends Error {
  readonly status: number;
  readonly code: NoteErrorCode;
  readonly fieldErrors?: Record<string, string[]>;
  readonly isNetworkError: boolean;

  constructor(options: {
    status: number;
    code: NoteErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
    isNetworkError?: boolean;
  }) {
    super(options.message);
    this.name = "NotesApiError";
    this.status = options.status;
    this.code = options.code;
    this.fieldErrors = options.fieldErrors;
    this.isNetworkError = options.isNetworkError ?? false;
  }
}

export function isNoteColor(value: unknown): value is NoteColor {
  return typeof value === "string" && (NOTE_COLORS as readonly string[]).includes(value);
}

export function isNoteStatus(value: unknown): value is NoteStatus {
  return typeof value === "string" && (NOTE_STATUSES as readonly string[]).includes(value);
}

export function clampCoordinate(value: number): number {
  if (!Number.isFinite(value)) {
    return NOTE_LIMITS.coordinateMin;
  }
  const rounded = Math.round(value);
  return Math.min(NOTE_LIMITS.coordinateMax, Math.max(NOTE_LIMITS.coordinateMin, rounded));
}

export interface NoteValidationResult {
  valid: boolean;
  fieldErrors: Record<string, string[]>;
  message?: string;
}

export function validateNotePatch(
  patch: Partial<Pick<NoteDTO, "title" | "content" | "color" | "status" | "x" | "y">>
): NoteValidationResult {
  const fieldErrors: Record<string, string[]> = {};

  if (patch.title !== undefined && patch.title.length > NOTE_LIMITS.titleLength) {
    fieldErrors.title = [
      `Title must be ${NOTE_LIMITS.titleLength} characters or fewer.`,
    ];
  }

  if (patch.content !== undefined && patch.content.length > NOTE_LIMITS.contentLength) {
    fieldErrors.content = [
      `Note content must be ${NOTE_LIMITS.contentLength.toLocaleString()} characters or fewer.`,
    ];
  }

  if (patch.color !== undefined && !isNoteColor(patch.color)) {
    fieldErrors.color = ["Choose one of the available note colors."];
  }

  if (patch.status !== undefined && !isNoteStatus(patch.status)) {
    fieldErrors.status = ["Choose a valid note status."];
  }

  if (patch.x !== undefined || patch.y !== undefined) {
    if (patch.x === undefined || patch.y === undefined) {
      fieldErrors.position = ["Position updates must include both X and Y coordinates."];
    } else {
      if (
        !Number.isInteger(patch.x) ||
        patch.x < NOTE_LIMITS.coordinateMin ||
        patch.x > NOTE_LIMITS.coordinateMax
      ) {
        fieldErrors.x = [
          `X must be an integer between ${NOTE_LIMITS.coordinateMin} and ${NOTE_LIMITS.coordinateMax}.`,
        ];
      }
      if (
        !Number.isInteger(patch.y) ||
        patch.y < NOTE_LIMITS.coordinateMin ||
        patch.y > NOTE_LIMITS.coordinateMax
      ) {
        fieldErrors.y = [
          `Y must be an integer between ${NOTE_LIMITS.coordinateMin} and ${NOTE_LIMITS.coordinateMax}.`,
        ];
      }
    }
  }

  const keys = Object.keys(fieldErrors);
  if (keys.length === 0) {
    return { valid: true, fieldErrors: {} };
  }

  const firstMessage = fieldErrors[keys[0]]?.[0] ?? "Please check your note fields.";
  return {
    valid: false,
    fieldErrors,
    message: firstMessage,
  };
}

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
    const body = (await response.json()) as Partial<NoteErrorResponse>;
    if (body && body.error && typeof body.error === "object") {
      const code = isErrorCode(body.error.code)
        ? body.error.code
        : fallbackCodeForStatus(status);
      const message =
        typeof body.error.message === "string" && body.error.message.trim().length > 0
          ? body.error.message
          : fallbackMessageForStatus(status);
      return new NotesApiError({
        status,
        code,
        message,
        fieldErrors: body.error.fieldErrors,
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
  fetchImpl: typeof fetch = fetch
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

  try {
    return (await response.json()) as T;
  } catch {
    throw new NotesApiError({
      status: response.status,
      code: NOTE_ERROR_CODES.INTERNAL_ERROR,
      message: "Received an unreadable response from the notes service.",
    });
  }
}

export function createHttpNotesApi(fetchImpl: typeof fetch = fetch): NotesApiAdapter {
  return {
    async listNotes(signal?: AbortSignal): Promise<NoteDTO[]> {
      const payload = await requestJson<NoteListResponse>(
        "/api/notes",
        { method: "GET", signal },
        fetchImpl
      );
      return Array.isArray(payload.data) ? payload.data : [];
    },

    async createNote(payload: CreateNoteRequest, signal?: AbortSignal): Promise<NoteDTO> {
      const response = await requestJson<NoteResponse>(
        "/api/notes",
        {
          method: "POST",
          body: JSON.stringify(payload),
          signal,
        },
        fetchImpl
      );
      return response.data;
    },

    async updateNote(
      id: string,
      payload: UpdateNoteRequest,
      signal?: AbortSignal
    ): Promise<NoteDTO> {
      const response = await requestJson<NoteResponse>(
        `/api/notes/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
          signal,
        },
        fetchImpl
      );
      return response.data;
    },
  };
}

export const httpNotesApi: NotesApiAdapter = createHttpNotesApi();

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
