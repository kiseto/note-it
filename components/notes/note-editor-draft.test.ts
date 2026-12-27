import assert from "node:assert/strict";
import { test } from "node:test";

import { NOTE_DEFAULTS, type NoteDTO } from "../../lib/contracts/notes";
import {
  applyChecklistDraftChange,
  resolveNoteEditorDraft,
} from "./note-editor-draft";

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

test("checklist draft drops blank rows on save, tracks changes, and blocks invalid items without losing draft text", () => {
  const itemA = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    text: "Review mobile layout",
    checked: false,
  };
  const itemB = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
    text: "   ",
    checked: false,
  };

  // Adding a blank draft row alone does not emit a checklist patch
  const blankOnly = resolveNoteEditorDraft(initial, { checklist: [itemB] });
  assert.equal(blankOnly.checklistValid, true);
  assert.equal(blankOnly.checklistEdited, false);
  assert.deepEqual(blankOnly.patch, {});

  // Adding a valid row alongside a blank row drops only the blank row
  const withValidAndBlank = resolveNoteEditorDraft(initial, {
    title: "Website refresh",
    checklist: [itemA, itemB],
  });
  assert.equal(withValidAndBlank.checklistValid, true);
  assert.equal(withValidAndBlank.checklistEdited, true);
  assert.deepEqual(withValidAndBlank.patch, {
    title: "Website refresh",
    checklist: [itemA],
  });

  // Clearing an existing item drops it on save
  const noteWithItem = { ...initial, checklist: [itemA] };
  const cleared = resolveNoteEditorDraft(noteWithItem, {
    checklist: [{ ...itemA, text: "   " }],
  });
  assert.equal(cleared.checklistValid, true);
  assert.equal(cleared.checklistEdited, true);
  assert.deepEqual(cleared.patch, { checklist: [] });

  // Over-limit item blocks save honestly without losing draft text
  const tooLong = resolveNoteEditorDraft(initial, {
    checklist: [{ ...itemA, text: "a".repeat(201) }],
  });
  assert.equal(tooLong.checklistValid, false);
  assert.equal(tooLong.checklistIssue, "length");
  assert.equal(tooLong.checklist[0].text.length, 201);
  assert.deepEqual(tooLong.patch, {});

  // 200 astral emoji code points remain valid (matching Zod 4)
  const emoji200 = resolveNoteEditorDraft(initial, {
    checklist: [{ ...itemA, text: "😀".repeat(200) }],
  });
  assert.equal(emoji200.checklistValid, true);
  assert.equal(emoji200.checklistEdited, true);
  assert.equal(emoji200.patch.checklist?.length, 1);

  // NUL character blocks save
  const withNul = resolveNoteEditorDraft(initial, {
    checklist: [{ ...itemA, text: "bad\0item" }],
  });
  assert.equal(withNul.checklistValid, false);
  assert.equal(withNul.checklistIssue, "invalid_text");
  assert.deepEqual(withNul.patch, {});
});

test("blank-only checklist draft does not overwrite remote cross-tab checklist updates on title save", () => {
  const itemA = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    text: "Existing item",
    checked: false,
  };
  const itemB = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
    text: "Saved in tab B",
    checked: false,
  };
  const blankRow = {
    id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc3",
    text: "   ",
    checked: false,
  };

  // Tab A started from [itemA], added a whitespace-only row, then Tab B saved [itemA, itemB].
  const refreshedFromTabB: NoteDTO = {
    ...initial,
    checklist: [itemA, itemB],
  };
  const resolved = resolveNoteEditorDraft(refreshedFromTabB, {
    title: "Updated title in tab A",
    checklist: [itemA, blankRow],
    checklistBaseline: [itemA],
  });

  assert.equal(resolved.checklistValid, true);
  assert.equal(resolved.checklistEdited, false);
  assert.deepEqual(resolved.patch, { title: "Updated title in tab A" });
  assert.deepEqual(resolved.checklist, [itemA, itemB, blankRow]);
});

test("reverting a checklist edit to match the current saved checklist resets baseline so later remote additions survive", () => {
  const row1Initial = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    text: "Row 1 initial",
    checked: false,
  };
  const row1TabA = { ...row1Initial, text: "Row 1 local draft" };
  const row1TabB = { ...row1Initial, text: "Row 1 from tab B" };
  const row2TabB = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
    text: "Row 2 added in tab B",
    checked: false,
  };
  const blankRow = {
    id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc3",
    text: "   ",
    checked: false,
  };

  // 1. Tab A edits row 1 locally while saved checklist is [row1Initial].
  let draft = applyChecklistDraftChange({}, [row1TabA], [row1Initial]);
  assert.deepEqual(draft.checklistBaseline, [row1Initial]);

  // 2. Tab B saves [row1TabB]. Tab A edits row 1 to match [row1TabB].
  draft = applyChecklistDraftChange(draft, [row1TabB], [row1TabB]);
  assert.equal(draft.checklist, undefined);
  assert.equal(draft.checklistBaseline, undefined);

  // 3. Tab B then adds row2TabB -> saved checklist is [row1TabB, row2TabB].
  // Tab A saves a title-only change -> must NOT overwrite [row1TabB, row2TabB].
  const refreshedAfterRow2: NoteDTO = {
    ...initial,
    checklist: [row1TabB, row2TabB],
  };
  const resolvedVerbatim = resolveNoteEditorDraft(refreshedAfterRow2, {
    ...draft,
    title: "Title only",
  });
  assert.equal(resolvedVerbatim.checklistEdited, false);
  assert.deepEqual(resolvedVerbatim.patch, { title: "Title only" });
  assert.deepEqual(resolvedVerbatim.checklist, [row1TabB, row2TabB]);

  // Same check when Tab A also retains a blank draft row while matching [row1TabB].
  let draftWithBlank = applyChecklistDraftChange({}, [row1TabA, blankRow], [row1Initial]);
  draftWithBlank = applyChecklistDraftChange(draftWithBlank, [row1TabB, blankRow], [row1TabB]);
  assert.deepEqual(draftWithBlank.checklistBaseline, [row1TabB]);
  const resolvedWithBlank = resolveNoteEditorDraft(refreshedAfterRow2, {
    ...draftWithBlank,
    title: "Title only with blank",
  });
  assert.equal(resolvedWithBlank.checklistEdited, false);
  assert.deepEqual(resolvedWithBlank.patch, { title: "Title only with blank" });
  assert.deepEqual(resolvedWithBlank.checklist, [row1TabB, row2TabB, blankRow]);
});
