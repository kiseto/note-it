import { asc, eq, exists } from "drizzle-orm";
import { connection } from "next/server";

import { createHiddenNoteInput } from "@/lib/contracts/hidden-notes-validation";
import { withDatabaseTransaction } from "@/lib/db";
import { hiddenNotes, hiddenVault } from "@/lib/notes-schema";

import { notesWriteTransaction, requireActiveId } from "../notes/persistence";
import { json } from "../notes/request";
import {
  allocateHiddenRevision,
  nextHiddenZIndex,
  requireIdOffMain,
  requireVault,
  toHiddenNoteDTO,
  VAULT_ID,
} from "./persistence";
import { hiddenRoute, readHiddenPayload } from "./request";

const listHidden = hiddenRoute(async () => {
  const rows = await withDatabaseTransaction((tx) =>
    tx.select().from(hiddenNotes)
      .where(exists(tx.select({ id: hiddenVault.id }).from(hiddenVault).where(eq(hiddenVault.id, VAULT_ID))))
      .orderBy(asc(hiddenNotes.zIndex), asc(hiddenNotes.id)),
  );
  return json({ data: rows.map(toHiddenNoteDTO) });
});

export async function GET() {
  await connection();
  return listHidden();
}

export const POST = hiddenRoute(async (request: Request) => {
  const { id, envelope, expectedVaultId } = await readHiddenPayload(request, createHiddenNoteInput);
  const key = id.toLowerCase();
  return notesWriteTransaction(async (tx) => {
    await requireVault(tx, { expectedVaultId });
    await requireActiveId(tx, key);
    await requireIdOffMain(tx, key);
    const [existing] = await tx.select().from(hiddenNotes).where(eq(hiddenNotes.id, key));
    if (existing) return json({ data: toHiddenNoteDTO(existing) });

    const revision = await allocateHiddenRevision(tx);
    const [created] = await tx.insert(hiddenNotes).values({
      id: key,
      envelope,
      revision,
      zIndex: await nextHiddenZIndex(tx),
    }).returning();
    return json({ data: toHiddenNoteDTO(created) }, 201);
  });
});
