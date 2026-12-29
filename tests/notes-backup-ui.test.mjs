import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test, { after, before } from "node:test";

// Point to the Playwright package and a disposable Next app with the fixture page.
// Mount tests/fixtures/notes-backup-workspace.tsx at app/notes-backup-fixture/page.tsx.
const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const fixtureUrl = new URL("/notes-backup-fixture", origin).href;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
});

const NOTE_A = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Existing alpha",
  content: "Saved alpha body",
  color: "yellow",
  status: "todo",
  priority: null,
  date: null,
  checklist: [],
  width: null,
  height: null,
  isMinimized: false,
  x: 1860,
  y: 1920,
  zIndex: 1,
  createdAt: "2026-11-28T08:00:00.000Z",
  updatedAt: "2026-11-28T08:00:00.000Z",
};

const NOTE_B = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Restored beta",
  content: "Came from backup",
  color: "sage",
  status: "in_progress",
  priority: null,
  date: null,
  checklist: [],
  width: null,
  height: null,
  isMinimized: false,
  x: 2040,
  y: 1980,
  zIndex: 2,
  createdAt: "2026-11-28T09:00:00.000Z",
  updatedAt: "2026-11-28T09:00:00.000Z",
};

const NOTE_C = {
  id: "33333333-3333-4333-8333-333333333333",
  title: "Restored gamma",
  content: "Second backup note",
  color: "lavender",
  status: "done",
  priority: null,
  date: null,
  checklist: [],
  width: null,
  height: null,
  isMinimized: false,
  x: 2180,
  y: 2040,
  zIndex: 3,
  createdAt: "2026-11-28T10:00:00.000Z",
  updatedAt: "2026-11-28T10:00:00.000Z",
};

function makeBackupBuffer(notes, extraWhitespace = false) {
  const payload = { format: "note-it-backup", version: 4, notes };
  const text = extraWhitespace ? `${JSON.stringify(payload, null, 2)}\n` : JSON.stringify(payload);
  return { text, buffer: Buffer.from(text, "utf8") };
}

async function openBackupFixture(context, query = "") {
  const page = await context.newPage();
  await page.goto(`${fixtureUrl}${query}`);
  await page.waitForFunction(() => Boolean(window.fixtureBackupControl));
  return page;
}

async function openSettingsItem(page, name) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

