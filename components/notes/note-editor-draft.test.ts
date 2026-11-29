import assert from "node:assert/strict";
import { test } from "node:test";

import { NOTE_DEFAULTS, type NoteDTO } from "../../lib/contracts/notes";
import { resolveNoteEditorDraft } from "./note-editor-draft";

const initial: NoteDTO = {
  ...NOTE_DEFAULTS,
  id: "11111111-1111-4111-8111-111111111111",
  title: "Original",
  x: 1,
  y: 2,
  zIndex: 1,
  createdAt: "2026-11-24T09:00:00.000Z",
  updatedAt: "2026-11-24T09:00:00.000Z",
};

test("a content-only draft follows refreshed untouched title and position without overwriting them", () => {
  const draft = { content: "Edited in the dialog" };
  assert.equal(resolveNoteEditorDraft(initial, draft).title, "Original");

  const refreshed = { ...initial, title: "Updated elsewhere", x: 7, y: 9 };
  const editor = resolveNoteEditorDraft(refreshed, draft);
  assert.deepEqual([editor.title, editor.xInput, editor.yInput], ["Updated elsewhere", "7", "9"]);
  assert.deepEqual(editor.patch, { content: "Edited in the dialog" });
});

test("an edited coordinate pairs with the latest untouched coordinate", () => {
  const refreshed = { ...initial, title: "New title", y: 9 };
  const editor = resolveNoteEditorDraft(refreshed, { title: "", x: "4096" });
  assert.equal(editor.positionValid, true);
  assert.deepEqual(editor.patch, { title: "", x: 4096, y: 9 });

  const invalid = resolveNoteEditorDraft(refreshed, { x: "" });
  assert.equal(invalid.positionValid, false);
  assert.deepEqual(invalid.patch, {});
});
