import assert from "node:assert/strict";
import test from "node:test";
import {
  AUTOSAVE_BACKUP_BEATS,
  AUTOSAVE_BACKUP_KEY_TIMES,
  AUTOSAVE_BACKUP_LOOP_DURATION_S,
  AUTOSAVE_NOTE_IDS,
  FINAL_YELLOW_BODY,
  INITIAL_YELLOW_BODY,
  RESTORE_PREVIEW_COUNTS,
  SYNTHETIC_BACKUP_FILENAME,
  TYPED_REMINDER_SUFFIX,
  computeCanvasNoteRects,
  getAutosaveBackupBeatAtTime,
  getTypedReminderAtProgress,
  planAutosaveBackupChoreography,
  rectsOverlap,
  type AutosaveBackupGeometryInput,
} from "./autosave-backup-motion";

test("Autosave & Backup timeline spans 13–15s contiguously with deterministic autosave, reload, export, fresh workspace, and restore phases", () => {
  assert.ok(
    AUTOSAVE_BACKUP_LOOP_DURATION_S >= 13 &&
      AUTOSAVE_BACKUP_LOOP_DURATION_S <= 15,
    `Expected loop duration in [13, 15]s, got ${AUTOSAVE_BACKUP_LOOP_DURATION_S}`
  );
  assert.equal(AUTOSAVE_BACKUP_BEATS[0].start, 0);
  assert.equal(
    AUTOSAVE_BACKUP_BEATS[AUTOSAVE_BACKUP_BEATS.length - 1].end,
    AUTOSAVE_BACKUP_LOOP_DURATION_S
  );

  for (let i = 1; i < AUTOSAVE_BACKUP_BEATS.length; i++) {
    assert.equal(
      AUTOSAVE_BACKUP_BEATS[i].start,
      AUTOSAVE_BACKUP_BEATS[i - 1].end,
      `Beat ${AUTOSAVE_BACKUP_BEATS[i].phase} must start immediately after ${AUTOSAVE_BACKUP_BEATS[i - 1].phase}`
    );
    assert.ok(AUTOSAVE_BACKUP_BEATS[i].end > AUTOSAVE_BACKUP_BEATS[i].start);
  }

  // Starts with 3 notes in current workspace, idle save state, closed dialog
  const start = getAutosaveBackupBeatAtTime(0.1);
  assert.equal(start.phase, "canvas-rest");
  assert.equal(start.cursorMode, "pointer");
  assert.equal(start.workspaceContext, "current");
  assert.equal(start.noteCount, 3);
  assert.equal(start.saveStatus, "idle");
  assert.equal(start.dialogView, "closed");
  assert.equal(start.notesPresent, true);

  // Focus & typing triggers text cursor, caret, and automatic Saving…
  const typing = getAutosaveBackupBeatAtTime(1.65);
  assert.equal(typing.phase, "type-reminder");
  assert.equal(typing.cursorMode, "text");
  assert.equal(typing.fieldFocused, true);
  assert.equal(typing.caretVisible, true);
  assert.equal(typing.saveStatus, "saving");

  // Autosave confirms to Saved with no manual save button
  const saved = getAutosaveBackupBeatAtTime(2.85);
  assert.equal(saved.phase, "autosave-confirm");
  assert.equal(saved.fieldFocused, false);
  assert.equal(saved.saveStatus, "saved");

  // Simulated browser reload preserves saved state and 3 notes
  const reloading = getAutosaveBackupBeatAtTime(4.25);
  assert.equal(reloading.phase, "browser-reload");
  assert.equal(reloading.reloadingActive, true);
  assert.equal(reloading.saveStatus, "saved");
  assert.equal(reloading.noteCount, 3);
  assert.equal(reloading.editedTextActive, true);

  // Manual export opens Backup & restore dialog and shows Download started
  const exportOpen = getAutosaveBackupBeatAtTime(5.9);
  assert.equal(exportOpen.dialogView, "export");
  const downloadStarted = getAutosaveBackupBeatAtTime(6.6);
  assert.equal(downloadStarted.phase, "click-download");
  assert.equal(downloadStarted.dialogView, "export-started");
  assert.equal(downloadStarted.downloadChipVisible, true);

  // Contextual switch introduces separate fresh workspace with 0 notes
  const freshEmpty = getAutosaveBackupBeatAtTime(8.3);
  assert.equal(freshEmpty.phase, "switch-fresh-workspace");
  assert.equal(freshEmpty.workspaceContext, "fresh");
  assert.equal(freshEmpty.noteCount, 0);
  assert.equal(freshEmpty.emptyStateVisible, true);
  assert.equal(freshEmpty.notesPresent, false);
  assert.equal(freshEmpty.downloadChipVisible, true);

  // Reopen Backup & restore -> file picker -> Restore preview (3/3/0/0)
  const picker = getAutosaveBackupBeatAtTime(10.1);
  assert.equal(picker.phase, "select-backup-file");
  assert.equal(picker.dialogView, "restore-idle");
  assert.equal(picker.filePickerVisible, true);

  const preview = getAutosaveBackupBeatAtTime(11.15);
  assert.equal(preview.phase, "approach-confirm-restore");
  assert.equal(preview.dialogView, "restore-preview");
  assert.equal(preview.filePickerVisible, false);
  assert.deepEqual(RESTORE_PREVIEW_COUNTS, {
    inBackup: 3,
    toAdd: 3,
    alreadySaved: 0,
    conflicts: 0,
  });

  // Confirm restore -> restored dialog feedback -> 3 notes back with reminder
  const restoreDone = getAutosaveBackupBeatAtTime(11.75);
  assert.equal(restoreDone.dialogView, "restore-done");

  const restoredHold = getAutosaveBackupBeatAtTime(13.0);
  assert.equal(restoredHold.phase, "restored-hold");
  assert.equal(restoredHold.dialogView, "closed");
  assert.equal(restoredHold.notesPresent, true);
  assert.equal(restoredHold.noteCount, 3);
  assert.equal(restoredHold.saveStatus, "restored");
  assert.equal(restoredHold.editedTextActive, true);

  // Synthetic data resets cleanly only after resetDataSwap during reset-loop
  const beforeReset = getAutosaveBackupBeatAtTime(
    AUTOSAVE_BACKUP_KEY_TIMES.resetDataSwap - 0.05
  );
  assert.equal(beforeReset.editedTextActive, true);
  assert.equal(beforeReset.workspaceContext, "fresh");

  const afterReset = getAutosaveBackupBeatAtTime(
    AUTOSAVE_BACKUP_KEY_TIMES.resetDataSwap + 0.05
  );
  assert.equal(afterReset.editedTextActive, false);
  assert.equal(afterReset.workspaceContext, "current");
  assert.equal(afterReset.saveStatus, "idle");
  assert.equal(afterReset.noteCount, 3);

  // Seamless wrap across cycle boundary
  assert.deepEqual(
    getAutosaveBackupBeatAtTime(AUTOSAVE_BACKUP_LOOP_DURATION_S + 0.1),
    getAutosaveBackupBeatAtTime(0.1)
  );
  assert.match(SYNTHETIC_BACKUP_FILENAME, /^note-it-backup-\d{4}-\d{2}-\d{2}\.json$/);
});

