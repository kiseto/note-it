import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// Runs against the real /workspace route (IndexedDB default) in Chromium.
const { chromium, devices } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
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

async function rightClickLocator(page, locator, offsetX = 16, offsetY = 12) {
  const box = await locator.boundingBox();
  assert.ok(box, "Expected visible element bounding box");
  await page.mouse.click(
    box.x + Math.min(offsetX, box.width / 2),
    box.y + Math.min(offsetY, box.height / 2),
    { button: "right" }
  );
}

async function createTwoSeparatedNotes(page) {
  const viewport = page.getByTestId("note-canvas-viewport");
  const vpBox = await viewport.boundingBox();
  assert.ok(vpBox);
  const canvasMenu = page.getByTestId("canvas-context-menu");

  await page.mouse.click(vpBox.x + 180, vpBox.y + 180, { button: "right" });
  await canvasMenu.waitFor();
  await canvasMenu.getByRole("menuitem", { name: "New note here" }).click();
  await canvasMenu.waitFor({ state: "hidden" });

  await page.mouse.click(vpBox.x + 560, vpBox.y + 180, { button: "right" });
  await canvasMenu.waitFor();
  await canvasMenu.getByRole("menuitem", { name: "New note here" }).click();
  await canvasMenu.waitFor({ state: "hidden" });

  await page.locator("article[data-note-id]").nth(1).waitFor();
}

async function getItemDisabled(menu, name) {
  const item = menu.getByRole("menuitem", { name });
  const ariaDisabled = await item.getAttribute("aria-disabled");
  const dataDisabled = await item.getAttribute("data-disabled");
  return ariaDisabled === "true" || dataDisabled !== null;
}

