import type { NoteChecklistItem, NoteColor, NoteDTO, NotePriority, NoteStatus } from "./notes";

export const NOTES_BACKUP_FORMAT = "note-it-backup";
export const NOTES_BACKUP_VERSION = 4;
export const NOTES_BACKUP_SUPPORTED_VERSIONS = [1, 2, 3, 4] as const;
export const NOTES_BACKUP_MAX_BYTES = 16 * 1024 * 1024;
export const NOTES_BACKUP_API_PATH = "/api/notes/backup";

export type NotesBackupSupportedVersion = (typeof NOTES_BACKUP_SUPPORTED_VERSIONS)[number];

/** Legacy v1 backup note record (required non-null status; lacked priority, date, and checklist). */
export interface NoteBackupV1Record {
  id: string;
  title: string;
  content: string;
  color: NoteColor;
  status: NoteStatus;
  x: number;
  y: number;
  zIndex: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotesBackupV1 {
  format: typeof NOTES_BACKUP_FORMAT;
  version: 1;
  notes: NoteBackupV1Record[];
}

/** Legacy v2 backup note record (nullable status, priority, and date; lacked checklist). */
export interface NoteBackupV2Record {
  id: string;
  title: string;
  content: string;
  color: NoteColor;
  status: NoteStatus | null;
  priority: NotePriority | null;
  date: string | null;
  x: number;
  y: number;
  zIndex: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotesBackupV2 {
  format: typeof NOTES_BACKUP_FORMAT;
  version: 2;
  notes: NoteBackupV2Record[];
}

/** Legacy v3 backup note record (had checklist; lacked width, height, and isMinimized). */
export interface NoteBackupV3Record {
  id: string;
  title: string;
  content: string;
  color: NoteColor;
  status: NoteStatus | null;
  priority: NotePriority | null;
  date: string | null;
  checklist: NoteChecklistItem[];
  x: number;
  y: number;
  zIndex: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotesBackupV3 {
  format: typeof NOTES_BACKUP_FORMAT;
  version: 3;
  notes: NoteBackupV3Record[];
}

export interface NotesBackupV4 {
  format: typeof NOTES_BACKUP_FORMAT;
  version: typeof NOTES_BACKUP_VERSION;
  notes: NoteDTO[];
}

export type NotesBackupDocument = NotesBackupV4;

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
  exportBackup(): Promise<NotesBackupV4>;
  previewBackup(bytes: ArrayBuffer): Promise<NotesBackupPreview>;
  restoreBackup(bytes: ArrayBuffer): Promise<NotesBackupRestoreResult>;
}
