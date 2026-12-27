import "server-only";

import { eq, max, sql } from "drizzle-orm";

import type { NoteChecklistItem, NoteDTO } from "@/lib/contracts/notes";
import { NotesStorageError } from "@/lib/contracts/notes-storage";
import { type DatabaseOperations, withDatabaseTransaction } from "@/lib/db";
import { notes, noteTombstones } from "@/lib/notes-schema";

export function normalizeChecklist(checklist: NoteChecklistItem[]): NoteChecklistItem[] {
  return checklist.map((item) => ({ ...item, id: item.id.toLowerCase() }));
}

export function toDTO(note: typeof notes.$inferSelect): NoteDTO {
  return {
    ...note,
    checklist: normalizeChecklist(note.checklist),
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

export async function requireActiveId(tx: Pick<DatabaseOperations, "select">, id: string) {
  const [retired] = await tx.select({ id: noteTombstones.id }).from(noteTombstones).where(eq(noteTombstones.id, id));
  if (retired) throw new NotesStorageError("Note was permanently deleted.", "NOTE_DELETED");
}

/** Read and validate the next position with the stack writer lock held. */
export async function nextZIndex(tx: Pick<DatabaseOperations, "select">): Promise<number> {
  const [current] = await tx.select({ zIndex: max(notes.zIndex) }).from(notes);
  const next = Math.max(0, current.zIndex ?? 0) + 1;
  if (!Number.isSafeInteger(next)) {
    throw new NotesStorageError("There is no available stacking position for this note.", "INTERNAL_ERROR");
  }
  return next;
}

export function notesWriteTransaction<T>(operation: (tx: DatabaseOperations) => Promise<T>) {
  return withDatabaseTransaction(async (tx) => {
    // Serialize mutations of live notes and tombstones across app instances.
    await tx.execute(sql`lock table ${notes} in share row exclusive mode`);
    return operation(tx);
  }, { isolationLevel: "read committed" });
}