test("desktop inline fields (Canvas & List): all 6 actions, real input events, selection/focus preservation, and IndexedDB persistence", async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await page.getByRole("button", { name: "New note", exact: true }).first().click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();

    const titleInput = card.getByRole("textbox", { name: "Note title" });
    const contentArea = card.getByRole("textbox", { name: "Note content" });
    const textMenu = page.getByTestId("text-edit-context-menu");

    // 1. Empty untouched field availability + Windows/Linux shortcut labels + no overlapping note menu
    await rightClickLocator(page, titleInput);
    await textMenu.waitFor();
    assert.equal(await page.getByTestId("note-context-menu").count(), 0);
    assert.equal(await page.getByTestId("canvas-context-menu").count(), 0);

    assert.equal(await getItemDisabled(textMenu, /Undo/), true);
    assert.equal(await getItemDisabled(textMenu, /Redo/), true);
    assert.equal(await getItemDisabled(textMenu, /Cut/), true);
    assert.equal(await getItemDisabled(textMenu, /Copy/), true);
    assert.equal(await getItemDisabled(textMenu, /Paste/), false);
    assert.equal(await getItemDisabled(textMenu, /Select all/), true);

    const shortcutsText = await textMenu.locator('[data-slot="context-menu-shortcut"]').allTextContents();
    assert.deepEqual(shortcutsText, ["Ctrl+Z", "Ctrl+Shift+Z", "Ctrl+X", "Ctrl+C", "Ctrl+V", "Ctrl+A"]);

    await page.keyboard.press("Escape");
    await textMenu.waitFor({ state: "hidden" });

    // Record real DOM input events dispatched on title and content
    await page.evaluate(() => {
      window.__recordedInputs = [];
      document.addEventListener(
        "input",
        (event) => {
          const t = event.target;
          if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) {
            window.__recordedInputs.push({
              label: t.getAttribute("aria-label"),
              inputType: event instanceof InputEvent ? event.inputType : "",
              value: t.value,
            });
          }
        },
        true
      );
    });

    // Right-click beyond "Hello" while it is selected. The menu must preserve that selection.
    await titleInput.click();
    await page.keyboard.type("Hello world");
    await titleInput.evaluate((el) => el.setSelectionRange(0, 5));

    await rightClickLocator(page, titleInput, 100, 12);
    await textMenu.waitFor();
    assert.equal(await getItemDisabled(textMenu, /Undo/), false);
    assert.equal(await getItemDisabled(textMenu, /Redo/), true);
    assert.equal(await getItemDisabled(textMenu, /Cut/), false);
    assert.equal(await getItemDisabled(textMenu, /Copy/), false);
    assert.equal(await getItemDisabled(textMenu, /Select all/), false);

    await textMenu.getByRole("menuitem", { name: /Copy/ }).click();
    await textMenu.waitFor({ state: "hidden" });

    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Hello");
    const afterCopy = await titleInput.evaluate((el) => ({
      active: document.activeElement === el,
      value: el.value,
      start: el.selectionStart,
      end: el.selectionEnd,
    }));
    assert.deepEqual(afterCopy, { active: true, value: "Hello world", start: 0, end: 5 });

    // Cut removes selected substring, puts caret at 0, fires real deleteByCut input event
    await rightClickLocator(page, titleInput, 16, 12);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Cut/ }).click();
    await textMenu.waitFor({ state: "hidden" });

    await page.waitForFunction(() => {
      const el = document.querySelector('input[aria-label="Note title"]');
      return el && el.value === " world";
    });
    const afterCut = await titleInput.evaluate((el) => ({
      active: document.activeElement === el,
      value: el.value,
      start: el.selectionStart,
      end: el.selectionEnd,
    }));
    assert.deepEqual(afterCut, { active: true, value: " world", start: 0, end: 0 });

    // Undo restores "Hello world" with selection 0..5; Redo re-applies " world"
    await rightClickLocator(page, titleInput);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Undo/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    assert.equal(await titleInput.inputValue(), "Hello world");
    const afterUndoSel = await titleInput.evaluate((el) => [el.selectionStart, el.selectionEnd]);
    assert.deepEqual(afterUndoSel, [0, 5]);

    await rightClickLocator(page, titleInput);
    await textMenu.waitFor();
    assert.equal(await getItemDisabled(textMenu, /Redo/), false);
    await textMenu.getByRole("menuitem", { name: /Redo/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    assert.equal(await titleInput.inputValue(), " world");

    // Select all selects full title, then Paste normalizes newlines on single-line <input>
    await page.evaluate(() => navigator.clipboard.writeText("Line1\nLine2"));
    await rightClickLocator(page, titleInput);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Select all/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    assert.deepEqual(
      await titleInput.evaluate((el) => [el.selectionStart, el.selectionEnd]),
      [0, 6]
    );

    await rightClickLocator(page, titleInput);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Paste/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(() => {
      const el = document.querySelector('input[aria-label="Note title"]');
      return el && el.value === "Line1 Line2";
    });

    // Multi-line textarea preserves line breaks on Paste
    await contentArea.click();
    await rightClickLocator(page, contentArea);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Paste/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(() => {
      const el = document.querySelector('textarea[aria-label="Note content"]');
      return el && el.value === "Line1\nLine2";
    });

    // Verify real DOM InputEvents were fired for cut, undo, redo, and paste
    const inputTypes = await page.evaluate(() =>
      window.__recordedInputs.map((entry) => entry.inputType)
    );
    assert.ok(inputTypes.includes("deleteByCut"), `Expected deleteByCut in ${JSON.stringify(inputTypes)}`);
    assert.ok(inputTypes.includes("historyUndo"), `Expected historyUndo in ${JSON.stringify(inputTypes)}`);
    assert.ok(inputTypes.includes("historyRedo"), `Expected historyRedo in ${JSON.stringify(inputTypes)}`);
    assert.ok(inputTypes.includes("insertFromPaste"), `Expected insertFromPaste in ${JSON.stringify(inputTypes)}`);

    // Blur to commit immediately, wait for Saved confirmation, and verify IndexedDB persistence after reload
    await contentArea.blur();
    await card.getByText("Saved", { exact: true }).waitFor();
    await page.reload();
    await card.waitFor();
    assert.equal(await card.getByRole("textbox", { name: "Note title" }).inputValue(), "Line1 Line2");
    assert.equal(await card.getByRole("textbox", { name: "Note content" }).inputValue(), "Line1\nLine2");

    // 3. List view inline fields also support text editing context menu & IndexedDB commit
    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.getByTestId("note-stack-surface").waitFor();
    const listTitle = card.getByRole("textbox", { name: "Note title" });
    await page.evaluate(() => navigator.clipboard.writeText("List pasted title"));
    await listTitle.click();
    await listTitle.evaluate((el) => el.setSelectionRange(0, el.value.length));
    await rightClickLocator(page, listTitle);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Paste/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(() => {
      const el = document.querySelector('input[aria-label="Note title"]');
      return el && el.value === "List pasted title";
    });
    await listTitle.blur();
    await card.getByText("Saved", { exact: true }).waitFor();
    await page.reload();
    await card.waitFor();
    assert.equal(await card.getByRole("textbox", { name: "Note title" }).inputValue(), "List pasted title");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("finishing the Canvas menu exit keeps focus on a note title already being edited", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
    await page.addStyleTag({
      content: '[data-slot="context-menu-content"][data-closed] { animation-play-state: paused !important; }',
    });

    const viewport = page.getByTestId("note-canvas-viewport");
    await rightClickLocator(page, viewport, 180, 180);
    await page.getByTestId("canvas-context-menu").getByRole("menuitem", { name: "New note here" }).click();
    const exitingMenu = page.locator('[data-slot="context-menu-content"][data-closed]');
    await exitingMenu.waitFor({ state: "attached" });

    const title = page.getByRole("textbox", { name: "Note title" });
    await title.click();
    await page.keyboard.type("A");
    assert.equal(await title.inputValue(), "A");

    await exitingMenu.evaluate((element) => {
      const animations = element.getAnimations();
      if (!animations.length) throw new Error("Expected the Canvas menu exit animation");
      for (const animation of animations) animation.finish();
    });
    await exitingMenu.waitFor({ state: "detached" });
    await page.keyboard.type("lpha");
    assert.equal(await title.inputValue(), "Alpha");
    assert.equal(await title.evaluate((element) => document.activeElement === element), true);
  } finally {
    await context.close();
  }
});

