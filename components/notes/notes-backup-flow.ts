import {
  NOTES_BACKUP_ERROR_CODES,
  NOTES_BACKUP_FORMAT,
  NOTES_BACKUP_MAX_BYTES,
  NOTES_BACKUP_VERSION,
  type NotesBackupConflict,
  type NotesBackupErrorCode,
  type NotesBackupPreview,
  type NotesBackupV1,
} from "../../lib/contracts/notes-backup";
import type { NoteDTO } from "../../lib/contracts/notes";

const BACKUP_ERROR_CODE_SET = new Set<NotesBackupErrorCode>(NOTES_BACKUP_ERROR_CODES);

export interface SerializedBackupDownload {
  json: string;
  byteLength: number;
  filename: string;
  noteCount: number;
}

export type SerializeBackupResult =
  | { ok: true; download: SerializedBackupDownload }
  | { ok: false; code: NotesBackupErrorCode; message: string };

export interface NormalizedBackupError {
  code: NotesBackupErrorCode;
  title: string;
  message: string;
  canRetry: boolean;
}

export interface ConflictSummary {
  total: number;
  idCount: number;
  stackingCount: number;
}

export interface FormattedConflict {
  key: string;
  type: NotesBackupConflict["type"];
  badge: string;
  summary: string;
  details: string[];
}

export type BackupExportState =
  | { phase: "idle" }
  | { phase: "exporting" }
  | {
      phase: "success";
      noteCount: number;
      filename: string;
      byteLength: number;
    }
  | {
      phase: "error";
      error: NormalizedBackupError;
    };

export type BackupRestoreState =
  | { phase: "idle" }
  | {
      phase: "previewing";
      fileName: string;
      fileSize: number;
    }
  | {
      phase: "preview_ready";
      fileName: string;
      fileSize: number;
      bytes: ArrayBuffer;
      preview: NotesBackupPreview;
    }
  | {
      phase: "conflict";
      source: "preview" | "restore_recheck";
      fileName: string;
      fileSize: number;
      bytes: ArrayBuffer;
      preview: NotesBackupPreview;
    }
  | {
      phase: "restoring";
      fileName: string;
      fileSize: number;
      bytes: ArrayBuffer;
      preview: NotesBackupPreview;
    }
  | {
      phase: "restored";
      fileName: string;
      added: number;
      unchanged: number;
      refreshError: string | null;
      isRefreshing: boolean;
    }
  | {
      phase: "error";
      stage: "read" | "preview" | "restore";
      fileName: string | null;
      fileSize: number | null;
      bytes: ArrayBuffer | null;
      preview: NotesBackupPreview | null;
      error: NormalizedBackupError;
    };

export const MAX_RENDERED_CONFLICTS = 25;

export function isBackupErrorCode(value: unknown): value is NotesBackupErrorCode {
  return typeof value === "string" && BACKUP_ERROR_CODE_SET.has(value as NotesBackupErrorCode);
}

export function formatBackupByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatManilaBackupDate(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to UTC ISO date if Intl timeZone data is unavailable
  }
  return now.toISOString().slice(0, 10);
}

export function createBackupFilename(now: Date = new Date()): string {
  return `note-it-backup-${formatManilaBackupDate(now)}.json`;
}

export function serializeBackupForDownload(
  backup: NotesBackupV1,
  options: { now?: Date; maxBytes?: number } = {}
): SerializeBackupResult {
  const maxBytes = options.maxBytes ?? NOTES_BACKUP_MAX_BYTES;
  if (
    !backup ||
    typeof backup !== "object" ||
    backup.format !== NOTES_BACKUP_FORMAT ||
    backup.version !== NOTES_BACKUP_VERSION ||
    !Array.isArray(backup.notes)
  ) {
    return {
      ok: false,
      code: "INVALID_BACKUP",
      message: "The backup data returned by storage was incomplete and was not downloaded.",
    };
  }

  const json = JSON.stringify(backup);
  const byteLength = new TextEncoder().encode(json).byteLength;

  if (byteLength > maxBytes) {
    return {
      ok: false,
      code: "BACKUP_TOO_LARGE",
      message: "This backup exceeds the 16 MiB limit and cannot be downloaded.",
    };
  }

  return {
    ok: true,
    download: {
      json,
      byteLength,
      filename: createBackupFilename(options.now),
      noteCount: backup.notes.length,
    },
  };
}

