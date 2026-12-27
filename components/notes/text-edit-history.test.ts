import assert from "node:assert/strict";
import test from "node:test";
import {
  FieldHistoryManager,
  computeCutSnapshot,
  computePasteSnapshot,
  getTextEditShortcuts,
  isMacPlatform,
  normalizeTextForTarget,
  type TextEditSnapshot,
} from "./text-edit-history";

function snap(
  value: string,
  selectionStart: number = value.length,
  selectionEnd: number = selectionStart
): TextEditSnapshot {
  return {
    value,
    selectionStart,
    selectionEnd,
    selectionDirection: "none",
  };
}

test("FieldHistoryManager isolates undo/redo strictly per field", () => {
  const manager = new FieldHistoryManager();
  const fieldA = {};
  const fieldB = {};

  manager.ensure(fieldA, snap(""));
  manager.ensure(fieldB, snap(""));

  manager.markBeforeInput(fieldA, snap("", 0, 0));
  manager.recordUserInput(fieldA, snap("alpha", 5, 5), "insertFromPaste", 100);

  // Untouched fieldB cannot undo fieldA's edit.
  assert.equal(manager.canUndo(fieldA, snap("alpha")), true);
  assert.equal(manager.canUndo(fieldB, snap("")), false);
  assert.equal(manager.undo(fieldB, snap("")), null);

  // Typing in fieldB stays isolated from fieldA.
  manager.markBeforeInput(fieldB, snap("", 0, 0));
  manager.recordUserInput(fieldB, snap("beta", 4, 4), "insertFromPaste", 200);

  const undoneA = manager.undo(fieldA, snap("alpha"));
  assert.deepEqual(undoneA, snap("", 0, 0));
  assert.equal(manager.canRedo(fieldA, snap("", 0, 0)), true);
  assert.equal(manager.canUndo(fieldB, snap("beta")), true);
  assert.equal(manager.canRedo(fieldB, snap("beta")), false);

  const redoneA = manager.redo(fieldA, snap("", 0, 0));
  assert.deepEqual(redoneA, snap("alpha", 5, 5));
});

test("FieldHistoryManager coalesces rapid typing and breaks at word/pause/discrete boundaries", () => {
  const manager = new FieldHistoryManager();
  const field = {};

  manager.ensure(field, snap("", 0, 0));
  // Rapid typing of "hi"
  manager.markBeforeInput(field, snap("", 0, 0));
  manager.recordUserInput(field, snap("h", 1, 1), "insertText", 1000);
  manager.markBeforeInput(field, snap("h", 1, 1));
  manager.recordUserInput(field, snap("hi", 2, 2), "insertText", 1050);

  // Space starts a new word boundary
  manager.markBeforeInput(field, snap("hi", 2, 2));
  manager.recordUserInput(field, snap("hi ", 3, 3), "insertText", 1100);
  manager.markBeforeInput(field, snap("hi ", 3, 3));
  manager.recordUserInput(field, snap("hi !", 4, 4), "insertText", 1150);

  // First undo reverts the second word burst back to "hi"
  const step1 = manager.undo(field, snap("hi !", 4, 4));
  assert.equal(step1?.value, "hi");

  // Second undo reverts the first word burst back to ""
  const step2 = manager.undo(field, snap("hi", 2, 2));
  assert.equal(step2?.value, "");
  assert.equal(manager.canUndo(field, snap("", 0, 0)), false);

  // Redo walks forward cleanly
  assert.equal(manager.redo(field, snap("", 0, 0))?.value, "hi");
  assert.equal(manager.redo(field, snap("hi", 2, 2))?.value, "hi !");
});

test("FieldHistoryManager records discrete edits (cut/paste) and resets on external value sync", () => {
  const manager = new FieldHistoryManager();
  const field = {};

  manager.recordDiscreteEdit(field, snap("hello world", 6, 11), snap("hello ", 6, 6), 500);
  assert.equal(manager.canUndo(field, snap("hello ", 6, 6)), true);

  const undone = manager.undo(field, snap("hello ", 6, 6));
  assert.deepEqual(undone, snap("hello world", 6, 11));

  // Simulate an external prop refresh changing the value without user input.
  assert.equal(manager.canUndo(field, snap("synced from server")), false);
  assert.equal(manager.canRedo(field, snap("synced from server")), false);
});