test("desktop undo/redo isolation across fields (context menu and keyboard shortcuts)", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await createTwoSeparatedNotes(page);

    const card1 = page.locator("article[data-note-id]").nth(0);
    const card2 = page.locator("article[data-note-id]").nth(1);
    const title1 = card1.getByRole("textbox", { name: "Note title" });
    const content1 = card1.getByRole("textbox", { name: "Note content" });
    const title2 = card2.getByRole("textbox", { name: "Note title" });
    const textMenu = page.getByTestId("text-edit-context-menu");

    // Edit Note 1 title
    await title1.click();
    await page.keyboard.type("Alpha");

    // Untouched Note 1 content must NOT inherit Undo from Note 1 title
    await content1.click();
    await rightClickLocator(page, content1);
    await textMenu.waitFor();
    assert.equal(await getItemDisabled(textMenu, /Undo/), true);
    assert.equal(await getItemDisabled(textMenu, /Redo/), true);
    await page.keyboard.press("Escape");
    await textMenu.waitFor({ state: "hidden" });

    // Keyboard Ctrl+Z inside untouched content1 must NOT undo title1
    await page.keyboard.press("Control+z");
    assert.equal(await title1.inputValue(), "Alpha");
    assert.equal(await content1.inputValue(), "");

    // Edit Note 2 title, then undo Note 1 title -> only Note 1 changes
    await title2.click();
    await page.keyboard.type("Beta");

    await title1.click();
    await rightClickLocator(page, title1);
    await textMenu.waitFor();
    assert.equal(await getItemDisabled(textMenu, /Undo/), false);
    await textMenu.getByRole("menuitem", { name: /Undo/ }).click();
    await textMenu.waitFor({ state: "hidden" });

    assert.equal(await title1.inputValue(), "");
    assert.equal(await title2.inputValue(), "Beta");

    // Keyboard Redo restores Note 1 title without touching Note 2
    await page.keyboard.press("Control+Shift+z");
    assert.equal(await title1.inputValue(), "Alpha");
    assert.equal(await title2.inputValue(), "Beta");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop NoteEditorDialog: portal focus, keyboard Escape/navigation, controlled draft, numeric inputs, and explicit Save changes", async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await page.getByRole("button", { name: "New note", exact: true }).first().click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();
    await card.getByRole("textbox", { name: "Note title" }).fill("Original title");
    await card.getByRole("textbox", { name: "Note content" }).fill("Original body");
    await card.getByRole("textbox", { name: "Note content" }).blur();
    await card.getByText("Saved", { exact: true }).waitFor();

    // Open Edit note dialog
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();

    const dialogTitle = dialog.locator("#editor-note-title");
    const dialogContent = dialog.locator("#editor-note-content");
    const dialogX = dialog.locator("#editor-note-x");
    const textMenu = page.getByTestId("text-edit-context-menu");

    // 1. Keyboard Shift+F10 opens menu above modal dialog with working portal focus; Escape closes ONLY menu
    await dialogTitle.click();
    await dialogTitle.evaluate((el) => el.setSelectionRange(0, 8));
    await page.keyboard.press("Shift+F10");
    await textMenu.waitFor();

    await page.waitForFunction(() => document.activeElement?.closest(
      '[data-testid="text-edit-context-menu"]'
    ));
    const portalFocusCheck = await page.evaluate(() => {
      const menu = document.querySelector('[data-testid="text-edit-context-menu"]');
      const active = document.activeElement;
      return {
        ariaHidden: menu?.closest('[aria-hidden="true"]') !== null,
        focusInsideMenu: Boolean(menu && active && menu.contains(active)),
      };
    });
    assert.equal(portalFocusCheck.ariaHidden, false, "Dialog menu portal must not be aria-hidden");
    assert.equal(portalFocusCheck.focusInsideMenu, true, "Focus must enter dialog text context menu");

    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "menuitem");
    await page.keyboard.press("Escape");
    await textMenu.waitFor({ state: "hidden" });

    // Dialog MUST remain open and focus + exact selection must return to #editor-note-title
    assert.equal(await dialog.isVisible(), true, "Escape on context menu must not close NoteEditorDialog");
    const restoredAfterEsc = await dialogTitle.evaluate((el) => ({
      active: document.activeElement === el,
      start: el.selectionStart,
      end: el.selectionEnd,
    }));
    assert.deepEqual(restoredAfterEsc, { active: true, start: 0, end: 8 });

    // 2. Cut inside dialog updates controlled draft ONLY (Close discards without mutating IndexedDB)
    await rightClickLocator(page, dialogTitle);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Cut/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.getElementById("editor-note-title")?.value === " title");

    await dialog.getByRole("button", { name: "Close" }).first().click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await card.getByRole("textbox", { name: "Note title" }).inputValue(), "Original title");

    // 3. Reopen dialog, edit content via Select all + Paste + Undo + Redo, test numeric input safely, then Save changes
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    await dialog.waitFor();

    await page.evaluate(() => navigator.clipboard.writeText("Saved from dialog menu"));
    await dialogContent.click();
    await rightClickLocator(page, dialogContent);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Select all/ }).click();
    await textMenu.waitFor({ state: "hidden" });

    await rightClickLocator(page, dialogContent);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Paste/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.getElementById("editor-note-content")?.value === "Saved from dialog menu"
    );

    // Undo then Redo inside dialog content
    await rightClickLocator(page, dialogContent);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Undo/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    assert.equal(await dialogContent.inputValue(), "Original body");

    await rightClickLocator(page, dialogContent);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Redo/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    assert.equal(await dialogContent.inputValue(), "Saved from dialog menu");

    // The coordinate spinbutton keeps native editing. Its caret range is unavailable to scripts.
    await dialogX.focus();
    const nativeCoordinateMenu = await dialogX.evaluate((el) =>
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    );
    assert.equal(nativeCoordinateMenu, true);
    assert.equal(await textMenu.count(), 0);

    // Save changes commits dialog edits to IndexedDB
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();

    await page.reload();
    await card.waitFor();
    assert.equal(await card.getByRole("textbox", { name: "Note content" }).inputValue(), "Saved from dialog menu");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop async clipboard guards: permission denial fallback, cut-only-after-success, stale selection, and changed focus", async () => {
  // No clipboard-read permission granted -> tests real Chromium permission denial + explicit mock rejections/delays
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await createTwoSeparatedNotes(page);

    const card1 = page.locator("article[data-note-id]").nth(0);
    const card2 = page.locator("article[data-note-id]").nth(1);
    const title1 = card1.getByRole("textbox", { name: "Note title" });
    const title2 = card2.getByRole("textbox", { name: "Note title" });
    const textMenu = page.getByTestId("text-edit-context-menu");
    const notice = page.getByTestId("text-edit-feedback-notice");

    await title1.click();
    await page.keyboard.type("Hello world");
    await title1.evaluate((el) => el.setSelectionRange(0, 5));

    // 1. Real Chromium clipboard-read permission denial shows user-visible fallback without mutating field
    await rightClickLocator(page, title1);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Paste/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await notice.waitFor();
    assert.match(await notice.textContent(), /Ctrl\+V/);
    assert.equal(await title1.inputValue(), "Hello world");

    // 2. Cut MUST NOT delete text when clipboard write rejects
    await page.evaluate(() => {
      const clip = navigator.clipboard;
      Object.defineProperty(clip, "writeText", {
        configurable: true,
        value: () => Promise.reject(new DOMException("Denied", "NotAllowedError")),
      });
    });
    await title1.click();
    await title1.evaluate((el) => el.setSelectionRange(0, 5));
    await rightClickLocator(page, title1);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Cut/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await notice.waitFor();
    assert.match(await notice.textContent(), /nothing was cut/i);
    assert.equal(await title1.inputValue(), "Hello world");

    // 3. Deferred Cut: focus moves to Note 2 before writeText resolves -> Note 1 is NOT deleted
    await page.evaluate(() => {
      window.__resolveCut = null;
      Object.defineProperty(navigator.clipboard, "writeText", {
        configurable: true,
        value: () =>
          new Promise((resolve) => {
            window.__resolveCut = resolve;
          }),
      });
    });
    await title1.click();
    await title1.evaluate((el) => el.setSelectionRange(0, 5));
    await rightClickLocator(page, title1);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Cut/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(() => typeof window.__resolveCut === "function");

    // Move focus to Note 2 before clipboard finishes
    await title2.click();
    await page.evaluate(() => window.__resolveCut());
    await notice.waitFor();
    assert.match(await notice.textContent(), /nothing was deleted/i);
    assert.equal(await title1.inputValue(), "Hello world");

    // 4. Deferred Paste: focus moves to Note 2 before readText resolves -> neither note modified
    await page.evaluate(() => {
      window.__resolvePaste = null;
      Object.defineProperty(navigator.clipboard, "readText", {
        configurable: true,
        value: () =>
          new Promise((resolve) => {
            window.__resolvePaste = resolve;
          }),
      });
    });
    await title1.click();
    await title1.evaluate((el) => el.setSelectionRange(0, 5));
    await rightClickLocator(page, title1);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Paste/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(() => typeof window.__resolvePaste === "function");

    await title2.click();
    await page.evaluate(() => window.__resolvePaste("STALE_PASTE"));
    await notice.waitFor();
    assert.match(await notice.textContent(), /focus moved/i);
    assert.equal(await title1.inputValue(), "Hello world");
    assert.equal(await title2.inputValue(), "");

    // 5. Deferred Paste: selection changes on same field before readText resolves -> aborted safely
    await page.evaluate(() => {
      window.__resolvePaste2 = null;
      Object.defineProperty(navigator.clipboard, "readText", {
        configurable: true,
        value: () =>
          new Promise((resolve) => {
            window.__resolvePaste2 = resolve;
          }),
      });
    });
    await title1.click();
    await title1.evaluate((el) => el.setSelectionRange(0, 5));
    await rightClickLocator(page, title1);
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /Paste/ }).click();
    await textMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(() => typeof window.__resolvePaste2 === "function");

    await title1.evaluate((el) => el.setSelectionRange(6, 11));
    await page.evaluate(() => window.__resolvePaste2("WRONG_RANGE"));
    await notice.waitFor();
    assert.match(await notice.textContent(), /selection changed/i);
    assert.equal(await title1.inputValue(), "Hello world");

    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, "readText", { value: undefined });
    });
    await rightClickLocator(page, title1);
    await textMenu.waitFor();
    assert.equal(await getItemDisabled(textMenu, /^Paste/), true);
    await page.keyboard.press("Escape");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop menu exclusivity, outside-click focus handoff, and macOS shortcut labels", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        get: () => "MacIntel",
      });
    });

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await createTwoSeparatedNotes(page);

    const card1 = page.locator("article[data-note-id]").nth(0);
    const card2 = page.locator("article[data-note-id]").nth(1);
    const header1 = card1.locator('[data-drag-handle="true"]');
    const header2 = card2.locator('[data-drag-handle="true"]');
    const title1 = card1.locator('input[aria-label="Note title"]');
    const title2 = card2.locator('input[aria-label="Note title"]');
    const noteMenu = page.getByTestId("note-context-menu");
    const textMenu = page.getByTestId("text-edit-context-menu");

    const title1Box = await title1.boundingBox();
    const title2Box = await title2.boundingBox();
    const header1Box = await header1.boundingBox();
    const header2Box = await header2.boundingBox();
    assert.ok(title1Box && title2Box && header1Box && header2Box);

    // 1. Open note menu on card 1, then right-click editable title on card 2 -> note menu closes, ONLY text menu opens, Mac shortcuts shown
    await page.mouse.click(header1Box.x + 24, header1Box.y + header1Box.height / 2, { button: "right" });
    await noteMenu.waitFor();
    await page.mouse.click(title2Box.x + 16, title2Box.y + title2Box.height / 2, { button: "right" });
    await textMenu.waitFor();
    assert.equal(await noteMenu.count(), 0);

    const macShortcuts = await textMenu.locator('[data-slot="context-menu-shortcut"]').allTextContents();
    assert.deepEqual(macShortcuts, ["⌘Z", "⇧⌘Z", "⌘X", "⌘C", "⌘V", "⌘A"]);

    // 2. While text menu is open on card 2, right-clicking card 1 title switches cleanly without overlap
    await page.mouse.click(title1Box.x + 16, title1Box.y + title1Box.height / 2, { button: "right" });
    await textMenu.waitFor();
    assert.equal(await textMenu.count(), 1);
    assert.equal(await noteMenu.count(), 0);

    // 3. Outside left-click dismisses text menu without stealing focus back to title 1, then header right-click opens note menu
    await page.mouse.click(header2Box.x + 24, header2Box.y + header2Box.height / 2);
    await textMenu.waitFor({ state: "hidden" });
    assert.equal(
      await title1.evaluate((el) => document.activeElement === el),
      false,
      "Outside click must not force focus back into the dismissed text field"
    );

    await page.mouse.click(header2Box.x + 24, header2Box.y + header2Box.height / 2, { button: "right" });
    await noteMenu.waitFor();
    assert.equal(await textMenu.count(), 0);
    await page.keyboard.press("Escape");
    await noteMenu.waitFor({ state: "hidden" });

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("mobile/touch (360x780 Pixel 7): preserves native mobile text interaction in inline fields and dialog", async () => {
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 360, height: 780 },
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await page.getByRole("button", { name: "New note", exact: true }).first().tap();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();

    const titleInput = card.getByRole("textbox", { name: "Note title" });
    const contentArea = card.getByRole("textbox", { name: "Note content" });

    for (const field of [titleInput, contentArea]) {
      await field.tap();
      const prevented = await field.evaluate((el) => {
        const evt = new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 120,
          clientY: 200,
        });
        el.dispatchEvent(evt);
        return evt.defaultPrevented;
      });
      assert.equal(prevented, false, "Mobile touch must preserve native editable context menu");
      assert.equal(await page.getByTestId("text-edit-context-menu").count(), 0);
    }

    // The browser's native editing undo event must remain uncanceled on touch.
    const nativeUndo = await titleInput.evaluate((el) =>
      el.dispatchEvent(new InputEvent("beforeinput", {
        bubbles: true,
        cancelable: true,
        inputType: "historyUndo",
      }))
    );
    assert.equal(nativeUndo, true);

    // Open Edit note dialog on mobile and verify native editable context menu is preserved there too
    await card.getByRole("button", { name: "Edit note details and position" }).tap();
    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();

    for (const selector of ["#editor-note-title", "#editor-note-content"]) {
      const field = dialog.locator(selector);
      await field.tap();
      const prevented = await field.evaluate((el) => {
        const evt = new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 120,
          clientY: 200,
        });
        el.dispatchEvent(evt);
        return evt.defaultPrevented;
      });
      assert.equal(prevented, false, `Mobile dialog ${selector} must preserve native editable context menu`);
      assert.equal(await page.getByTestId("text-edit-context-menu").count(), 0);
    }

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});