export interface DownloadUrlLifecycle {
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  setTimeoutFn?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn?: (id: ReturnType<typeof setTimeout>) => void;
}

export class BackupDownloadUrlRegistry {
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly api: DownloadUrlLifecycle;

  constructor(api: DownloadUrlLifecycle) {
    this.api = api;
  }

  createAndScheduleRevoke(blob: Blob): string {
    const url = this.api.createObjectURL(blob);
    const schedule = this.api.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
    const timer = schedule(() => {
      this.revokeNow(url);
    }, 0);
    this.pending.set(url, timer);
    return url;
  }

  revokeNow(url: string): void {
    const timer = this.pending.get(url);
    if (timer !== undefined) {
      const cancel = this.api.clearTimeoutFn ?? clearTimeout;
      cancel(timer);
      this.pending.delete(url);
      this.api.revokeObjectURL(url);
    }
  }

  revokeAll(): void {
    for (const url of Array.from(this.pending.keys())) {
      this.revokeNow(url);
    }
  }

  get activeCount(): number {
    return this.pending.size;
  }
}

export function normalizeBackupError(
  error: unknown,
  stage: "export" | "read" | "preview" | "restore"
): NormalizedBackupError {
  const candidateCode =
    error instanceof Error && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
  const code: NotesBackupErrorCode = isBackupErrorCode(candidateCode)
    ? candidateCode
    : "INTERNAL_ERROR";

  const rawMessage =
    error instanceof Error && error.message.trim().length > 0
      ? error.message.trim()
      : null;

  switch (code) {
    case "BACKUP_TOO_LARGE":
      return {
        code,
        title: "Backup exceeds 16 MiB limit",
        message:
          rawMessage ??
          "Backup files must be 16 MiB or smaller in UTF-8 JSON.",
        canRetry: false,
      };
    case "UNSUPPORTED_VERSION":
      return {
        code,
        title: "Unsupported backup version",
        message:
          rawMessage ??
          "This backup file uses a format version this version of Note It! does not support.",
        canRetry: false,
      };
    case "DUPLICATE_ID":
      return {
        code,
        title: "Duplicate note ID in backup",
        message:
          rawMessage ??
          "This backup contains more than one note with the same ID and cannot be restored.",
        canRetry: false,
      };
    case "DUPLICATE_STACKING":
      return {
        code,
        title: "Duplicate stacking position in backup",
        message:
          rawMessage ??
          "This backup contains notes sharing the same stacking position and cannot be restored.",
        canRetry: false,
      };
    case "INVALID_BACKUP":
      return {
        code,
        title:
          stage === "read" ? "Could not read backup file" : "Invalid backup file",
        message:
          rawMessage ??
          "Choose a valid Note It! JSON backup file exported from Note It!.",
        canRetry: false,
      };
    case "STORAGE_UNAVAILABLE":
      return {
        code,
        title: "Storage unavailable",
        message:
          rawMessage ??
          "Note storage is currently unavailable. Check your connection or close conflicting tabs and try again.",
        canRetry: true,
      };
    case "INTERNAL_ERROR":
    default:
      return {
        code: "INTERNAL_ERROR",
        title:
          stage === "export"
            ? "Could not download backup"
            : stage === "restore"
              ? "Restore failed"
              : "Could not check backup file",
        message:
          rawMessage ?? "An unexpected error occurred while handling the backup.",
        canRetry: stage !== "read",
      };
  }
}

