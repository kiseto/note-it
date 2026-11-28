import "server-only";

import type { NotesStorageProvider } from "./contracts/notes-storage";

export class NotesStorageConfigurationError extends Error {}

export function getNotesStorageProvider(): NotesStorageProvider {
  const configured = process.env.NOTES_STORAGE;
  if (configured === undefined || configured === "indexeddb") return "indexeddb";
  if (configured === "postgres") return "postgres";

  throw new NotesStorageConfigurationError("Set NOTES_STORAGE to indexeddb or postgres.");
}