test("desktop: explains scope, downloads compact JSON with clean URL cleanup, previews exact bytes, restores and preserves dirty retry state", async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
  });
  try {
    const page = await openBackupFixture(context);
    await page.evaluate((note) => {
      window.fixtureBackupControl.seedNotes([note]);
    }, NOTE_A);
    await openSettingsItem(page, "Refresh notes");

    const alphaCard = page.locator(`article[data-note-id="${NOTE_A.id}"]`);
    await alphaCard.waitFor();

    // Create a failed optimistic dirty edit on NOTE_A before restoring NOTE_B
    await page.evaluate(() => {
      window.fixtureBackupControl.setFailNextUpdate("Offline write failure");
    });
    const titleInput = alphaCard.getByRole("textbox", { name: "Note title" });
    await titleInput.fill("Unsaved alpha edit");
    await titleInput.blur();
    await alphaCard.getByText("Not saved", { exact: true }).waitFor();

    // Open Backup & restore dialog from Settings dropdown
    await openSettingsItem(page, "Backup & restore");
    const dialog = page.getByRole("dialog", { name: "Backup & restore" });
    await dialog.waitFor();

    // Explains IndexedDB browser profile + origin scope, saved-notes scope, and active unsaved edits
    await dialog.getByText(/this browser profile on this website address \(origin\)/i).waitFor();
    await dialog.getByText(/saved notes only/i).waitFor();
    await dialog.getByText(/1 note has unsaved changes/i).waitFor();

    // Download backup: compact JSON + clean blob URL revocation
    const downloadPromise = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download backup" }).click();
    const download = await downloadPromise;
    assert.match(download.suggestedFilename(), /^note-it-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const downloadPath = await download.path();
    assert.ok(downloadPath);
    const downloadedText = await fs.readFile(downloadPath, "utf8");
    const expectedExport = JSON.stringify({
      format: "note-it-backup",
      version: 4,
      notes: [NOTE_A],
    });
    assert.equal(downloadedText, expectedExport);
    await dialog.getByText(/Download started for backup of 1 saved note/i).waitFor();

    await page.waitForFunction(() => {
      const { created, revoked } = window.fixtureBackupControl.getUrlLifecycle();
      return created.length === 1 && revoked.length === 1 && created[0] === revoked[0];
    });

    // Select a pretty-printed backup file to prove original bytes (not re-serialized JSON) are sent to preview and restore
    const backup = makeBackupBuffer([NOTE_A, NOTE_B], true);
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "pretty-backup.json",
      mimeType: "application/json",
      buffer: backup.buffer,
    });

    const previewPanel = dialog.getByTestId("backup-preview-panel");
    await previewPanel.waitFor();
    await previewPanel.getByText("pretty-backup.json").waitFor();
    await previewPanel.getByText(/Ready to add 1 note/i).waitFor();
    await previewPanel.getByText(/1 note already match/i).waitFor();

    // Confirm restore
    await dialog.getByRole("button", { name: "Confirm restore" }).click();
    await dialog.getByTestId("backup-restored-panel").waitFor();
    await dialog.getByText(/Restored 1 note/i).waitFor();

    const calls = await page.evaluate(() => ({
      preview: window.fixtureBackupControl.getPreviewCalls(),
      restore: window.fixtureBackupControl.getRestoreCalls(),
    }));
    assert.equal(calls.preview.length, 1);
    assert.equal(calls.restore.length, 1);
    assert.equal(calls.preview[0].text, backup.text);
    assert.equal(calls.restore[0].text, backup.text);

    // Close dialog and verify workspace refreshed via NotesStore while keeping dirty NOTE_A retry state
    await dialog.getByRole("button", { name: "Done" }).click();
    await dialog.waitFor({ state: "hidden" });

    const betaCard = page.locator(`article[data-note-id="${NOTE_B.id}"]`);
    await betaCard.waitFor();
    assert.equal(
      await betaCard.getByRole("textbox", { name: "Note title" }).inputValue(),
      NOTE_B.title
    );

    // Dirty NOTE_A still shows unsaved local edit + Not saved + Retry, and retry succeeds
    assert.equal(await titleInput.inputValue(), "Unsaved alpha edit");
    await alphaCard.getByText("Not saved", { exact: true }).waitFor();
    await alphaCard.getByRole("button", { name: "Retry" }).click();
    await alphaCard.getByText("Saved", { exact: true }).waitFor();
    const storedAfterRetry = await page.evaluate(() =>
      window.fixtureBackupControl.getStoredNotes()
    );
    assert.equal(
      storedAfterRetry.find((n) => n.id === NOTE_A.id)?.title,
      "Unsaved alpha edit"
    );
    assert.ok(storedAfterRetry.some((n) => n.id === NOTE_B.id));
  } finally {
    await context.close();
  }
});

