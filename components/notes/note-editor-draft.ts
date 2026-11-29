import { NOTE_LIMITS, type NoteDTO, type UpdateNoteRequest } from "../../lib/contracts/notes";

export interface NoteEditorDraft {
  title?: string;
  content?: string;
  x?: string;
  y?: string;
}

export function resolveNoteEditorDraft(note: NoteDTO, draft: NoteEditorDraft) {
  const title = draft.title ?? note.title;
  const content = draft.content ?? note.content;
  const xInput = draft.x ?? String(note.x);
  const yInput = draft.y ?? String(note.y);
  const x = Number(xInput);
  const y = Number(yInput);
  const positionValid = [xInput, yInput].every((input) => input.trim() !== "") &&
    [x, y].every((value) =>
      Number.isInteger(value) && value >= NOTE_LIMITS.coordinateMin && value <= NOTE_LIMITS.coordinateMax
    );
  const positionEdited = draft.x !== undefined || draft.y !== undefined;
  const textPatch = {
    ...(draft.title !== undefined && title !== note.title ? { title } : {}),
    ...(draft.content !== undefined && content !== note.content ? { content } : {}),
  };
  const patch: UpdateNoteRequest = positionEdited && positionValid && (x !== note.x || y !== note.y)
    ? { ...textPatch, x, y }
    : textPatch;

  return { title, content, xInput, yInput, positionValid, patch };
}
