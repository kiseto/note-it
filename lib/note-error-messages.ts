import { NOTE_LIMITS } from "./contracts/notes";
import type { NotesStorageProvider } from "./contracts/notes-storage";
import { PRIORITY_REQUIRES_STATUS_MESSAGE } from "./contracts/notes-validation";
import { countCodePoints } from "./note-text-limits";
import type { NoteErrorState, NoteRecord } from "./notes-store";

export const SAFE_VALIDATION_MESSAGES = {
  titleLength: `Title must be ${NOTE_LIMITS.titleLength} characters or fewer.`,
  contentLength: `Note content must be ${NOTE_LIMITS.contentLength.toLocaleString()} characters or fewer.`,
  titleInvalidText: "Title contains unsupported characters.",
  contentInvalidText: "Note content contains unsupported characters.",
  titleInvalid: "Check the note title and try again.",
  contentInvalid: "Check the note content and try again.",
  position: `Canvas position must be whole numbers between ${NOTE_LIMITS.coordinateMin} and ${NOTE_LIMITS.coordinateMax}.`,
  color: "Choose one of the available note colors.",
  status: "Choose a valid note status.",
  priorityRequiresStatus: PRIORITY_REQUIRES_STATUS_MESSAGE,
  priority: "Choose a valid priority.",
  date: "Enter a valid calendar date.",
  checklist: `Check your checklist items (up to ${NOTE_LIMITS.checklistMaxItems} non-empty items, ${NOTE_LIMITS.checklistItemLength} characters each).`,
  width: `Note width must be between ${NOTE_LIMITS.widthMin} and ${NOTE_LIMITS.widthMax} px.`,
  height: `Note height must be between ${NOTE_LIMITS.heightMin} and ${NOTE_LIMITS.heightMax} px.`,
  size: `Note width must be between ${NOTE_LIMITS.widthMin} and ${NOTE_LIMITS.widthMax} px, and height between ${NOTE_LIMITS.heightMin} and ${NOTE_LIMITS.heightMax} px.`,
  isMinimized: "Check the minimized state and try again.",
  multipleLimits: "Title and note content exceed the character limit.",
  generic: "Check the highlighted fields and try again.",
} as const;

const KNOWN_STORAGE_UNAVAILABLE_MESSAGES: ReadonlyMap<string, string> = new Map([
  [
    "browser storage is full. free up space and try again.",
    "Browser storage is full. Free up space and retry.",
  ],
  [
    "this version of note it! cannot open your stored notes. open a newer version and try again.",
    "This version of Note It! cannot open your stored notes. Open a newer version and retry.",
  ],
  [
    "close other note it! tabs to finish opening browser storage, then try again.",
    "Close other Note It! tabs to finish opening browser storage, then retry.",
  ],
  [
    "indexeddb is unavailable in this browser.",
    "Browser storage is unavailable in this browser.",
  ],
  [
    "browser storage is unavailable in this window. check site storage settings and try again.",
    "Browser storage is unavailable in this window. Check site storage settings and retry.",
  ],
  [
    "browser storage could not complete the operation. try again.",
    "Browser storage could not save this note. Retry in a moment.",
  ],
  [
    "unable to reach the notes service. check your connection and try again.",
    "Unable to reach the notes service. Check your connection and retry.",
  ],
  [
    "notes storage is temporarily unavailable. try again in a moment.",
    "Notes storage is temporarily unavailable. Retry in a moment.",
  ],
  [
    "database is temporarily unavailable.",
    "Notes storage is temporarily unavailable. Retry in a moment.",
  ],
  [
    "the notes api endpoint is unavailable right now.",
    "The notes service is currently unavailable. Retry in a moment.",
  ],
]);

const KNOWN_INTERNAL_MESSAGES: ReadonlyMap<string, string> = new Map([
  [
    "there is no available stacking position for this note.",
    "There is no available stacking position for this note.",
  ],
  [
    "a stored note could not be read.",
    "A stored note could not be read. Refresh or retry.",
  ],
  [
    "received an invalid response from the notes service.",
    "Received an unexpected response from the notes service. Retry in a moment.",
  ],
]);

