import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// End-to-end Milestone 5 (Hidden notes) Playwright verification:
// - First-time setup (validation, show/hide password toggle, honest no-recovery notice)
// - Separate Hidden notes canvas with isolated search ("Search hidden notes"), filters,
//   note counts, create/edit/delete, and "Lock and return"
// - Zero password/key leakage in localStorage or sessionStorage
// - Wrong password rejection and successful re-unlock
// - Move Main -> Hidden while locked + 6-second Undo toast restoring note intact on Main
// - Move Main -> Hidden -> unlock -> verify arrival on Hidden -> Move back to Main
// - Change password (reject wrong current password, invalidate old password, unlock with new)
// - Reload auto-lock & 15-minute idle auto-lock ("Hidden notes locked due to inactivity.")
// - Reset hidden notes (requires typing RESET, deletes hidden notes, preserves Main notes)
// - 360x780 & 320x600 mobile zero horizontal overflow across Main navbar, dialogs, and Hidden view
const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const workspaceUrl = new URL("/workspace", origin).href;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
});

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.clientWidth + 1,
    `${label}: horizontal overflow detected (scrollWidth=${metrics.scrollWidth}, clientWidth=${metrics.clientWidth})`,
  );
}

async function setupHiddenVault(page, password) {
  await page.getByTestId("workspace-hidden-notes-trigger").click();
  const dialog = page.getByTestId("hidden-notes-dialog");
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute("data-dialog-mode"), "setup");
  await dialog.getByTestId("hidden-setup-password").fill(password);
  await dialog.getByTestId("hidden-setup-confirm").fill(password);
  await dialog.getByTestId("hidden-setup-submit").click();
  await page.getByTestId("hidden-canvas-heading").waitFor();
}

async function unlockHiddenVault(page, password) {
  await page.getByTestId("workspace-hidden-notes-trigger").click();
  const dialog = page.getByTestId("hidden-notes-dialog");
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute("data-dialog-mode"), "unlock");
  await dialog.getByTestId("hidden-unlock-password").fill(password);
  await dialog.getByTestId("hidden-unlock-submit").click();
  await page.getByTestId("hidden-canvas-heading").waitFor();
}

