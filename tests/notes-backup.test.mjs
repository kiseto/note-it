import assert from "node:assert/strict";
import test from "node:test";

import { NOTES_BACKUP_MAX_BYTES } from "../lib/contracts/notes-backup.ts";
import { analyzeBackup, makeBackupExport, parseBackupBytes } from "../lib/notes-backup-validation.ts";
import { createHttpNotesBackup, createNotesBackupService } from "../lib/notes-backup.ts";
import { backupBytes, backupFile, backupNote } from "./notes-backup-contract.mjs";

const a = backupNote(10);
const b = backupNote(11);
const raw = (value) => new TextEncoder().encode(value).buffer;

test("backup validation rejects malformed UTF-8 and JSON and distinguishes document errors", () => {
  const invalid = [
    [raw("{"), "INVALID_BACKUP"],
    [raw("\ufeff{}"), "INVALID_BACKUP"],
    [Uint8Array.of(0xc3, 0x28).buffer, "INVALID_BACKUP"],
    [backupBytes({ ...backupFile([]), version: 2 }), "UNSUPPORTED_VERSION"],
    [backupBytes({ ...backupFile([]), version: "1" }), "INVALID_BACKUP"],
    [backupBytes({ ...backupFile([]), other: [] }), "INVALID_BACKUP"],
    [backupBytes({ format: "note-it-backup", version: 1 }), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, updatedAt: undefined }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, other: 0 }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, title: "a\0b" }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, content: "\ud800" }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, title: "🎵".repeat(121) }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, content: "a".repeat(10001) }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, x: 4097 }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, y: 0.1 }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, zIndex: Number.MAX_SAFE_INTEGER + 1 }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, createdAt: "2026-02-29T00:00:00.000Z" }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, createdAt: "2026-11-28T00:00:00Z" }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, createdAt: "2026-11-28T00:00:00.000+00:00" }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([a, { ...b, id: a.id.toUpperCase() }])), "DUPLICATE_ID"],
    [backupBytes(backupFile([a, { ...b, zIndex: a.zIndex }])), "DUPLICATE_STACKING"],
    [new ArrayBuffer(NOTES_BACKUP_MAX_BYTES + 1), "BACKUP_TOO_LARGE"],
  ];
  for (const [bytes, code] of invalid) assert.throws(() => parseBackupBytes(bytes), { code });

  const exactLimit = new Uint8Array(NOTES_BACKUP_MAX_BYTES).fill(32);
  exactLimit.set(new Uint8Array(backupBytes(backupFile([]))));
  assert.deepEqual(parseBackupBytes(exactLimit), backupFile([]));
  const edge = { ...a, zIndex: Number.MIN_SAFE_INTEGER, createdAt: "0000-02-29T00:00:00.000Z" };
  assert.deepEqual(parseBackupBytes(backupBytes(backupFile([edge]))), backupFile([edge]));
});

test("confirmed export rejects invalid existing records and compact UTF-8 over the byte limit", () => {
  assert.deepEqual(makeBackupExport([b, a]), backupFile([a, b]));
  assert.throws(() => makeBackupExport([{ ...a, zIndex: Number.MAX_SAFE_INTEGER + 1 }]), { code: "INTERNAL_ERROR" });
  const largeText = "🎵".repeat(10000);
  const rows = Array.from({ length: 420 }, (_, i) => backupNote(i, { content: largeText }));
  assert.throws(() => makeBackupExport(rows), { code: "BACKUP_TOO_LARGE" });
});

test("conflict comparison checks every persisted field after ID normalization", () => {
  for (const patch of [
    { title: "Other" }, { content: "" }, { color: "peach" }, { status: "todo" }, { x: 0 }, { y: 1 },
    { zIndex: b.zIndex }, { createdAt: a.updatedAt }, { updatedAt: a.createdAt },
  ]) {
    const { preview } = analyzeBackup([{ ...a, ...patch }], [a, b], new Set());
    assert.deepEqual(preview.conflicts, [{ type: "id", id: a.id }]);
  }
  assert.equal(analyzeBackup([a], [{ ...a, id: a.id.toUpperCase() }], new Set()).preview.unchanged, 1);
});

test("backup HTTP sends original bytes and rejects false confirmation responses", async () => {
  const bytes = raw(JSON.stringify(backupFile([a]), null, 2));
  const client = (body, status = 200) => createHttpNotesBackup(async (path, init) => {
    assert.equal(init.cache, "no-store");
    if (init.method === "POST") {
      assert.match(path, /^\/api\/notes\/backup\?mode=(preview|restore)$/);
      assert.deepEqual(init.body, bytes);
    }
    return new Response(JSON.stringify(body), { status });
  });
  await assert.rejects(client({ data: backupFile([b, a]) }).exportBackup(), { code: "INTERNAL_ERROR" });
  await assert.rejects(client({ data: backupFile([{ ...a, id: a.id.toUpperCase() }]) }).exportBackup(), { code: "INTERNAL_ERROR" });
  await assert.rejects(client({ data: backupFile([a]) }, 201).exportBackup(), { code: "INTERNAL_ERROR" });
  await assert.rejects(client({ data: { total: 2, added: 2, unchanged: 0, conflicts: [] } }).previewBackup(bytes), { code: "INTERNAL_ERROR" });
  await assert.rejects(client({ data: { total: 1, added: 0, unchanged: 0, conflicts: [
    { type: "stacking", id: a.id, existingId: b.id, zIndex: b.zIndex },
  ] } }).previewBackup(bytes), { code: "INTERNAL_ERROR" });
  await assert.rejects(client({ data: { status: "restored", added: 0, unchanged: 0 } }).restoreBackup(bytes), { code: "INTERNAL_ERROR" });
  await assert.rejects(client({ data: { status: "conflict", preview: { total: 1, added: 1, unchanged: 0, conflicts: [] } } }).restoreBackup(bytes), { code: "INTERNAL_ERROR" });
  await assert.rejects(client({ error: { code: "BACKUP_TOO_LARGE", message: "Limited" } }, 413).restoreBackup(bytes), { code: "BACKUP_TOO_LARGE" });
  assert.deepEqual(await client({ data: { status: "restored", added: 1, unchanged: 0 } }).restoreBackup(bytes), {
    status: "restored", added: 1, unchanged: 0,
  });

  const offline = createHttpNotesBackup(async () => { throw new TypeError("Network error"); });
  await assert.rejects(offline.restoreBackup(bytes), { code: "STORAGE_UNAVAILABLE" });
  await assert.rejects(offline.restoreBackup(raw("{")), { code: "INVALID_BACKUP" });
  await assert.rejects(createNotesBackupService("indexeddb").exportBackup(), { code: "STORAGE_UNAVAILABLE" });
});