test("desktop: handles cancel, reselect same file, stale async previews, and keyboard focus return", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await openBackupFixture(context);
    const trigger = page.getByRole("button", { name: "Settings", exact: true });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const settingsMenu = page.getByTestId("workspace-settings-menu");
    await settingsMenu.waitFor();
    await settingsMenu.getByRole("menuitem", { name: "Backup & restore", exact: true }).focus();
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog", { name: "Backup & restore" });
    await dialog.waitFor();

    // 1. Stale async preview superseded by a faster second file selection
    const slowGateId = await page.evaluate(() => window.fixtureBackupControl.queuePreviewGate());
    const slowFile = makeBackupBuffer([NOTE_A, NOTE_B]);
    const fastFile = makeBackupBuffer([NOTE_C]);

    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "slow-first.json",
      mimeType: "application/json",
      buffer: slowFile.buffer,
    });
    await dialog.getByText(/Checking slow-first\.json/i).waitFor();
    await page.waitForFunction(
      (id) => window.fixtureBackupControl.getWaitingGateIds().includes(id),
      slowGateId
    );

    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "fast-second.json",
      mimeType: "application/json",
      buffer: fastFile.buffer,
    });
    const previewPanel = dialog.getByTestId("backup-preview-panel");
    await previewPanel.waitFor();
    await previewPanel.getByText("fast-second.json").waitFor();

    // Release slow-first preview; it must NOT overwrite fast-second
    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), slowGateId);
    await page.waitForFunction(
      () => window.fixtureBackupControl.getCompletedPreviewCount() === 2
    );
    await previewPanel.getByText("fast-second.json").waitFor();
    assert.equal(await dialog.getByText("slow-first.json").count(), 0);

    // 2. Cancel returns focus to "Choose backup file" and allows reselecting the exact same file
    await dialog.getByRole("button", { name: "Cancel" }).click();
    const chooseBtn = dialog.getByRole("button", { name: "Choose backup file" });
    await chooseBtn.waitFor();
    await page.waitForFunction(
      () => document.activeElement?.textContent?.includes("Choose backup file") === true
    );

    // Reselecting fast-second.json triggers a fresh preview (input value was cleared)
    const cancelGateId = await page.evaluate(() => window.fixtureBackupControl.queuePreviewGate());
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "fast-second.json",
      mimeType: "application/json",
      buffer: fastFile.buffer,
    });
    await dialog.getByText(/Checking fast-second\.json/i).waitFor();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await chooseBtn.waitFor();

    // Release cancelled preview — must remain idle
    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), cancelGateId);
    await page.waitForFunction(
      () => window.fixtureBackupControl.getCompletedPreviewCount() === 3
    );
    assert.equal(await dialog.getByTestId("backup-preview-panel").count(), 0);
    await chooseBtn.waitFor();

    // 3. Escape closes dialog and restores focus to Settings trigger button
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute("aria-label") === "Settings"
    );
  } finally {
    await context.close();
  }
});

test("desktop: refuses conflicts on preview and rechecked conflicts on restore, and supports transient error recovery", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await openBackupFixture(context);
    const existingDelta = {
      id: "55555555-5555-4555-8555-555555555555",
      title: "Existing delta",
      content: "Owns stack 4",
      color: "peach",
      status: "todo",
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 2020,
      y: 2020,
      zIndex: 4,
      createdAt: "2026-11-28T08:30:00.000Z",
      updatedAt: "2026-11-28T08:30:00.000Z",
    };
    await page.evaluate((notes) => {
      window.fixtureBackupControl.seedNotes(notes);
    }, [NOTE_A, existingDelta]);
    await openSettingsItem(page, "Refresh notes");
    await page.locator(`article[data-note-id="${NOTE_A.id}"]`).waitFor();

    await openSettingsItem(page, "Backup & restore");
    const dialog = page.getByRole("dialog", { name: "Backup & restore" });
    await dialog.waitFor();

    // 1. Conflict on preview (both ID conflict on NOTE_A and stacking conflict on zIndex 4 with existingDelta)
    const conflictingBackup = makeBackupBuffer([
      { ...NOTE_A, title: "Modified alpha in backup" },
      { ...NOTE_B, zIndex: 4 },
      NOTE_C,
    ]);
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "conflicts.json",
      mimeType: "application/json",
      buffer: conflictingBackup.buffer,
    });

    const conflictPanel = dialog.getByTestId("backup-conflict-panel");
    await conflictPanel.waitFor();
    await conflictPanel.getByText(/Restore blocked — conflicts found/i).waitFor();
    await conflictPanel.getByText(/ID conflict/i).first().waitFor();
    await conflictPanel.getByText(/Stacking conflict/i).first().waitFor();
    await conflictPanel.getByText(/Existing alpha/).waitFor();
    await conflictPanel.getByText(/Existing delta/).waitFor();
    // Confirm restore MUST NOT be present when conflicts exist
    assert.equal(await dialog.getByRole("button", { name: "Confirm restore" }).count(), 0);

    // 2. Rechecked conflict during restore: preview passes cleanly, then workspace changes before restore commits
    const cleanBackup = makeBackupBuffer([NOTE_B]);
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "clean-then-stale.json",
      mimeType: "application/json",
      buffer: cleanBackup.buffer,
    });
    await dialog.getByTestId("backup-preview-panel").waitFor();

    // Simulate concurrent mutation on storage before clicking Confirm restore
    await page.evaluate((noteB) => {
      window.fixtureBackupControl.seedNotes([
        ...window.fixtureBackupControl.getStoredNotes(),
        { ...noteB, id: "44444444-4444-4444-8444-444444444444", title: "Concurrent note" },
      ]);
    }, NOTE_B);

    await dialog.getByRole("button", { name: "Confirm restore" }).click();
    await conflictPanel.waitFor();
    await conflictPanel.getByText(/Restore cancelled — workspace changed/i).waitFor();
    await conflictPanel.getByText(/Stacking conflict/i).first().waitFor();
    assert.equal(await dialog.getByTestId("backup-restored-panel").count(), 0);
    // Verify NOTE_B was NOT persisted
    const storedAfterRefusal = await page.evaluate(() =>
      window.fixtureBackupControl.getStoredNotes()
    );
    assert.equal(storedAfterRefusal.some((n) => n.id === NOTE_B.id), false);

    // 3. Transient storage error on restore with truthful Try again recovery
    const retryBackup = makeBackupBuffer([NOTE_C]);
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "retry-backup.json",
      mimeType: "application/json",
      buffer: retryBackup.buffer,
    });
    await dialog.getByTestId("backup-preview-panel").waitFor();

    await page.evaluate(() => {
      window.fixtureBackupControl.setNextRestoreError(
        "STORAGE_UNAVAILABLE",
        "Database temporarily busy"
      );
    });
    await dialog.getByRole("button", { name: "Confirm restore" }).click();
    const errorPanel = dialog.getByTestId("backup-error-panel");
    await errorPanel.waitFor();
    await errorPanel.getByText("Database temporarily busy").waitFor();
    await errorPanel.getByText(/No notes were added or modified/i).waitFor();

    // Clicking Try again succeeds and refreshes the board
    await errorPanel.getByRole("button", { name: "Try again" }).click();
    await dialog.getByTestId("backup-restored-panel").waitFor();
    await dialog.getByText(/Restored 1 note/i).waitFor();
  } finally {
    await context.close();
  }
});

