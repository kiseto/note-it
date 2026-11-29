import "server-only";

import { max, sql } from "drizzle-orm";

import { type NoteDTO } from "@/lib/contracts/notes";
import { NotesStorageError } from "@/lib/contracts/notes-storage";
import { getDatabase, withDatabaseTransaction } from "@/lib/db";
import { notes } from "@/lib/notes-schema";

export function toDTO(note: typeof notes.$inferSelect): NoteDTO {
  return {
    ...note,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

type StackWriter = Pick<ReturnType<typeof getDatabase>, "select" | "insert" | "update">;

/** Read and validate the next position with the stack writer lock held. */
export async function nextZIndex(tx: StackWriter): Promise<number> {
  const [current] = await tx.select({ zIndex: max(notes.zIndex) }).from(notes);
  const next = Math.max(0, current.zIndex ?? 0) + 1;
  if (!Number.isSafeInteger(next)) {
    throw new NotesStorageError("There is no available stacking position for this note.", "INTERNAL_ERROR");
  }
  return next;
}

export function stackTransaction<T>(operation: (tx: StackWriter) => Promise<T>) {
  return withDatabaseTransaction(async (tx) => {
    // Serialize stack allocations across app instances while allowing list reads.
    await tx.execute(sql`lock table ${notes} in share row exclusive mode`);
    return operation(tx);
  });
}
