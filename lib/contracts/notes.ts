export const NOTE_COLORS = ["yellow", "peach", "sage", "lavender"] as const;
export const NOTE_STATUSES = ["todo", "in_progress", "done"] as const;

export type NoteColor = (typeof NOTE_COLORS)[number];
export type NoteStatus = (typeof NOTE_STATUSES)[number];

export const NOTE_LIMITS = {
  titleLength: 120,
  contentLength: 10_000,
  coordinateMin: 0,
  coordinateMax: 4096,
} as const;

export const NOTE_DEFAULTS = {
  title: "",
  content: "",
  color: "yellow",
  status: "todo",
  x: 0,
  y: 0,
} as const;

export function clampCoordinate(value: number): number {
  if (!Number.isFinite(value)) {
    return NOTE_LIMITS.coordinateMin;
  }
  const rounded = Math.round(value);
  return Math.min(NOTE_LIMITS.coordinateMax, Math.max(NOTE_LIMITS.coordinateMin, rounded));
}

interface NoteFields {
  title: string;
  content: string;
  color: NoteColor;
  status: NoteStatus;
}

interface NotePosition {
  x: number;
  y: number;
}

type OptionalNotePosition = NotePosition | { x?: never; y?: never };

export interface NoteDTO extends NoteFields, NotePosition {
  id: string;
  zIndex: number;
  createdAt: string;
  updatedAt: string;
}

export type CreateNoteRequest = { id: string } &
  Partial<NoteFields> &
  OptionalNotePosition;

/** At least one field or action is required at runtime. */
export type UpdateNoteRequest = Partial<NoteFields> &
  OptionalNotePosition & { bringToFront?: true };

export const NOTE_ERROR_CODES = {
  BAD_REQUEST: "BAD_REQUEST",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  NOT_FOUND: "NOT_FOUND",
  NOTE_DELETED: "NOTE_DELETED",
  DATABASE_UNAVAILABLE: "DATABASE_UNAVAILABLE",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;

export type NoteErrorCode = keyof typeof NOTE_ERROR_CODES;

export type NoteResponse = { data: NoteDTO };
export type NoteListResponse = { data: NoteDTO[] };
export type NoteDeleteResponse = { data: { id: string } };

export interface NoteErrorResponse {
  error: {
    code: NoteErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
  };
}
