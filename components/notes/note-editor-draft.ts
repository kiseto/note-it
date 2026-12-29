import {
  checklistsEqual,
  NOTE_LIMITS,
  type NoteChecklistItem,
  type NoteDTO,
  type UpdateNoteRequest,
} from "../../lib/contracts/notes";
import { validateNotePatch } from "../../lib/contracts/notes-validation";
import { countCodePoints } from "../../lib/note-text-limits";

export interface NoteEditorDraft {
  title?: string;
  content?: string;
  checklist?: NoteChecklistItem[];
  checklistBaseline?: readonly NoteChecklistItem[];
  x?: string;
  y?: string;
  width?: string;
  height?: string;
}

const INTEGER_INPUT_PATTERN = /^-?\d+$/;

function parseOptionalDimensionInput(
  raw: string,
  min: number,
  max: number
): { valid: true; value: number | null } | { valid: false; value: null } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { valid: true, value: null };
  }
  if (!INTEGER_INPUT_PATTERN.test(trimmed)) {
    return { valid: false, value: null };
  }
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < min || num > max) {
    return { valid: false, value: null };
  }
  return { valid: true, value: num };
}

/**
 * Updates a width or height input draft and clears the draft entry whenever
 * the user reverts the value to match the note's currently saved dimension,
 * so subsequent remote cross-tab size updates are never overwritten on save.
 */
export function applyDimensionDraftChange(
  current: NoteEditorDraft,
  field: "width" | "height",
  nextRaw: string,
  latestNoteValue: number | null
): NoteEditorDraft {
  const min =
    field === "width" ? NOTE_LIMITS.widthMin : NOTE_LIMITS.heightMin;
  const max =
    field === "width" ? NOTE_LIMITS.widthMax : NOTE_LIMITS.heightMax;
  const parsed = parseOptionalDimensionInput(nextRaw, min, max);
  if (parsed.valid && parsed.value === latestNoteValue) {
    if (current[field] === undefined) return current;
    const nextDraft: NoteEditorDraft = { ...current };
    delete nextDraft[field];
    return nextDraft;
  }
  return { ...current, [field]: nextRaw };
}

export type ChecklistDraftIssue =
  | "count"
  | "length"
  | "invalid_text"
  | "invalid"
  | null;

export function sanitizeChecklistForSave(
  items: readonly NoteChecklistItem[]
): NoteChecklistItem[] {
  return items
    .filter((item) => item.text.trim().length > 0)
    .map((item) => ({
      id: item.id.toLowerCase(),
      text: item.text,
      checked: item.checked,
    }));
}

export function applyChecklistDraftChange(
  current: NoteEditorDraft,
  nextItems: NoteChecklistItem[],
  latestChecklist: readonly NoteChecklistItem[]
): NoteEditorDraft {
  // If the edited checklist matches the current saved checklist verbatim (no blank
  // draft rows either), clear the checklist draft so future remote updates flow freely.
  if (checklistsEqual(nextItems, latestChecklist)) {
    const nextDraft: NoteEditorDraft = { ...current };
    delete nextDraft.checklist;
    delete nextDraft.checklistBaseline;
    return nextDraft;
  }

  // If the sanitized checklist matches the current saved checklist (e.g., reverted to
  // match another tab's saved edit, with or without blank draft rows), reset the
  // baseline to `latestChecklist` so subsequent remote edits are never overwritten.
  if (checklistsEqual(sanitizeChecklistForSave(nextItems), latestChecklist)) {
    return {
      ...current,
      checklist: nextItems,
      checklistBaseline: latestChecklist,
    };
  }

  const previousBaseline = current.checklistBaseline ?? latestChecklist;
  const hadMeaningfulEdit =
    current.checklist !== undefined &&
    !checklistsEqual(
      sanitizeChecklistForSave(current.checklist),
      previousBaseline
    );
  const nextBaseline =
    !hadMeaningfulEdit && !checklistsEqual(latestChecklist, previousBaseline)
      ? latestChecklist
      : previousBaseline;

  return {
    ...current,
    checklist: nextItems,
    checklistBaseline: nextBaseline,
  };
}

export function getChecklistDraftValidationIssue(
  items: readonly NoteChecklistItem[]
): ChecklistDraftIssue {
  if (items.length > NOTE_LIMITS.checklistMaxItems) {
    return "count";
  }
  for (const item of items) {
    if (!item.text.isWellFormed() || item.text.includes("\0")) {
      return "invalid_text";
    }
    if (countCodePoints(item.text) > NOTE_LIMITS.checklistItemLength) {
      return "length";
    }
  }
  const sanitized = sanitizeChecklistForSave(items);
  if (
    sanitized.length > 0 &&
    !validateNotePatch({ checklist: sanitized }).valid
  ) {
    return "invalid";
  }
  return null;
}