export function summarizeBackupConflicts(
  conflicts: readonly NotesBackupConflict[]
): ConflictSummary {
  let idCount = 0;
  let stackingCount = 0;
  for (const conflict of conflicts) {
    if (conflict.type === "id") {
      idCount += 1;
    } else {
      stackingCount += 1;
    }
  }
  return {
    total: conflicts.length,
    idCount,
    stackingCount,
  };
}

function shortNoteId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

function describeExistingNote(note: NoteDTO | undefined): string | null {
  if (!note) return null;
  const trimmed = note.title.trim();
  return trimmed.length > 0 ? `"${trimmed}"` : "Untitled note";
}

export function formatBackupConflict(
  conflict: NotesBackupConflict,
  existingNotesById: ReadonlyMap<string, NoteDTO>
): FormattedConflict {
  if (conflict.type === "id") {
    const existingLabel = describeExistingNote(
      existingNotesById.get(conflict.id.toLowerCase())
    );
    return {
      key: `id:${conflict.id}`,
      type: "id",
      badge: "ID conflict",
      summary: existingLabel
        ? `Backup note ${shortNoteId(conflict.id)} differs from saved note ${existingLabel}.`
        : `Backup note ${shortNoteId(conflict.id)} conflicts with a saved note or an ID permanently reserved by a deleted note.`,
      details: [`Note ID: ${conflict.id}`],
    };
  }

  const existingLabel = describeExistingNote(
    existingNotesById.get(conflict.existingId.toLowerCase())
  );
  return {
    key: `stacking:${conflict.id}:${conflict.zIndex}:${conflict.existingId}`,
    type: "stacking",
    badge: "Stacking conflict",
    summary: existingLabel
      ? `Stacking position #${conflict.zIndex} for backup note ${shortNoteId(conflict.id)} is already used by ${existingLabel}.`
      : `Stacking position #${conflict.zIndex} for backup note ${shortNoteId(conflict.id)} is already used by another saved note.`,
    details: [
      `Backup note ID: ${conflict.id}`,
      `Existing note ID: ${conflict.existingId} (stack #${conflict.zIndex})`,
    ],
  };
}

export function pluralizeNotes(count: number): string {
  return count === 1 ? "1 note" : `${count} notes`;
}

export function describePreviewOutcome(preview: NotesBackupPreview): string {
  if (preview.conflicts.length > 0) {
    return "Restore is blocked to protect existing saved notes, permanently reserved IDs from deleted notes, and stacking order. No notes were changed.";
  }
  if (preview.total === 0) {
    return "This backup file contains 0 notes. Restoring will leave your workspace unchanged.";
  }
  if (preview.added === 0) {
    return `All ${pluralizeNotes(preview.unchanged)} in this backup already match your saved notes. Restoring will leave your workspace unchanged.`;
  }
  if (preview.unchanged === 0) {
    return `Ready to add ${pluralizeNotes(preview.added)} to your workspace without modifying existing notes.`;
  }
  return `Ready to add ${pluralizeNotes(preview.added)}. ${pluralizeNotes(preview.unchanged)} already match and will stay unchanged.`;
}

export function describeRestoreSuccess(added: number, unchanged: number): string {
  if (added === 0 && unchanged === 0) {
    return "Backup contained 0 notes. Your workspace was left unchanged.";
  }
  if (added === 0) {
    return `No new notes to add. ${pluralizeNotes(unchanged)} already matched your saved notes and stayed unchanged.`;
  }
  if (unchanged === 0) {
    return `Restored ${pluralizeNotes(added)} to your workspace.`;
  }
  return `Restored ${pluralizeNotes(added)}. ${pluralizeNotes(unchanged)} already matched and stayed unchanged.`;
}

export function describeDownloadStarted(noteCount: number, filename: string): string {
  if (noteCount === 0) {
    return `Download started for empty backup (${filename}).`;
  }
  const savedLabel = noteCount === 1 ? "1 saved note" : `${noteCount} saved notes`;
  return `Download started for backup of ${savedLabel} (${filename}).`;
}
