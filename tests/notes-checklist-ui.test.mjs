import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// End-to-end Milestone 3 (Checklist) Playwright verification:
// Edit Note checklist authoring (add, Enter-to-add, Backspace-on-empty, keyboard Up/Down reorder,
// delete, blank-row drop on Save), 1-click card checkbox toggling without drag, strict independence
// from task status, real composited sRGB >= 4.5:1 contrast across all 4 pastel surfaces in Canvas
// & List views, keyword & exact-phrase search matching checklist items, reload persistence,
// and 360x780 mobile + 320x600 narrow dialog zero-overflow verification.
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

async function readCardCanvasCoords(cardLocator) {
  return cardLocator.evaluate((el) => {
    const matrix = new DOMMatrix(getComputedStyle(el).transform);
    return [Math.round(matrix.m41), Math.round(matrix.m42)];
  });
}

async function measureChecklistContrasts(cardLocator) {
  return cardLocator.evaluate((article) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const compositeCssLayers = (layers) => {
      ctx.clearRect(0, 0, 1, 1);
      for (const color of layers) {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    };
    const luminance = ([r, g, b]) => {
      const lin = [r, g, b].map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    };
    const contrast = (rgb1, rgb2) => {
      const l1 = luminance(rgb1);
      const l2 = luminance(rgb2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const shell = article.querySelector(":scope > div");
    const paperCss = getComputedStyle(shell).backgroundColor;
    const rows = Array.from(article.querySelectorAll('[data-testid="note-checklist-item"]'));

    return rows.map((row) => {
      const checked = row.getAttribute("data-checked") === "true";
      const button = row.querySelector('[data-testid="note-checklist-checkbox"]');
      const textEl = row.querySelector('[data-testid="note-checklist-text"]');
      const btnStyle = getComputedStyle(button);
      const textStyle = getComputedStyle(textEl);
      const bg = compositeCssLayers([paperCss, btnStyle.backgroundColor]);
      const fg = compositeCssLayers([paperCss, btnStyle.backgroundColor, textStyle.color]);
      return {
        text: textEl.textContent?.trim() ?? "",
        checked,
        contrast: contrast(fg, bg),
        lineThrough: textStyle.textDecorationLine.includes("line-through"),
      };
    });
  });
}

test("desktop: Edit note checklist authoring, 1-click card toggle independent of status, search, and reload persistence", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // 1. Create a plain yellow note — confirm clean card without empty checklist clutter
    await page.getByRole("button", { name: "New yellow note" }).click();
    const yellowCard = page.locator('article[data-note-color="yellow"]').first();
    await yellowCard.waitFor();
    await yellowCard.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await yellowCard.getByTestId("note-checklist").count(), 0);
    assert.equal(await yellowCard.getAttribute("data-note-has-status"), "false");

    // 2. Open Edit note and author plain text + #tag + checklist items
    await yellowCard.getByRole("button", { name: "Edit note details and position" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();

    await dialog.getByLabel("Title").fill("Website refresh");
    await dialog
      .getByLabel("Note", { exact: true })
      .fill("Tidy up the landing page before sharing it with the team.\n#website");

    // Add first item via + Add item (focuses its input automatically)
    await dialog.getByTestId("editor-checklist-add").click();
    const firstInput = dialog.getByTestId("editor-checklist-input").nth(0);
    await page.waitForFunction(
      (el) => document.activeElement === el,
      await firstInput.elementHandle()
    );
    await firstInput.fill("Review mobile layout");

    // Enter adds & immediately focuses a second item
    await firstInput.press("Enter");
    const secondInput = dialog.getByTestId("editor-checklist-input").nth(1);
    await secondInput.waitFor();
    await page.waitForFunction(
      (el) => document.activeElement === el,
      await secondInput.elementHandle()
    );
    await secondInput.fill("Update screenshots");

    // Enter adds a third item; verify Backspace on empty removes it and restores focus to second item
    await secondInput.press("Enter");
    const tempThirdInput = dialog.getByTestId("editor-checklist-input").nth(2);
    await tempThirdInput.waitFor();
    await tempThirdInput.press("Backspace");
    assert.equal(await dialog.getByTestId("editor-checklist-item").count(), 2);
    await page.waitForFunction(
      (el) => document.activeElement === el,
      await secondInput.elementHandle()
    );

    // Add two more items: one to delete via Remove button, one real item, plus a trailing blank row
    await dialog.getByTestId("editor-checklist-add").click();
    await dialog.getByTestId("editor-checklist-input").nth(2).fill("Temporary item to remove");
    await dialog.getByTestId("editor-checklist-add").click();
    await dialog.getByTestId("editor-checklist-input").nth(3).fill("Share preview link");

    // Delete "Temporary item to remove" via Remove button
    await dialog.getByTestId("editor-checklist-remove").nth(2).click();
    assert.equal(await dialog.getByTestId("editor-checklist-item").count(), 3);

    // Reorder via accessible keyboard Move Up / Move Down buttons:
    // Move "Share preview link" (index 2) up to index 1, then move it back down to index 2
    await dialog.getByTestId("editor-checklist-move-up").nth(2).click();
    assert.equal(
      await dialog.getByTestId("editor-checklist-input").nth(1).inputValue(),
      "Share preview link"
    );
    await dialog.getByTestId("editor-checklist-move-down").nth(1).click();
    assert.equal(
      await dialog.getByTestId("editor-checklist-input").nth(2).inputValue(),
      "Share preview link"
    );

    // Check first item in editor and verify live progress indicator ("1/3 done")
    await dialog.getByTestId("editor-checklist-checkbox").nth(0).click();
    assert.equal(
      (await dialog.getByTestId("editor-checklist-progress").textContent())?.trim(),
      "1/3 done"
    );

    // Append a trailing blank draft row and click Save changes — must drop blank row gracefully
    await dialog.getByTestId("editor-checklist-add").click();
    assert.equal(await dialog.getByTestId("editor-checklist-item").count(), 4);

    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "hidden" });
    await yellowCard.getByText("Saved", { exact: true }).waitFor();

    // 3. Verify card displays plain text + #website tag + 3 checklist items cleanly
    await yellowCard.getByTestId("note-tag-chip").filter({ hasText: "#website" }).waitFor();
    const cardItems = yellowCard.getByTestId("note-checklist-item");
    assert.equal(await cardItems.count(), 3);
    assert.equal(await cardItems.nth(0).getAttribute("data-checked"), "true");
    assert.equal(await cardItems.nth(1).getAttribute("data-checked"), "false");
    assert.equal(await cardItems.nth(2).getAttribute("data-checked"), "false");

    // 4. 1-click toggle directly on the card NEVER drags the card and NEVER mutates plain note status
    const coordsBeforeToggle = await readCardCanvasCoords(yellowCard);
    await yellowCard.getByRole("checkbox", { name: "Update screenshots" }).click();
    await yellowCard.getByRole("checkbox", { name: "Share preview link" }).focus();
    await page.keyboard.press("Space");
    await yellowCard.getByText("Saved", { exact: true }).waitFor();

    const coordsAfterToggle = await readCardCanvasCoords(yellowCard);
    assert.deepEqual(
      coordsAfterToggle,
      coordsBeforeToggle,
      "Toggling card checklist items must not drag the card"
    );
    assert.equal(await cardItems.nth(0).getAttribute("data-checked"), "true");
    assert.equal(await cardItems.nth(1).getAttribute("data-checked"), "true");
    assert.equal(await cardItems.nth(2).getAttribute("data-checked"), "true");
    // Plain note status MUST remain null (Add status chip still visible)
    assert.equal(await yellowCard.getAttribute("data-note-has-status"), "false");
    await yellowCard.getByTestId("note-add-status-chip").waitFor();

    // 5. Add task status ("In progress") and verify toggling all items keeps status="in_progress"
    await yellowCard.getByTestId("note-add-status-chip").click();
    await yellowCard.locator('button[data-note-status="todo"]').click();
    await yellowCard.locator('button[data-note-status="in_progress"]').waitFor();
    await yellowCard.getByText("Saved", { exact: true }).waitFor();

    // Uncheck then re-check last item — status must stay "in_progress" both times
    await yellowCard.getByRole("checkbox", { name: "Share preview link" }).click();
    await yellowCard.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await cardItems.nth(2).getAttribute("data-checked"), "false");
    await yellowCard.locator('button[data-note-status="in_progress"]').waitFor();

    await yellowCard.getByRole("checkbox", { name: "Share preview link" }).click();
    await yellowCard.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await cardItems.nth(2).getAttribute("data-checked"), "true");
    await yellowCard.locator('button[data-note-status="in_progress"]').waitFor();

    // Uncheck last item again so we have both checked and unchecked items for search & reload
    await yellowCard.getByRole("checkbox", { name: "Share preview link" }).click();
    await yellowCard.getByText("Saved", { exact: true }).waitFor();

    // 6. Add a second unrelated note and verify keyword & exact-phrase search match checklist items
    await page.getByRole("button", { name: "New sage note" }).click();
    const sageCard = page.locator('article[data-note-color="sage"]').first();
    await sageCard.waitFor();
    await sageCard.getByRole("textbox", { name: "Note title" }).fill("Unrelated groceries");
    await sageCard.getByRole("textbox", { name: "Note title" }).blur();
    await sageCard.getByText("Saved", { exact: true }).waitFor();

    const searchInput = page.getByTestId("workspace-search-input");
    await searchInput.fill("screenshots");
    assert.equal(await page.locator("article[data-note-id]").count(), 1);
    assert.equal(
      await page.locator('article[data-note-color="yellow"]').count(),
      1
    );

    await searchInput.fill('"Share preview link"');
    assert.equal(await page.locator("article[data-note-id]").count(), 1);
    assert.equal(
      await page.locator('article[data-note-color="yellow"]').count(),
      1
    );

    await searchInput.fill("");
    assert.equal(await page.locator("article[data-note-id]").count(), 2);

    // 7. Reload persistence: verify checklist items, order, checked state, and status survive reload
    await page.reload();
    const reloadedYellow = page.locator('article[data-note-color="yellow"]').first();
    await reloadedYellow.waitFor();
    await reloadedYellow.locator('button[data-note-status="in_progress"]').waitFor();
    const reloadedItems = reloadedYellow.getByTestId("note-checklist-item");
    assert.equal(await reloadedItems.count(), 3);
    assert.equal(
      (await reloadedItems.nth(0).getByTestId("note-checklist-text").textContent())?.trim(),
      "Review mobile layout"
    );
    assert.equal(await reloadedItems.nth(0).getAttribute("data-checked"), "true");
    assert.equal(
      (await reloadedItems.nth(1).getByTestId("note-checklist-text").textContent())?.trim(),
      "Update screenshots"
    );
    assert.equal(await reloadedItems.nth(1).getAttribute("data-checked"), "true");
    assert.equal(
      (await reloadedItems.nth(2).getByTestId("note-checklist-text").textContent())?.trim(),
      "Share preview link"
    );
    assert.equal(await reloadedItems.nth(2).getAttribute("data-checked"), "false");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop & list views: real composited sRGB contrast >= 4.5:1 on unchecked and checked checklist items across all 4 pastel surfaces", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const colors = ["yellow", "peach", "sage", "lavender"];
    for (const color of colors) {
      await page.getByRole("button", { name: `New ${color} note` }).click();
      const card = page.locator(`article[data-note-color="${color}"]`).first();
      await card.waitFor();
      await card.getByText("Saved", { exact: true }).waitFor();

      await card.getByRole("button", { name: "Edit note details and position" }).click();
      const dialog = page.getByRole("dialog", { name: "Edit note" });
      await dialog.waitFor();
      await dialog.getByTestId("editor-checklist-add").click();
      await dialog.getByTestId("editor-checklist-input").nth(0).fill(`${color} checked item`);
      await dialog.getByTestId("editor-checklist-checkbox").nth(0).click();
      await dialog.getByTestId("editor-checklist-add").click();
      await dialog.getByTestId("editor-checklist-input").nth(1).fill(`${color} unchecked item`);
      await dialog.getByRole("button", { name: "Save changes" }).click();
      await dialog.waitFor({ state: "hidden" });
      await card.getByText("Saved", { exact: true }).waitFor();
    }

    // Verify real composited sRGB contrast in Canvas view
    for (const color of colors) {
      const card = page.locator(`article[data-note-color="${color}"]`).first();
      const rows = await measureChecklistContrasts(card);
      assert.equal(rows.length, 2);
      const checkedRow = rows.find((r) => r.checked);
      const uncheckedRow = rows.find((r) => !r.checked);
      assert.ok(checkedRow && uncheckedRow);
      assert.equal(checkedRow.lineThrough, true, `${color} checked item must have strikethrough`);
      assert.equal(uncheckedRow.lineThrough, false, `${color} unchecked item must not have strikethrough`);
      assert.ok(
        checkedRow.contrast >= 4.5,
        `Canvas ${color} checked checklist contrast ${checkedRow.contrast.toFixed(2)} < 4.5`
      );
      assert.ok(
        uncheckedRow.contrast >= 4.5,
        `Canvas ${color} unchecked checklist contrast ${uncheckedRow.contrast.toFixed(2)} < 4.5`
      );
    }

    // Switch to List view and verify contrast again across all 4 surfaces
    await page.getByRole("button", { name: "List", exact: true }).click();
    assert.equal(
      await page.getByTestId("note-canvas-viewport").getAttribute("data-view-mode"),
      "stack"
    );

    for (const color of colors) {
      const card = page.locator(`article[data-note-color="${color}"]`).first();
      await card.waitFor();
      const rows = await measureChecklistContrasts(card);
      assert.equal(rows.length, 2);
      for (const row of rows) {
        assert.ok(
          row.contrast >= 4.5,
          `List ${color} ${row.checked ? "checked" : "unchecked"} checklist contrast ${row.contrast.toFixed(2)} < 4.5`
        );
      }
    }
  } finally {
    await context.close();
  }
});

