import { sql } from "drizzle-orm";
import { connection } from "next/server";

import { NotesBackupError } from "@/lib/contracts/notes-backup";
import { type DatabaseOperations, withDatabaseTransaction } from "@/lib/db";
import {
  analyzeBackup,
  assertBackupSize,
  makeBackupExport,
  MalformedNotesBackupError,
  parseBackupBytes,
} from "@/lib/notes-backup-validation";
import type { NoteDTO } from "@/lib/contracts/notes";
import { hiddenNotes, notes, noteTombstones } from "@/lib/notes-schema";

import { notesWriteTransaction, toDTO } from "../persistence";
import { isDatabaseUnavailable, json, postgresRouteError } from "../request";

function checkProvider() {
  const disabled = postgresRouteError();
  if (disabled?.status === 404) {
    return json({ error: { code: "STORAGE_UNAVAILABLE", message: "PostgreSQL notes storage is disabled." } }, 404);
  }
  return disabled;
}

function backupFailure(error: unknown): Response {
  const failure = error instanceof NotesBackupError
    ? error
    : isDatabaseUnavailable(error)
      ? new NotesBackupError("STORAGE_UNAVAILABLE", "Notes are temporarily unavailable. Try again.")
      : new NotesBackupError("INTERNAL_ERROR", "The server could not complete the backup operation.");
  const { code, message } = failure;
  const status = {
    INVALID_BACKUP: failure instanceof MalformedNotesBackupError ? 400 : 422,
    UNSUPPORTED_VERSION: 422,
    DUPLICATE_ID: 422,
    DUPLICATE_STACKING: 422,
    BACKUP_TOO_LARGE: 413,
    STORAGE_UNAVAILABLE: 503,
    INTERNAL_ERROR: 500,
  }[code];
  return json({ error: { code, message } }, status);
}

async function readBackup(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new MalformedNotesBackupError();

  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      assertBackupSize(size);
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof NotesBackupError) {
      void reader.cancel().catch(() => {});
      throw error;
    }
    throw new MalformedNotesBackupError();
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return parseBackupBytes(bytes);
}

export async function GET() {
  await connection();
  const disabled = checkProvider();
  if (disabled) return disabled;

  try {
    const rows = await withDatabaseTransaction((tx) => tx.select().from(notes));
    return json({ data: makeBackupExport(rows.map(toDTO)) });
  } catch (error) {
    return backupFailure(error);
  }
}

const INSERT_BATCH_SIZE = 500;

async function analyzeStoredBackup(tx: Pick<DatabaseOperations, "select">, incoming: NoteDTO[]) {
  const rows = await tx.select().from(notes);
  const ids = incoming.map(({ id }) => id);
  const unavailable = await tx.select({ id: noteTombstones.id }).from(noteTombstones)
    .where(sql`${noteTombstones.id} = any(${sql.param(ids)}::uuid[])`)
    .unionAll(tx.select({ id: hiddenNotes.id }).from(hiddenNotes)
      .where(sql`${hiddenNotes.id} = any(${sql.param(ids)}::uuid[])`));
  return analyzeBackup(incoming, rows.map(toDTO), new Set(unavailable.map(({ id }) => id)));
}

export async function POST(request: Request) {
  const disabled = checkProvider();
  if (disabled) return disabled;

  const mode = new URL(request.url).searchParams.get("mode");
  if (mode !== "preview" && mode !== "restore") {
    return json({ error: { code: "INVALID_BACKUP", message: "Choose backup preview or restore." } }, 400);
  }

  try {
    const backup = await readBackup(request);
    if (mode === "preview") {
      const { preview } = await withDatabaseTransaction(
        (tx) => analyzeStoredBackup(tx, backup.notes),
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
      return json({ data: preview });
    }

    const result = await notesWriteTransaction(async (tx) => {
      const { preview, additions } = await analyzeStoredBackup(tx, backup.notes);
      if (preview.conflicts.length) return { status: "conflict", preview };

      for (let start = 0; start < additions.length; start += INSERT_BATCH_SIZE) {
        const batch = additions.slice(start, start + INSERT_BATCH_SIZE).map((note) => ({
          ...note,
          createdAt: new Date(note.createdAt),
          updatedAt: new Date(note.updatedAt),
        }));
        await tx.insert(notes).values(batch);
      }
      return { status: "restored", added: preview.added, unchanged: preview.unchanged };
    });
    return json({ data: result });
  } catch (error) {
    return backupFailure(error);
  }
}