test("mobile: responsive backup dialog supports conflict refusal, cancel, reselect, and restore without horizontal overflow", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    acceptDownloads: true,
  });
  try {
    const page = await openBackupFixture(context);
    await page.evaluate((note) => {
      window.fixtureBackupControl.seedNotes([note]);
    }, NOTE_A);
    await openSettingsItem(page, "Refresh notes");

    // Confirm mobile stack mode renders cleanly and Settings trigger is visible without horizontal overflow
    const viewport = page.getByTestId("note-canvas-viewport");
    assert.equal(await viewport.getAttribute("data-view-mode"), "stack");
    await page.locator(`article[data-note-id="${NOTE_A.id}"]`).waitFor();

    const pageOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    );
    assert.equal(pageOverflow, true);

    await openSettingsItem(page, "Backup & restore");
    const dialog = page.getByRole("dialog", { name: "Backup & restore" });
    await dialog.waitFor();

    const dialogFitsMobile = await dialog.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return (
        rect.width <= window.innerWidth &&
        rect.height <= window.innerHeight &&
        el.scrollWidth <= el.clientWidth + 1
      );
    });
    assert.equal(dialogFitsMobile, true);

    // 1. Conflict on mobile wraps cleanly without horizontal overflow
    const conflictBackup = makeBackupBuffer([
      { ...NOTE_A, content: "Different mobile body" },
    ]);
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "very-long-mobile-backup-filename-2026-11-28.json",
      mimeType: "application/json",
      buffer: conflictBackup.buffer,
    });
    const conflictPanel = dialog.getByTestId("backup-conflict-panel");
    await conflictPanel.waitFor();
    const noConflictOverflow = await dialog.evaluate(
      (el) => el.scrollWidth <= el.clientWidth + 1
    );
    assert.equal(noConflictOverflow, true);

    // 2. Cancel and select a valid backup on mobile
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.getByRole("button", { name: "Choose backup file" }).waitFor();

    const validBackup = makeBackupBuffer([NOTE_B]);
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "mobile-restore.json",
      mimeType: "application/json",
      buffer: validBackup.buffer,
    });
    await dialog.getByTestId("backup-preview-panel").waitFor();
    await dialog.getByRole("button", { name: "Confirm restore" }).click();
    await dialog.getByTestId("backup-restored-panel").waitFor();

    await dialog.getByRole("button", { name: "Done" }).click();
    await dialog.waitFor({ state: "hidden" });

    // Restored note appears in mobile stack list
    const restoredCard = page.locator(`article[data-note-id="${NOTE_B.id}"]`);
    await restoredCard.waitFor();
    assert.equal(
      await restoredCard.getByRole("textbox", { name: "Note title" }).inputValue(),
      NOTE_B.title
    );
  } finally {
    await context.close();
  }
});

