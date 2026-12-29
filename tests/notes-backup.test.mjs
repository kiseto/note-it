import assert from "node:assert/strict";
import test from "node:test";

import { NOTE_LIMITS } from "../lib/contracts/notes.ts";
import { NOTES_BACKUP_MAX_BYTES } from "../lib/contracts/notes-backup.ts";
import { analyzeBackup, makeBackupExport, parseBackupBytes, validateBackupExport } from "../lib/notes-backup-validation.ts";
import { createHttpNotesBackup, createNotesBackupService } from "../lib/notes-backup.ts";
import { backupBytes, backupFile, backupFileV2, backupFileV3, backupNote, legacyBackupFile } from "./notes-backup-contract.mjs";
import { invalidCardSizes } from "./notes-storage-contract.mjs";

const a = backupNote(10);
const b = backupNote(11);
const raw = (value) => new TextEncoder().encode(value).buffer;

test("backup validation rejects malformed UTF-8 and JSON and distinguishes document errors", () => {
  const invalid = [
    [raw("{"), "INVALID_BACKUP"],
    [raw("\ufeff{}"), "INVALID_BACKUP"],
    [Uint8Array.of(0xc3, 0x28).buffer, "INVALID_BACKUP"],
    [backupBytes({ ...backupFile([]), version: 5 }), "UNSUPPORTED_VERSION"],
    [backupBytes({ ...backupFile([]), version: "1" }), "INVALID_BACKUP"],
    [backupBytes({ ...backupFile([]), other: [] }), "INVALID_BACKUP"],
    [backupBytes({ format: "note-it-backup", version: 1 }), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, updatedAt: undefined }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, other: 0 }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, priority: undefined }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, date: undefined }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, status: undefined }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, checklist: undefined }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, status: null, priority: "high" }])), "INVALID_BACKUP"],
    [backupBytes(backupFile([{ ...a, date: "2026-02-29" }])), "INVALID_BACKUP"],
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

test("v1 and v2 retain their strict fields and normalize to v4", () => {
  const notes = ["todo", "in_progress", "done"].map((status, index) => backupNote(index, { status }));
  const legacy = legacyBackupFile(notes);
  const parsed = parseBackupBytes(backupBytes(legacy));
  assert.deepEqual(parsed, backupFile(notes));
  assert.equal(analyzeBackup(parsed.notes, notes, new Set()).preview.unchanged, notes.length);
  for (const changed of [
    { priority: "medium" }, { date: "2024-02-29" }, { status: null },
  ]) {
    const stored = [{ ...notes[0], ...changed }, ...notes.slice(1)];
    const { preview } = analyzeBackup(parsed.notes, stored, new Set());
    assert.equal(preview.unchanged, 2);
    assert.deepEqual(preview.conflicts, [{ type: "id", id: notes[0].id }]);
  }
  for (const fields of [{ priority: null }, { date: null }, { checklist: [] }, { other: 0 }, { status: null }, { status: undefined }]) {
    const invalid = { ...legacy, notes: [{ ...legacy.notes[0], ...fields }] };
    assert.throws(() => parseBackupBytes(backupBytes(invalid)), { code: "INVALID_BACKUP" });
  }

  const v2Notes = [backupNote(1, { status: null, date: "2024-02-29" }), backupNote(2, { priority: "medium" })];
  const v2 = backupFileV2(v2Notes);
  assert.deepEqual(parseBackupBytes(backupBytes(v2)), backupFile(v2Notes));
  for (const fields of [{ checklist: [] }, { status: null, priority: "high" }, { other: 0 }]) {
    assert.throws(() => parseBackupBytes(backupBytes({ ...v2, notes: [{ ...v2.notes[0], ...fields }] })),
      { code: "INVALID_BACKUP" });
  }
});

test("v3 and v4 enforce checklist field and Unicode bounds and canonicalize item IDs", () => {
  const item = { id: "abcdef00-1234-4567-89ab-0123456789ab", text: "🎵".repeat(NOTE_LIMITS.checklistItemLength), checked: true };
  const checklist = [item, { ...item, id: b.id, text: "Second", checked: false }];
  const exported = backupFile([{ ...a, checklist }]);
  const incoming = { ...a, checklist: [{ ...item, id: item.id.toUpperCase() }, checklist[1]] };
  assert.deepEqual(makeBackupExport([{ ...a, checklist }]), exported);
  for (const makeFile of [backupFileV3, backupFile]) {
    assert.deepEqual(parseBackupBytes(backupBytes(makeFile([incoming]))), exported);
  }
  assert.throws(() => validateBackupExport(backupFile([incoming])), { code: "INVALID_BACKUP" });

  for (const invalid of [
    null, {}, [item, { ...item, id: item.id.toUpperCase() }],
    [item, { ...item, id: "invalid" }],
    [{ ...item, other: 0 }], [{ ...item, checked: 1 }], [{ ...item, checked: undefined }],
    [{ ...item, text: " \t\n" }], [{ ...item, text: "\ud800" }], [{ ...item, text: "a\0b" }],
    [{ ...item, text: item.text + "a" }],
    Array.from({ length: NOTE_LIMITS.checklistMaxItems + 1 }, (_, index) => ({
      ...item, id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    })),
  ]) {
    assert.throws(() => parseBackupBytes(backupBytes(backupFile([{ ...a, checklist: invalid }]))),
      { code: "INVALID_BACKUP" });
  }
});

