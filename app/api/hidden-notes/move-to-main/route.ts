import { eq, sql } from "drizzle-orm";

import { HiddenNotesStorageError } from "@/lib/contracts/hidden-notes";
import { moveHiddenNoteToMainInput } from "@/lib/contracts/hidden-notes-validation";
import { NOTE_DEFAULTS, type NoteDTO } from "@/lib/contracts/notes";
import { hiddenNotes, notes } from "@/lib/notes-schema";

import { nextZIndex, normalizeChecklist, notesWriteTransaction, requireActiveId, toDTO } from "../../notes/persistence";
import { json } from "../../notes/request";
import {
  findMoveReceipt,
  requireIdOffMain,
  requireVault,
  saveMoveReceipt,
  supersedeMoveReceiptsForNote,
} from "../persistence";
import { hiddenRoute, readHiddenPayload } from "../request";

export const POST = hiddenRoute(async (request: Request) => {
  const {
    id,
    note,
    expectedVaultId,
    expectedSourceRevision,
    operationId,
  } = await readHiddenPayload(request, moveHiddenNoteToMainInput);
  const key = id.toLowerCase();
  const normalizedOpId = operationId?.toLowerCase() ?? null;
  const moved = await notesWriteTransaction(async (tx) => {
    const vault = await requireVault(tx, { expectedVaultId });
    const activeVaultId = vault.vaultId.toLowerCase();

    if (normalizedOpId) {
      const replay = await findMoveReceipt<NoteDTO>(
        tx,
        normalizedOpId,
        activeVaultId,
        "to-main",
        key,
      );
      if (replay) {
        await requireActiveId(tx, key);
        if (replay.superseded) {
          throw new HiddenNotesStorageError(
            "This note has already moved again since that request completed.",
            "VAULT_CONFLICT",
          );
        }
        const [stillOnMain] = await tx
          .select({ id: notes.id })
          .from(notes)
          .where(eq(notes.id, key));
        if (!stillOnMain) {
          throw new HiddenNotesStorageError(
            "This note has already moved again since that request completed.",
            "VAULT_CONFLICT",
          );
        }
        return replay.resultRecord;
      }
    }

    await requireActiveId(tx, key);

    const [existingHidden] = await tx
      .select({
        revision: hiddenNotes.revision,
        createdAt: sql<string>`${hiddenNotes.createdAt}::text`,
        updatedAt: hiddenNotes.updatedAt,
      })
      .from(hiddenNotes)
      .where(eq(hiddenNotes.id, key));

    if (!existingHidden) {
      await requireIdOffMain(tx, key);
      throw new HiddenNotesStorageError("Hidden note was not found.", "NOT_FOUND");
    }

    if (existingHidden.revision !== expectedSourceRevision) {
      throw new HiddenNotesStorageError(
        "This hidden note changed before it could be moved. Review the latest note and try again.",
        "VAULT_CONFLICT",
      );
    }

    await tx.delete(hiddenNotes).where(eq(hiddenNotes.id, key));
    await supersedeMoveReceiptsForNote(tx, key);

    const [created] = await tx.insert(notes).values({
      ...NOTE_DEFAULTS,
      ...note,
      id: key,
      checklist: normalizeChecklist(note.checklist ?? NOTE_DEFAULTS.checklist),
      zIndex: await nextZIndex(tx),
      createdAt: sql`${existingHidden.createdAt}::timestamptz`,
      updatedAt: sql`least('9999-12-31T23:59:59.999Z'::timestamptz, greatest(clock_timestamp(), ${existingHidden.updatedAt.toISOString()}::timestamptz))`,
    }).returning();
    const dto = toDTO(created);

    if (normalizedOpId) {
      await saveMoveReceipt(tx, {
        operationId: normalizedOpId,
        vaultId: activeVaultId,
        direction: "to-main",
        noteId: key,
        resultRecord: dto as unknown as Record<string, unknown>,
      });
    }

    return dto;
  });
  return json({ data: moved });
});