test("desktop: handles export failure recovery, invalid JSON refusal, empty no-op backup, and post-restore refresh failure recovery", async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
  });
  try {
    const page = await openBackupFixture(context, "?provider=postgres");
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Empty workspace exposes Restore backup entry point
    await page.getByRole("button", { name: "Restore backup" }).click();
    const dialog = page.getByRole("dialog", { name: "Backup & restore" });
    await dialog.waitFor();
    await dialog.getByText(/configured database/i).waitFor();

    // 1. Export error does not claim success, and Try again recovers
    await page.evaluate(() => {
      window.fixtureBackupControl.setNextExportError(
        "STORAGE_UNAVAILABLE",
        "Backup export storage offline"
      );
    });
    await dialog.getByRole("button", { name: "Download backup" }).click();
    await dialog.getByText("Backup export storage offline").waitFor();
    assert.equal(await dialog.getByText(/Download started/i).count(), 0);

    const retryDownloadPromise = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Try again" }).click();
    await retryDownloadPromise;
    await dialog.getByText(/Download started for empty backup/i).waitFor();

    // 2. Malformed JSON shows truthful error without confirm button
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "broken.json",
      mimeType: "application/json",
      buffer: Buffer.from("{not-valid-json", "utf8"),
    });
    const errorPanel = dialog.getByTestId("backup-error-panel");
    await errorPanel.waitFor();
    await errorPanel.getByText(/Invalid backup file/i).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Confirm restore" }).count(), 0);

    // 3. Valid empty no-op backup previews and restores cleanly
    const emptyBackup = makeBackupBuffer([]);
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "empty.json",
      mimeType: "application/json",
      buffer: emptyBackup.buffer,
    });
    const previewPanel = dialog.getByTestId("backup-preview-panel");
    await previewPanel.waitFor();
    await previewPanel.getByText(/contains 0 notes/i).waitFor();
    await dialog.getByRole("button", { name: "Confirm restore" }).click();
    await dialog.getByTestId("backup-restored-panel").waitFor();
    await dialog.getByText(/Backup contained 0 notes/i).waitFor();

    // 4. Post-restore refresh failure reports truthfully and recovers via Refresh workspace
    const addBackup = makeBackupBuffer([NOTE_B]);
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "restore-refresh-fail.json",
      mimeType: "application/json",
      buffer: addBackup.buffer,
    });
    await previewPanel.waitFor();
    await page.evaluate(() => {
      window.fixtureBackupControl.setFailNextList("Temporary read error after commit");
    });
    await dialog.getByRole("button", { name: "Confirm restore" }).click();
    const restoredPanel = dialog.getByTestId("backup-restored-panel");
    await restoredPanel.waitFor();
    await restoredPanel.getByText(/Restored 1 note/i).waitFor();
    await restoredPanel.getByText(/Temporary read error after commit/i).waitFor();

    await restoredPanel.getByRole("button", { name: "Refresh workspace" }).click();
    await page.waitForFunction(
      () => !document.body.textContent?.includes("Temporary read error after commit")
    );
    await dialog.getByRole("button", { name: "Done" }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.locator(`article[data-note-id="${NOTE_B.id}"]`).waitFor();
  } finally {
    await context.close();
  }
});
