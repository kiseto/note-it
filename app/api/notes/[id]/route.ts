import { eq, sql } from "drizzle-orm";

import { NotesStorageError } from "@/lib/contracts/notes-storage";
import { noteId, PRIORITY_REQUIRES_STATUS_MESSAGE, updateNoteInput } from "@/lib/contracts/notes-validation";
import { hiddenMoveReceipts, hiddenNotes, notes, noteTombstones } from "@/lib/notes-schema";

import { nextZIndex, normalizeChecklist, notesWriteTransaction, requireActiveId, toDTO } from "../persistence";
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

  const { bringToFront, checklist, ...fields } = parsed.data;

  try {
    const updated = await notesWriteTransaction(async (tx) => {
      await requireActiveId(tx, id);
      const priority = fields.status === null ? null : fields.priority;
      const requiresStoredStatus = fields.status === undefined && priority !== undefined && priority !== null;
      if (bringToFront || requiresStoredStatus) {
        const [current] = await tx.select({ status: notes.status }).from(notes).where(eq(notes.id, id));
        if (!current) return undefined;
        if (requiresStoredStatus && current.status === null) {
          throw new NotesStorageError("Check the note fields and try again.", "VALIDATION_ERROR", {
            priority: [PRIORITY_REQUIRES_STATUS_MESSAGE],
          });
        }
      }

      const [row] = await tx.update(notes).set({
        ...fields,
        checklist: checklist === undefined ? undefined : normalizeChecklist(checklist),
        priority,
        updatedAt: sql`least('9999-12-31T23:59:59.999Z'::timestamptz, greatest(clock_timestamp(), ${notes.updatedAt} + interval '1 millisecond'))`,
        zIndex: bringToFront ? await nextZIndex(tx) : undefined,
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
      const [hidden] = await tx.select({ id: hiddenNotes.id }).from(hiddenNotes).where(eq(hiddenNotes.id, key));
      if (hidden) throw new NotesStorageError("A hidden note already uses this ID.", "VALIDATION_ERROR");
      await tx.insert(noteTombstones).values({ id: key }).onConflictDoNothing();
      await tx.delete(hiddenMoveReceipts).where(eq(hiddenMoveReceipts.noteId, key));
      await tx.delete(notes).where(eq(notes.id, key));
    });
    return json({ data: { id: key } });
  } catch (error) {
    return databaseError(error);
  }
}
