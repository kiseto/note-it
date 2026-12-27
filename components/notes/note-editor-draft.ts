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
    xInput,
    yInput,
    positionValid,
    patch,
  };
}
