import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { Client } from "pg";

import { computeNoteVersionToken } from "../lib/contracts/hidden-notes.ts";
import { createHttpNotesBackup } from "../lib/notes-backup.ts";
import { createHttpNotesApi } from "../lib/notes-client.ts";

import { envelope, httpHiddenStorage, vaultInput, verifyHiddenNotesStorage } from "./hidden-notes-storage-contract.mjs";

// Run against a loopback Next server backed by a disposable database.
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const fetchNotes = (path, init) => fetch(new URL(path, origin), init);
const main = createHttpNotesApi(fetchNotes);
const backup = createHttpNotesBackup(fetchNotes);
const hidden = httpHiddenStorage(origin);

test("PostgreSQL fulfills the shared hidden storage contract", async () => {
  await verifyHiddenNotesStorage(hidden, main, backup);
});

const socketDirectory = process.env.NOTES_BACKUP_TEST_SOCKET_DIR;

test("PostgreSQL rolls back failed moves and reset and preserves the full creation timestamp", { skip: !socketDirectory }, async () => {
  assert.match(socketDirectory, /^\/tmp\/note-it-phase4-[a-zA-Z0-9.-]+$/);
  const db = new Client({
    host: socketDirectory,
    port: Number(process.env.NOTES_BACKUP_TEST_POSTGRES_PORT),
    user: "notes_test",
    database: "notes_phase4_backup_test",
    password: "",
    ssl: false,
  });
  await db.connect();
  try {
    const vault = await hidden.setupVault(vaultInput);
    const id = randomUUID();
    await main.createNote({ id, title: "Original row" });
    const { rows: [original] } = await db.query(
      "update notes set created_at = '2026-04-01 01:02:03.456789+00' where id = $1 returning created_at::text",
      [id],
    );
    const updatedMain = (await main.listNotes()).find((note) => note.id === id);
    assert.ok(updatedMain);

    await db.query(`alter table hidden_notes add constraint test_hidden_insert check (id <> '${id}')`);
    const move = {
      id,
      envelope,
      expectedVaultId: vault.vaultId,
      expectedKeyVersion: 1,
      expectedSourceVersion: computeNoteVersionToken(updatedMain),
    };
    try {
      await assert.rejects(hidden.moveMainNoteToHidden(move), { code: "INTERNAL_ERROR" });
      assert.ok((await main.listNotes()).some((note) => note.id === id));
      assert.deepEqual(await hidden.listHiddenNotes(), []);
    } finally {
      await db.query("alter table hidden_notes drop constraint test_hidden_insert");
    }

    const moved = await hidden.moveMainNoteToHidden(move);
    const { rows: [stored] } = await db.query("select created_at::text from hidden_notes where id = $1", [id]);
    assert.deepEqual(stored, original);

    await db.query(`alter table notes add constraint test_main_insert check (id <> '${id}')`);
    try {
      await assert.rejects(
        hidden.moveHiddenNoteToMain({
          id,
          note: {},
          expectedVaultId: vault.vaultId,
          expectedSourceRevision: moved.revision,
        }),
        { code: "INTERNAL_ERROR" },
      );
      assert.equal((await hidden.listHiddenNotes())[0].id, id);
      assert.ok(!(await main.listNotes()).some((note) => note.id === id));
    } finally {
      await db.query("alter table notes drop constraint test_main_insert");
    }

    await db.query(`alter table note_tombstones add constraint test_hidden_reset check (id <> '${id}')`);
    try {
      await assert.rejects(hidden.resetVault(), { code: "INTERNAL_ERROR" });
      assert.equal((await hidden.getVaultStatus()).configured, true);
      assert.equal((await hidden.listHiddenNotes())[0].id, id);
    } finally {
      await db.query("alter table note_tombstones drop constraint test_hidden_reset");
    }

    await assert.rejects(db.query(
      "update hidden_notes set envelope = envelope || '{\"title\":\"plaintext\"}'::jsonb where id = $1",
      [id],
    ), { code: "23514" });
    const toMainOp = randomUUID();
    const restoredMain = await hidden.moveHiddenNoteToMain({
      id,
      note: { title: "Sensitive roundtrip title" },
      expectedVaultId: vault.vaultId,
      expectedSourceRevision: moved.revision,
      operationId: toMainOp,
    });
    const { rows: [restored] } = await db.query("select created_at::text from notes where id = $1", [id]);
    assert.deepEqual(restored, original);
    const { rows } = await db.query("select id from note_tombstones where id = $1", [id]);
    assert.deepEqual(rows, []);

    // P1 (Pass 4): Moving back to Hidden supersedes the Hidden -> Main receipt AND clears its plaintext payload!
    const reHideOp = randomUUID();
    await hidden.moveMainNoteToHidden({
      id,
      envelope,
      expectedVaultId: vault.vaultId,
      expectedKeyVersion: 1,
      expectedSourceVersion: computeNoteVersionToken(restoredMain),
      operationId: reHideOp,
    });
    const { rows: [supersededReceipt] } = await db.query(
      "select superseded, result_record from hidden_move_receipts where operation_id = $1",
      [toMainOp],
    );
    assert.deepEqual(supersededReceipt, { superseded: true, result_record: {} });
    await assert.rejects(
      hidden.moveHiddenNoteToMain({
        id,
        note: { title: "Sensitive roundtrip title" },
        expectedVaultId: vault.vaultId,
        expectedSourceRevision: moved.revision,
        operationId: toMainOp,
      }),
      { code: "VAULT_CONFLICT" },
    );
  } finally {
    await db.end();
    await hidden.resetVault();
  }
});