test("legacy backups reject card-size fields and v4 requires all three with exact bounds", () => {
  const { widthMin, widthMax, heightMin, heightMax } = NOTE_LIMITS;
  for (const makeFile of [legacyBackupFile, backupFileV2, backupFileV3]) {
    const document = makeFile([a]);
    assert.deepEqual(parseBackupBytes(backupBytes(document)), backupFile([a]));
    for (const field of Object.keys(invalidCardSizes)) {
      const invalid = { ...document, notes: [{ ...document.notes[0], [field]: a[field] }] };
      assert.throws(() => parseBackupBytes(backupBytes(invalid)), { code: "INVALID_BACKUP" });
    }
    assert.throws(() => validateBackupExport(document), { code: "UNSUPPORTED_VERSION" });
  }

  for (const [field, values] of Object.entries(invalidCardSizes)) {
    for (const value of [...values, undefined]) {
      const bytes = backupBytes(backupFile([{ ...a, [field]: value }]));
      assert.throws(() => parseBackupBytes(bytes), { code: "INVALID_BACKUP" });
    }
  }
  const sized = [
    { ...a, width: widthMin, height: heightMax, isMinimized: true },
    { ...b, width: widthMax, height: heightMin, isMinimized: false },
  ];
  assert.deepEqual(parseBackupBytes(backupBytes(backupFile(sized))), backupFile(sized));
  assert.deepEqual(makeBackupExport([...sized]), backupFile(sized));
});

test("confirmed export rejects invalid existing records and compact UTF-8 over the byte limit", () => {
  const plain = { ...a, status: null, date: "2024-02-29" };
  const task = { ...b, priority: "high", date: "0001-01-01" };
  assert.deepEqual(makeBackupExport([task, plain]), backupFile([plain, task]));
  assert.deepEqual(parseBackupBytes(backupBytes(backupFile([plain, task]))), backupFile([plain, task]));
  assert.throws(() => makeBackupExport([{ ...plain, priority: "low" }]), { code: "INTERNAL_ERROR" });
  assert.throws(() => makeBackupExport([{ ...a, zIndex: Number.MAX_SAFE_INTEGER + 1 }]), { code: "INTERNAL_ERROR" });
  const largeText = "🎵".repeat(10000);
  const rows = Array.from({ length: 420 }, (_, i) => backupNote(i, { content: largeText }));
  assert.throws(() => makeBackupExport(rows), { code: "BACKUP_TOO_LARGE" });
});

test("conflict comparison checks every persisted field after ID normalization", () => {
  for (const patch of [
    { title: "Other" }, { content: "" }, { color: "peach" }, { status: "todo" },
    { priority: "low" }, { date: "2024-02-29" }, { x: 0 }, { y: 1 },
    { width: 360 }, { height: 480 }, { isMinimized: true },
    { zIndex: b.zIndex }, { createdAt: a.updatedAt }, { updatedAt: a.createdAt },
  ]) {
    const { preview } = analyzeBackup([{ ...a, ...patch }], [a, b], new Set());
    assert.deepEqual(preview.conflicts, [{ type: "id", id: a.id }]);
  }
  assert.equal(analyzeBackup([a], [{ ...a, id: a.id.toUpperCase() }], new Set()).preview.unchanged, 1);
});

test("backup comparison uses checklist item values and order", () => {
  const first = { id: a.id, text: "First", checked: false };
  const second = { id: b.id, text: "Second", checked: true };
  const stored = { ...a, checklist: [first, second] };
  const compare = (checklist) => analyzeBackup([{ ...stored, checklist }], [stored], new Set()).preview;
  assert.deepEqual(compare(structuredClone(stored.checklist)), { total: 1, added: 0, unchanged: 1, conflicts: [] });
  for (const checklist of [
    [], [second, first], [{ ...first, text: "Changed" }, second],
    [{ ...first, checked: true }, second], [{ ...first, id: backupNote(1).id }, second],
  ]) {
    assert.deepEqual(compare(checklist), { total: 1, added: 0, unchanged: 0, conflicts: [{ type: "id", id: a.id }] });
  }
});

test("backup HTTP sends original bytes and rejects false confirmation responses", async () => {
  const bytes = raw(JSON.stringify(legacyBackupFile([a]), null, 2));
  const client = (body, status = 200) => createHttpNotesBackup(async (path, init) => {
    assert.equal(init.cache, "no-store");
    if (init.method === "POST") {
      assert.match(path, /^\/api\/notes\/backup\?mode=(preview|restore)$/);
      assert.deepEqual(init.body, bytes);
    }
    return new Response(JSON.stringify(body), { status });
  });
  await assert.rejects(client({ data: backupFile([b, a]) }).exportBackup(), { code: "INTERNAL_ERROR" });
  await assert.rejects(client({ data: legacyBackupFile([a]) }).exportBackup(), { code: "INTERNAL_ERROR" });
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
