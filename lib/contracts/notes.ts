export const NOTE_COLORS = ["yellow", "peach", "sage", "lavender"] as const;
export const NOTE_STATUSES = ["todo", "in_progress", "done"] as const;
export const NOTE_PRIORITIES = ["low", "medium", "high"] as const;

export type NoteColor = (typeof NOTE_COLORS)[number];
export type NoteStatus = (typeof NOTE_STATUSES)[number];
export type NotePriority = (typeof NOTE_PRIORITIES)[number];

export const NOTE_LIMITS = {
  titleLength: 120,
  contentLength: 10_000,
  checklistMaxItems: 50,
  checklistItemLength: 200,
  coordinateMin: 0,
  coordinateMax: 4096,
  widthMin: 220,
  widthMax: 680,
  heightMin: 160,
  heightMax: 720,
} as const;

export interface NoteChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

export const NOTE_DEFAULTS = {
  title: "",
  content: "",
  color: "yellow",
  status: null,
  priority: null,
  date: null,
  checklist: [] as NoteChecklistItem[],
  width: null,
  height: null,
  isMinimized: false,
  x: 0,
  y: 0,
} as const;

export function checklistsEqual(
  a: readonly NoteChecklistItem[],
  b: readonly NoteChecklistItem[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].id !== b[i].id ||
      a[i].text !== b[i].text ||
      a[i].checked !== b[i].checked
    ) {
      return false;
    }
  }
  return true;
}

const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Validate a canonical YYYY-MM-DD Gregorian calendar date (0001-01-01 to 9999-12-31). */
export function isValidNoteDate(value: string): boolean {
  const match = CALENDAR_DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  const daysInMonth =
    month === 2
      ? (isLeapYear(year) ? 29 : 28)
      : month === 4 || month === 6 || month === 9 || month === 11
        ? 30
        : 31;
  return day <= daysInMonth;
}

export function clampCoordinate(value: number): number {
  if (!Number.isFinite(value)) {
    return NOTE_LIMITS.coordinateMin;
  }
  const rounded = Math.round(value);
  return Math.min(NOTE_LIMITS.coordinateMax, Math.max(NOTE_LIMITS.coordinateMin, rounded));
}

export function clampNoteWidth(value: number): number {
  if (!Number.isFinite(value)) {
    return NOTE_LIMITS.widthMin;
  }
  const rounded = Math.round(value);
  return Math.min(NOTE_LIMITS.widthMax, Math.max(NOTE_LIMITS.widthMin, rounded));
}

export function clampNoteHeight(value: number): number {
  if (!Number.isFinite(value)) {
    return NOTE_LIMITS.heightMin;
  }
  const rounded = Math.round(value);
  return Math.min(NOTE_LIMITS.heightMax, Math.max(NOTE_LIMITS.heightMin, rounded));
}

interface NoteFields {
  title: string;
  content: string;
  color: NoteColor;
  status: NoteStatus | null;
  priority: NotePriority | null;
  date: string | null;
  checklist: NoteChecklistItem[];
  width: number | null;
  height: number | null;
  isMinimized: boolean;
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
