import { eq, sql } from "drizzle-orm";

import {
  computeNoteVersionToken,
  HiddenNotesStorageError,
  type StoredHiddenNoteRecord,
} from "@/lib/contracts/hidden-notes";
import { moveMainNoteToHiddenInput } from "@/lib/contracts/hidden-notes-validation";
import { hiddenNotes, notes } from "@/lib/notes-schema";

import { notesWriteTransaction, requireActiveId, toDTO } from "../../notes/persistence";
import { json } from "../../notes/request";
import {
  allocateHiddenRevision,
  findMoveReceipt,
  nextHiddenZIndex,
  requireVault,
  saveMoveReceipt,
  supersedeMoveReceiptsForNote,
  toHiddenNoteDTO,
} from "../persistence";
import { hiddenRoute, readHiddenPayload } from "../request";

export const POST = hiddenRoute(async (request: Request) => {
  const {
    id,
    expectedVaultId,
    expectedKeyVersion,
    expectedSourceVersion,
    operationId,
    envelope,
  } = await readHiddenPayload(request, moveMainNoteToHiddenInput);
  const key = id.toLowerCase();
  const normalizedOpId = operationId?.toLowerCase() ?? null;
  const moved = await notesWriteTransaction(async (tx) => {
    const vault = await requireVault(tx, { expectedVaultId });
    const activeVaultId = vault.vaultId.toLowerCase();

    // Check per-operation receipt BEFORE keyVersion/source checks so retries after a dropped
    // response succeed even across password rotation and always return the ORIGINAL revision,
    // while rejecting receipts superseded by a later move back to Main or deletion.
    if (normalizedOpId) {
      const replay = await findMoveReceipt<StoredHiddenNoteRecord>(
        tx,
        normalizedOpId,
        activeVaultId,
        "to-hidden",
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
        const [stillHidden] = await tx
          .select({ id: hiddenNotes.id })
          .from(hiddenNotes)
          .where(eq(hiddenNotes.id, key));
        if (!stillHidden) {
          throw new HiddenNotesStorageError(
            "This note has already moved again since that request completed.",
            "VAULT_CONFLICT",
          );
        }
        return replay.resultRecord;
      }
    }

    if (vault.keyVersion !== expectedKeyVersion) {
      throw new HiddenNotesStorageError(
        "The hidden notes vault changed. Refresh and try again.",
        "VAULT_CONFLICT",
      );
    }

    await requireActiveId(tx, key);

    const [existingRow] = await tx
      .select({
        note: notes,
        createdAtRaw: sql<string>`${notes.createdAt}::text`,
      })
      .from(notes)
      .where(eq(notes.id, key));

    if (!existingRow) {
      const [hidden] = await tx.select({ id: hiddenNotes.id }).from(hiddenNotes).where(eq(hiddenNotes.id, key));
      if (hidden) {
        throw new HiddenNotesStorageError("A hidden note already uses this ID.", "VAULT_CONFLICT");
      }
      throw new HiddenNotesStorageError("Main note was not found.", "NOT_FOUND");
    }

    const existingDto = toDTO(existingRow.note);
    if (computeNoteVersionToken(existingDto) !== expectedSourceVersion) {
      throw new HiddenNotesStorageError(
        "This note changed before it could be moved. Review the latest note and try again.",
        "VAULT_CONFLICT",
      );
    }

    await tx.delete(notes).where(eq(notes.id, key));
    await supersedeMoveReceiptsForNote(tx, key);

    const revision = await allocateHiddenRevision(tx);
    const [created] = await tx.insert(hiddenNotes).values({
      id: key,
      envelope,
      revision,
      zIndex: await nextHiddenZIndex(tx),
      createdAt: sql`${existingRow.createdAtRaw}::timestamptz`,
      updatedAt: sql`least('9999-12-31T23:59:59.999Z'::timestamptz, greatest(clock_timestamp(), ${existingDto.updatedAt}::timestamptz))`,
    }).returning();
    const dto = toHiddenNoteDTO(created);

    if (normalizedOpId) {
      await saveMoveReceipt(tx, {
        operationId: normalizedOpId,
        vaultId: activeVaultId,
        direction: "to-hidden",
        noteId: key,
        resultRecord: dto as unknown as Record<string, unknown>,
      });
    }

    return dto;
  });
  return json({ data: moved });
});