test("desktop: setup, isolated hidden canvas, search/count isolation, wrong password, and zero web storage secret leakage", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // 1. Create a Main note first
    await page.getByRole("button", { name: "New yellow note" }).click();
    const mainCard = page.locator('article[data-note-color="yellow"]').first();
    await mainCard.waitFor();
    await mainCard.getByRole("textbox", { name: "Note title" }).fill("Website refresh");
    await mainCard.getByRole("textbox", { name: "Note title" }).blur();
    await mainCard.getByText("Saved", { exact: true }).waitFor();
    assert.equal(
      (await page.getByTestId("navbar-note-count").textContent())?.trim(),
      "1 note",
    );

    // 2. Open Hidden notes trigger -> first-time Setup dialog
    await page.getByTestId("workspace-hidden-notes-trigger").click();
    const dialog = page.getByTestId("hidden-notes-dialog");
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute("data-dialog-mode"), "setup");
    await dialog.getByText(/no password recovery/i).waitFor();

    // Short password rejected
    await dialog.getByTestId("hidden-setup-password").fill("short");
    await dialog.getByTestId("hidden-setup-confirm").fill("short");
    await dialog.getByTestId("hidden-setup-submit").click();
    await dialog.getByTestId("hidden-dialog-error").waitFor();

    // Mismatched confirm rejected + Eye toggle works
    await dialog.getByTestId("hidden-setup-password").fill("secret-vault-2026");
    await dialog.getByTestId("hidden-setup-confirm").fill("different-pass-2026");
    await dialog.getByTestId("hidden-setup-password-toggle").click();
    assert.equal(
      await dialog.getByTestId("hidden-setup-password").getAttribute("type"),
      "text",
    );
    await dialog.getByTestId("hidden-setup-submit").click();
    assert.match(
      (await dialog.getByTestId("hidden-dialog-error").textContent()) ?? "",
      /do not match/i,
    );

    // Complete setup -> enters separate Hidden notes canvas
    await dialog.getByTestId("hidden-setup-confirm").fill("secret-vault-2026");
    await dialog.getByTestId("hidden-setup-submit").click();
    await page.getByTestId("hidden-canvas-heading").waitFor();
    assert.equal(
      await page.locator('[data-canvas-mode="hidden"]').count(),
      1,
    );
    assert.equal(
      await page.getByTestId("workspace-search-input").getAttribute("placeholder"),
      "Search hidden notes",
    );
    assert.equal(
      (await page.getByTestId("navbar-note-count").textContent())?.trim(),
      "0 notes",
    );

    // 3. Create 2 hidden notes, edit them, verify isolated search
    await page.getByRole("button", { name: "New peach note" }).click();
    const hiddenPeach = page.locator('article[data-note-color="peach"]').first();
    await hiddenPeach.waitFor();
    await hiddenPeach.getByRole("textbox", { name: "Note title" }).fill("Gift ideas");
    await hiddenPeach.getByRole("textbox", { name: "Note content" }).fill("Ceramics workshop #ideas");
    await hiddenPeach.getByRole("textbox", { name: "Note content" }).blur();
    await hiddenPeach.getByText("Saved", { exact: true }).waitFor();

    await page.getByRole("button", { name: "New lavender note" }).click();
    const hiddenLav = page.locator('article[data-note-color="lavender"]').first();
    await hiddenLav.waitFor();
    await hiddenLav.getByRole("textbox", { name: "Note title" }).fill("Personal reminder");
    await hiddenLav.getByRole("textbox", { name: "Note title" }).blur();
    await hiddenLav.getByText("Saved", { exact: true }).waitFor();
    assert.equal(
      (await page.getByTestId("navbar-note-count").textContent())?.trim(),
      "2 notes",
    );

    // Searching hidden notes finds "Gift ideas" and NEVER leaks Main's "Website refresh"
    const hiddenSearch = page.getByTestId("workspace-search-input");
    await hiddenSearch.fill("Gift");
    assert.equal(
      (await page.getByTestId("navbar-note-count").textContent())?.trim(),
      "1 of 2 notes",
    );
    await hiddenSearch.fill("Website");
    await page.getByTestId("workspace-no-results").waitFor();
    await page.getByTestId("no-results-clear-all").click();

    // Delete "Personal reminder" inside Hidden canvas
    await hiddenLav.getByRole("button", { name: "More note actions" }).click();
    await page.getByRole("menuitem", { name: "Delete note…" }).click();
    const deleteDialog = page.getByTestId("delete-note-dialog");
    await deleteDialog.waitFor();
    await deleteDialog.getByRole("button", { name: "Delete permanently" }).click();
    await page.waitForFunction(() => document.querySelectorAll("article[data-note-id]").length === 1);

    // 4. Verify zero password/key leakage in localStorage / sessionStorage
    const storageDump = await page.evaluate(() => ({
      local: JSON.stringify(localStorage),
      session: JSON.stringify(sessionStorage),
    }));
    assert.equal(storageDump.local.includes("secret-vault-2026"), false);
    assert.equal(storageDump.session.includes("secret-vault-2026"), false);
    assert.equal(storageDump.local.includes("Gift ideas"), false);
    assert.equal(storageDump.session.includes("Gift ideas"), false);

    // 5. Lock and return -> Main shows only "Website refresh" and search excludes "Gift ideas"
    await page.getByTestId("hidden-lock-and-return").click();
    await page.locator('[data-canvas-mode="main"]').waitFor();
    assert.equal(
      (await page.getByTestId("navbar-note-count").textContent())?.trim(),
      "1 note",
    );
    await page.getByTestId("workspace-search-input").fill("Gift");
    await page.getByTestId("workspace-no-results").waitFor();
    await page.getByTestId("no-results-clear-all").click();

    // 6. Re-open Lock button -> wrong password shows inline error -> correct password unlocks
    await page.getByTestId("workspace-hidden-notes-trigger").click();
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute("data-dialog-mode"), "unlock");
    await dialog.getByTestId("hidden-unlock-password").fill("wrong-password-1");
    await dialog.getByTestId("hidden-unlock-submit").click();
    assert.match(
      (await dialog.getByTestId("hidden-dialog-error").textContent()) ?? "",
      /incorrect password/i,
    );

    await dialog.getByTestId("hidden-unlock-password").fill("secret-vault-2026");
    await dialog.getByTestId("hidden-unlock-submit").click();
    await page.getByTestId("hidden-canvas-heading").waitFor();
    assert.equal(
      await page.locator('article[data-note-color="peach"] input[aria-label="Note title"]').inputValue(),
      "Gift ideas",
    );

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop: Move to Hidden while locked + Undo toast, Move -> unlock arrival -> Move back to Main", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Setup vault first and immediately lock back to Main
    await setupHiddenVault(page, "move-flow-pass-1");
    await page.getByTestId("hidden-lock-and-return").click();
    await page.locator('[data-canvas-mode="main"]').waitFor();

    // Create Main note "Local dev commands"
    await page.getByRole("button", { name: "New lavender note" }).click();
    const card = page.locator('article[data-note-color="lavender"]').first();
    await card.waitFor();
    await card.getByRole("textbox", { name: "Note title" }).fill("Local dev commands");
    await card.getByRole("textbox", { name: "Note content" }).fill("pnpm dev\npnpm lint\n#dev");
    await card.getByRole("textbox", { name: "Note content" }).blur();
    await card.getByText("Saved", { exact: true }).waitFor();
    const originalNoteId = await card.getAttribute("data-note-id");

    // 1. Move to Hidden while LOCKED via card ••• menu
    await card.getByRole("button", { name: "More note actions" }).click();
    await page.getByTestId("note-menu-move-to-hidden").click();

    const moveDialog = page.getByTestId("hidden-move-dialog");
    await moveDialog.waitFor();
    await moveDialog.getByRole("heading", { name: "Move to Hidden notes?" }).waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await moveDialog.waitFor({ state: "hidden" });

    // Removed from Main + Undo toast appears
    assert.equal(await page.locator(`article[data-note-id="${originalNoteId}"]`).count(), 0);
    const moveToast = page.getByTestId("workspace-move-toast");
    await moveToast.waitFor();
    await moveToast.getByText("Moved to Hidden notes").waitFor();

    // 2. Click Undo -> note returns to Main with exact UUID & content intact!
    await moveToast.getByTestId("workspace-toast-undo-move").click();
    const restoredCard = page.locator(`article[data-note-id="${originalNoteId}"]`);
    await restoredCard.waitFor();
    assert.equal(
      await restoredCard.getByRole("textbox", { name: "Note title" }).inputValue(),
      "Local dev commands",
    );

    // 3. Move to Hidden again via right-click context menu
    await restoredCard.locator('[data-drag-handle="true"]').click({ button: "right" });
    await page.getByTestId("note-context-move-to-hidden").click();
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await moveDialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator(`article[data-note-id="${originalNoteId}"]`).count(), 0);

    // 4. Unlock Hidden notes -> verify moved note arrived intact!
    await unlockHiddenVault(page, "move-flow-pass-1");
    const arrivedCard = page.locator(`article[data-note-id="${originalNoteId}"]`);
    await arrivedCard.waitFor();
    assert.equal(
      await arrivedCard.getByRole("textbox", { name: "Note title" }).inputValue(),
      "Local dev commands",
    );
    assert.equal(
      await arrivedCard.getByRole("textbox", { name: "Note content" }).inputValue(),
      "pnpm dev\npnpm lint\n#dev",
    );

    // 5. Move back to Main canvas
    await arrivedCard.getByRole("button", { name: "More note actions" }).click();
    await page.getByTestId("note-menu-move-to-main").click();
    await moveDialog.waitFor();
    await moveDialog.getByRole("heading", { name: "Move to Main canvas?" }).waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await moveDialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator(`article[data-note-id="${originalNoteId}"]`).count(), 0);
    await page.getByTestId("workspace-move-toast").getByText("Moved to Main canvas").waitFor();

    // Lock and return -> verify note is back on Main
    await page.getByTestId("hidden-lock-and-return").click();
    await page.locator('[data-canvas-mode="main"]').waitFor();
    await page.locator(`article[data-note-id="${originalNoteId}"]`).waitFor();

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop: change password, reload auto-lock, 15-minute idle auto-lock, and destructive RESET", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Create 1 Main note to verify RESET never affects Main notes
    await page.getByRole("button", { name: "New sage note" }).click();
    const mainSage = page.locator('article[data-note-color="sage"]').first();
    await mainSage.waitFor();
    await mainSage.getByRole("textbox", { name: "Note title" }).fill("Keep on main");
    await mainSage.getByRole("textbox", { name: "Note title" }).blur();
    await mainSage.getByText("Saved", { exact: true }).waitFor();

    // Setup Hidden vault and create 1 hidden note
    await setupHiddenVault(page, "initial-pass-111");
    await page.getByRole("button", { name: "New yellow note" }).click();
    const hiddenNote = page.locator('article[data-note-color="yellow"]').first();
    await hiddenNote.waitFor();
    await hiddenNote.getByRole("textbox", { name: "Note title" }).fill("Vault secret");
    await hiddenNote.getByRole("textbox", { name: "Note title" }).blur();
    await hiddenNote.getByText("Saved", { exact: true }).waitFor();

    // 1. Change password via Hidden Settings dropdown
    await page.getByTestId("workspace-settings-trigger").click();
    await page.getByTestId("hidden-settings-change-password").click();
    const dialog = page.getByTestId("hidden-notes-dialog");
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute("data-dialog-mode"), "change-password");

    // Wrong current password rejected
    await dialog.getByTestId("hidden-change-current").fill("wrong-current-pass");
    await dialog.getByTestId("hidden-change-new").fill("updated-pass-222");
    await dialog.getByTestId("hidden-change-confirm").fill("updated-pass-222");
    await dialog.getByTestId("hidden-change-submit").click();
    assert.match(
      (await dialog.getByTestId("hidden-dialog-error").textContent()) ?? "",
      /incorrect/i,
    );

    // Valid password change succeeds
    await dialog.getByTestId("hidden-change-current").fill("initial-pass-111");
    await dialog.getByTestId("hidden-change-submit").click();
    await dialog.waitFor({ state: "hidden" });

    // 2. Reload auto-locks and returns to Main
    await page.reload();
    await page.locator('[data-canvas-mode="main"]').waitFor();
    await page.locator('article[data-note-color="sage"]').waitFor();

    // Old password fails; new password unlocks and still decrypts "Vault secret"
    await page.getByTestId("workspace-hidden-notes-trigger").click();
    await dialog.waitFor();
    await dialog.getByTestId("hidden-unlock-password").fill("initial-pass-111");
    await dialog.getByTestId("hidden-unlock-submit").click();
    await dialog.getByTestId("hidden-dialog-error").waitFor();

    await dialog.getByTestId("hidden-unlock-password").fill("updated-pass-222");
    await dialog.getByTestId("hidden-unlock-submit").click();
    await page.getByTestId("hidden-canvas-heading").waitFor();
    assert.equal(
      await page.locator('article[data-note-color="yellow"] input[aria-label="Note title"]').inputValue(),
      "Vault secret",
    );

    // 3. Idle auto-lock after 15 minutes using Playwright fake clock
    await page.clock.install();
    await page.getByTestId("hidden-lock-and-return").click();
    await page.locator('[data-canvas-mode="main"]').waitFor();
    await unlockHiddenVault(page, "updated-pass-222");
    await page.clock.fastForward(15 * 60 * 1000 + 500);
    await page.locator('[data-canvas-mode="main"]').waitFor();
    await page.getByText("Hidden notes locked due to inactivity.").waitFor();

    // 4. Forgot password -> Reset hidden notes (requires typing RESET)
    await page.getByTestId("workspace-hidden-notes-trigger").click();
    await dialog.waitFor();
    await dialog.getByTestId("hidden-forgot-reset-link").click();
    assert.equal(await dialog.getAttribute("data-dialog-mode"), "reset");
    assert.equal(await dialog.getByTestId("hidden-reset-submit").isDisabled(), true);

    await dialog.getByTestId("hidden-reset-confirm-input").fill("reset");
    assert.equal(await dialog.getByTestId("hidden-reset-submit").isDisabled(), true);

    await dialog.getByTestId("hidden-reset-confirm-input").fill("RESET");
    assert.equal(await dialog.getByTestId("hidden-reset-submit").isDisabled(), false);
    await dialog.getByTestId("hidden-reset-submit").click();
    await dialog.waitFor({ state: "hidden" });

    // Main note is untouched; clicking Lock button now prompts fresh Setup again
    assert.equal(
      await page.locator('article[data-note-color="sage"] input[aria-label="Note title"]').inputValue(),
      "Keep on main",
    );
    await page.getByTestId("workspace-hidden-notes-trigger").click();
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute("data-dialog-mode"), "setup");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("mobile 360x780 & 320x600: zero horizontal overflow in Main navbar, dialogs, and Hidden notes view", async () => {
  for (const viewport of [
    { width: 360, height: 780 },
    { width: 320, height: 600 },
  ]) {
    const context = await browser.newContext({ viewport });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const pageErrors = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.goto(workspaceUrl);
      await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
      await assertNoHorizontalOverflow(page, `${viewport.width}px Main empty`);

      // Setup dialog fits without overflow
      await page.getByTestId("workspace-hidden-notes-trigger").click();
      const dialog = page.getByTestId("hidden-notes-dialog");
      await dialog.waitFor();
      await assertNoHorizontalOverflow(page, `${viewport.width}px Setup dialog`);

      await dialog.getByTestId("hidden-setup-password").fill("mobile-pass-2026");
      await dialog.getByTestId("hidden-setup-confirm").fill("mobile-pass-2026");
      await dialog.getByTestId("hidden-setup-submit").click();
      await page.getByTestId("hidden-canvas-heading").waitFor();
      await assertNoHorizontalOverflow(page, `${viewport.width}px Hidden empty`);

      // Narrow screen defaults to List view in Hidden mode too
      assert.equal(
        await page.getByTestId("note-canvas-viewport").getAttribute("data-view-mode"),
        "stack",
      );

      // Lock and return button remains accessible at 320px/360px and restores keyboard focus to Open hidden notes
      await page.getByTestId("hidden-lock-and-return").focus();
      await page.keyboard.press("Enter");
      await page.locator('[data-canvas-mode="main"]').waitFor();
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("data-testid") === "workspace-hidden-notes-trigger",
      );
      await assertNoHorizontalOverflow(page, `${viewport.width}px Main after lock`);

      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  }
});

