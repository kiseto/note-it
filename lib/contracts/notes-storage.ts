import type { CreateNoteRequest, NoteDTO, UpdateNoteRequest } from "./notes";

export type NotesStorageProvider = "indexeddb" | "postgres";

/** Mutations resolve with the committed note. Replaying a create UUID returns the existing note. */
export interface NotesStorage {
  listNotes(signal?: AbortSignal): Promise<NoteDTO[]>;
  createNote(payload: CreateNoteRequest, signal?: AbortSignal): Promise<NoteDTO>;
  updateNote(id: string, payload: UpdateNoteRequest, signal?: AbortSignal): Promise<NoteDTO>;
}

export type NotesStorageErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "STORAGE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export class NotesStorageError extends Error {
  readonly code: NotesStorageErrorCode;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(message: string, code: NotesStorageErrorCode, fieldErrors?: Record<string, string[]>) {
    super(message);
    this.name = "NotesStorageError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}
