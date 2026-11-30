import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { backupBytes, backupFile, backupNote } from "./notes-backup-contract.mjs";

export async function verifyNotesStorage(first, second = first) {
  const [a, b, missing] = Array.from({ length: 3 }, () => randomUUID());
  const fixtures = new Set([a, b]);

  for (const fields of [{ title: "\0" }, { content: "\ud800" }, { x: 1 }, { x: 4097, y: 1 }, { color: "red" }]) {
    await assert.rejects(() => first.createNote({ id: a, ...fields }), { code: "VALIDATION_ERROR" });
  }
  await assert.rejects(() => first.updateNote(a, {}), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => first.updateNote(missing, { title: "Missing fixture" }), { code: "NOT_FOUND" });
  await assert.rejects(() => first.createNote({ id: "invalid" }), { code: "BAD_REQUEST" });

  const [created, replay, another] = await Promise.all([
    first.createNote({ id: a }),
    second.createNote({ id: a.toUpperCase() }),
    second.createNote({ id: b, title: "Second fixture" }),
  ]);
  assert.deepEqual(replay, created);
  assert.equal(created.id, a);
  assert.deepEqual(
    [created.title, created.content, created.color, created.status, created.x, created.y],
    ["", "", "yellow", "todo", 0, 0],
  );
  assert.notEqual(created.zIndex, another.zIndex);
  assert.equal(new Date(created.createdAt).toISOString(), created.createdAt);

  const [movement, , raised] = await Promise.all([
    first.updateNote(a, { x: 4096, y: 18, bringToFront: true }),
    second.updateNote(a, { title: "Edited", color: "sage", status: "done" }),
    second.updateNote(b, { bringToFront: true }),
  ]);
  assert.ok(movement.zIndex > Math.max(created.zIndex, another.zIndex));
  assert.ok(raised.zIndex > Math.max(created.zIndex, another.zIndex));
  assert.notEqual(movement.zIndex, raised.zIndex);

  const [latest, other] = await Promise.all([
    first.createNote({ id: a, title: "Ignored on replay" }),
    second.updateNote(b, { content: "Keeps stack position" }),
  ]);
  assert.deepEqual(
    [latest.title, latest.color, latest.status, latest.x, latest.y, latest.zIndex, latest.createdAt],
    ["Edited", "sage", "done", 4096, 18, movement.zIndex, created.createdAt],
  );
  assert.ok(latest.updatedAt >= created.updatedAt);
  assert.equal(other.zIndex, raised.zIndex);

  const listed = await first.listNotes();
  assert.deepEqual(
    listed.filter((note) => fixtures.has(note.id)),
    [latest, other].sort((left, right) => left.zIndex - right.zIndex),
  );

  return latest;
}

export async function verifyNotesDeletion(first, backup, second = first, otherBackup = backup) {
  await assert.rejects(() => first.deleteNote("invalid"), { code: "BAD_REQUEST" });
  const id = randomUUID();
  const note = await first.createNote({ id, title: "Synthetic note", content: "Removed by DELETE" });
  const addition = backupNote(17000);
  const bytes = backupBytes(backupFile([{ ...note, id: id.toUpperCase() }, addition]));
  assert.deepEqual(await backup.previewBackup(bytes), { total: 2, added: 1, unchanged: 1, conflicts: [] });

  const update = await second.updateNote(id, { title: "Edited first", bringToFront: true });
  assert.equal(update.title, "Edited first");
  await Promise.all([first.deleteNote(id.toUpperCase()), second.deleteNote(id)]);
  await assert.rejects(() => second.createNote({ id }), { code: "NOTE_DELETED" });
  for (const patch of [{ title: "Late PATCH" }, { bringToFront: true }]) {
    await assert.rejects(() => second.updateNote(id, patch), { code: "NOTE_DELETED" });
  }

  const conflict = { total: 2, added: 1, unchanged: 0, conflicts: [{ type: "id", id }] };
  assert.deepEqual(await otherBackup.previewBackup(bytes), conflict);
  assert.deepEqual(await otherBackup.restoreBackup(bytes), { status: "conflict", preview: conflict });

  const absent = randomUUID();
  await assert.rejects(() => second.updateNote(absent, { title: "Never created" }), { code: "NOT_FOUND" });
  await first.deleteNote(absent);
  await assert.rejects(() => second.createNote({ id: absent.toUpperCase() }), { code: "NOTE_DELETED" });
  await assert.rejects(() => second.updateNote(absent, { title: "Retired before create" }), { code: "NOTE_DELETED" });

  const racing = backupNote(17001);
  const [, restore] = await Promise.all([
    first.deleteNote(racing.id),
    otherBackup.restoreBackup(backupBytes(backupFile([racing]))),
  ]);
  // Either transaction can commit first. The UUID must end up retired in both orders.
  if (restore.status === "restored") {
    assert.deepEqual(restore, { status: "restored", added: 1, unchanged: 0 });
  } else {
    assert.deepEqual(restore.preview.conflicts, [{ type: "id", id: racing.id }]);
  }

  const restoredFirst = backupNote(17002);
  assert.deepEqual(await backup.restoreBackup(backupBytes(backupFile([restoredFirst]))),
    { status: "restored", added: 1, unchanged: 0 });
  await second.deleteNote(restoredFirst.id);

  const concurrent = randomUUID();
  const [create, concurrentDelete] = await Promise.allSettled([
    second.createNote({ id: concurrent }),
    first.deleteNote(concurrent),
  ]);
  assert.equal(concurrentDelete.status, "fulfilled");
  if (create.status === "rejected") assert.equal(create.reason.code, "NOTE_DELETED");

  const edited = await first.createNote({ id: randomUUID() });
  const [patch, removed] = await Promise.allSettled([
    second.updateNote(edited.id, { title: "Concurrent edit" }),
    first.deleteNote(edited.id),
  ]);
  assert.equal(removed.status, "fulfilled");
  if (patch.status === "rejected") assert.equal(patch.reason.code, "NOTE_DELETED");
  const retired = new Set([id, absent, racing.id, restoredFirst.id, concurrent, edited.id]);
  for (const key of retired) await assert.rejects(() => second.createNote({ id: key }), { code: "NOTE_DELETED" });
  for (const snapshot of [await second.listNotes(), (await otherBackup.exportBackup()).notes]) {
    assert.ok(snapshot.every((row) => !retired.has(row.id) && row.id !== addition.id));
  }
  return note;
}
