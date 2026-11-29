import type { NoteDTO } from "./notes";

export const NOTES_BACKUP_FORMAT = "note-it-backup";
export const NOTES_BACKUP_VERSION = 1;
export const NOTES_BACKUP_MAX_BYTES = 16 * 1024 * 1024;
export const NOTES_BACKUP_API_PATH = "/api/notes/backup";

export interface NotesBackupV1 {
  format: typeof NOTES_BACKUP_FORMAT;
  version: typeof NOTES_BACKUP_VERSION;
  notes: NoteDTO[];
}

export type NotesBackupConflict =
  | { type: "id"; id: string }
  | { type: "stacking"; id: string; zIndex: number; existingId: string };

export interface NotesBackupPreview {
  total: number;
  added: number;
  unchanged: number;
  conflicts: NotesBackupConflict[];
}

export type NotesBackupRestoreResult =
  | { status: "restored"; added: number; unchanged: number }
  | { status: "conflict"; preview: NotesBackupPreview };

export const NOTES_BACKUP_ERROR_CODES = [
  "INVALID_BACKUP",
  "UNSUPPORTED_VERSION",
  "DUPLICATE_ID",
  "DUPLICATE_STACKING",
  "BACKUP_TOO_LARGE",
  "STORAGE_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const;
export type NotesBackupErrorCode = (typeof NOTES_BACKUP_ERROR_CODES)[number];

export class NotesBackupError extends Error {
  readonly code: NotesBackupErrorCode;

  constructor(code: NotesBackupErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "NotesBackupError";
  }
}

/** The workspace passes the original UTF-8 bytes to preview and again to restore. */
export interface NotesBackupService {
  exportBackup(): Promise<NotesBackupV1>;
  previewBackup(bytes: ArrayBuffer): Promise<NotesBackupPreview>;
  restoreBackup(bytes: ArrayBuffer): Promise<NotesBackupRestoreResult>;
}
