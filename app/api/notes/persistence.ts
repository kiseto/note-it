import "server-only";

import { sql } from "drizzle-orm";

import { type NoteDTO } from "@/lib/contracts/notes";
import { getDatabase } from "@/lib/db";
import { notes } from "@/lib/notes-schema";

export function toDTO(note: typeof notes.$inferSelect): NoteDTO {
  return {
    ...note,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

export const nextZIndex = sql<number>`(select coalesce(max(${notes.zIndex}), 0) + 1 from ${notes})`;

type StackWriter = Pick<ReturnType<typeof getDatabase>, "select" | "insert" | "update">;

export function stackTransaction<T>(operation: (tx: StackWriter) => Promise<T>) {
  return getDatabase().transaction(async (tx) => {
    // Serialize stack allocations across app instances while allowing list reads.
    await tx.execute(sql`lock table ${notes} in share row exclusive mode`);
    return operation(tx);
  });
}
