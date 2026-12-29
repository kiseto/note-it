import "server-only";

import { and, eq, max, sql } from "drizzle-orm";

import { HiddenNotesStorageError, type HiddenVaultMetadata, type StoredHiddenNoteRecord } from "@/lib/contracts/hidden-notes";
import type { DatabaseOperations } from "@/lib/db";
import { hiddenMoveReceipts, hiddenNotes, hiddenVault, notes } from "@/lib/notes-schema";

export const VAULT_ID = "default";
type Select = Pick<DatabaseOperations, "select">;

export function toHiddenVaultDTO({
  id,
  nextRevision,
  createdAt,
  updatedAt,
  ...metadata
}: typeof hiddenVault.$inferSelect): HiddenVaultMetadata {
  // Storage-only singleton key and monotonic revision counter stay internal.
  void id;
  void nextRevision;
  return {
    ...metadata,
    vaultId: metadata.vaultId.toLowerCase(),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

export function toHiddenNoteDTO({
  createdAt,
  updatedAt,
  ...row
}: typeof hiddenNotes.$inferSelect): StoredHiddenNoteRecord {
  return {
    ...row,
    id: row.id.toLowerCase(),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

export async function findVault(tx: Select) {
  const [vault] = await tx.select().from(hiddenVault).where(eq(hiddenVault.id, VAULT_ID));
  return vault;
}

export async function requireVault(
  tx: Select,
  options?: { expectedVaultId?: string; expectedKeyVersion?: number },
) {
  const vault = await findVault(tx);
  if (!vault) {
    throw new HiddenNotesStorageError("The hidden notes vault is not configured.", "VAULT_NOT_CONFIGURED");
  }
  if (
    options?.expectedVaultId !== undefined &&
    vault.vaultId.toLowerCase() !== options.expectedVaultId.toLowerCase()
  ) {
    throw new HiddenNotesStorageError(
      "The hidden notes vault was replaced. Refresh and try again.",
      "VAULT_CONFLICT",
    );
  }
  if (
    options?.expectedKeyVersion !== undefined &&
    vault.keyVersion !== options.expectedKeyVersion
  ) {
    throw new HiddenNotesStorageError(
      "The hidden notes vault changed. Refresh and try again.",
      "VAULT_CONFLICT",
    );
  }
  return vault;
}

/** Allocates a vault-wide unique monotonic positive integer revision (prevents ABA across moves). */
export async function allocateHiddenRevision(
  tx: Pick<DatabaseOperations, "update">,
): Promise<number> {
  const [updated] = await tx
    .update(hiddenVault)
    .set({ nextRevision: sql`${hiddenVault.nextRevision} + 1` })
    .where(eq(hiddenVault.id, VAULT_ID))
    .returning({ nextRevision: hiddenVault.nextRevision });
  if (!updated) {
    throw new HiddenNotesStorageError("The hidden notes vault is not configured.", "VAULT_NOT_CONFIGURED");
  }
  const allocated = updated.nextRevision - 1;
  if (!Number.isSafeInteger(allocated) || allocated < 1) {
    throw new HiddenNotesStorageError("There is no available revision for this hidden note.", "INTERNAL_ERROR");
  }
  return allocated;
}

export async function findMoveReceipt<T>(
  tx: Select,
  operationId: string,
  vaultId: string,
  direction: "to-hidden" | "to-main",
  noteId: string,
): Promise<{ resultRecord: T; superseded: boolean } | null> {
  const [receipt] = await tx
    .select({
      resultRecord: hiddenMoveReceipts.resultRecord,
      superseded: hiddenMoveReceipts.superseded,
    })
    .from(hiddenMoveReceipts)
    .where(
      and(
        eq(hiddenMoveReceipts.operationId, operationId),
        eq(hiddenMoveReceipts.vaultId, vaultId),
        eq(hiddenMoveReceipts.direction, direction),
        eq(hiddenMoveReceipts.noteId, noteId),
      ),
    );
  return receipt
    ? { resultRecord: receipt.resultRecord as T, superseded: receipt.superseded }
    : null;
}

export async function supersedeMoveReceiptsForNote(
  tx: Pick<DatabaseOperations, "update">,
  noteId: string,
): Promise<void> {
  await tx
    .update(hiddenMoveReceipts)
    .set({ superseded: true, resultRecord: {} })
    .where(eq(hiddenMoveReceipts.noteId, noteId));
}

export async function saveMoveReceipt(
  tx: Pick<DatabaseOperations, "insert">,
  receipt: {
    operationId: string;
    vaultId: string;
    direction: "to-hidden" | "to-main";
    noteId: string;
    resultRecord: Record<string, unknown>;
  },
): Promise<void> {
  await tx
    .insert(hiddenMoveReceipts)
    .values({ ...receipt, superseded: false })
    .onConflictDoNothing();
}

export async function requireIdOffMain(tx: Select, id: string) {
  const [main] = await tx.select({ id: notes.id }).from(notes).where(eq(notes.id, id));
  if (main) throw new HiddenNotesStorageError("A main note already uses this ID.", "VAULT_CONFLICT");
}

export async function nextHiddenZIndex(tx: Select) {
  const [current] = await tx.select({ zIndex: max(hiddenNotes.zIndex) }).from(hiddenNotes);
  const next = (current.zIndex ?? 0) + 1;
  if (!Number.isSafeInteger(next)) {
    throw new HiddenNotesStorageError("There is no available stacking position for this note.", "INTERNAL_ERROR");
  }
  return next;
}
