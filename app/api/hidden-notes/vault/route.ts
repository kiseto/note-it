import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { connection } from "next/server";

import { HIDDEN_NOTES_LIMITS, HiddenNotesStorageError } from "@/lib/contracts/hidden-notes";
import { setupHiddenVaultInput, updateHiddenVaultInput } from "@/lib/contracts/hidden-notes-validation";
import { noteId } from "@/lib/contracts/notes-validation";
import { withDatabaseTransaction } from "@/lib/db";
import { hiddenMoveReceipts, hiddenNotes, hiddenVault, noteTombstones } from "@/lib/notes-schema";

import { notesWriteTransaction } from "../../notes/persistence";
import { json } from "../../notes/request";
import { findVault, requireVault, toHiddenVaultDTO, VAULT_ID } from "../persistence";
import { hiddenRoute, readHiddenPayload } from "../request";

const getVault = hiddenRoute(async () => {
  const vault = await withDatabaseTransaction(findVault);
  return json({ data: vault
    ? { configured: true, vault: toHiddenVaultDTO(vault) }
    : { configured: false, vault: null } });
});

export async function GET() {
  await connection();
  return getVault();
}

export const POST = hiddenRoute(async (request: Request) => {
  const payload = await readHiddenPayload(request, setupHiddenVaultInput, HIDDEN_NOTES_LIMITS.maxVaultPayloadBytes);
  const vault = await notesWriteTransaction(async (tx) => {
    if (await findVault(tx)) {
      throw new HiddenNotesStorageError("The hidden notes vault is already configured.", "VAULT_ALREADY_EXISTS");
    }
    const [created] = await tx.insert(hiddenVault).values({
      ...payload,
      id: VAULT_ID,
      vaultId: randomUUID().toLowerCase(),
      nextRevision: 1,
    }).returning();
    return toHiddenVaultDTO(created);
  });
  return json({ data: vault }, 201);
});

export const PATCH = hiddenRoute(async (request: Request) => {
  const { expectedVaultId, expectedKeyVersion, ...fields } = await readHiddenPayload(
    request, updateHiddenVaultInput, HIDDEN_NOTES_LIMITS.maxVaultPayloadBytes,
  );
  const vault = await notesWriteTransaction(async (tx) => {
    await requireVault(tx, { expectedVaultId, expectedKeyVersion });
    const [updated] = await tx.update(hiddenVault).set({
      ...fields,
      keyVersion: sql`${hiddenVault.keyVersion} + 1`,
      updatedAt: sql`clock_timestamp()`,
    }).where(eq(hiddenVault.id, VAULT_ID)).returning();
    return toHiddenVaultDTO(updated);
  });
  return json({ data: vault });
});

export const DELETE = hiddenRoute(async (request: Request) => {
  const rawExpectedVaultId = new URL(request.url).searchParams.get("expectedVaultId");
  let expectedVaultId: string | undefined;
  if (rawExpectedVaultId !== null) {
    const parsed = noteId.safeParse(rawExpectedVaultId);
    if (!parsed.success) {
      throw new HiddenNotesStorageError("Vault ID must be a valid UUID.", "BAD_REQUEST");
    }
    expectedVaultId = parsed.data.toLowerCase();
  }

  await notesWriteTransaction(async (tx) => {
    const current = await findVault(tx);
    if (
      expectedVaultId !== undefined &&
      current &&
      current.vaultId.toLowerCase() !== expectedVaultId
    ) {
      throw new HiddenNotesStorageError(
        "Hidden notes were already reset and set up again in another tab.",
        "VAULT_CONFLICT",
      );
    }

    await tx.insert(noteTombstones)
      .select(tx.select({ id: hiddenNotes.id }).from(hiddenNotes).where(sql`true`))
      .onConflictDoNothing();
    await tx.delete(hiddenMoveReceipts);
    await tx.delete(hiddenNotes);
    await tx.delete(hiddenVault);
  });
  return json({ data: { reset: true } });
});