test("reminder typing cadence progresses monotonically from initial text to final reminder", () => {
  assert.equal(getTypedReminderAtProgress(0), INITIAL_YELLOW_BODY);
  assert.equal(getTypedReminderAtProgress(-0.1), INITIAL_YELLOW_BODY);
  assert.equal(getTypedReminderAtProgress(1), FINAL_YELLOW_BODY);
  assert.equal(getTypedReminderAtProgress(1.5), FINAL_YELLOW_BODY);

  let prevLen = INITIAL_YELLOW_BODY.length;
  const lengths = new Set<number>();
  for (let i = 0; i <= 100; i++) {
    const text = getTypedReminderAtProgress(i / 100);
    assert.ok(FINAL_YELLOW_BODY.startsWith(text));
    assert.ok(text.length >= prevLen);
    prevLen = text.length;
    lengths.add(text.length);
  }
  assert.equal(
    lengths.size,
    TYPED_REMINDER_SUFFIX.length + 1,
    "Every typed character step must be reachable"
  );
});

test("responsive canvas note geometry stays collision-free with bottom tray clearance and bounded pointer targets across 320px to 1440px", () => {
  const cases: Array<{ name: string; input: AutosaveBackupGeometryInput }> = [
    {
      name: "320px mobile",
      input: {
        boardWidth: 288,
        boardHeight: 310,
        surfaceOffsetTop: 58,
        surfaceWidth: 288,
        surfaceHeight: 252,
        reloadButtonPoint: { x: 46, y: 13 },
        backupButtonPoint: { x: 252, y: 42 },
        downloadButtonPoint: { x: 200, y: 146 },
        chooseFileButtonPoint: { x: 196, y: 214 },
        filePickerRowPoint: { x: 144, y: 170 },
        confirmRestoreButtonPoint: { x: 218, y: 232 },
        downloadTrayPoint: { x: 10, y: 278 },
      },
    },
    {
      name: "390px mobile",
      input: {
        boardWidth: 358,
        boardHeight: 310,
        surfaceOffsetTop: 58,
        surfaceWidth: 358,
        surfaceHeight: 252,
        reloadButtonPoint: { x: 46, y: 13 },
        backupButtonPoint: { x: 320, y: 42 },
        downloadButtonPoint: { x: 236, y: 146 },
        chooseFileButtonPoint: { x: 232, y: 214 },
        filePickerRowPoint: { x: 179, y: 170 },
        confirmRestoreButtonPoint: { x: 254, y: 232 },
        downloadTrayPoint: { x: 10, y: 278 },
      },
    },
    {
      name: "640px sm",
      input: {
        boardWidth: 592,
        boardHeight: 368,
        surfaceOffsetTop: 64,
        surfaceWidth: 592,
        surfaceHeight: 304,
        reloadButtonPoint: { x: 52, y: 14 },
        backupButtonPoint: { x: 544, y: 46 },
        downloadButtonPoint: { x: 398, y: 182 },
        chooseFileButtonPoint: { x: 392, y: 254 },
        filePickerRowPoint: { x: 296, y: 204 },
        confirmRestoreButtonPoint: { x: 410, y: 256 },
        downloadTrayPoint: { x: 14, y: 334 },
      },
    },
    {
      name: "768px md",
      input: {
        boardWidth: 458,
        boardHeight: 388,
        surfaceOffsetTop: 64,
        surfaceWidth: 458,
        surfaceHeight: 324,
        reloadButtonPoint: { x: 52, y: 14 },
        backupButtonPoint: { x: 412, y: 46 },
        downloadButtonPoint: { x: 330, y: 192 },
        chooseFileButtonPoint: { x: 326, y: 264 },
        filePickerRowPoint: { x: 229, y: 214 },
        confirmRestoreButtonPoint: { x: 344, y: 266 },
        downloadTrayPoint: { x: 14, y: 354 },
      },
    },
    {
      name: "1024px lg",
      input: {
        boardWidth: 650,
        boardHeight: 440,
        surfaceOffsetTop: 64,
        surfaceWidth: 650,
        surfaceHeight: 376,
        reloadButtonPoint: { x: 52, y: 14 },
        backupButtonPoint: { x: 602, y: 46 },
        downloadButtonPoint: { x: 426, y: 218 },
        chooseFileButtonPoint: { x: 420, y: 290 },
        filePickerRowPoint: { x: 325, y: 240 },
        confirmRestoreButtonPoint: { x: 438, y: 292 },
        downloadTrayPoint: { x: 14, y: 406 },
      },
    },
    {
      name: "1280px/1440px desktop",
      input: {
        boardWidth: 739,
        boardHeight: 440,
        surfaceOffsetTop: 64,
        surfaceWidth: 739,
        surfaceHeight: 376,
        reloadButtonPoint: { x: 52, y: 14 },
        backupButtonPoint: { x: 690, y: 46 },
        downloadButtonPoint: { x: 470, y: 218 },
        chooseFileButtonPoint: { x: 464, y: 290 },
        filePickerRowPoint: { x: 370, y: 240 },
        confirmRestoreButtonPoint: { x: 482, y: 292 },
        downloadTrayPoint: { x: 14, y: 406 },
      },
    },
  ];

  for (const { name, input } of cases) {
    const plan = planAutosaveBackupChoreography(input);
    const rects = computeCanvasNoteRects(input.surfaceWidth, input.surfaceHeight);
    assert.deepEqual(plan.noteRects, rects);

    for (const id of AUTOSAVE_NOTE_IDS) {
      const r = plan.noteRects[id];
      assert.ok(
        r.left >= 0 &&
          r.top >= 0 &&
          r.left + r.width <= input.surfaceWidth &&
          r.top + r.height <= input.surfaceHeight - 28,
        `${name}: ${id} out of surface/tray bounds: ${JSON.stringify(r)}`
      );
    }

    assert.equal(rectsOverlap(rects.yellow, rects.peach, 4), false, `${name}: yellow overlaps peach`);
    assert.equal(rectsOverlap(rects.yellow, rects.sage, 4), false, `${name}: yellow overlaps sage`);
    assert.equal(rectsOverlap(rects.peach, rects.sage, 4), false, `${name}: peach overlaps sage`);

    for (const [label, pt] of Object.entries({
      cursorRest: plan.cursorRest,
      reloadButtonPoint: plan.reloadButtonPoint,
      backupButtonPoint: plan.backupButtonPoint,
      downloadButtonPoint: plan.downloadButtonPoint,
      chooseFileButtonPoint: plan.chooseFileButtonPoint,
      filePickerRowPoint: plan.filePickerRowPoint,
      confirmRestoreButtonPoint: plan.confirmRestoreButtonPoint,
      downloadTrayPoint: plan.downloadTrayPoint,
    })) {
      assert.ok(
        pt.x >= 0 &&
          pt.x <= input.boardWidth &&
          pt.y >= 0 &&
          pt.y <= input.boardHeight,
        `${name}: ${label} out of board bounds: ${JSON.stringify(pt)}`
      );
    }
  }
});