export function resolveNoteEditorDraft(note: NoteDTO, draft: NoteEditorDraft) {
  const title = draft.title ?? note.title;
  const content = draft.content ?? note.content;
  const checklistBaseline = draft.checklistBaseline ?? note.checklist;
  const rawChecklist = draft.checklist ?? note.checklist;
  const rawSanitizedChecklist = sanitizeChecklistForSave(rawChecklist);
  const checklistHasMeaningfulDraftEdit =
    draft.checklist !== undefined &&
    !checklistsEqual(rawSanitizedChecklist, checklistBaseline);

  // If the user only added/kept blank draft rows (no meaningful checklist edit yet)
  // and the note's checklist updated remotely (e.g. another tab), rebase those blank
  // draft rows onto the latest note checklist instead of showing or saving a stale snapshot.
  let checklist = rawChecklist;
  if (
    draft.checklist !== undefined &&
    !checklistHasMeaningfulDraftEdit &&
    !checklistsEqual(note.checklist, checklistBaseline)
  ) {
    const blankDraftRows = rawChecklist.filter(
      (item) =>
        item.text.trim().length === 0 &&
        item.text.isWellFormed() &&
        !item.text.includes("\0")
    );
    const maxExtraBlanks = Math.max(
      0,
      NOTE_LIMITS.checklistMaxItems - note.checklist.length
    );
    checklist = [
      ...note.checklist,
      ...blankDraftRows.slice(0, maxExtraBlanks),
    ];
  }

  const sanitizedChecklist = sanitizeChecklistForSave(checklist);
  const checklistEdited =
    checklistHasMeaningfulDraftEdit &&
    !checklistsEqual(sanitizedChecklist, note.checklist);
  const checklistIssue =
    draft.checklist !== undefined
      ? getChecklistDraftValidationIssue(checklist)
      : null;
  const checklistValid = checklistIssue === null;

  const widthInput =
    draft.width ?? (note.width !== null ? String(note.width) : "");
  const heightInput =
    draft.height ?? (note.height !== null ? String(note.height) : "");
  const parsedWidth = parseOptionalDimensionInput(
    widthInput,
    NOTE_LIMITS.widthMin,
    NOTE_LIMITS.widthMax
  );
  const parsedHeight = parseOptionalDimensionInput(
    heightInput,
    NOTE_LIMITS.heightMin,
    NOTE_LIMITS.heightMax
  );
  const widthValid = parsedWidth.valid;
  const heightValid = parsedHeight.valid;
  const sizeValid = widthValid && heightValid;

  const xInput = draft.x ?? String(note.x);
  const yInput = draft.y ?? String(note.y);
  const x = Number(xInput);
  const y = Number(yInput);
  const positionValid =
    [xInput, yInput].every((input) => input.trim() !== "") &&
    [x, y].every(
      (value) =>
        Number.isInteger(value) &&
        value >= NOTE_LIMITS.coordinateMin &&
        value <= NOTE_LIMITS.coordinateMax
    );
  const positionEdited = draft.x !== undefined || draft.y !== undefined;
  const basePatch: UpdateNoteRequest = {
    ...(draft.title !== undefined && title !== note.title ? { title } : {}),
    ...(draft.content !== undefined && content !== note.content
      ? { content }
      : {}),
    ...(checklistEdited && checklistValid
      ? { checklist: sanitizedChecklist }
      : {}),
    ...(draft.width !== undefined &&
    widthValid &&
    parsedWidth.value !== note.width
      ? { width: parsedWidth.value }
      : {}),
    ...(draft.height !== undefined &&
    heightValid &&
    parsedHeight.value !== note.height
      ? { height: parsedHeight.value }
      : {}),
  };
  const patch: UpdateNoteRequest =
    positionEdited && positionValid && (x !== note.x || y !== note.y)
      ? { ...basePatch, x, y }
      : basePatch;

  return {
    title,
    content,
    checklist,
    sanitizedChecklist,
    checklistEdited,
    checklistValid,
    checklistIssue,
    widthInput,
    heightInput,
    widthValid,
    heightValid,
    sizeValid,
    xInput,
    yInput,
    positionValid,
    patch,
  };
}
