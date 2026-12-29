import { eq, sql } from "drizzle-orm";

import { HiddenNotesStorageError } from "@/lib/contracts/hidden-notes";
import { updateHiddenNoteInput } from "@/lib/contracts/hidden-notes-validation";
import { hiddenMoveReceipts, hiddenNotes, noteTombstones } from "@/lib/notes-schema";

import { notesWriteTransaction, requireActiveId } from "../../notes/persistence";
import { json } from "../../notes/request";
import {
  allocateHiddenRevision,
  nextHiddenZIndex,
  requireIdOffMain,
  requireVault,
  toHiddenNoteDTO,
} from "../persistence";
import { canonicalHiddenId, hiddenRoute, readHiddenPayload } from "../request";

export const PATCH = hiddenRoute(async (request: Request, { params }: RouteContext<"/api/hidden-notes/[id]">) => {
  const id = canonicalHiddenId((await params).id);
  const { expectedVaultId, expectedRevision, envelope, bringToFront } = await readHiddenPayload(
    request, updateHiddenNoteInput,
  );
  const updated = await notesWriteTransaction(async (tx) => {
    await requireVault(tx, { expectedVaultId });
    await requireActiveId(tx, id);
    const [current] = await tx
      .select({ zIndex: hiddenNotes.zIndex, revision: hiddenNotes.revision })
      .from(hiddenNotes)
      .where(eq(hiddenNotes.id, id));
    if (!current) throw new HiddenNotesStorageError("Hidden note was not found.", "NOT_FOUND");
    if (expectedRevision !== undefined && current.revision !== expectedRevision) {
      throw new HiddenNotesStorageError(
        "This hidden note changed in another tab. Refresh and try again.",
        "VAULT_CONFLICT",
      );
    }

    const nextRevision = envelope !== undefined ? await allocateHiddenRevision(tx) : undefined;
    const [row] = await tx.update(hiddenNotes).set({
      envelope,
      revision: nextRevision,
      zIndex: bringToFront ? await nextHiddenZIndex(tx) : undefined,
      updatedAt: sql`clock_timestamp()`,
    }).where(eq(hiddenNotes.id, id)).returning();
    return toHiddenNoteDTO(row);
  });
  return json({ data: updated });
});

export const DELETE = hiddenRoute(async (_request: Request, { params }: RouteContext<"/api/hidden-notes/[id]">) => {
  const id = canonicalHiddenId((await params).id);
  await notesWriteTransaction(async (tx) => {
    await requireIdOffMain(tx, id);
    await tx.insert(noteTombstones).values({ id }).onConflictDoNothing();
    await tx.delete(hiddenMoveReceipts).where(eq(hiddenMoveReceipts.noteId, id));
    await tx.delete(hiddenNotes).where(eq(hiddenNotes.id, id));
  });
  return json({ data: { id } });
});
