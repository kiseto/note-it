import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { computeNoteVersionToken } from "../lib/contracts/hidden-notes.ts";
import { NOTE_DEFAULTS } from "../lib/contracts/notes.ts";

import { backupBytes, backupFile, backupNote } from "./notes-backup-contract.mjs";

export const base64 = (size, fill = 0) => Buffer.alloc(size, fill).toString("base64");

export const vaultInput = {
  version: 1,
  kdf: { alg: "PBKDF2", hash: "SHA-256", iterations: 600_000, salt: base64(16) },
  wrappedVaultKey: base64(48),
  wrappedVaultKeyIv: base64(12),
  verifier: base64(32),
  verifierIv: base64(12),
  sealPublicKeyJwk: { kty: "RSA", alg: "RSA-OAEP-256", n: "a".repeat(342), e: "AQAB", ext: true, key_ops: ["encrypt"] },
  wrappedSealPrivateKey: base64(256),
  wrappedSealPrivateKeyIv: base64(12),
};

export const makeVaultUpdate = (expectedVaultId, expectedKeyVersion = 1) => ({
  expectedVaultId,
  expectedKeyVersion,
  kdf: { ...vaultInput.kdf, salt: base64(16, 1) },
  wrappedVaultKey: base64(48, 1),
  wrappedVaultKeyIv: base64(12, 1),
});

export const envelope = { v: 1, mode: "vault", iv: base64(12), ciphertext: base64(20) };
export const sealedEnvelope = { ...envelope, mode: "sealed", wrappedKey: base64(256) };