test("computeCutSnapshot and computePasteSnapshot preserve selections and normalize newlines", () => {
  const cut = computeCutSnapshot(snap("hello world", 6, 11));
  assert.deepEqual(cut, snap("hello ", 6, 6));
  assert.equal(computeCutSnapshot(snap("hello world", 5, 5)), null);

  const pasteMulti = computePasteSnapshot(snap("ab", 1, 1), "line1\r\nline2", false);
  assert.equal(pasteMulti.snapshot.value, "aline1\nline2b");
  assert.equal(pasteMulti.snapshot.selectionStart, 12);

  const pasteSingle = computePasteSnapshot(snap("ab", 1, 1), "line1\r\nline2", true);
  assert.equal(pasteSingle.snapshot.value, "aline1 line2b");

  assert.equal(normalizeTextForTarget("a\r\nb\nc", true), "a b c");
});

test("platform shortcut formatting returns Mac and Windows/Linux labels", () => {
  assert.equal(isMacPlatform({ platform: "MacIntel" }), true);
  assert.equal(isMacPlatform({ platform: "Linux x86_64" }), false);
  assert.equal(isMacPlatform({ userAgentData: { platform: "macOS" } }), true);

  const mac = getTextEditShortcuts(true);
  assert.equal(mac.undo, "⌘Z");
  assert.equal(mac.redo, "⇧⌘Z");
  assert.equal(mac.cut, "⌘X");
  assert.equal(mac.copy, "⌘C");
  assert.equal(mac.paste, "⌘V");
  assert.equal(mac.selectAll, "⌘A");

  const win = getTextEditShortcuts(false);
  assert.equal(win.undo, "Ctrl+Z");
  assert.equal(win.redo, "Ctrl+Shift+Z");
  assert.equal(win.cut, "Ctrl+X");
  assert.equal(win.copy, "Ctrl+C");
  assert.equal(win.paste, "Ctrl+V");
  assert.equal(win.selectAll, "Ctrl+A");
});

test("moving the caret separates otherwise contiguous typing history", () => {
  const history = new FieldHistoryManager();
  const field = {};
  history.markBeforeInput(field, snap(""));
  history.recordUserInput(field, snap("a"), "insertText", 100);
  history.markBeforeInput(field, snap("a", 0));
  history.recordUserInput(field, snap("ba", 1), "insertText", 150);

  assert.deepEqual(history.undo(field, snap("ba", 1)), snap("a", 0));
  assert.deepEqual(history.undo(field, snap("a", 0)), snap(""));
});

test("computePasteSnapshot enforces code-point caps, surrogate boundaries, and preserves selection when full", () => {
  const truncated = computePasteSnapshot(snap("a".repeat(118), 118, 118), "😀😁😂", true, 120);
  assert.equal(truncated.truncated, true);
  assert.equal(truncated.noOp, false);
  assert.equal(truncated.insertedText, "😀😁");
  assert.equal(truncated.snapshot.value, "a".repeat(118) + "😀😁");
  assert.equal(truncated.snapshot.selectionStart, 118 + 4);
  assert.equal(truncated.snapshot.value.isWellFormed(), true);

  const atLimit = computePasteSnapshot(snap("a".repeat(120), 10, 10), "extra", true, 120);
  assert.equal(atLimit.noOp, true);
  assert.equal(atLimit.truncated, true);
  assert.equal(atLimit.snapshot.value, "a".repeat(120));
  assert.equal(atLimit.snapshot.selectionStart, 10);

  const legacyFull = computePasteSnapshot(snap("a".repeat(130), 2, 5), "xyz", true, 120);
  assert.equal(legacyFull.noOp, true);
  assert.equal(legacyFull.snapshot.value, "a".repeat(130));
  assert.equal(legacyFull.snapshot.selectionStart, 2);
  assert.equal(legacyFull.snapshot.selectionEnd, 5);
});

test("FieldHistoryManager treats insertReplacementText as a discrete undoable/redoable edit", () => {
  const history = new FieldHistoryManager();
  const field = {};

  history.ensure(field, snap("Note #web", 9, 9));
  history.markBeforeInput(field, snap("Note #web", 9, 9));
  history.recordUserInput(
    field,
    snap("Note #website ", 14, 14),
    "insertReplacementText",
    200
  );

  assert.equal(history.canUndo(field, snap("Note #website ", 14, 14)), true);
  const undone = history.undo(field, snap("Note #website ", 14, 14));
  assert.deepEqual(undone, snap("Note #web", 9, 9));

  assert.equal(history.canRedo(field, snap("Note #web", 9, 9)), true);
  const redone = history.redo(field, snap("Note #web", 9, 9));
  assert.deepEqual(redone, snap("Note #website ", 14, 14));
});