function normalizeLookupKey(message: string | null | undefined): string {
  return (message ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function classifyTextFieldError(
  field: "title" | "content",
  rawMessages: readonly string[] | undefined,
  currentValue?: string
): string {
  const limit = field === "title" ? NOTE_LIMITS.titleLength : NOTE_LIMITS.contentLength;
  if (currentValue !== undefined) {
    if (!currentValue.isWellFormed() || currentValue.includes("\0")) {
      return field === "title"
        ? SAFE_VALIDATION_MESSAGES.titleInvalidText
        : SAFE_VALIDATION_MESSAGES.contentInvalidText;
    }
    if (countCodePoints(currentValue) > limit) {
      return field === "title"
        ? SAFE_VALIDATION_MESSAGES.titleLength
        : SAFE_VALIDATION_MESSAGES.contentLength;
    }
  }

  const invalidTextMessage = field === "title"
    ? SAFE_VALIDATION_MESSAGES.titleInvalidText
    : SAFE_VALIDATION_MESSAGES.contentInvalidText;
  const lengthMessage = field === "title"
    ? SAFE_VALIDATION_MESSAGES.titleLength
    : SAFE_VALIDATION_MESSAGES.contentLength;
  const messages = (rawMessages ?? []).map(normalizeLookupKey);
  if (messages.some((message) =>
    message === normalizeLookupKey(invalidTextMessage) ||
    message === "enter valid text without null characters."
  )) {
    return invalidTextMessage;
  }
  if (messages.some((message) =>
    message === normalizeLookupKey(lengthMessage) ||
    message === `too big: expected string to have <=${limit} characters`
  )) {
    return lengthMessage;
  }

  return field === "title"
    ? SAFE_VALIDATION_MESSAGES.titleInvalid
    : SAFE_VALIDATION_MESSAGES.contentInvalid;
}

function classifyPriorityFieldError(
  rawMessages: readonly string[] | undefined
): string {
  const messages = (rawMessages ?? []).map(normalizeLookupKey);
  if (
    messages.some(
      (message) =>
        message === normalizeLookupKey(SAFE_VALIDATION_MESSAGES.priorityRequiresStatus)
    )
  ) {
    return SAFE_VALIDATION_MESSAGES.priorityRequiresStatus;
  }
  return SAFE_VALIDATION_MESSAGES.priority;
}

export function sanitizeValidationError(
  fieldErrors?: Record<string, string[]>,
  values?: { title?: string; content?: string }
): NoteErrorState {
  const safeFieldErrors: Record<string, string[]> = {};

  if (fieldErrors?.title && fieldErrors.title.length > 0) {
    safeFieldErrors.title = [
      classifyTextFieldError("title", fieldErrors.title, values?.title),
    ];
  }
  if (fieldErrors?.content && fieldErrors.content.length > 0) {
    safeFieldErrors.content = [
      classifyTextFieldError("content", fieldErrors.content, values?.content),
    ];
  }
  if (
    (fieldErrors?.x && fieldErrors.x.length > 0) ||
    (fieldErrors?.y && fieldErrors.y.length > 0)
  ) {
    if (fieldErrors?.x && fieldErrors.x.length > 0) {
      safeFieldErrors.x = [SAFE_VALIDATION_MESSAGES.position];
    }
    if (fieldErrors?.y && fieldErrors.y.length > 0) {
      safeFieldErrors.y = [SAFE_VALIDATION_MESSAGES.position];
    }
  }
  if (fieldErrors?.color && fieldErrors.color.length > 0) {
    safeFieldErrors.color = [SAFE_VALIDATION_MESSAGES.color];
  }
  if (fieldErrors?.status && fieldErrors.status.length > 0) {
    safeFieldErrors.status = [SAFE_VALIDATION_MESSAGES.status];
  }
  if (fieldErrors?.priority && fieldErrors.priority.length > 0) {
    safeFieldErrors.priority = [
      classifyPriorityFieldError(fieldErrors.priority),
    ];
  }
  if (fieldErrors?.date && fieldErrors.date.length > 0) {
    safeFieldErrors.date = [SAFE_VALIDATION_MESSAGES.date];
  }
  if (fieldErrors?.checklist && fieldErrors.checklist.length > 0) {
    safeFieldErrors.checklist = [SAFE_VALIDATION_MESSAGES.checklist];
  }
  if (fieldErrors?.width && fieldErrors.width.length > 0) {
    safeFieldErrors.width = [SAFE_VALIDATION_MESSAGES.width];
  }
  if (fieldErrors?.height && fieldErrors.height.length > 0) {
    safeFieldErrors.height = [SAFE_VALIDATION_MESSAGES.height];
  }
  if (fieldErrors?.isMinimized && fieldErrors.isMinimized.length > 0) {
    safeFieldErrors.isMinimized = [SAFE_VALIDATION_MESSAGES.isMinimized];
  }

  const keys = Object.keys(safeFieldErrors);
  let message: string = SAFE_VALIDATION_MESSAGES.generic;

  if (keys.length === 1) {
    message = safeFieldErrors[keys[0]]![0]!;
  } else if (
    keys.length === 2 &&
    safeFieldErrors.x &&
    safeFieldErrors.y
  ) {
    message = SAFE_VALIDATION_MESSAGES.position;
  } else if (
    keys.length === 2 &&
    safeFieldErrors.width &&
    safeFieldErrors.height
  ) {
    message = SAFE_VALIDATION_MESSAGES.size;
  } else if (
    keys.length === 2 &&
    safeFieldErrors.title?.[0] === SAFE_VALIDATION_MESSAGES.titleLength &&
    safeFieldErrors.content?.[0] === SAFE_VALIDATION_MESSAGES.contentLength
  ) {
    message = SAFE_VALIDATION_MESSAGES.multipleLimits;
  }

  return {
    code: "VALIDATION_ERROR",
    message,
    fieldErrors: keys.length > 0 ? safeFieldErrors : undefined,
  };
}

/**
 * Resolve a safe, user-facing explanation for a save failure.
 * Never exposes arbitrary raw server, browser, or Zod error strings.
 */
export function getSafeSaveErrorMessage(
  error: NoteErrorState | null | undefined,
  provider?: NotesStorageProvider
): string {
  if (!error) {
    return "Could not save your changes. Retry in a moment.";
  }

  if (error.isNetworkError) {
    return "Unable to reach the notes service. Check your connection and retry.";
  }

  switch (error.code) {
    case "VALIDATION_ERROR":
      return sanitizeValidationError(error.fieldErrors).message;

    case "STORAGE_UNAVAILABLE":
    case "DATABASE_UNAVAILABLE": {
      const known = KNOWN_STORAGE_UNAVAILABLE_MESSAGES.get(
        normalizeLookupKey(error.message)
      );
      if (known) return known;
      if (provider === "indexeddb") {
        return "Browser storage could not save this note. Retry in a moment.";
      }
      if (provider === "postgres") {
        return "Notes storage is temporarily unavailable. Retry in a moment.";
      }
      return "Storage is temporarily unavailable. Retry in a moment.";
    }

    case "NOT_FOUND":
      return "This note could not be found in storage. Refresh or retry.";

    case "BAD_REQUEST":
      return "The save request could not be processed. Retry to try again.";

    case "SAVE_PAUSED":
      return "Saving was paused while deleting this note. Retry to save changes.";

    case "INTERNAL_ERROR": {
      const known = KNOWN_INTERNAL_MESSAGES.get(normalizeLookupKey(error.message));
      if (known) return known;
      return "Could not save your changes. Retry in a moment.";
    }

    default:
      return "Could not save your changes. Retry in a moment.";
  }
}

export function getSafeFieldErrorMessage(
  field:
    | "title"
    | "content"
    | "position"
    | "priority"
    | "date"
    | "checklist"
    | "width"
    | "height"
    | "isMinimized",
  error: NoteErrorState | null | undefined,
  currentValue?: string
): string | null {
  if (!error || error.code !== "VALIDATION_ERROR") {
    return null;
  }

  if (field === "position") {
    if (error.fieldErrors?.x?.length || error.fieldErrors?.y?.length) {
      return SAFE_VALIDATION_MESSAGES.position;
    }
    return null;
  }

  if (field === "priority") {
    const raw = error.fieldErrors?.priority;
    if (!raw || raw.length === 0) {
      return null;
    }
    return classifyPriorityFieldError(raw);
  }

  if (field === "date") {
    if (error.fieldErrors?.date?.length) {
      return SAFE_VALIDATION_MESSAGES.date;
    }
    return null;
  }

  if (field === "checklist") {
    if (error.fieldErrors?.checklist?.length) {
      return SAFE_VALIDATION_MESSAGES.checklist;
    }
    return null;
  }

  if (field === "width") {
    if (error.fieldErrors?.width?.length) {
      return SAFE_VALIDATION_MESSAGES.width;
    }
    return null;
  }

  if (field === "height") {
    if (error.fieldErrors?.height?.length) {
      return SAFE_VALIDATION_MESSAGES.height;
    }
    return null;
  }

  if (field === "isMinimized") {
    if (error.fieldErrors?.isMinimized?.length) {
      return SAFE_VALIDATION_MESSAGES.isMinimized;
    }
    return null;
  }

  const raw = error.fieldErrors?.[field];
  if (!raw || raw.length === 0) {
    return null;
  }

  return classifyTextFieldError(field, raw, currentValue);
}

/**
 * Compact, deduplicated aggregate explanation for the workspace navbar tooltip.
 */
export function formatAggregateSaveErrorMessage(
  errorRecords: readonly NoteRecord[],
  provider?: NotesStorageProvider
): string {
  const count = errorRecords.length;
  if (count === 0) {
    return "Could not save your changes. Retry in a moment.";
  }

  const uniqueReasons: string[] = [];
  const seen = new Set<string>();
  for (const record of errorRecords) {
    const reason = getSafeSaveErrorMessage(record.error, provider);
    if (!seen.has(reason)) {
      seen.add(reason);
      uniqueReasons.push(reason);
    }
  }

  if (count === 1) {
    return uniqueReasons[0]!;
  }

  const maxShown = 2;
  const shown = uniqueReasons.slice(0, maxShown);
  const remaining = uniqueReasons.length - shown.length;
  const summary =
    remaining > 0
      ? `${shown.join(" · ")} (+${remaining} more)`
      : shown.join(" · ");

  return `${count} notes not saved: ${summary}`;
}