test("mobile 360x780 & narrow 320x600 dialog: zero horizontal overflow and usable checklist editing & toggling", async () => {
  const mobileCtx = await browser.newContext({
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await mobileCtx.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await page.getByTestId("creation-toolbar-new-note").click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();

    // Open Edit note and add 8 items to also exercise the card scroll region
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();

    for (let i = 1; i <= 8; i += 1) {
      await dialog.getByTestId("editor-checklist-add").click();
      await dialog
        .getByTestId("editor-checklist-input")
        .nth(i - 1)
        .fill(`Checklist step ${i} for mobile verification`);
    }
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();

    // Mobile 360x780 must have zero horizontal overflow
    const mobileNoOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    );
    assert.equal(mobileNoOverflow, true, "Mobile 360x780 workspace must have zero horizontal overflow");

    // Card checklist scroll cap keeps card bounded and scrollable
    const checklistScrollInfo = await card
      .getByTestId("note-checklist")
      .evaluate((el) => ({
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        overflowX: el.scrollWidth > el.clientWidth + 1,
      }));
    assert.ok(
      checklistScrollInfo.scrollHeight > checklistScrollInfo.clientHeight,
      "Long checklist should scroll inside card's bounded checklist container"
    );
    assert.equal(checklistScrollInfo.overflowX, false, "Card checklist must have zero horizontal overflow");

    // Toggle item on mobile stack card
    await card.getByRole("checkbox", { name: "Checklist step 1 for mobile verification" }).click();
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.equal(
      await card.getByTestId("note-checklist-item").nth(0).getAttribute("data-checked"),
      "true"
    );

    // Resize to ultra-narrow 320x600 and verify Edit note dialog has zero horizontal overflow
    await page.setViewportSize({ width: 320, height: 600 });
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    await dialog.waitFor();

    const dialogMetrics = await dialog.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        fitsViewportWidth: rect.width <= window.innerWidth + 1,
        noHorizontalOverflow: el.scrollWidth <= el.clientWidth + 1,
        hasChecklistRows: el.querySelectorAll('[data-testid="editor-checklist-item"]').length,
      };
    });
    assert.equal(dialogMetrics.fitsViewportWidth, true, "320x600 dialog must fit viewport width");
    assert.equal(dialogMetrics.noHorizontalOverflow, true, "320x600 dialog must have 0px horizontal overflow");
    assert.equal(dialogMetrics.hasChecklistRows, 8);
  } finally {
    await mobileCtx.close();
  }
});

