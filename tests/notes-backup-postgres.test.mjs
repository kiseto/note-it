import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "pg";

import { NOTES_BACKUP_MAX_BYTES } from "../lib/contracts/notes-backup.ts";
import { createHttpNotesBackup } from "../lib/notes-backup.ts";
import { backupBytes, backupFile, backupNote, verifyNotesBackup } from "./notes-backup-contract.mjs";

const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const endpoint = new URL("/api/notes/backup", origin);
const service = createHttpNotesBackup((path, init) => fetch(new URL(path, origin), init));

test("PostgreSQL fulfills the shared backup contract", async () => {
  await verifyNotesBackup(service);
  const response = await fetch(new URL("/api/notes", origin));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, (await service.exportBackup()).notes);
});

test("PostgreSQL backup route rejects invalid bytes and distinguishes wire errors before writes", async () => {
  const before = await service.exportBackup();
  const valid = backupNote(7337);
  for (const [body, status, code] of [
    ["{", 400, "INVALID_BACKUP"],
    [Uint8Array.of(0xc3, 0x28), 400, "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...valid, content: undefined }])), 422, "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...valid, status: null, priority: "high" }])), 422, "INVALID_BACKUP"],
    [backupBytes({ ...backupFile([valid]), version: 1 }), 422, "INVALID_BACKUP"],
    [backupBytes({ ...backupFile([valid]), version: 3 }), 422, "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...valid, height: 721 }])), 422, "INVALID_BACKUP"],
    [backupBytes({ ...backupFile([]), version: 77 }), 422, "UNSUPPORTED_VERSION"],
    [backupBytes(backupFile([valid, { ...valid, id: valid.id.toUpperCase() }])), 422, "DUPLICATE_ID"],
    [backupBytes(backupFile([valid, backupNote(valid.zIndex)])), 422, "DUPLICATE_STACKING"],
    [new ArrayBuffer(NOTES_BACKUP_MAX_BYTES + 1), 413, "BACKUP_TOO_LARGE"],
  ]) {
    const response = await fetch(new URL("?mode=restore", endpoint), { method: "POST", body });
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json()).error.code, code);
  }
  assert.deepEqual(await service.exportBackup(), before);
});

const socketDirectory = process.env.NOTES_BACKUP_TEST_SOCKET_DIR;

async function disposableDatabase() {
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
  return db;
}

test("restore rechecks a concurrent ordinary write before adding anything", { skip: !socketDirectory, timeout: 15_000 }, async () => {
  const current = backupNote(13000);
  const initial = backupBytes(backupFile([current]));
  await service.restoreBackup(initial);
  const added = backupNote(13001);
  const incoming = backupBytes(backupFile([current, added]));
  assert.deepEqual(await service.previewBackup(incoming), { total: 2, added: 1, unchanged: 1, conflicts: [] });
  const db = await disposableDatabase();
  try {
    await db.query("BEGIN");
    await db.query("UPDATE notes SET title = $1 WHERE id = $2", ["Concurrent synthetic edit", current.id]);
    const restoring = service.restoreBackup(incoming);
    const waiting = async () => {
      const end = Date.now() + 3000;
      while (Date.now() < end) {
        const { rows } = await db.query(
          "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE relation = 'notes'::regclass AND mode = 'ShareRowExclusiveLock' AND NOT granted) AS blocked",
        );
        if (rows[0].blocked) return true;
      }
      return false;
    };
    const blocked = await waiting();
    await db.query("COMMIT");
    assert.deepEqual(await restoring, {
      status: "conflict",
      preview: { total: 2, added: 1, unchanged: 0, conflicts: [{ type: "id", id: current.id }] },
    });
    assert.ok(blocked, "restore waited for the ordinary writer's table lock");
    assert.equal((await service.exportBackup()).notes.some(({ id }) => id === added.id), false);
  } finally {
    await db.end();
  }
});

test("large PostgreSQL restore rolls back all batches when the last batch fails", { skip: !socketDirectory }, async () => {
  const before = await service.exportBackup();
  // The parameters for all rows would exceed PostgreSQL's bind limit in a single statement.
  const notes = Array.from({ length: 6600 }, (_, index) => backupNote(20000 + index));
  notes.at(-1).title = "Synthetic final batch rejection";
  const bytes = backupBytes(backupFile(notes));
  const db = await disposableDatabase();

  try {
    await db.query("ALTER TABLE notes ADD CONSTRAINT test_reject_final_batch CHECK (title <> 'Synthetic final batch rejection')");
    try {
      await assert.rejects(service.restoreBackup(bytes), { code: "INTERNAL_ERROR" });
      assert.deepEqual(await service.exportBackup(), before);
    } finally {
      await db.query("ALTER TABLE notes DROP CONSTRAINT test_reject_final_batch");
    }
    assert.deepEqual(await service.restoreBackup(bytes), { status: "restored", added: notes.length, unchanged: 0 });
    assert.deepEqual((await service.exportBackup()).notes.filter(({ zIndex }) => zIndex >= 20000 && zIndex < 26600), notes);
  } finally {
    await db.end();
  }
});

