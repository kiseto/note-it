import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { NOTE_LIMITS } from "../lib/contracts/notes.ts";
import { PRIORITY_REQUIRES_STATUS_MESSAGE } from "../lib/contracts/notes-validation.ts";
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
  assert.deepEqual(created.checklist, []);
  assert.deepEqual([created.width, created.height, created.isMinimized], [null, null, false]);
  assert.deepEqual(
    [created.title, created.content, created.color, created.status, created.priority, created.date, created.x, created.y],
    ["", "", "yellow", null, null, null, 0, 0],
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

export async function verifyNoteMetadata(first, second = first) {
  const id = randomUUID();
  const priorityError = {
    code: "VALIDATION_ERROR",
    fieldErrors: { priority: [PRIORITY_REQUIRES_STATUS_MESSAGE] },
  };
  await assert.rejects(() => first.createNote({ id, priority: "high" }), priorityError);
  await assert.rejects(() => first.createNote({ id, status: null, priority: "high" }), priorityError);
  const dateError = {
    code: "VALIDATION_ERROR",
    fieldErrors: { date: ["Enter a valid calendar date in YYYY-MM-DD format."] },
  };
  await assert.rejects(() => first.createNote({ id, date: "2026-02-29" }), dateError);
  const plain = await first.createNote({ id, status: null, priority: null, date: null });
  assert.deepEqual([plain.status, plain.priority, plain.date], [null, null, null]);
  await assert.rejects(() => second.updateNote(id, { priority: "high", title: "Rejected edit" }), priorityError);
  assert.deepEqual((await second.listNotes()).find((note) => note.id === id), plain);

  const dated = await first.updateNote(id, { date: "2024-02-29" });
  assert.deepEqual([dated.status, dated.priority, dated.date], [null, null, "2024-02-29"]);
  await assert.rejects(() => second.updateNote(id, { date: "2026-02-29" }), dateError);
  const task = await second.updateNote(id, { status: "todo", priority: "low" });
  assert.deepEqual([task.status, task.priority, task.date], ["todo", "low", "2024-02-29"]);
  const prioritized = await first.updateNote(id, { priority: "high" });
  assert.deepEqual([prioritized.status, prioritized.priority, prioritized.date], ["todo", "high", "2024-02-29"]);
  const done = await second.updateNote(id, { status: "done" });
  assert.deepEqual([done.status, done.priority, done.date], ["done", "high", "2024-02-29"]);
  await assert.rejects(() => first.updateNote(id, { status: null, priority: "medium" }), priorityError);
  assert.deepEqual((await first.listNotes()).find((note) => note.id === id), done);

  const clearedStatus = await first.updateNote(id, { status: null });
  assert.deepEqual([clearedStatus.status, clearedStatus.priority, clearedStatus.date], [null, null, "2024-02-29"]);
  await assert.rejects(() => second.updateNote(id, { priority: "low" }), priorityError);
  const readded = await second.updateNote(id, { status: "in_progress", priority: "medium", date: null });
  assert.deepEqual([readded.status, readded.priority, readded.date], ["in_progress", "medium", null]);
  const clearedPriority = await first.updateNote(id, { priority: null });
  assert.deepEqual([clearedPriority.status, clearedPriority.priority, clearedPriority.date], ["in_progress", null, null]);

  const [cleared, racingPriority] = await Promise.allSettled([
    first.updateNote(id, { status: null, priority: null }),
    second.updateNote(id, { priority: "high" }),
  ]);
  assert.equal(cleared.status, "fulfilled");
  assert.deepEqual([cleared.value.status, cleared.value.priority, cleared.value.date], [null, null, null]);
  if (racingPriority.status === "rejected") {
    assert.equal(racingPriority.reason.code, priorityError.code);
    assert.deepEqual(racingPriority.reason.fieldErrors, priorityError.fieldErrors);
  }
  const final = (await second.listNotes()).find((note) => note.id === id);
  assert.deepEqual([final.status, final.priority, final.date], [null, null, null]);
}

export async function verifyNoteChecklist(first, second = first) {
  const id = randomUUID();
  const item = { id: "ABCDEF00-1234-4567-89AB-0123456789AB", text: "First", checked: false };
  const other = { id: randomUUID(), text: "Second", checked: true };
  const canonical = { ...item, id: item.id.toLowerCase() };
  const invalidChecklists = [
    [item, canonical],
    [{ ...item, text: " \n\t" }],
    [{ ...item, text: "x".repeat(NOTE_LIMITS.checklistItemLength + 1) }],
    Array.from({ length: NOTE_LIMITS.checklistMaxItems + 1 }, () => ({ ...item, id: randomUUID() })),
  ];
  const rejectChecklist = (error) => error.code === "VALIDATION_ERROR" && error.fieldErrors.checklist?.length > 0;
  for (const checklist of invalidChecklists) {
    await assert.rejects(() => first.createNote({ id, checklist }), rejectChecklist);
  }

  const created = await first.createNote({ id, status: "todo", priority: "medium", checklist: [item, other] });
  assert.deepEqual(created.checklist, [canonical, other]);
  assert.deepEqual([created.status, created.priority], ["todo", "medium"]);
  for (const checklist of invalidChecklists) {
    await assert.rejects(() => second.updateNote(id, { checklist }), rejectChecklist);
  }
  assert.deepEqual((await second.listNotes()).find((note) => note.id === id), created);

  const reordered = await second.updateNote(id, { checklist: [other, item] });
  assert.deepEqual(reordered.checklist, [other, canonical]);
  assert.deepEqual([reordered.status, reordered.priority], ["todo", "medium"]);
  const toggledItems = [other, { ...canonical, checked: true }];
  const toggled = await first.updateNote(id, { checklist: toggledItems });
  assert.deepEqual(toggled.checklist, toggledItems);
  assert.deepEqual([toggled.status, toggled.priority], ["todo", "medium"]);

  const done = await second.updateNote(id, { status: "done" });
  assert.deepEqual(done.checklist, toggledItems);
  const statusCleared = await first.updateNote(id, { status: null });
  assert.deepEqual([statusCleared.status, statusCleared.priority, statusCleared.checklist], [null, null, toggledItems]);
  const checkedWithoutStatus = await second.updateNote(id, { checklist: [canonical] });
  assert.deepEqual([checkedWithoutStatus.status, checkedWithoutStatus.priority], [null, null]);
  await first.updateNote(id, { status: "in_progress", priority: "high" });
  const cleared = await second.updateNote(id, { checklist: [] });
  assert.deepEqual([cleared.status, cleared.priority, cleared.checklist], ["in_progress", "high", []]);
  assert.deepEqual((await first.listNotes()).find((note) => note.id === id), cleared);
}

export const invalidCardSizes = {
  width: [NOTE_LIMITS.widthMin - 1, NOTE_LIMITS.widthMax + 1, NOTE_LIMITS.widthMin + 0.5, "320"],
  height: [NOTE_LIMITS.heightMin - 1, NOTE_LIMITS.heightMax + 1, NOTE_LIMITS.heightMin + 0.5, "240"],
  isMinimized: [0, "true", null],
};

export async function verifyNoteCardSize(first, second = first) {
  const id = randomUUID();
  const { widthMin, widthMax, heightMin, heightMax } = NOTE_LIMITS;
  const size = { width: widthMin, height: heightMax, isMinimized: true };
  const metadata = {
    status: "todo", priority: "high", date: "2024-02-29",
    checklist: [{ id: randomUUID(), text: "Keep checklist", checked: true }],
  };

  for (const [field, values] of Object.entries(invalidCardSizes)) {
    for (const value of values) {
      await assert.rejects(() => first.createNote({ id, [field]: value }), (error) =>
        error.code === "VALIDATION_ERROR" && error.fieldErrors?.[field]?.length === 1);
    }
  }
  const created = await first.createNote({ id, ...metadata, ...size });
  assert.deepEqual([created.width, created.height, created.isMinimized], [widthMin, heightMax, true]);
  for (const [field, values] of Object.entries(invalidCardSizes)) {
    for (const value of values) {
      await assert.rejects(() => second.updateNote(id, { [field]: value }), (error) =>
        error.code === "VALIDATION_ERROR" && error.fieldErrors?.[field]?.length === 1);
    }
  }
  assert.deepEqual((await second.listNotes()).find((note) => note.id === id), created);

  for (const patch of [
    { isMinimized: false }, { width: widthMax }, { height: heightMin }, { isMinimized: true },
    { width: null }, { width: widthMin }, { height: null }, { height: heightMax },
    { width: null, height: null }, { isMinimized: false },
  ]) {
    Object.assign(size, patch);
    const updated = await second.updateNote(id, patch);
    assert.deepEqual(updated, { ...created, ...size, updatedAt: updated.updatedAt });
    assert.deepEqual((await first.listNotes()).find((note) => note.id === id), updated);
  }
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
