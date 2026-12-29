import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";

import { NotesStorageError } from "@/lib/contracts/notes-storage";
import { createNoteInput } from "@/lib/contracts/notes-validation";
import { withDatabaseTransaction } from "@/lib/db";
import { hiddenNotes, notes } from "@/lib/notes-schema";

import { nextZIndex, normalizeChecklist, notesWriteTransaction, requireActiveId, toDTO } from "./persistence";
import { databaseError, json, postgresRouteError, readNote } from "./request";

export async function GET() {
  await connection();
  const disabled = postgresRouteError();
  if (disabled) return disabled;

  try {
    const rows = await withDatabaseTransaction((tx) =>
      tx.select().from(notes).orderBy(asc(notes.zIndex), asc(notes.id)),
    );
    return json({ data: rows.map(toDTO) });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(request: Request) {
  const disabled = postgresRouteError();
  if (disabled) return disabled;

  const parsed = await readNote(request, createNoteInput);
  if (parsed.response) return parsed.response;

  try {
    return await notesWriteTransaction(async (tx) => {
      await requireActiveId(tx, parsed.data.id);
      const id = parsed.data.id.toLowerCase();
      const [hidden] = await tx.select({ id: hiddenNotes.id }).from(hiddenNotes).where(eq(hiddenNotes.id, id));
      if (hidden) throw new NotesStorageError("A hidden note already uses this ID.", "VALIDATION_ERROR");
      const [existing] = await tx.select().from(notes).where(eq(notes.id, id));
      if (existing) return json({ data: toDTO(existing) });

      const [created] = await tx.insert(notes).values({
        ...parsed.data,
        id,
        checklist: normalizeChecklist(parsed.data.checklist ?? []),
        zIndex: await nextZIndex(tx),
      }).returning();
      return json({ data: toDTO(created) }, 201);
    });
  } catch (error) {
    return databaseError(error);
  }
}
