import { eq, sql } from "drizzle-orm";

import { noteId, updateNoteInput } from "@/lib/contracts/notes-validation";
import { getDatabase, withDatabaseTransaction } from "@/lib/db";
import { notes } from "@/lib/notes-schema";

import { nextZIndex, stackTransaction, toDTO } from "../persistence";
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
    const update = (db: Pick<ReturnType<typeof getDatabase>, "update">, zIndex?: number) =>
      db.update(notes).set({
        ...fields,
        updatedAt: sql`clock_timestamp()`,
        zIndex,
      }).where(eq(notes.id, id)).returning();

    const [updated] = bringToFront
      ? await stackTransaction(async (tx) => {
        const [existing] = await tx.select({ id: notes.id }).from(notes).where(eq(notes.id, id));
        return existing ? update(tx, await nextZIndex(tx)) : [];
      })
      : await withDatabaseTransaction((tx) => update(tx));
    if (!updated) return errorResponse(404, "NOT_FOUND", "Note was not found.");
    return json({ data: toDTO(updated) });
  } catch (error) {
    return databaseError(error);
  }
}
