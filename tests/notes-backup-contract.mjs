import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export function backupNote(zIndex, fields = {}) {
  return {
    id: randomUUID(), title: "Synthetic 🗒️", content: "Line one\nLine two", color: "sage",
    status: "in_progress", priority: null, date: null, x: 4096, y: 0, zIndex,
    createdAt: "2000-02-29T00:00:00.123Z", updatedAt: "2026-11-28T12:00:00.987Z",
    ...fields,
  };
}

export function backupFile(notes) {
  return { format: "note-it-backup", version: 2, notes };
}

export function legacyBackupFile(notes) {
  return {
    format: "note-it-backup",
    version: 1,
    notes: notes.map(({ id, title, content, color, status, x, y, zIndex, createdAt, updatedAt }) =>
      ({ id, title, content, color, status, x, y, zIndex, createdAt, updatedAt })),
  };
}

export function backupBytes(value) {
  return new TextEncoder().encode(JSON.stringify(value)).buffer;
}

export async function verifyNotesBackup(service, concurrent = service) {
  const initial = await service.exportBackup();
  const base = initial.notes.length ? Math.min(...initial.notes.map((note) => note.zIndex)) : 0;
  const low = backupNote(base - 2, { status: "todo", title: "🎵".repeat(120), content: "🌱".repeat(10000) });
  const high = backupNote(base - 1, {
    color: "lavender", status: "done", priority: "high", date: "2024-02-29", x: 0, y: 4096,
    createdAt: "0000-02-29T00:00:00.123Z", updatedAt: "0001-01-01T00:00:00.987Z",
  });
  const legacy = backupBytes(legacyBackupFile([{ ...low, id: low.id.toUpperCase() }]));

  assert.deepEqual(await service.previewBackup(legacy), { total: 1, added: 1, unchanged: 0, conflicts: [] });
  assert.deepEqual(await service.exportBackup(), initial);
  assert.deepEqual(await service.restoreBackup(legacy), { status: "restored", added: 1, unchanged: 0 });
  assert.deepEqual(await concurrent.previewBackup(legacy), { total: 1, added: 0, unchanged: 1, conflicts: [] });
  assert.deepEqual(await concurrent.restoreBackup(legacy), { status: "restored", added: 0, unchanged: 1 });

  const incoming = backupBytes(backupFile([high, low]));
  assert.deepEqual(await service.previewBackup(incoming), { total: 2, added: 1, unchanged: 1, conflicts: [] });
  assert.deepEqual(await service.restoreBackup(incoming), { status: "restored", added: 1, unchanged: 1 });
  const exported = await concurrent.exportBackup();
  assert.deepEqual(exported, backupFile([low, high, ...initial.notes]));
  assert.deepEqual(await service.restoreBackup(backupBytes(exported)), {
    status: "restored", added: 0, unchanged: exported.notes.length,
  });
  assert.deepEqual(await service.restoreBackup(backupBytes(backupFile([]))), {
    status: "restored", added: 0, unchanged: 0,
  });

  const addition = backupNote(base - 3);
  const idConflict = { ...low, id: low.id.toUpperCase(), zIndex: high.zIndex };
  const stackConflict = backupNote(low.zIndex);
  const conflicting = backupBytes(backupFile([idConflict, stackConflict, addition]));
  const preview = {
    total: 3, added: 1, unchanged: 0,
    conflicts: [
      { type: "id", id: low.id },
      { type: "stacking", id: stackConflict.id, existingId: low.id, zIndex: low.zIndex },
    ],
  };
  assert.deepEqual(await service.previewBackup(conflicting), preview);
  assert.deepEqual(await service.restoreBackup(conflicting), { status: "conflict", preview });
  assert.deepEqual(await service.exportBackup(), exported);

  const alternate = { ...addition, content: "Competing synthetic write" };
  const [first, second] = await Promise.all([
    service.restoreBackup(backupBytes(backupFile([addition]))),
    concurrent.restoreBackup(backupBytes(backupFile([alternate]))),
  ]);
  assert.deepEqual([first.status, second.status].sort(), ["conflict", "restored"]);
  const confirmed = first.status === "restored" ? addition : alternate;
  assert.deepEqual((await service.exportBackup()).notes[0], confirmed);
  return confirmed;
}
