import { z } from "zod";

import {
  NOTES_BACKUP_API_PATH,
  NOTES_BACKUP_ERROR_CODES,
  NotesBackupError,
  type NotesBackupService,
  type NotesBackupV1,
} from "./contracts/notes-backup";
import type { NotesStorageProvider } from "./contracts/notes-storage";
import {
  parseBackupBytes,
  validateBackupExport,
  validateBackupPreview,
  validateBackupRestore,
} from "./notes-backup-validation";
import { createIndexedDbNotesBackup } from "./notes-indexeddb";

const errorResponse = z.strictObject({
  error: z.strictObject({
    code: z.enum(NOTES_BACKUP_ERROR_CODES),
    message: z.string().trim().min(1),
  }),
});
const successResponse = z.strictObject({ data: z.unknown() });

function responseError(status: number, value: unknown): NotesBackupError {
  const parsed = errorResponse.safeParse(value);
  if (parsed.success) return new NotesBackupError(parsed.data.error.code, parsed.data.error.message);
  switch (status) {
    case 404:
    case 503:
      return new NotesBackupError("STORAGE_UNAVAILABLE", "The backup service is unavailable.");
    case 413:
      return new NotesBackupError("BACKUP_TOO_LARGE", "The backup exceeds the server's size limit.");
    default:
      return new NotesBackupError("INTERNAL_ERROR", "The backup service could not complete the operation.");
  }
}

export function createHttpNotesBackup(fetchImpl: typeof fetch = fetch): NotesBackupService {
  async function request<T>(path: string, init: RequestInit, validate: (value: unknown) => T): Promise<T> {
    let response: Response;
    let bytes: ArrayBuffer;
    try {
      response = await fetchImpl(path, { cache: "no-store", ...init });
      bytes = await response.arrayBuffer();
    } catch {
      throw new NotesBackupError("STORAGE_UNAVAILABLE", "Unable to reach the backup service. Check your connection and try again.");
    }

    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
    } catch {
      // A host may return a plain text or HTML error instead of the application envelope.
    }

    if (!response.ok) throw responseError(response.status, body);
    try {
      if (response.status !== 200) throw new Error("Unexpected backup response status.");
      return validate(successResponse.parse(body).data);
    } catch {
      throw new NotesBackupError("INTERNAL_ERROR", "Received an invalid response from the backup service.");
    }
  }

  function postBackup<T>(
    mode: "preview" | "restore",
    bytes: ArrayBuffer,
    validate: (value: unknown, backup: NotesBackupV1) => T,
  ): Promise<T> {
    const backup = parseBackupBytes(bytes);
    return request(`${NOTES_BACKUP_API_PATH}?mode=${mode}`, {
      method: "POST",
      body: bytes,
      headers: { "Content-Type": "application/json" },
    }, (value) => validate(value, backup));
  }

  return {
    exportBackup: () => request(NOTES_BACKUP_API_PATH, { method: "GET" }, validateBackupExport),
    async previewBackup(bytes) {
      return postBackup("preview", bytes, validateBackupPreview);
    },
    async restoreBackup(bytes) {
      return postBackup("restore", bytes, validateBackupRestore);
    },
  };
}

export function createNotesBackupService(provider: NotesStorageProvider): NotesBackupService {
  return provider === "postgres" ? createHttpNotesBackup() : createIndexedDbNotesBackup();
}