test("review regressions: cross-tab blank draft safety, multiline preservation, 50-item Edit checklist focus, and keyboard Remove focus handoff", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const tabA = await context.newPage();
    tabA.setDefaultTimeout(10_000);
    await tabA.goto(workspaceUrl);
    await tabA.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // 1. Cross-tab P1: blank checklist draft in Tab A must NOT erase Tab B's saved checklist item
    await tabA.getByRole("button", { name: "New yellow note" }).click();
    const cardA = tabA.locator('article[data-note-color="yellow"]').first();
    await cardA.waitFor();
    await cardA.getByText("Saved", { exact: true }).waitFor();

    await cardA.getByRole("button", { name: "Edit note details and position" }).click();
    const dialogA = tabA.getByRole("dialog", { name: "Edit note" });
    await dialogA.waitFor();
    await dialogA.getByTestId("editor-checklist-add").click();
    await dialogA.getByTestId("editor-checklist-input").nth(0).fill("Existing item");
    await dialogA.getByRole("button", { name: "Save changes" }).click();
    await dialogA.waitFor({ state: "hidden" });
    await cardA.getByText("Saved", { exact: true }).waitFor();

    // Re-open in Tab A and add a whitespace-only row
    await cardA.getByRole("button", { name: "Edit note details and position" }).click();
    await dialogA.waitFor();
    await dialogA.getByTestId("editor-checklist-add").click();
    await dialogA.getByTestId("editor-checklist-input").nth(1).fill("   ");

    // In Tab B, add a real second checklist item and save
    const tabB = await context.newPage();
    tabB.setDefaultTimeout(10_000);
    await tabB.goto(workspaceUrl);
    const cardB = tabB.locator('article[data-note-color="yellow"]').first();
    await cardB.waitFor();
    await cardB.getByRole("button", { name: "Edit note details and position" }).click();
    const dialogB = tabB.getByRole("dialog", { name: "Edit note" });
    await dialogB.waitFor();
    await dialogB.getByTestId("editor-checklist-add").click();
    await dialogB.getByTestId("editor-checklist-input").nth(1).fill("Saved in tab B");
    await dialogB.getByRole("button", { name: "Save changes" }).click();
    await dialogB.waitFor({ state: "hidden" });
    await cardB.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await cardB.getByTestId("note-checklist-item").count(), 2);

    // Wait for Tab A to receive Tab B's BroadcastChannel update, then edit title only and save in Tab A
    await tabA.waitForFunction(
      () =>
        Array.from(document.querySelectorAll('[data-testid="editor-checklist-input"]')).some(
          (el) => el.value === "Saved in tab B"
        )
    );
    await dialogA.getByLabel("Title").fill("Title from tab A");
    await dialogA.getByRole("button", { name: "Save changes" }).click();
    await dialogA.waitFor({ state: "hidden" });
    await cardA.getByText("Saved", { exact: true }).waitFor();

    await tabA.reload();
    const reloadedCardA = tabA.locator('article[data-note-color="yellow"]').first();
    await reloadedCardA.waitFor();
    assert.equal(await reloadedCardA.getByRole("textbox", { name: "Note title" }).inputValue(), "Title from tab A");
    const reloadedTexts = await reloadedCardA.getByTestId("note-checklist-text").allTextContents();
    assert.deepEqual(reloadedTexts, ["Existing item", "Saved in tab B"]);

    // 1b. Cross-tab P1 (re-check): reverting a local checklist edit to match Tab B's saved value
    // must reset baseline so a subsequent addition from Tab B is never erased on a title-only save.
    await reloadedCardA.getByRole("button", { name: "Edit note details and position" }).click();
    await dialogA.waitFor();
    await dialogA.getByTestId("editor-checklist-input").nth(0).fill("Local draft in tab A");

    // In Tab B, save a different value for row 1
    await tabB.reload();
    const cardB2 = tabB.locator('article[data-note-color="yellow"]').first();
    await cardB2.waitFor();
    await cardB2.getByRole("button", { name: "Edit note details and position" }).click();
    await dialogB.waitFor();
    await dialogB.getByTestId("editor-checklist-input").nth(0).fill("Remote value from tab B");
    await dialogB.getByRole("button", { name: "Save changes" }).click();
    await dialogB.waitFor({ state: "hidden" });
    await cardB2.getByText("Saved", { exact: true }).waitFor();

    // Wait for Tab A to receive Tab B's update (visible on card behind dialog), then revert row 1 in A to match B
    await tabA.waitForFunction(
      () =>
        Array.from(document.querySelectorAll('[data-testid="note-checklist-text"]')).some(
          (el) => el.textContent === "Remote value from tab B"
        )
    );
    await dialogA.getByTestId("editor-checklist-input").nth(0).fill("Remote value from tab B");

    // Now Tab B adds a third checklist row and saves
    await cardB2.getByRole("button", { name: "Edit note details and position" }).click();
    await dialogB.waitFor();
    await dialogB.getByTestId("editor-checklist-add").click();
    await dialogB.getByTestId("editor-checklist-input").nth(2).fill("Third row from tab B");
    await dialogB.getByRole("button", { name: "Save changes" }).click();
    await dialogB.waitFor({ state: "hidden" });
    await cardB2.getByText("Saved", { exact: true }).waitFor();

    // Wait for Tab A to observe the third row, then save a title-only change in Tab A
    await tabA.waitForFunction(
      () =>
        Array.from(document.querySelectorAll('[data-testid="editor-checklist-input"]')).some(
          (el) => el.value === "Third row from tab B"
        )
    );
    await dialogA.getByLabel("Title").fill("Title after revert in tab A");
    await dialogA.getByRole("button", { name: "Save changes" }).click();
    await dialogA.waitFor({ state: "hidden" });
    await reloadedCardA.getByText("Saved", { exact: true }).waitFor();

    await tabA.reload();
    const reloadedCardA2 = tabA.locator('article[data-note-color="yellow"]').first();
    await reloadedCardA2.waitFor();
    assert.equal(
      await reloadedCardA2.getByRole("textbox", { name: "Note title" }).inputValue(),
      "Title after revert in tab A"
    );
    assert.deepEqual(await reloadedCardA2.getByTestId("note-checklist-text").allTextContents(), [
      "Remote value from tab B",
      "Saved in tab B",
      "Third row from tab B",
    ]);
    await tabB.close();

    // 2. Restore a v3 backup containing (a) a multiline checklist item + 3 rows and (b) a 50-item checklist note
    const multilineNoteId = "33333333-3333-4333-8333-333333333333";
    const fullNoteId = "44444444-4444-4444-8444-444444444444";
    const backupPayload = {
      format: "note-it-backup",
      version: 3,
      notes: [
        {
          id: multilineNoteId,
          title: "Multiline note",
          content: "",
          color: "sage",
          status: null,
          priority: null,
          date: null,
          checklist: [
            { id: "33333333-3333-4333-8333-000000000001", text: "Alpha\nBeta", checked: false },
            { id: "33333333-3333-4333-8333-000000000002", text: "Middle row", checked: false },
            { id: "33333333-3333-4333-8333-000000000003", text: "Last row", checked: false },
          ],
          x: 2040,
          y: 2040,
          zIndex: 10,
          createdAt: "2026-12-27T11:00:00.000Z",
          updatedAt: "2026-12-27T11:00:00.000Z",
        },
        {
          id: fullNoteId,
          title: "Full checklist note",
          content: "",
          color: "lavender",
          status: null,
          priority: null,
          date: null,
          checklist: Array.from({ length: 50 }, (_, idx) => ({
            id: `44444444-4444-4444-8444-${String(idx + 1).padStart(12, "0")}`,
            text: `Cap item ${idx + 1}`,
            checked: false,
          })),
          x: 2360,
          y: 2040,
          zIndex: 11,
          createdAt: "2026-12-27T11:05:00.000Z",
          updatedAt: "2026-12-27T11:05:00.000Z",
        },
      ],
    };

    await tabA.getByRole("button", { name: "Settings", exact: true }).click();
    await tabA.getByRole("menuitem", { name: "Backup & restore", exact: true }).click();
    const restoreDialog = tabA.getByRole("dialog", { name: "Backup & restore" });
    await restoreDialog.waitFor();
    await restoreDialog.getByTestId("backup-file-input").setInputFiles({
      name: "checklist-regressions.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(backupPayload), "utf8"),
    });
    await restoreDialog.getByRole("button", { name: "Confirm restore" }).click();
    await restoreDialog.getByText("Backup restored", { exact: true }).waitFor();
    await restoreDialog.getByRole("button", { name: "Done", exact: true }).click();
    await restoreDialog.waitFor({ state: "hidden" });

    // Verify multiline preservation when editing an existing multiline item
    const multilineCard = tabA.locator(`article[data-note-id="${multilineNoteId}"]`);
    await multilineCard.waitFor();
    await multilineCard.getByRole("button", { name: "Edit note details and position" }).click();
    await dialogA.waitFor();
    const firstRowInput = dialogA.getByTestId("editor-checklist-input").nth(0);
    assert.equal(await firstRowInput.inputValue(), "Alpha\nBeta");
    await firstRowInput.focus();
    await firstRowInput.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
    await tabA.keyboard.type("!");
    assert.equal(await firstRowInput.inputValue(), "Alpha\nBeta!");
    await dialogA.getByRole("button", { name: "Save changes" }).click();
    await dialogA.waitFor({ state: "hidden" });
    await multilineCard.getByText("Saved", { exact: true }).waitFor();
    assert.equal(
      await multilineCard.getByTestId("note-checklist-text").nth(0).textContent(),
      "Alpha\nBeta!"
    );

    // 3. Keyboard Remove button focus handoff (never drops focus to dialog container)
    await multilineCard.getByRole("button", { name: "Edit note details and position" }).click();
    await dialogA.waitFor();
    await dialogA.getByTestId("editor-checklist-remove").nth(1).focus();
    await tabA.keyboard.press("Enter");
    assert.equal(await dialogA.getByTestId("editor-checklist-item").count(), 2);
    const focusAfterMiddleRemove = await tabA.evaluate(() => ({
      testId: document.activeElement?.getAttribute("data-testid"),
      ariaLabel: document.activeElement?.getAttribute("aria-label"),
    }));
    assert.equal(focusAfterMiddleRemove.testId, "editor-checklist-remove");
    assert.match(focusAfterMiddleRemove.ariaLabel ?? "", /Last row/);

    // Remove remaining rows with Enter and confirm final removal focuses + Add item
    await tabA.keyboard.press("Enter");
    assert.equal(await dialogA.getByTestId("editor-checklist-item").count(), 1);
    assert.equal(
      await tabA.evaluate(() => document.activeElement?.getAttribute("data-testid")),
      "editor-checklist-remove"
    );
    await tabA.keyboard.press("Enter");
    assert.equal(await dialogA.getByTestId("editor-checklist-item").count(), 0);
    assert.equal(
      await tabA.evaluate(() => document.activeElement?.getAttribute("data-testid")),
      "editor-checklist-add"
    );
    await dialogA.getByRole("button", { name: "Close", exact: true }).first().click();
    await dialogA.waitFor({ state: "hidden" });

    // 4. Opening Edit checklist… on a full 50-item note focuses inside the dialog (first item), not behind the modal
    const fullCard = tabA.locator(`article[data-note-id="${fullNoteId}"]`);
    await fullCard.waitFor();
    await fullCard.getByRole("button", { name: "More note actions" }).click();
    await tabA.getByRole("menuitem", { name: "Edit checklist…" }).click();
    await dialogA.waitFor();
    const fullFocusState = await tabA.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const active = document.activeElement;
      return {
        insideDialog: Boolean(dialog && active && dialog.contains(active)),
        testId: active?.getAttribute("data-testid") ?? null,
      };
    });
    assert.equal(fullFocusState.insideDialog, true, "Focus must move inside Edit note dialog at 50-item cap");
    assert.equal(fullFocusState.testId, "editor-checklist-input");
  } finally {
    await context.close();
  }
});
