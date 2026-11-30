import { eq, sql } from "drizzle-orm";

import { noteId, updateNoteInput } from "@/lib/contracts/notes-validation";
import { notes, noteTombstones } from "@/lib/notes-schema";

import { nextZIndex, notesWriteTransaction, requireActiveId, toDTO } from "../persistence";
import { databaseError, errorResponse, json, postgresRouteError, readNote } from "../request";

export async function PATCH(request: Request, { params }: RouteContext<"/api/notes/[id]">) {
  const disabled = postgresRouteError();
  if (disabled) return disabled;

  const { id } = await params;
  if (!noteId.safeParse(id).success) {
    return errorResponse(400, "BAD_REQUEST", "Note ID must be a valid UUID.");
  }
  const parsed = await readNote(request, updateNoteInput);
  if (parsed.response) return parsed.response;

  const { bringToFront, ...fields } = parsed.data;

  try {
    const updated = await notesWriteTransaction(async (tx) => {
      await requireActiveId(tx, id);
      let zIndex: number | undefined;
      if (bringToFront) {
        const [existing] = await tx.select({ id: notes.id }).from(notes).where(eq(notes.id, id));
        if (!existing) return undefined;
        zIndex = await nextZIndex(tx);
      }

      const [row] = await tx.update(notes).set({
        ...fields,
        updatedAt: sql`clock_timestamp()`,
        zIndex,
      }).where(eq(notes.id, id)).returning();
      return row;
    });
    if (!updated) return errorResponse(404, "NOT_FOUND", "Note was not found.");
    return json({ data: toDTO(updated) });
  } catch (error) {
    return databaseError(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext<"/api/notes/[id]">) {
  const disabled = postgresRouteError();
  if (disabled) return disabled;

  const id = noteId.safeParse((await params).id);
  if (!id.success) return errorResponse(400, "BAD_REQUEST", "Note ID must be a valid UUID.");
  const key = id.data.toLowerCase();

  try {
    await notesWriteTransaction(async (tx) => {
      await tx.insert(noteTombstones).values({ id: key }).onConflictDoNothing();
      await tx.delete(notes).where(eq(notes.id, key));
    });
    return json({ data: { id: key } });
  } catch (error) {
    return databaseError(error);
  }
}