test("review regressions: BFCache lock, open unlock invalidation, stale Undo conflict, idle dialog/draft safety, and corrupt envelope isolation", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const pageA = await context.newPage();
    pageA.setDefaultTimeout(15_000);
    const pageErrors = [];
    pageA.on("pageerror", (err) => pageErrors.push(err.message));

    await pageA.goto(workspaceUrl);
    await pageA.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Setup vault and create 1 hidden note
    await setupHiddenVault(pageA, "rev-pass-initial-1");
    await pageA.getByRole("button", { name: "New peach note" }).click();
    const hiddenCard = pageA.locator('article[data-note-color="peach"]').first();
    await hiddenCard.waitFor();
    await hiddenCard.getByRole("textbox", { name: "Note title" }).fill("BFCache secret");
    await hiddenCard.getByRole("textbox", { name: "Note title" }).blur();
    await hiddenCard.getByText("Saved", { exact: true }).waitFor();

    // P1-1: Navigate to /docs then Browser Back -> must resume locked on Main with zero decrypted Hidden notes
    await pageA.goto(new URL("/docs", origin).href);
    await pageA.getByRole("heading", { name: /documentation|guide|note it/i }).first().waitFor();
    await pageA.goBack();
    await pageA.locator('[data-canvas-mode="main"]').waitFor();
    assert.equal(await pageA.getByTestId("hidden-canvas-heading").count(), 0);
    assert.equal(await pageA.locator("article[data-note-id]").count(), 0);

    // P1-3: Open Unlock dialog in Tab A, change password in Tab B -> Tab A closes/invalidates open unlock dialog
    await pageA.getByTestId("workspace-hidden-notes-trigger").click();
    const dialogA = pageA.getByTestId("hidden-notes-dialog");
    await dialogA.waitFor();
    assert.equal(await dialogA.getAttribute("data-dialog-mode"), "unlock");

    const pageB = await context.newPage();
    pageB.setDefaultTimeout(15_000);
    pageB.on("pageerror", (err) => pageErrors.push(err.message));
    await pageB.goto(workspaceUrl);
    await unlockHiddenVault(pageB, "rev-pass-initial-1");
    await pageB.getByTestId("workspace-settings-trigger").click();
    await pageB.getByTestId("hidden-settings-change-password").click();
    const dialogB = pageB.getByTestId("hidden-notes-dialog");
    await dialogB.waitFor();
    await dialogB.getByTestId("hidden-change-current").fill("rev-pass-initial-1");
    await dialogB.getByTestId("hidden-change-new").fill("rev-pass-rotated-2");
    await dialogB.getByTestId("hidden-change-confirm").fill("rev-pass-rotated-2");
    await dialogB.getByTestId("hidden-change-submit").click();
    await dialogB.waitFor({ state: "hidden" });

    // Tab A's already-open unlock dialog must close cleanly on cross-tab vault-changed
    await dialogA.waitFor({ state: "hidden" });

    // P1-4: Move note to Hidden in Tab A, edit it in Tab B, click Undo in Tab A -> Undo fails & preserves Tab B edit
    await pageA.getByRole("button", { name: "New lavender note" }).click();
    const mainCardA = pageA.locator('article[data-note-color="lavender"]').first();
    await mainCardA.waitFor();
    await mainCardA.getByRole("textbox", { name: "Note title" }).fill("Original before move");
    await mainCardA.getByRole("textbox", { name: "Note title" }).blur();
    await mainCardA.getByText("Saved", { exact: true }).waitFor();
    const movedId = await mainCardA.getAttribute("data-note-id");

    await mainCardA.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-hidden").click();
    const moveDialogA = pageA.getByTestId("hidden-move-dialog");
    await moveDialogA.waitFor();
    await moveDialogA.getByTestId("hidden-move-confirm").click();
    await moveDialogA.waitFor({ state: "hidden" });
    const undoToastA = pageA.getByTestId("workspace-move-toast");
    await undoToastA.waitFor();

    // Tab B sees moved note on Hidden canvas and edits its title (bumping revision 1 -> 2)
    const movedCardB = pageB.locator(`article[data-note-id="${movedId}"]`);
    await movedCardB.waitFor();
    await movedCardB.getByRole("textbox", { name: "Note title" }).fill("Edited in Tab B");
    await movedCardB.getByRole("textbox", { name: "Note title" }).blur();
    await movedCardB.getByText("Saved", { exact: true }).waitFor();

    // Clicking Undo in Tab A must reject stale revision and preserve Tab B's hidden edit
    await undoToastA.getByTestId("workspace-toast-undo-move").click();
    await pageA.getByTestId("workspace-info-toast").getByText("Could not undo move").waitFor();
    assert.equal(await pageA.locator(`article[data-note-id="${movedId}"]`).count(), 0);
    assert.equal(
      await movedCardB.getByRole("textbox", { name: "Note title" }).inputValue(),
      "Edited in Tab B",
    );

    // P2-1 & P2-2: Idle lock closes open Change password dialog, clears fields, and flushes/saves input-only draft
    await pageB.clock.install();
    await pageB.getByTestId("hidden-lock-and-return").click();
    await pageB.locator('[data-canvas-mode="main"]').waitFor();
    await unlockHiddenVault(pageB, "rev-pass-rotated-2");
    const cardB2 = pageB.locator(`article[data-note-id="${movedId}"]`);
    await cardB2.waitFor();

    // Issue input-only edit (no keydown) -> must renew timer AND flush/save cleanly when idle fires
    await pageB.clock.fastForward(10 * 60 * 1000);
    await cardB2.getByRole("textbox", { name: "Note title" }).evaluate((el) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(el, "Saved on idle flush");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // 10 more minutes (total 20m since unlock, only 10m since input) -> must STILL be unlocked!
    await pageB.clock.fastForward(10 * 60 * 1000);
    assert.equal(await pageB.getByTestId("hidden-canvas-heading").count(), 1);

    // Open Change password dialog, type a draft secret, then let 5+ more minutes pass to fire idle lock
    await pageB.getByTestId("workspace-settings-trigger").click();
    await pageB.getByTestId("hidden-settings-change-password").click();
    await dialogB.waitFor();
    await dialogB.getByTestId("hidden-change-new").fill("should-be-cleared");
    await pageB.clock.fastForward(15 * 60 * 1000 + 500);
    await pageB.locator('[data-canvas-mode="main"]').waitFor();
    await pageB.clock.fastForward(300);
    await dialogB.waitFor({ state: "hidden" });

    // Re-unlock -> verify the input-only draft was flushed & encrypted before lock!
    await unlockHiddenVault(pageB, "rev-pass-rotated-2");
    assert.equal(
      await pageB.locator(`article[data-note-id="${movedId}"] input[aria-label="Note title"]`).inputValue(),
      "Saved on idle flush",
    );

    // P2-3: Corrupt 1 hidden note envelope directly in IndexedDB -> healthy note stays visible + warning banner shown
    await pageB.getByTestId("hidden-lock-and-return").click();
    await pageB.locator('[data-canvas-mode="main"]').waitFor();
    await pageB.evaluate(async (corruptId) => {
      await new Promise((resolve, reject) => {
        const req = indexedDB.open("note-it", 60);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("hiddenNotes", "readwrite");
          const store = tx.objectStore("hiddenNotes");
          const getReq = store.get(corruptId);
          getReq.onsuccess = () => {
            const row = getReq.result;
            row.envelope.ciphertext = btoa("corrupted-payload-bytes-00000000");
            store.put(row);
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
    }, movedId);

    await unlockHiddenVault(pageB, "rev-pass-rotated-2");
    await pageB.getByTestId("hidden-corrupted-notes-alert").waitFor();
    // Healthy "BFCache secret" note is still visible and decrypted!
    assert.equal(
      await pageB.locator('article[data-note-color="peach"] input[aria-label="Note title"]').inputValue(),
      "BFCache secret",
    );

    // P1-E: Password rotation committed while submitting tab idle-locks STILL broadcasts & locks peer tab
    await pageA.bringToFront();
    await unlockHiddenVault(pageA, "rev-pass-rotated-2");
    assert.equal(await pageA.getByTestId("hidden-canvas-heading").count(), 1);

    await pageB.bringToFront();
    await pageB.getByTestId("workspace-settings-trigger").click();
    await pageB.getByTestId("hidden-settings-change-password").click();
    await dialogB.waitFor();
    await dialogB.getByTestId("hidden-change-current").fill("rev-pass-rotated-2");
    await dialogB.getByTestId("hidden-change-new").fill("rev-pass-rotated-3");
    await dialogB.getByTestId("hidden-change-confirm").fill("rev-pass-rotated-3");

    // Hold the IndexedDB transaction's oncomplete handler AFTER hiddenVault.put commits,
    // so we can deterministically fire Tab B's idle lock before updateVault() resolves.
    await pageB.evaluate(() => {
      window.__vaultCompleteHeld = false;
      window.__releaseVaultComplete = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenVault") &&
            !window.__vaultCompleteHeld
          ) {
            window.__vaultCompleteHeld = true;
            return desc.set.call(this, (event) => {
              window.__releaseVaultComplete = () => fn.call(this, event);
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreIdbListener = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await dialogB.getByTestId("hidden-change-submit").click();
    await pageB.waitForFunction(() => typeof window.__releaseVaultComplete === "function");

    // Idle-lock Tab B while the committed password rotation response is still pending!
    await pageB.clock.fastForward(15 * 60 * 1000 + 500);
    await pageB.locator('[data-canvas-mode="main"]').waitFor();
    await pageB.clock.fastForward(300);
    await dialogB.waitFor({ state: "hidden" });

    // Now release the committed vault transaction completion in Tab B
    await pageB.evaluate(() => {
      window.__restoreIdbListener?.();
      window.__releaseVaultComplete?.();
    });

    // Peer Tab A MUST lock back to Main even though Tab B already closed/invalidated its dialog!
    await pageA.locator('[data-canvas-mode="main"]').waitFor();
    assert.equal(await pageA.getByTestId("hidden-canvas-heading").count(), 0);

    // P2-1 (Pass 3): Failed move canceled before commit MUST NOT remove the live Main note from peer Tab B
    await pageA.bringToFront();
    await pageA.getByRole("button", { name: "New sage note" }).click();
    const cancelTestCardA = pageA.locator('article[data-note-color="sage"]').first();
    await cancelTestCardA.waitFor();
    await cancelTestCardA.getByRole("textbox", { name: "Note title" }).fill("Stay on main if aborted");
    await cancelTestCardA.getByRole("textbox", { name: "Note title" }).blur();
    await cancelTestCardA.getByText("Saved", { exact: true }).waitFor();
    const cancelTestId = await cancelTestCardA.getAttribute("data-note-id");

    const cancelTestCardB = pageB.locator(`article[data-note-id="${cancelTestId}"]`);
    await cancelTestCardB.waitFor();

    // Abort Tab A's move BEFORE it commits to hiddenNotes
    await pageA.evaluate(() => {
      const origAdd = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        const req = origAdd.apply(this, args);
        if (this.name === "hiddenNotes") {
          IDBObjectStore.prototype.add = origAdd;
          req.addEventListener("success", () => this.transaction.abort(), { once: true });
        }
        return req;
      };
    });

    await cancelTestCardA.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-hidden").click();
    const moveDialogCancel = pageA.getByTestId("hidden-move-dialog");
    await moveDialogCancel.waitFor();
    await moveDialogCancel.getByTestId("hidden-move-confirm").click();
    await moveDialogCancel.getByTestId("hidden-move-error").waitFor();

    // Cancel after failed move -> peer Tab B refreshes and MUST keep the unmoved Main note!
    await moveDialogCancel.getByRole("button", { name: "Cancel" }).click();
    await moveDialogCancel.waitFor({ state: "hidden" });
    await pageB.waitForTimeout(250);
    assert.equal(await pageB.locator(`article[data-note-id="${cancelTestId}"]`).count(), 1);
    assert.equal(await pageA.locator(`article[data-note-id="${cancelTestId}"]`).count(), 1);

    await pageB.close();
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (P2-2 Pass 3 & P2 Pass 4): first-time setup preserves move operationId and recovers Undo even if a peer refresh removes the source card before response drops", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Create Main note BEFORE vault is set up
    await page.getByRole("button", { name: "New yellow note" }).click();
    const card = page.locator('article[data-note-color="yellow"]').first();
    await card.waitFor();
    await card.getByRole("textbox", { name: "Note title" }).fill("Setup recovery note");
    await card.getByRole("textbox", { name: "Note title" }).blur();
    await card.getByText("Saved", { exact: true }).waitFor();
    const noteId = await card.getAttribute("data-note-id");

    // Request Move to Hidden -> confirm -> deferred to first-time Setup dialog
    await card.getByRole("button", { name: "More note actions" }).click();
    await page.getByTestId("note-menu-move-to-hidden").click();
    const moveDialog = page.getByTestId("hidden-move-dialog");
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();

    const setupDialog = page.getByTestId("hidden-notes-dialog");
    await setupDialog.waitFor();
    assert.equal(await setupDialog.getAttribute("data-dialog-mode"), "setup");

    // Let the post-setup move COMMIT to IndexedDB (writing hiddenMoveReceipts), hold Dexie's
    // oncomplete callback so the move remains in flight while a peer refresh removes the card
    // from Tab A's Main DOM, then invoke Dexie's onabort to simulate a dropped response!
    await page.evaluate(() => {
      window.__committedMoveHeld = false;
      window.__rejectHeldMove = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            !window.__committedMoveHeld
          ) {
            window.__committedMoveHeld = true;
            return desc.set.call(this, () => {
              window.__rejectHeldMove = () => {
                if (typeof this.onabort === "function") {
                  this.onabort(new Event("abort"));
                }
              };
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreIdbTx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await setupDialog.getByTestId("hidden-setup-password").fill("first-setup-pass-1");
    await setupDialog.getByTestId("hidden-setup-confirm").fill("first-setup-pass-1");
    await setupDialog.getByTestId("hidden-setup-submit").click();
    await page.waitForFunction(() => typeof window.__rejectHeldMove === "function");

    // Peer Tab B triggers a Main refresh in Tab A while Tab A's committed move response is still held!
    const peer = await context.newPage();
    peer.setDefaultTimeout(15_000);
    await peer.goto(workspaceUrl);
    await peer.getByRole("button", { name: "New sage note" }).click();
    const peerCard = peer.locator('article[data-note-color="sage"]').first();
    await peerCard.waitFor();
    await peerCard.getByText("Saved", { exact: true }).waitFor();

    // Tab A refreshes Main via IndexedDB observer: the moved yellow card disappears from Tab A's Main DOM!
    await page.waitForFunction(
      (movedId) => document.querySelectorAll(`article[data-note-id="${movedId}"]`).length === 0,
      noteId,
    );

    // Now drop Tab A's held move response!
    await page.evaluate(() => {
      window.__restoreIdbTx?.();
      window.__rejectHeldMove?.();
    });

    // Even though the source card is ALREADY gone from Tab A's Main DOM, Move dialog MUST reopen!
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-error").waitFor();

    // Clicking Move note replays the exact operationId receipt and recovers the Undo toast!
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await moveDialog.waitFor({ state: "hidden" });
    const moveToast = page.getByTestId("workspace-move-toast");
    await moveToast.waitFor();
    await moveToast.getByText("Moved to Hidden notes").waitFor();

    // Clicking the recovered Undo button brings the note right back to Main!
    await moveToast.getByTestId("workspace-toast-undo-move").click();
    await page.locator(`article[data-note-id="${noteId}"]`).waitFor();

    await peer.close();
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (P2 Pass 5): switching to Hidden while a post-setup Main -> Hidden move is pending preserves direction on recovery and never reverses the move", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Create Main note before vault setup
    await page.getByRole("button", { name: "New peach note" }).click();
    const card = page.locator('article[data-note-color="peach"]').first();
    await card.waitFor();
    await card.getByRole("textbox", { name: "Note title" }).fill("Stay hidden on recovery");
    await card.getByRole("textbox", { name: "Note title" }).blur();
    await card.getByText("Saved", { exact: true }).waitFor();
    const noteId = await card.getAttribute("data-note-id");

    // Start Move to Hidden -> deferred to first-time Setup
    await card.getByRole("button", { name: "More note actions" }).click();
    await page.getByTestId("note-menu-move-to-hidden").click();
    const moveDialog = page.getByTestId("hidden-move-dialog");
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();

    const setupDialog = page.getByTestId("hidden-notes-dialog");
    await setupDialog.waitFor();
    assert.equal(await setupDialog.getAttribute("data-dialog-mode"), "setup");

    // Hold post-setup move completion AFTER IndexedDB commits it
    await page.evaluate(() => {
      window.__committedMoveHeld = false;
      window.__rejectHeldMove = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            !window.__committedMoveHeld
          ) {
            window.__committedMoveHeld = true;
            return desc.set.call(this, () => {
              window.__rejectHeldMove = () => {
                if (typeof this.onabort === "function") {
                  this.onabort(new Event("abort"));
                }
              };
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreIdbTx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await setupDialog.getByTestId("hidden-setup-password").fill("switch-canvas-pass-1");
    await setupDialog.getByTestId("hidden-setup-confirm").fill("switch-canvas-pass-1");
    await setupDialog.getByTestId("hidden-setup-submit").click();
    await page.waitForFunction(() => typeof window.__rejectHeldMove === "function");

    // While the post-setup move response is still held, unlock Hidden notes!
    await unlockHiddenVault(page, "switch-canvas-pass-1");
    await page.locator(`article[data-note-id="${noteId}"]`).waitFor();

    // Now drop the held Main -> Hidden response while on Hidden canvas!
    await page.evaluate(() => {
      window.__restoreIdbTx?.();
      window.__rejectHeldMove?.();
    });

    // Recovery dialog MUST preserve original direction ("to-hidden": "Move to Hidden notes?"), NOT "Move to Main canvas?"!
    await moveDialog.waitFor();
    assert.equal(await moveDialog.getAttribute("data-move-direction"), "to-hidden");
    await moveDialog.getByRole("heading", { name: "Move to Hidden notes?" }).waitFor();

    // Clicking Move note replays the original Main -> Hidden receipt; note MUST STAY on Hidden (never reversed to Main)!
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await moveDialog.waitFor({ state: "hidden" });
    await page.getByTestId("workspace-move-toast").getByText("Moved to Hidden notes").waitFor();
    assert.equal(await page.locator(`article[data-note-id="${noteId}"]`).count(), 1);

    // Lock and return -> confirm Main canvas does NOT have the note!
    await page.getByTestId("hidden-lock-and-return").click();
    await page.locator('[data-canvas-mode="main"]').waitFor();
    assert.equal(await page.locator(`article[data-note-id="${noteId}"]`).count(), 0);

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (P2 Pass 6): overlapping second move queues first move's recovery dialog until the second settles and preserves Retry + Undo", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Create Main note #1 before vault setup
    await page.getByRole("button", { name: "New peach note" }).click();
    const card1 = page.locator('article[data-note-color="peach"]').first();
    await card1.waitFor();
    await card1.getByRole("textbox", { name: "Note title" }).fill("First move note");
    await card1.getByRole("textbox", { name: "Note title" }).blur();
    await card1.getByText("Saved", { exact: true }).waitFor();
    const note1Id = await card1.getAttribute("data-note-id");

    // Start Move to Hidden on note #1 -> deferred to first-time Setup
    await card1.getByRole("button", { name: "More note actions" }).click();
    await page.getByTestId("note-menu-move-to-hidden").click();
    const moveDialog = page.getByTestId("hidden-move-dialog");
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();

    const setupDialog = page.getByTestId("hidden-notes-dialog");
    await setupDialog.waitFor();

    // Hold BOTH the first move's (to-hidden) and the second move's (to-main) IndexedDB oncomplete handlers
    await page.evaluate(() => {
      window.__heldMoves = [];
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__heldMoves.length < 2
          ) {
            const slot = window.__heldMoves.length;
            window.__heldMoves.push({ slot, ready: false });
            return desc.set.call(this, (event) => {
              window.__heldMoves[slot] = {
                slot,
                ready: true,
                complete: () => fn.call(this, event),
                abort: () => {
                  if (typeof this.onabort === "function") {
                    this.onabort(new Event("abort"));
                  }
                },
              };
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreOverlapTx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await setupDialog.getByTestId("hidden-setup-password").fill("overlap-pass-2026");
    await setupDialog.getByTestId("hidden-setup-confirm").fill("overlap-pass-2026");
    await setupDialog.getByTestId("hidden-setup-submit").click();
    await page.waitForFunction(() => window.__heldMoves?.[0]?.ready === true);

    // Unlock Hidden while Move #1's response is still held, and create a second hidden note (#2)
    await unlockHiddenVault(page, "overlap-pass-2026");
    await page.locator(`article[data-note-id="${note1Id}"]`).waitFor();
    await page.getByRole("button", { name: "New sage note" }).click();
    const card2 = page.locator('article[data-note-color="sage"]').first();
    await card2.waitFor();
    await card2.getByRole("textbox", { name: "Note title" }).fill("Second move note");
    await card2.getByRole("textbox", { name: "Note title" }).blur();
    await card2.getByText("Saved", { exact: true }).waitFor();
    const note2Id = await card2.getAttribute("data-note-id");

    // Start Move #2 (note #2 Hidden -> Main) and hold its committed response too
    await card2.getByRole("button", { name: "More note actions" }).click();
    await page.getByTestId("note-menu-move-to-main").click();
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await page.waitForFunction(() => window.__heldMoves?.[1]?.ready === true);

    // Drop Move #1's response while Move #2 is STILL in flight!
    await page.evaluate(() => {
      window.__heldMoves[0].abort();
    });

    // Now release Move #2's response (succeeds) -> Move #1's queued recovery dialog MUST appear cleanly!
    await page.evaluate(() => {
      window.__restoreOverlapTx?.();
      window.__heldMoves[1].complete();
    });

    const queuedRecoveryDialog = page.locator(
      '[data-testid="hidden-move-dialog"][data-move-direction="to-hidden"]',
    );
    await queuedRecoveryDialog.waitFor();
    await queuedRecoveryDialog.getByRole("heading", { name: "Move to Hidden notes?" }).waitFor();
    assert.equal(await queuedRecoveryDialog.getByTestId("hidden-move-confirm").isDisabled(), false);

    // Retry Move #1 -> succeeds cleanly and recovers Move #1's Undo toast!
    await queuedRecoveryDialog.getByTestId("hidden-move-confirm").click();
    await queuedRecoveryDialog.waitFor({ state: "hidden" });
    const recoveredToast = page
      .getByTestId("workspace-move-toast")
      .filter({ hasText: "Moved to Hidden notes" });
    await recoveredToast.waitFor();

    // Note #1 stays on Hidden, note #2 left Hidden and is on Main; clicking Undo restores Note #1 to Main!
    assert.equal(await page.locator(`article[data-note-id="${note1Id}"]`).count(), 1);
    assert.equal(await page.locator(`article[data-note-id="${note2Id}"]`).count(), 0);
    await recoveredToast.getByTestId("workspace-toast-undo-move").click();
    await page.waitForFunction(
      (id) => document.querySelectorAll(`article[data-note-id="${id}"]`).length === 0,
      note1Id,
    );
    await page.getByTestId("hidden-lock-and-return").click();
    await page.locator('[data-canvas-mode="main"]').waitFor();
    assert.equal(await page.locator(`article[data-note-id="${note2Id}"]`).count(), 1);
    assert.equal(await page.locator(`article[data-note-id="${note1Id}"]`).count(), 1);

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (P2 Pass 7): queued Main -> Hidden recovery survives Hidden idle auto-lock remount and supports Retry + Undo on Main", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Create Main note #1 before vault setup
    await page.getByRole("button", { name: "New peach note" }).click();
    const card1 = page.locator('article[data-note-color="peach"]').first();
    await card1.waitFor();
    await card1.getByRole("textbox", { name: "Note title" }).fill("Survive idle lock recovery");
    await card1.getByRole("textbox", { name: "Note title" }).blur();
    await card1.getByText("Saved", { exact: true }).waitFor();
    const note1Id = await card1.getAttribute("data-note-id");

    // Start Move to Hidden on note #1 -> deferred to first-time Setup
    await card1.getByRole("button", { name: "More note actions" }).click();
    await page.getByTestId("note-menu-move-to-hidden").click();
    const moveDialog = page.getByTestId("hidden-move-dialog");
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();

    const setupDialog = page.getByTestId("hidden-notes-dialog");
    await setupDialog.waitFor();

    // Hold BOTH Move #1 (post-setup to-hidden) and Move #2 (to-main) oncomplete handlers
    await page.evaluate(() => {
      window.__heldMoves = [];
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__heldMoves.length < 2
          ) {
            const slot = window.__heldMoves.length;
            window.__heldMoves.push({ slot, ready: false });
            return desc.set.call(this, (event) => {
              window.__heldMoves[slot] = {
                slot,
                ready: true,
                complete: () => fn.call(this, event),
                abort: () => {
                  if (typeof this.onabort === "function") {
                    this.onabort(new Event("abort"));
                  }
                },
              };
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreIdleOverlapTx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await setupDialog.getByTestId("hidden-setup-password").fill("idle-overlap-pass-1");
    await setupDialog.getByTestId("hidden-setup-confirm").fill("idle-overlap-pass-1");
    await setupDialog.getByTestId("hidden-setup-submit").click();
    await page.waitForFunction(() => window.__heldMoves?.[0]?.ready === true);

    // Install fake clock before unlocking Hidden so we can fire the 15-minute idle lock cleanly
    await page.clock.install();
    await unlockHiddenVault(page, "idle-overlap-pass-1");
    await page.locator(`article[data-note-id="${note1Id}"]`).waitFor();

    // Create Hidden note #2 and start moving it to Main while holding its response
    await page.getByRole("button", { name: "New sage note" }).click();
    const card2 = page.locator('article[data-note-color="sage"]').first();
    await card2.waitFor();
    await card2.getByRole("textbox", { name: "Note title" }).fill("Second note across idle lock");
    await card2.getByRole("textbox", { name: "Note title" }).blur();
    await card2.getByText("Saved", { exact: true }).waitFor();
    const note2Id = await card2.getAttribute("data-note-id");

    await card2.getByRole("button", { name: "More note actions" }).click();
    await page.getByTestId("note-menu-move-to-main").click();
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await page.waitForFunction(() => window.__heldMoves?.[1]?.ready === true);

    // Drop Move #1 while Move #2 is pending -> queued in workspace-owned recovery queue
    await page.evaluate(() => {
      window.__heldMoves[0].abort();
    });

    // Trigger 15-minute idle auto-lock -> Hidden NoteCanvas unmounts and Main NoteCanvas mounts!
    await page.clock.fastForward(15 * 60 * 1000 + 500);
    await page.locator('[data-canvas-mode="main"]').waitFor();

    // Release Move #2's response now
    await page.evaluate(() => {
      window.__restoreIdleOverlapTx?.();
      window.__heldMoves[1].complete();
    });

    // Move #1's queued recovery dialog MUST surface immediately on Main with enabled Move note button!
    await moveDialog.waitFor();
    assert.equal(await moveDialog.getAttribute("data-move-direction"), "to-hidden");
    await moveDialog.getByRole("heading", { name: "Move to Hidden notes?" }).waitFor();
    assert.equal(await moveDialog.getByTestId("hidden-move-confirm").isDisabled(), false);

    // Retry Move #1 on Main -> recovers Undo toast -> clicking Undo restores Note #1 right back to Main!
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await moveDialog.waitFor({ state: "hidden" });
    const undoToast = page.getByTestId("workspace-move-toast");
    await undoToast.waitFor();
    await undoToast.getByText("Moved to Hidden notes").waitFor();
    await undoToast.getByTestId("workspace-toast-undo-move").click();

    await page.locator(`article[data-note-id="${note1Id}"]`).waitFor();
    await page.locator(`article[data-note-id="${note2Id}"]`).waitFor();
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (P2 Pass 8): in-flight Main -> Hidden retry survives idle lock, peer reset cancels late recovery, and dropped Hidden -> Main reconciles Main after lock", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const pageA = await context.newPage();
    pageA.setDefaultTimeout(15_000);
    const pageErrors = [];
    pageA.on("pageerror", (err) => pageErrors.push(err.message));

    await pageA.goto(workspaceUrl);
    await pageA.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // --- Case 1: In-flight Main -> Hidden retry dropped after Hidden idle-locks still recovers on Main ---
    await pageA.getByRole("button", { name: "New peach note" }).click();
    const card1 = pageA.locator('article[data-note-color="peach"]').first();
    await card1.waitFor();
    await card1.getByRole("textbox", { name: "Note title" }).fill("Retry across idle lock");
    await card1.getByRole("textbox", { name: "Note title" }).blur();
    await card1.getByText("Saved", { exact: true }).waitFor();
    const note1Id = await card1.getAttribute("data-note-id");

    await card1.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-hidden").click();
    const moveDialog = pageA.getByTestId("hidden-move-dialog");
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();

    const setupDialog = pageA.getByTestId("hidden-notes-dialog");
    await setupDialog.waitFor();

    // Hold BOTH the initial post-setup move AND the first Retry attempt on hiddenMoveReceipts
    await pageA.evaluate(() => {
      window.__heldMoves = [];
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__heldMoves.length < 2
          ) {
            const slot = window.__heldMoves.length;
            window.__heldMoves.push({ slot, ready: false });
            return desc.set.call(this, () => {
              window.__heldMoves[slot] = {
                slot,
                ready: true,
                abort: () => {
                  if (typeof this.onabort === "function") {
                    this.onabort(new Event("abort"));
                  }
                },
              };
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreCase1Tx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await setupDialog.getByTestId("hidden-setup-password").fill("pass8-test-vault-1");
    await setupDialog.getByTestId("hidden-setup-confirm").fill("pass8-test-vault-1");
    await setupDialog.getByTestId("hidden-setup-submit").click();
    await pageA.waitForFunction(() => window.__heldMoves?.[0]?.ready === true);

    await pageA.clock.install();
    await unlockHiddenVault(pageA, "pass8-test-vault-1");
    await pageA.locator(`article[data-note-id="${note1Id}"]`).waitFor();

    // Drop initial move -> recovery dialog opens on Hidden
    await pageA.evaluate(() => window.__heldMoves[0].abort());
    await moveDialog.waitFor();
    assert.equal(await moveDialog.getAttribute("data-move-direction"), "to-hidden");

    // Click Retry while on Hidden -> hold retry -> trigger idle lock -> drop retry response
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await pageA.waitForFunction(() => window.__heldMoves?.[1]?.ready === true);
    await pageA.clock.fastForward(15 * 60 * 1000 + 500);
    await pageA.locator('[data-canvas-mode="main"]').waitFor();
    await pageA.evaluate(() => {
      window.__restoreCase1Tx?.();
      window.__heldMoves[1].abort();
    });

    // Main MUST present recovery dialog so user can Retry and Undo!
    await moveDialog.waitFor();
    assert.equal(await moveDialog.getAttribute("data-move-direction"), "to-hidden");
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await moveDialog.waitFor({ state: "hidden" });
    const undoToast1 = pageA.getByTestId("workspace-move-toast");
    await undoToast1.waitFor();
    await undoToast1.getByTestId("workspace-toast-undo-move").click();
    await pageA.locator(`article[data-note-id="${note1Id}"]`).waitFor();

    // --- Case 3: Dropped Hidden -> Main move after idle lock reconciles Main ---
    await unlockHiddenVault(pageA, "pass8-test-vault-1");
    await pageA.getByRole("button", { name: "New sage note" }).click();
    const card2 = pageA.locator('article[data-note-color="sage"]').first();
    await card2.waitFor();
    await card2.getByRole("textbox", { name: "Note title" }).fill("Reconcile after lock");
    await card2.getByRole("textbox", { name: "Note title" }).blur();
    await card2.getByText("Saved", { exact: true }).waitFor();
    const note2Id = await card2.getAttribute("data-note-id");

    // Hold move-to-main completion AFTER commit, trigger idle lock, then drop response -> Main reconciles & shows note2
    await pageA.evaluate(() => {
      window.__dropToMain = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__dropToMain === null
          ) {
            window.__dropToMain = "pending";
            return desc.set.call(this, () => {
              window.__dropToMain = () => {
                if (typeof this.onabort === "function") {
                  this.onabort(new Event("abort"));
                }
              };
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreCase3Tx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await card2.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-main").click();
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await pageA.waitForFunction(() => typeof window.__dropToMain === "function");

    await pageA.clock.fastForward(15 * 60 * 1000 + 500);
    await pageA.locator('[data-canvas-mode="main"]').waitFor();

    // Observe the BroadcastChannel in peer Tab B to prove post-error reconciliation fires
    // BOTH after idle lock AND after idle lock + re-unlock of the same vault!
    const pageB = await context.newPage();
    pageB.setDefaultTimeout(15_000);
    await pageB.goto(workspaceUrl);
    await pageB.evaluate(() => {
      window.__reconcileCount = 0;
      const ch = new BroadcastChannel("note-it:hidden-vault:indexeddb");
      ch.addEventListener("message", (ev) => {
        if (ev.data?.type === "notes-reconcile") {
          window.__reconcileCount += 1;
        }
      });
      window.__reconcileChannel = ch;
    });

    await pageA.bringToFront();
    await pageA.evaluate(() => {
      window.__restoreCase3Tx?.();
      window.__dropToMain?.();
    });
    await pageA.locator(`article[data-note-id="${note2Id}"]`).waitFor();
    await pageB.waitForFunction(() => window.__reconcileCount >= 1);

    // P2-2 (Pass 9): Re-unlock the SAME vault before dropping a held Hidden -> Main response ->
    // MUST STILL broadcast notes-reconcile because the session changed across lock/re-unlock!
    await unlockHiddenVault(pageA, "pass8-test-vault-1");
    await pageA.getByRole("button", { name: "New lavender note" }).click();
    const card3 = pageA.locator('article[data-note-color="lavender"]').first();
    await card3.waitFor();
    await card3.getByRole("textbox", { name: "Note title" }).fill("Reconcile after reunlock");
    await card3.getByRole("textbox", { name: "Note title" }).blur();
    await card3.getByText("Saved", { exact: true }).waitFor();
    const note3Id = await card3.getAttribute("data-note-id");

    const reconcileCountBeforeReunlock = await pageB.evaluate(() => window.__reconcileCount);
    await pageA.evaluate(() => {
      window.__dropAfterReunlock = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__dropAfterReunlock === null
          ) {
            window.__dropAfterReunlock = "pending";
            return desc.set.call(this, () => {
              window.__dropAfterReunlock = () => {
                if (typeof this.onabort === "function") {
                  this.onabort(new Event("abort"));
                }
              };
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreReunlockTx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await card3.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-main").click();
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await pageA.waitForFunction(() => typeof window.__dropAfterReunlock === "function");

    // Idle-lock, then re-unlock the EXACT SAME vault, then drop the held move response!
    await pageA.clock.fastForward(15 * 60 * 1000 + 500);
    await pageA.locator('[data-canvas-mode="main"]').waitFor();
    await unlockHiddenVault(pageA, "pass8-test-vault-1");
    await pageA.evaluate(() => {
      window.__restoreReunlockTx?.();
      window.__dropAfterReunlock?.();
    });
    await pageB.waitForFunction(
      (prev) => window.__reconcileCount > prev,
      reconcileCountBeforeReunlock,
    );
    await pageA.getByTestId("hidden-lock-and-return").click();
    await pageA.locator('[data-canvas-mode="main"]').waitFor();

    // --- Case 2 & P2-1 (Pass 9): Peer vault reset suppresses BOTH late failure recovery AND late success Undo ---
    await pageB.bringToFront();
    await pageB.getByTestId("workspace-hidden-notes-trigger").click();
    const dialogB = pageB.getByTestId("hidden-notes-dialog");
    await dialogB.waitFor();
    await dialogB.getByTestId("hidden-forgot-reset-link").click();
    await dialogB.getByTestId("hidden-reset-confirm-input").fill("RESET");
    await dialogB.getByTestId("hidden-reset-submit").click();
    await dialogB.waitFor({ state: "hidden" });

    // 2a: Held post-setup move fails after peer vault reset -> NO recovery dialog
    await pageA.bringToFront();
    const mainCardA = pageA.locator(`article[data-note-id="${note3Id}"]`);
    await mainCardA.waitFor();
    await mainCardA.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-hidden").click();
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await setupDialog.waitFor();
    assert.equal(await setupDialog.getAttribute("data-dialog-mode"), "setup");

    await pageA.evaluate(() => {
      window.__dropAfterReset = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__dropAfterReset === null
          ) {
            window.__dropAfterReset = "pending";
            return desc.set.call(this, () => {
              window.__dropAfterReset = () => {
                if (typeof this.onabort === "function") {
                  this.onabort(new Event("abort"));
                }
              };
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreCase2Tx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await setupDialog.getByTestId("hidden-setup-password").fill("reset-race-pass-1");
    await setupDialog.getByTestId("hidden-setup-confirm").fill("reset-race-pass-1");
    await setupDialog.getByTestId("hidden-setup-submit").click();
    await pageA.waitForFunction(() => typeof window.__dropAfterReset === "function");

    await pageB.bringToFront();
    await pageB.getByTestId("workspace-hidden-notes-trigger").click();
    await dialogB.waitFor();
    await dialogB.getByTestId("hidden-forgot-reset-link").click();
    await dialogB.getByTestId("hidden-reset-confirm-input").fill("RESET");
    await dialogB.getByTestId("hidden-reset-submit").click();
    await dialogB.waitFor({ state: "hidden" });

    await pageA.bringToFront();
    await pageA.evaluate(() => {
      window.__restoreCase2Tx?.();
      window.__dropAfterReset?.();
    });
    await pageA.clock.fastForward(300);
    assert.equal(await pageA.getByTestId("hidden-move-dialog").count(), 0);

    // 2b (P2-1 Pass 9): Late SUCCESSFUL Main -> Hidden move delivered after peer vault reset -> NO Undo toast!
    await pageA.getByRole("button", { name: "New yellow note" }).click();
    const cardLateSuccess = pageA.locator('article[data-note-color="yellow"]').first();
    await cardLateSuccess.waitFor();
    await cardLateSuccess.getByRole("textbox", { name: "Note title" }).fill("Late success after reset");
    await cardLateSuccess.getByRole("textbox", { name: "Note title" }).blur();
    await cardLateSuccess.getByText("Saved", { exact: true }).waitFor();

    await cardLateSuccess.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-hidden").click();
    await moveDialog.waitFor();
    await moveDialog.getByTestId("hidden-move-confirm").click();
    await setupDialog.waitFor();

    await pageA.evaluate(() => {
      window.__completeAfterReset = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__completeAfterReset === null
          ) {
            window.__completeAfterReset = "pending";
            return desc.set.call(this, (event) => {
              window.__completeAfterReset = () => fn.call(this, event);
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreLateSuccessTx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await setupDialog.getByTestId("hidden-setup-password").fill("reset-late-ok-1");
    await setupDialog.getByTestId("hidden-setup-confirm").fill("reset-late-ok-1");
    await setupDialog.getByTestId("hidden-setup-submit").click();
    await pageA.waitForFunction(() => typeof window.__completeAfterReset === "function");

    // Reset the vault in peer Tab B while Tab A's committed move response is held
    await pageB.bringToFront();
    await pageB.getByTestId("workspace-hidden-notes-trigger").click();
    await dialogB.waitFor();
    await dialogB.getByTestId("hidden-forgot-reset-link").click();
    await dialogB.getByTestId("hidden-reset-confirm-input").fill("RESET");
    await dialogB.getByTestId("hidden-reset-submit").click();
    await dialogB.waitFor({ state: "hidden" });

    // Deliver Tab A's late SUCCESS response -> MUST NOT show "Moved to Hidden notes" or Undo!
    await pageA.bringToFront();
    await pageA.evaluate(() => {
      window.__restoreLateSuccessTx?.();
      window.__completeAfterReset?.();
    });
    await pageA.clock.fastForward(300);
    assert.equal(await pageA.getByTestId("workspace-move-toast").count(), 0);

    await pageB.evaluate(() => window.__reconcileChannel?.close());
    await pageB.close();
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (P2 Pass 10): late Hidden -> Main success after lock/re-unlock never removes a note that a peer tab already moved back to Hidden", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const pageA = await context.newPage();
    pageA.setDefaultTimeout(15_000);
    const pageErrors = [];
    pageA.on("pageerror", (err) => pageErrors.push(err.message));

    await pageA.goto(workspaceUrl);
    await pageA.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Setup vault and create 1 hidden note in Tab A
    await setupHiddenVault(pageA, "roundtrip-peer-pass-1");
    await pageA.getByRole("button", { name: "New peach note" }).click();
    const hiddenCardA = pageA.locator('article[data-note-color="peach"]').first();
    await hiddenCardA.waitFor();
    await hiddenCardA.getByRole("textbox", { name: "Note title" }).fill("Roundtrip peer safety");
    await hiddenCardA.getByRole("textbox", { name: "Note title" }).blur();
    await hiddenCardA.getByText("Saved", { exact: true }).waitFor();
    const noteId = await hiddenCardA.getAttribute("data-note-id");

    // Hold Tab A's Hidden -> Main success completion AFTER storage commits it
    await pageA.evaluate(() => {
      window.__completeDelayedToMain = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__completeDelayedToMain === null
          ) {
            window.__completeDelayedToMain = "pending";
            return desc.set.call(this, (event) => {
              window.__completeDelayedToMain = () => fn.call(this, event);
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreDelayedToMainTx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await pageA.clock.install();
    await hiddenCardA.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-main").click();
    const moveDialogA = pageA.getByTestId("hidden-move-dialog");
    await moveDialogA.waitFor();
    await moveDialogA.getByTestId("hidden-move-confirm").click();
    await pageA.waitForFunction(() => typeof window.__completeDelayedToMain === "function");

    // Tab A idle-locks and re-unlocks the same vault
    await pageA.clock.fastForward(15 * 60 * 1000 + 500);
    await pageA.locator('[data-canvas-mode="main"]').waitFor();
    await unlockHiddenVault(pageA, "roundtrip-peer-pass-1");

    // Peer Tab B loads Main (sees the note), moves it back to Hidden, and opens Hidden
    const pageB = await context.newPage();
    pageB.setDefaultTimeout(15_000);
    pageB.on("pageerror", (err) => pageErrors.push(err.message));
    await pageB.goto(workspaceUrl);
    const mainCardB = pageB.locator(`article[data-note-id="${noteId}"]`);
    await mainCardB.waitFor();
    await mainCardB.getByRole("button", { name: "More note actions" }).click();
    await pageB.getByTestId("note-menu-move-to-hidden").click();
    const moveDialogB = pageB.getByTestId("hidden-move-dialog");
    await moveDialogB.waitFor();
    await moveDialogB.getByTestId("hidden-move-confirm").click();
    await moveDialogB.waitFor({ state: "hidden" });

    await unlockHiddenVault(pageB, "roundtrip-peer-pass-1");
    await pageB.locator(`article[data-note-id="${noteId}"]`).waitFor();

    // Listen for notes-reconcile in Tab B (Nit Pass 11) before delivering Tab A's late response
    await pageB.evaluate(() => {
      window.__pass10ReconcileCount = 0;
      const ch = new BroadcastChannel("note-it:hidden-vault:indexeddb");
      ch.addEventListener("message", (ev) => {
        if (ev.data?.type === "notes-reconcile") {
          window.__pass10ReconcileCount += 1;
        }
      });
      window.__pass10Channel = ch;
    });

    // Now deliver Tab A's late Hidden -> Main success response!
    await pageA.bringToFront();
    await pageA.evaluate(() => {
      window.__restoreDelayedToMainTx?.();
      window.__completeDelayedToMain?.();
    });

    // Wait for observed notes-reconcile completion signal BEFORE asserting zero Undo & preserved card
    await pageB.waitForFunction(() => window.__pass10ReconcileCount >= 1);
    assert.equal(await pageA.getByTestId("workspace-move-toast").count(), 0);
    await pageB.bringToFront();
    assert.equal(await pageB.locator(`article[data-note-id="${noteId}"]`).count(), 1);
    assert.equal(
      await pageB.locator(`article[data-note-id="${noteId}"] input[aria-label="Note title"]`).inputValue(),
      "Roundtrip peer safety",
    );

    await pageB.evaluate(() => window.__pass10Channel?.close());
    await pageB.close();
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (P2 Pass 11): delayed Undo of Hidden -> Main never removes a Main card moved back by a peer tab", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const pageA = await context.newPage();
    pageA.setDefaultTimeout(15_000);
    const pageErrors = [];
    pageA.on("pageerror", (err) => pageErrors.push(err.message));

    await pageA.goto(workspaceUrl);
    await pageA.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Setup vault and create 1 hidden note in Tab A
    await setupHiddenVault(pageA, "undo-roundtrip-pass-1");
    await pageA.getByRole("button", { name: "New sage note" }).click();
    const hiddenCardA = pageA.locator('article[data-note-color="sage"]').first();
    await hiddenCardA.waitFor();
    await hiddenCardA.getByRole("textbox", { name: "Note title" }).fill("Undo roundtrip safety");
    await hiddenCardA.getByRole("textbox", { name: "Note title" }).blur();
    await hiddenCardA.getByText("Saved", { exact: true }).waitFor();
    const noteId = await hiddenCardA.getAttribute("data-note-id");

    // Move Hidden -> Main in Tab A so the Undo toast appears
    await hiddenCardA.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-main").click();
    const moveDialogA = pageA.getByTestId("hidden-move-dialog");
    await moveDialogA.waitFor();
    await moveDialogA.getByTestId("hidden-move-confirm").click();
    await moveDialogA.waitFor({ state: "hidden" });
    const undoToastA = pageA.getByTestId("workspace-move-toast");
    await undoToastA.waitFor();

    // Hold Undo's moveMainNoteToHidden oncomplete AFTER it commits in IndexedDB
    await pageA.evaluate(() => {
      window.__completeDelayedUndo = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__completeDelayedUndo === null
          ) {
            window.__completeDelayedUndo = "pending";
            return desc.set.call(this, (event) => {
              window.__completeDelayedUndo = () => fn.call(this, event);
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restoreDelayedUndoTx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    // Click Undo in Tab A (commits to Hidden, response held), then lock back to Main
    await undoToastA.getByTestId("workspace-toast-undo-move").click();
    await pageA.waitForFunction(() => typeof window.__completeDelayedUndo === "function");
    await pageA.getByTestId("hidden-lock-and-return").click();
    await pageA.locator('[data-canvas-mode="main"]').waitFor();

    // Peer Tab B unlocks Hidden, moves the note back to Main, and verifies it is on Main in BOTH tabs
    const pageB = await context.newPage();
    pageB.setDefaultTimeout(15_000);
    pageB.on("pageerror", (err) => pageErrors.push(err.message));
    await pageB.goto(workspaceUrl);
    await unlockHiddenVault(pageB, "undo-roundtrip-pass-1");
    const hiddenCardB = pageB.locator(`article[data-note-id="${noteId}"]`);
    await hiddenCardB.waitFor();
    await hiddenCardB.getByRole("button", { name: "More note actions" }).click();
    await pageB.getByTestId("note-menu-move-to-main").click();
    const moveDialogB = pageB.getByTestId("hidden-move-dialog");
    await moveDialogB.waitFor();
    await moveDialogB.getByTestId("hidden-move-confirm").click();
    await moveDialogB.waitFor({ state: "hidden" });

    // Confirm Tab A shows the note on Main BEFORE releasing Tab A's held Undo response
    await pageA.bringToFront();
    await pageA.locator(`article[data-note-id="${noteId}"]`).waitFor();

    // Observe notes-reconcile in Tab B (no fixed timeout) before releasing Tab A's held Undo response
    await pageB.evaluate(() => {
      window.__pass11ReconcileCount = 0;
      const ch = new BroadcastChannel("note-it:hidden-vault:indexeddb");
      ch.addEventListener("message", (ev) => {
        if (ev.data?.type === "notes-reconcile") {
          window.__pass11ReconcileCount += 1;
        }
      });
      window.__pass11Channel = ch;
    });

    // Release Tab A's held Undo response -> Tab A publishes notes-reconcile & keeps the committed Main card!
    await pageA.evaluate(() => {
      window.__restoreDelayedUndoTx?.();
      window.__completeDelayedUndo?.();
    });
    await pageB.waitForFunction(() => window.__pass11ReconcileCount >= 1);
    assert.equal(await pageA.locator(`article[data-note-id="${noteId}"]`).count(), 1);
    assert.equal(
      await pageA.locator(`article[data-note-id="${noteId}"] input[aria-label="Note title"]`).inputValue(),
      "Undo roundtrip safety",
    );

    await pageB.evaluate(() => window.__pass11Channel?.close());
    await pageB.close();
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (P2 Pass 12): delayed Hidden -> Main while unlocked never removes peer's updated Hidden card or shows stale Undo, and Undo broadcasts reconcile without waiting for local list", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const pageA = await context.newPage();
    pageA.setDefaultTimeout(15_000);
    const pageErrors = [];
    pageA.on("pageerror", (err) => pageErrors.push(err.message));

    await pageA.goto(workspaceUrl);
    await pageA.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Setup vault and create 1 hidden note in Tab A
    await setupHiddenVault(pageA, "pass12-reconcile-1");
    await pageA.getByRole("button", { name: "New peach note" }).click();
    const hiddenCardA = pageA.locator('article[data-note-color="peach"]').first();
    await hiddenCardA.waitFor();
    await hiddenCardA.getByRole("textbox", { name: "Note title" }).fill("Initial hidden title");
    await hiddenCardA.getByRole("textbox", { name: "Note title" }).blur();
    await hiddenCardA.getByText("Saved", { exact: true }).waitFor();
    const noteId = await hiddenCardA.getAttribute("data-note-id");

    // Hold Tab A's Hidden -> Main success completion AFTER storage commits it (Tab A stays unlocked!)
    await pageA.evaluate(() => {
      window.__completePass12ToMain = null;
      const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(fn) {
          if (
            typeof fn === "function" &&
            this.mode === "readwrite" &&
            Array.from(this.objectStoreNames).includes("hiddenMoveReceipts") &&
            window.__completePass12ToMain === null
          ) {
            window.__completePass12ToMain = "pending";
            return desc.set.call(this, (event) => {
              window.__completePass12ToMain = () => fn.call(this, event);
            });
          }
          return desc.set.call(this, fn);
        },
      });
      window.__restorePass12Tx = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", desc);
      };
    });

    await hiddenCardA.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-main").click();
    const moveDialogA = pageA.getByTestId("hidden-move-dialog");
    await moveDialogA.waitFor();
    await moveDialogA.getByTestId("hidden-move-confirm").click();
    await pageA.waitForFunction(() => typeof window.__completePass12ToMain === "function");

    // Peer Tab B edits the note on Main and moves it back to Hidden
    const pageB = await context.newPage();
    pageB.setDefaultTimeout(15_000);
    pageB.on("pageerror", (err) => pageErrors.push(err.message));
    await pageB.goto(workspaceUrl);
    const mainCardB = pageB.locator(`article[data-note-id="${noteId}"]`);
    await mainCardB.waitFor();
    await mainCardB.getByRole("textbox", { name: "Note title" }).fill("Updated by Tab B");
    await mainCardB.getByRole("textbox", { name: "Note title" }).blur();
    await mainCardB.getByText("Saved", { exact: true }).waitFor();
    await mainCardB.getByRole("button", { name: "More note actions" }).click();
    await pageB.getByTestId("note-menu-move-to-hidden").click();
    const moveDialogB = pageB.getByTestId("hidden-move-dialog");
    await moveDialogB.waitFor();
    await moveDialogB.getByTestId("hidden-move-confirm").click();
    await moveDialogB.waitFor({ state: "hidden" });

    // Tab A (still unlocked!) sees Tab B's updated hidden title BEFORE its old move response arrives
    await pageA.bringToFront();
    await pageA.waitForFunction(
      (id) =>
        document.querySelector(`article[data-note-id="${id}"] input[aria-label="Note title"]`)?.value ===
        "Updated by Tab B",
      noteId,
    );

    // Observe notes-reconcile in Tab B and release Tab A's old Hidden -> Main response
    await pageB.evaluate(() => {
      window.__pass12Reconcile = 0;
      const ch = new BroadcastChannel("note-it:hidden-vault:indexeddb");
      ch.addEventListener("message", (ev) => {
        if (ev.data?.type === "notes-reconcile") {
          window.__pass12Reconcile += 1;
        }
      });
      window.__pass12Channel = ch;
    });

    await pageA.evaluate(() => {
      window.__restorePass12Tx?.();
      window.__completePass12ToMain?.();
    });
    await moveDialogA.waitFor({ state: "hidden" });
    await pageB.waitForFunction(() => window.__pass12Reconcile >= 1);

    // Tab A MUST keep "Updated by Tab B" mounted on Hidden and show ZERO stale Undo toast!
    assert.equal(await pageA.locator(`article[data-note-id="${noteId}"]`).count(), 1);
    assert.equal(
      await pageA.locator(`article[data-note-id="${noteId}"] input[aria-label="Note title"]`).inputValue(),
      "Updated by Tab B",
    );
    assert.equal(await pageA.getByTestId("workspace-move-toast").count(), 0);

    // Part 2: Holding Tab A's actual IndexedDB getAll() list result after Undo MUST NOT block
    // notes-reconcile or peer Tab B from restoring the undone card!
    await pageA.getByTestId("hidden-lock-and-return").click();
    await pageA.locator('[data-canvas-mode="main"]').waitFor();
    await pageA.getByRole("button", { name: "New yellow note" }).click();
    const undoCardA = pageA.locator('article[data-note-color="yellow"]').first();
    await undoCardA.waitFor();
    await undoCardA.getByRole("textbox", { name: "Note title" }).fill("Immediate peer reconcile");
    await undoCardA.getByRole("textbox", { name: "Note title" }).blur();
    await undoCardA.getByText("Saved", { exact: true }).waitFor();
    const undoNoteId = await undoCardA.getAttribute("data-note-id");

    await undoCardA.getByRole("button", { name: "More note actions" }).click();
    await pageA.getByTestId("note-menu-move-to-hidden").click();
    await moveDialogA.waitFor();
    await moveDialogA.getByTestId("hidden-move-confirm").click();
    await moveDialogA.waitFor({ state: "hidden" });
    const undoToast = pageA.getByTestId("workspace-move-toast");
    await undoToast.waitFor();

    const reconcileBeforeUndo = await pageB.evaluate(() => window.__pass12Reconcile);
    // Hold Dexie's actual getAll() read result on the "notes" object store in Tab A
    await pageA.evaluate(() => {
      window.__releaseHeldReads = [];
      const origGetAll = IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll = function (...args) {
        const req = origGetAll.apply(this, args);
        if (this.name === "notes") {
          const desc = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess");
          Object.defineProperty(req, "onsuccess", {
            configurable: true,
            get() {
              return desc.get.call(this);
            },
            set(fn) {
              if (typeof fn === "function") {
                return desc.set.call(this, (event) => {
                  window.__releaseHeldReads.push(() => fn.call(this, event));
                });
              }
              return desc.set.call(this, fn);
            },
          });
        }
        return req;
      };
      window.__restoreHeldReads = () => {
        IDBObjectStore.prototype.getAll = origGetAll;
        const pending = window.__releaseHeldReads.splice(0);
        for (const fn of pending) fn();
      };
    });

    await undoToast.getByTestId("workspace-toast-undo-move").click();
    // Tab B MUST receive notes-reconcile AND render the restored card WHILE Tab A's read is still held!
    await pageB.waitForFunction(
      (prev) => window.__pass12Reconcile > prev,
      reconcileBeforeUndo,
    );
    await pageB.locator(`article[data-note-id="${undoNoteId}"]`).waitFor();
    assert.equal(await pageA.locator(`article[data-note-id="${undoNoteId}"]`).count(), 0);

    // Releasing Tab A's held getAll() restores Tab A's Main card cleanly
    await pageA.evaluate(() => window.__restoreHeldReads?.());
    await pageA.locator(`article[data-note-id="${undoNoteId}"]`).waitFor();

    await pageB.evaluate(() => window.__pass12Channel?.close());
    await pageB.close();
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});