export function hiddenHttp(origin) {
  return async (method, path, payload, expected = 200) => {
    const response = await fetch(new URL("/api/hidden-notes" + path, origin), {
      method,
      body: typeof payload === "string" || payload instanceof Uint8Array ? payload : JSON.stringify(payload),
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    if (typeof expected === "number" || Array.isArray(expected)) {
      assert.ok([expected].flat().includes(response.status), `${method} ${path}: ${response.status} ${JSON.stringify(body.error)}`);
      assert.ok(Object.hasOwn(body, "data"));
    } else {
      assert.equal(response.status, expected.status, `${method} ${path}`);
      assert.equal(body.error?.code, expected.code);
    }
    return body;
  };
}

export function httpHiddenStorage(origin) {
  const invoke = async (method, path, payload, statuses = [200]) => {
    const response = await fetch(new URL("/api/hidden-notes" + path, origin), { method, body: JSON.stringify(payload) });
    assert.equal(response.headers.get("cache-control"), "no-store");
    const { data, error } = await response.json();
    if (error) {
      assert.equal(response.status, {
        BAD_REQUEST: 400, VALIDATION_ERROR: 422, NOT_FOUND: 404, NOTE_DELETED: 410,
        VAULT_NOT_CONFIGURED: 409, VAULT_ALREADY_EXISTS: 409, VAULT_CONFLICT: 409, INTERNAL_ERROR: 500,
      }[error.code]);
      throw Object.assign(new Error(error.message), { code: error.code, fieldErrors: error.fieldErrors });
    }
    assert.ok(statuses.includes(response.status));
    return data;
  };

  return {
    getVaultStatus: () => invoke("GET", "/vault"),
    setupVault: (payload) => invoke("POST", "/vault", payload, [201]),
    updateVault: (payload) => invoke("PATCH", "/vault", payload),
    async resetVault(options) {
      const suffix = options?.expectedVaultId
        ? `?expectedVaultId=${encodeURIComponent(options.expectedVaultId)}`
        : "";
      assert.deepEqual(await invoke("DELETE", "/vault" + suffix), { reset: true });
    },
    listHiddenNotes: () => invoke("GET", ""),
    createHiddenNote: (payload) => invoke("POST", "", payload, [200, 201]),
    updateHiddenNote: (id, payload) => invoke("PATCH", "/" + id, payload),
    async deleteHiddenNote(id) {
      assert.deepEqual(await invoke("DELETE", "/" + id), { id: id.toLowerCase() });
    },
    moveMainNoteToHidden: (payload) => invoke("POST", "/move-from-main", payload),
    moveHiddenNoteToMain: (payload) => invoke("POST", "/move-to-main", payload),
  };
}

export async function verifyHiddenNotesStorage(storage, main, backup) {
  const unavailable = { configured: false, vault: null };
  const id = "ab" + randomUUID().slice(2);
  const secondId = randomUUID();
  const absent = randomUUID();
  const fakeVaultId = randomUUID();
  const fakeVersion = "0".repeat(64);

  await storage.resetVault();
  assert.deepEqual(await storage.getVaultStatus(), unavailable);
  assert.deepEqual(await storage.listHiddenNotes(), []);
  await assert.rejects(storage.updateVault(makeVaultUpdate(fakeVaultId, 1)), { code: "VAULT_NOT_CONFIGURED" });
  await assert.rejects(storage.createHiddenNote({ id, envelope, expectedVaultId: fakeVaultId }), { code: "VAULT_NOT_CONFIGURED" });
  await assert.rejects(
    storage.moveMainNoteToHidden({
      id,
      envelope,
      expectedVaultId: fakeVaultId,
      expectedKeyVersion: 1,
      expectedSourceVersion: fakeVersion,
    }),
    { code: "VAULT_NOT_CONFIGURED" },
  );

  const vault = await storage.setupVault(vaultInput);
  assert.equal(vault.keyVersion, 1);
  assert.equal(typeof vault.vaultId, "string");
  assert.equal("id" in vault, false);
  assert.deepEqual(await storage.getVaultStatus(), { configured: true, vault });
  await assert.rejects(storage.setupVault(vaultInput), { code: "VAULT_ALREADY_EXISTS" });

  // Wrong vaultId fails updateVault with VAULT_CONFLICT
  await assert.rejects(storage.updateVault(makeVaultUpdate(fakeVaultId, 1)), { code: "VAULT_CONFLICT" });

  const vaultUpdate = makeVaultUpdate(vault.vaultId, 1);
  const editedVault = await storage.updateVault(vaultUpdate);
  const { expectedVaultId: _ev, expectedKeyVersion, ...vaultFields } = vaultUpdate;
  void _ev;
  assert.deepEqual(editedVault, {
    ...vault,
    ...vaultFields,
    keyVersion: expectedKeyVersion + 1,
    updatedAt: editedVault.updatedAt,
  });
  assert.ok(editedVault.updatedAt >= vault.updatedAt);
  await assert.rejects(storage.updateVault(vaultUpdate), { code: "VAULT_CONFLICT" });

  await assert.rejects(
    storage.updateHiddenNote("bad-id", { expectedVaultId: vault.vaultId, bringToFront: true }),
    { code: "BAD_REQUEST" },
  );
  await assert.rejects(
    storage.updateHiddenNote(absent, { expectedVaultId: vault.vaultId, expectedRevision: 1, envelope }),
    { code: "NOT_FOUND" },
  );
  await assert.rejects(
    storage.createHiddenNote({ id, expectedVaultId: vault.vaultId, envelope: { ...envelope, content: "plaintext" } }),
    { code: "VALIDATION_ERROR" },
  );
  // Stale vaultId rejected on createHiddenNote
  await assert.rejects(
    storage.createHiddenNote({ id, expectedVaultId: fakeVaultId, envelope }),
    { code: "VAULT_CONFLICT" },
  );

  const first = await storage.createHiddenNote({ id: id.toUpperCase(), expectedVaultId: vault.vaultId, envelope });
  assert.equal(first.id, id);
  assert.equal(first.zIndex, 1);
  assert.equal(first.revision, 1);
  assert.deepEqual(Object.keys(first).sort(), ["createdAt", "envelope", "id", "revision", "updatedAt", "zIndex"]);
  assert.deepEqual(
    await storage.createHiddenNote({ id, expectedVaultId: vault.vaultId, envelope: sealedEnvelope }),
    first,
  );
  await assert.rejects(main.createNote({ id: id.toUpperCase() }), {
    code: "VALIDATION_ERROR",
    message: "A hidden note already uses this ID.",
  });

  const second = await storage.createHiddenNote({ id: secondId, expectedVaultId: vault.vaultId, envelope: sealedEnvelope });
  assert.equal(second.zIndex, 2);
  assert.ok(second.revision > first.revision);

  // Stale expectedRevision rejected on updateHiddenNote (prevents independent-edit overwrite)
  await assert.rejects(
    storage.updateHiddenNote(id, { expectedVaultId: vault.vaultId, expectedRevision: 99, envelope: sealedEnvelope }),
    { code: "VAULT_CONFLICT" },
  );

  const edited = await storage.updateHiddenNote(id.toUpperCase(), {
    expectedVaultId: vault.vaultId,
    expectedRevision: first.revision,
    envelope: sealedEnvelope,
    bringToFront: true,
  });
  assert.ok(edited.revision > second.revision);
  assert.deepEqual(edited, {
    ...first,
    envelope: sealedEnvelope,
    revision: edited.revision,
    zIndex: 3,
    updatedAt: edited.updatedAt,
  });
  assert.ok(edited.updatedAt >= first.updatedAt);
  assert.deepEqual(await storage.listHiddenNotes(), [second, edited]);

  const exported = await backup.exportBackup();
  assert.deepEqual(exported.notes, await main.listNotes());
  assert.ok(exported.notes.every((note) => note.id !== id && note.id !== secondId));
  const position = Math.max(0, ...exported.notes.map((note) => note.zIndex)) + 1;
  const incoming = backupBytes(backupFile([backupNote(position, { id }), backupNote(position + 1)]));
  const preview = { total: 2, added: 1, unchanged: 0, conflicts: [{ type: "id", id }] };
  assert.deepEqual(await backup.previewBackup(incoming), preview);
  assert.deepEqual(await backup.restoreBackup(incoming), { status: "conflict", preview });
  assert.deepEqual(await backup.exportBackup(), exported);

  const source = await main.createNote({ id: randomUUID(), title: "Moving to Hidden", x: 20, y: 30 });
  await assert.rejects(
    storage.createHiddenNote({ id: source.id, expectedVaultId: vault.vaultId, envelope }),
    { code: "VAULT_CONFLICT" },
  );
  await assert.rejects(storage.deleteHiddenNote(source.id.toUpperCase()), { code: "VAULT_CONFLICT" });
  assert.deepEqual(await main.createNote({ id: source.id }), source);

  const moveOpId = randomUUID();
  const hide = {
    id: source.id.toUpperCase(),
    envelope: sealedEnvelope,
    expectedVaultId: vault.vaultId,
    expectedKeyVersion: 2,
    expectedSourceVersion: computeNoteVersionToken(source),
    operationId: moveOpId,
  };
  await assert.rejects(storage.moveMainNoteToHidden({ ...hide, expectedKeyVersion: 1 }), { code: "VAULT_CONFLICT" });
  await assert.rejects(storage.moveMainNoteToHidden({ ...hide, expectedVaultId: fakeVaultId }), { code: "VAULT_CONFLICT" });
  await assert.rejects(
    storage.moveMainNoteToHidden({ ...hide, expectedSourceVersion: fakeVersion }),
    { code: "VAULT_CONFLICT" },
  );
  await assert.rejects(storage.moveMainNoteToHidden({ ...hide, id: absent }), { code: "NOT_FOUND" });
  await assert.rejects(
    storage.moveHiddenNoteToMain({
      id: absent,
      note: {},
      expectedVaultId: vault.vaultId,
      expectedSourceRevision: 1,
    }),
    { code: "NOT_FOUND" },
  );

  // Move Main -> Hidden succeeds and supports idempotent retry with same operationId
  const moved = await storage.moveMainNoteToHidden(hide);
  assert.ok(moved.revision > edited.revision);
  assert.deepEqual(moved, {
    id: source.id,
    zIndex: 4,
    revision: moved.revision,
    envelope: sealedEnvelope,
    createdAt: source.createdAt,
    updatedAt: moved.updatedAt,
  });
  assert.ok(moved.updatedAt >= source.updatedAt);
  assert.ok(!(await main.listNotes()).some((note) => note.id === source.id));
  // Same operationId replays idempotently (recovers cleanly after dropped response)
  assert.deepEqual(await storage.moveMainNoteToHidden(hide), moved);
  // Different operationId conflicts cleanly
  await assert.rejects(
    storage.moveMainNoteToHidden({ ...hide, operationId: randomUUID() }),
    { code: "VAULT_CONFLICT" },
  );

  // A delayed Main DELETE after a note moved to Hidden must not tombstone the live hidden note.
  await assert.rejects(main.deleteNote(source.id.toUpperCase()), {
    code: "VALIDATION_ERROR",
    message: "A hidden note already uses this ID.",
  });
  const updatedAfterDelayedMainDelete = await storage.updateHiddenNote(source.id, {
    expectedVaultId: vault.vaultId,
    expectedRevision: moved.revision,
    envelope,
  });
  assert.equal(updatedAfterDelayedMainDelete.id, source.id);
  assert.ok(updatedAfterDelayedMainDelete.revision > moved.revision);

  // P1-D & P2-A: Replaying moveMainNoteToHidden AFTER a concurrent Hidden edit and password rotation
  // still succeeds idempotently and MUST return the ORIGINAL revision (never the edited revision).
  const rotatedVault = await storage.updateVault(makeVaultUpdate(vault.vaultId, editedVault.keyVersion));
  assert.equal(rotatedVault.keyVersion, editedVault.keyVersion + 1);
  const replayedAfterEditAndRotation = await storage.moveMainNoteToHidden(hide);
  assert.deepEqual(replayedAfterEditAndRotation, moved);
  assert.equal(replayedAfterEditAndRotation.revision, moved.revision);

  // Stale Undo/move-to-main using the original (or replayed) revision is rejected after edit
  await assert.rejects(
    storage.moveHiddenNoteToMain({
      id: source.id,
      note: {},
      expectedVaultId: vault.vaultId,
      expectedSourceRevision: replayedAfterEditAndRotation.revision,
    }),
    { code: "VAULT_CONFLICT" },
  );

  const checklist = [{ id: randomUUID().toUpperCase(), text: "Moving to Main", checked: false }];
  const mainMax = Math.max(0, ...(await main.listNotes()).map((note) => note.zIndex));
  const restoreOpId = randomUUID();
  const moveBackPayload = {
    id: source.id.toUpperCase(),
    note: { checklist },
    expectedVaultId: vault.vaultId,
    expectedSourceRevision: updatedAfterDelayedMainDelete.revision,
    operationId: restoreOpId,
  };
  const restored = await storage.moveHiddenNoteToMain(moveBackPayload);
  assert.deepEqual(restored, {
    ...NOTE_DEFAULTS,
    id: source.id,
    zIndex: mainMax + 1,
    createdAt: source.createdAt,
    updatedAt: restored.updatedAt,
    checklist: checklist.map((item) => ({ ...item, id: item.id.toLowerCase() })),
  });
  assert.ok(restored.updatedAt >= updatedAfterDelayedMainDelete.updatedAt);
  // Same operationId replays idempotently
  assert.deepEqual(await storage.moveHiddenNoteToMain(moveBackPayload), restored);
  // Different operationId conflicts cleanly
  await assert.rejects(
    storage.moveHiddenNoteToMain({ ...moveBackPayload, operationId: randomUUID() }),
    { code: "VAULT_CONFLICT" },
  );
  assert.deepEqual(await main.createNote({ id: source.id }), restored);
  assert.ok(!(await storage.listHiddenNotes()).some((note) => note.id === source.id));

  // P2-3: Historical Main -> Hidden receipt (moveOpId) is superseded once the note returned to Main!
  await assert.rejects(storage.moveMainNoteToHidden(hide), { code: "VAULT_CONFLICT" });
  assert.ok((await main.listNotes()).some((note) => note.id === source.id));
  assert.ok(!(await storage.listHiddenNotes()).some((note) => note.id === source.id));

  // P2-A: Unrelated Hidden -> Main move does NOT evict the first Hidden -> Main receipt
  const unrelatedMain = await main.createNote({ id: randomUUID(), title: "Unrelated note" });
  const unrelatedHidden = await storage.moveMainNoteToHidden({
    id: unrelatedMain.id,
    envelope: sealedEnvelope,
    expectedVaultId: vault.vaultId,
    expectedKeyVersion: rotatedVault.keyVersion,
    expectedSourceVersion: computeNoteVersionToken(unrelatedMain),
    operationId: randomUUID(),
  });
  await storage.moveHiddenNoteToMain({
    id: unrelatedMain.id,
    note: { title: "Unrelated note" },
    expectedVaultId: vault.vaultId,
    expectedSourceRevision: unrelatedHidden.revision,
    operationId: randomUUID(),
  });
  assert.deepEqual(await storage.moveHiddenNoteToMain(moveBackPayload), restored);
  await main.deleteNote(unrelatedMain.id);

  // P1-B: Moving source back into Hidden allocates a strictly higher monotonic revision (never reuses prior revisions)
  const reMoved = await storage.moveMainNoteToHidden({
    id: source.id,
    envelope: sealedEnvelope,
    expectedVaultId: vault.vaultId,
    expectedKeyVersion: rotatedVault.keyVersion,
    expectedSourceVersion: computeNoteVersionToken(restored),
    operationId: randomUUID(),
  });
  assert.ok(reMoved.revision > updatedAfterDelayedMainDelete.revision);
  assert.notEqual(reMoved.revision, moved.revision);
  // P2-3: Historical Hidden -> Main receipt (restoreOpId) is now superseded too!
  await assert.rejects(storage.moveHiddenNoteToMain(moveBackPayload), { code: "VAULT_CONFLICT" });
  assert.ok((await storage.listHiddenNotes()).some((note) => note.id === source.id));
  await assert.rejects(
    storage.moveHiddenNoteToMain({
      id: source.id,
      note: {},
      expectedVaultId: vault.vaultId,
      expectedSourceRevision: moved.revision,
    }),
    { code: "VAULT_CONFLICT" },
  );
  const restoredAgain = await storage.moveHiddenNoteToMain({
    id: source.id,
    note: { checklist },
    expectedVaultId: vault.vaultId,
    expectedSourceRevision: reMoved.revision,
    operationId: randomUUID(),
  });

  await storage.deleteHiddenNote(id.toUpperCase());
  await storage.deleteHiddenNote(id);
  await storage.deleteHiddenNote(absent);
  await assert.rejects(
    storage.updateHiddenNote(id, { expectedVaultId: vault.vaultId, expectedRevision: edited.revision, envelope }),
    { code: "NOTE_DELETED" },
  );
  await assert.rejects(
    storage.moveHiddenNoteToMain({
      id,
      note: {},
      expectedVaultId: vault.vaultId,
      expectedSourceRevision: edited.revision,
    }),
    { code: "NOTE_DELETED" },
  );
  await assert.rejects(
    storage.moveMainNoteToHidden({
      ...hide,
      id,
      expectedKeyVersion: rotatedVault.keyVersion,
      operationId: randomUUID(),
    }),
    { code: "NOTE_DELETED" },
  );
  await assert.rejects(main.createNote({ id }), { code: "NOTE_DELETED" });
  await assert.rejects(main.createNote({ id: absent }), { code: "NOTE_DELETED" });

  // Reset -> replacement setup gets a BRAND NEW vaultId, rejecting delayed requests from prior vault
  await storage.resetVault({ expectedVaultId: vault.vaultId });
  await storage.resetVault();
  assert.deepEqual(await storage.getVaultStatus(), unavailable);
  assert.deepEqual(await storage.listHiddenNotes(), []);
  assert.deepEqual(await main.createNote({ id: source.id }), restoredAgain);
  const replacementVault = await storage.setupVault(vaultInput);
  assert.equal(replacementVault.keyVersion, 1);
  assert.notEqual(replacementVault.vaultId, vault.vaultId);
  const replacementNote = await storage.createHiddenNote({
    id: randomUUID(),
    expectedVaultId: replacementVault.vaultId,
    envelope,
  });

  // P1-A: Delayed reset targeting OLD vaultId must be rejected and preserve the replacement vault & its notes!
  await assert.rejects(
    storage.resetVault({ expectedVaultId: vault.vaultId }),
    { code: "VAULT_CONFLICT" },
  );
  assert.deepEqual(await storage.getVaultStatus(), { configured: true, vault: replacementVault });
  assert.deepEqual(await storage.listHiddenNotes(), [replacementNote]);

  // Delayed move & password change targeting OLD vaultId must be rejected against replacement vault!
  await assert.rejects(
    storage.moveMainNoteToHidden({
      id: source.id,
      envelope: sealedEnvelope,
      expectedVaultId: vault.vaultId,
      expectedKeyVersion: 1,
      expectedSourceVersion: computeNoteVersionToken(restoredAgain),
    }),
    { code: "VAULT_CONFLICT" },
  );
  await assert.rejects(
    storage.updateVault(makeVaultUpdate(vault.vaultId, 1)),
    { code: "VAULT_CONFLICT" },
  );
  await assert.rejects(
    storage.createHiddenNote({ id: secondId, expectedVaultId: replacementVault.vaultId, envelope }),
    { code: "NOTE_DELETED" },
  );
  await assert.rejects(main.createNote({ id: secondId }), { code: "NOTE_DELETED" });

  // P2-B & P1-1 (Pass 3): Editing a Main note restored at max ISO timestamp 9999-12-31T23:59:59.999Z
  // stays valid for list & backup AND rejects a stale Main -> Hidden move from the pre-edit snapshot!
  const maxTimestampNote = backupNote(restoredAgain.zIndex + 10, {
    title: "Before max-date edit",
    createdAt: "9999-12-31T23:59:59.999Z",
    updatedAt: "9999-12-31T23:59:59.999Z",
  });
  const maxRestore = await backup.restoreBackup(backupBytes(backupFile([maxTimestampNote])));
  assert.equal(maxRestore.status, "restored");
  const preEditMaxNote = (await main.listNotes()).find((n) => n.id === maxTimestampNote.id);
  const preEditVersion = computeNoteVersionToken(preEditMaxNote);
  const editedMax = await main.updateNote(maxTimestampNote.id, { title: "Clamped max timestamp" });
  assert.equal(editedMax.updatedAt, "9999-12-31T23:59:59.999Z");
  await assert.rejects(
    storage.moveMainNoteToHidden({
      id: maxTimestampNote.id,
      envelope: sealedEnvelope,
      expectedVaultId: replacementVault.vaultId,
      expectedKeyVersion: 1,
      expectedSourceVersion: preEditVersion,
      operationId: randomUUID(),
    }),
    { code: "VAULT_CONFLICT" },
  );
  assert.ok((await main.listNotes()).some((n) => n.id === maxTimestampNote.id && n.title === "Clamped max timestamp"));
  const exportedWithMax = await backup.exportBackup();
  assert.ok(exportedWithMax.notes.some((n) => n.id === maxTimestampNote.id && n.updatedAt === "9999-12-31T23:59:59.999Z"));
  await main.deleteNote(maxTimestampNote.id);

  await storage.resetVault({ expectedVaultId: replacementVault.vaultId });
}