test("restoring the largest safe stacking position never causes an unsafe allocation", { skip: !socketDirectory }, async () => {
  const last = backupNote(Number.MAX_SAFE_INTEGER);
  const notesEndpoint = new URL("/api/notes", origin);
  const missingId = "54e05dea-367c-4a57-9f66-781e5dd716d4";
  const write = (url, method, data) => fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const db = await disposableDatabase();

  try {
    assert.deepEqual(await service.restoreBackup(backupBytes(backupFile([last]))), {
      status: "restored", added: 1, unchanged: 0,
    });
    const before = await service.exportBackup();
    const existing = new URL(`/api/notes/${last.id}`, origin);
    const created = await write(notesEndpoint, "POST", { id: missingId });
    assert.equal(created.status, 500);
    assert.match((await created.json()).error.message, /no available stacking position/i);
    const restacked = await write(existing, "PATCH", { bringToFront: true });
    assert.equal(restacked.status, 500);
    assert.deepEqual(await service.exportBackup(), before);

    const missing = await write(new URL(`/api/notes/${missingId}`, origin), "PATCH", { bringToFront: true });
    assert.equal(missing.status, 404);
    const updated = await write(existing, "PATCH", { title: "Can still edit" });
    assert.equal(updated.status, 200);
    const replay = await write(notesEndpoint, "POST", { id: last.id });
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), await updated.json());
    assert.equal((await service.exportBackup()).notes.at(-1).zIndex, Number.MAX_SAFE_INTEGER);
  } finally {
    try {
      await db.query("DELETE FROM notes WHERE id = $1", [last.id]);
    } finally {
      await db.end();
    }
  }
});

test("PostgreSQL reports disk exhaustion as unavailable and retains the original snapshot", { skip: !socketDirectory }, async () => {
  const before = await service.exportBackup();
  const rejected = backupNote(30001);
  const accepted = backupNote(30000);
  const db = await disposableDatabase();

  try {
    await db.query(`
      CREATE FUNCTION test_backup_disk_full() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.z_index = 30001 THEN
          RAISE EXCEPTION USING ERRCODE = '53100', MESSAGE = 'Synthetic disk exhaustion';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER test_backup_disk_full BEFORE INSERT ON notes
        FOR EACH ROW EXECUTE FUNCTION test_backup_disk_full();
    `);
    try {
      const response = await fetch(new URL("?mode=restore", endpoint), {
        method: "POST",
        body: backupBytes(backupFile([accepted, rejected])),
      });
      assert.equal(response.status, 503);
      assert.equal((await response.json()).error.code, "STORAGE_UNAVAILABLE");
      assert.deepEqual(await service.exportBackup(), before);
    } finally {
      await db.query("DROP TRIGGER test_backup_disk_full ON notes; DROP FUNCTION test_backup_disk_full();");
    }
  } finally {
    await db.end();
  }
});

test("PostgreSQL restore applies the server-side statement timeout within its transaction", { skip: !socketDirectory }, async () => {
  const note = backupNote(32000);
  const db = await disposableDatabase();

  try {
    await db.query(`
      CREATE FUNCTION test_backup_statement_timeout() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF current_setting('statement_timeout') <> '5s' THEN
          RAISE EXCEPTION 'Expected the restore statement timeout to be 5s';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER test_backup_statement_timeout BEFORE INSERT ON notes
        FOR EACH ROW EXECUTE FUNCTION test_backup_statement_timeout();
    `);
    try {
      assert.deepEqual(await service.restoreBackup(backupBytes(backupFile([note]))), {
        status: "restored", added: 1, unchanged: 0,
      });
    } finally {
      await db.query("DROP TRIGGER test_backup_statement_timeout ON notes; DROP FUNCTION test_backup_statement_timeout();");
    }
  } finally {
    await db.end();
  }
});

test("PostgreSQL rolls back retirement when hard removal fails and persists only the UUID on retry", { skip: !socketDirectory }, async () => {
  const note = backupNote(34000, { title: "Synthetic delete rollback" });
  const bytes = backupBytes(backupFile([note]));
  assert.deepEqual(await service.restoreBackup(bytes), { status: "restored", added: 1, unchanged: 0 });
  const endpoint = new URL(`/api/notes/${note.id}`, origin);
  const remove = () => fetch(endpoint, { method: "DELETE" });
  const db = await disposableDatabase();

  try {
    await db.query(`
      CREATE FUNCTION test_delete_disk_full() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.z_index = 34000 THEN
          RAISE EXCEPTION USING ERRCODE = '53100', MESSAGE = 'Synthetic disk exhaustion';
        END IF;
        RETURN OLD;
      END;
      $$;
      CREATE TRIGGER test_delete_disk_full BEFORE DELETE ON notes
        FOR EACH ROW EXECUTE FUNCTION test_delete_disk_full();
    `);
    try {
      const failed = await remove();
      assert.equal(failed.status, 503);
      assert.equal((await failed.json()).error.code, "DATABASE_UNAVAILABLE");
      assert.deepEqual((await db.query("SELECT * FROM note_tombstones WHERE id = $1", [note.id])).rows, []);
      assert.deepEqual(await service.previewBackup(bytes), { total: 1, added: 0, unchanged: 1, conflicts: [] });
    } finally {
      await db.query("DROP TRIGGER test_delete_disk_full ON notes; DROP FUNCTION test_delete_disk_full();");
    }

    const removed = await remove();
    assert.equal(removed.status, 200);
    assert.deepEqual(await removed.json(), { data: { id: note.id } });
    assert.deepEqual((await db.query("SELECT * FROM notes WHERE id = $1", [note.id])).rows, []);
    assert.deepEqual((await db.query("SELECT * FROM note_tombstones WHERE id = $1", [note.id])).rows, [{ id: note.id }]);
  } finally {
    await db.end();
  }
});
