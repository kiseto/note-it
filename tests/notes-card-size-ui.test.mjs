import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// End-to-end Milestone 4 (Card Size: Expand, Minimize, Drag Resize) Playwright verification:
// - Minimize to compact header bar across all 4 pastel surfaces with real composited sRGB >= 4.5:1
//   contrast, flush pending inline drafts before minimize, drag while minimized on Canvas, search/filter
//   match while minimized, and Expand restoring body/checklist/metadata & saved dimensions.
// - Bottom-right drag resize at 100% and zoomed (125%) Canvas persisting once on pointer release
//   (not per pointer frame), Escape cancel, double-click & menu Reset size, and reload persistence.
// - Keyboard Arrow / Shift+Arrow / 0 resize on resize handle + Edit note Card size section
//   (Minimize/Expand toggle preserving unsaved drafts, width/height inputs, validation, Reset size).
// - List view & mobile (360x780 & 320x600): Minimize/Expand, custom Canvas width never breaking
//   mobile List layout, and zero horizontal overflow in workspace and Edit note dialog.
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

async function measureMinimizedTitleContrast(cardLocator) {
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
    const header = article.querySelector('[data-drag-handle="true"]');
    const titleEl = article.querySelector('[data-testid="note-minimized-title"]');
    const shellBg = getComputedStyle(shell).backgroundColor;
    const headerBg = getComputedStyle(header).backgroundColor;
    const titleColor = getComputedStyle(titleEl).color;
    const bg = compositeCssLayers([shellBg, headerBg]);
    const fg = compositeCssLayers([shellBg, headerBg, titleColor]);
    return {
      text: titleEl?.textContent?.trim() ?? "",
      contrast: contrast(fg, bg),
      height: Math.round(article.getBoundingClientRect().height),
    };
  });
}

test("desktop: minimize across all 4 pastel surfaces (>= 4.5:1 contrast), flush pending draft, drag while minimized, search match, and expand", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // 1. Create a yellow note with body, tag, checklist, metadata, and custom size
    await page.getByRole("button", { name: "New yellow note" }).click();
    const yellowCard = page.locator('article[data-note-color="yellow"]').first();
    await yellowCard.waitFor();
    await yellowCard.getByText("Saved", { exact: true }).waitFor();

    await yellowCard.getByRole("button", { name: "Edit note details and position" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();
    await dialog.getByLabel("Title").fill("Website refresh");
    await dialog
      .getByLabel("Note", { exact: true })
      .fill("Tidy up the landing page.\n#website");
    await dialog.getByTestId("editor-checklist-add").click();
    await dialog.getByTestId("editor-checklist-input").nth(0).fill("Review mobile layout");
    await dialog.getByTestId("editor-note-width").fill("360");
    await dialog.getByTestId("editor-note-height").fill("320");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "hidden" });
    await yellowCard.getByText("Saved", { exact: true }).waitFor();

    assert.equal(await yellowCard.getAttribute("data-note-width"), "360");
    assert.equal(await yellowCard.getAttribute("data-note-height"), "320");

    // 2. Type inline title edit and IMMEDIATELY click Minimize (within debounce window) — draft must flush
    const titleInput = yellowCard.getByRole("textbox", { name: "Note title" });
    await titleInput.fill("Website refresh v2");
    await yellowCard.getByTestId("note-minimize-button").click();

    await page.waitForFunction(() => {
      const el = document.querySelector('article[data-note-color="yellow"]');
      return el?.getAttribute("data-note-minimized") === "true";
    });
    assert.equal(
      (await yellowCard.getByTestId("note-minimized-title").textContent())?.trim(),
      "Website refresh v2"
    );
    assert.equal(await yellowCard.locator("textarea").count(), 0);
    assert.equal(await yellowCard.getByTestId("note-resize-handle").count(), 0);
    assert.equal(await yellowCard.getAttribute("data-note-width"), "360");

    // 3. Minimized card stays draggable on Canvas
    const coordsBeforeDrag = await readCardCanvasCoords(yellowCard);
    const grip = yellowCard.locator('button[data-drag-grip="true"]');
    const gripBox = await grip.boundingBox();
    assert.ok(gripBox);
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(gripBox.x + gripBox.width / 2 + 64, gripBox.y + gripBox.height / 2 + 40, {
      steps: 6,
    });
    await page.mouse.up();
    await page.waitForFunction(
      ([prevX, prevY]) => {
        const el = document.querySelector('article[data-note-color="yellow"]');
        if (!el) return false;
        const m = new DOMMatrix(getComputedStyle(el).transform);
        return Math.round(m.m41) !== prevX || Math.round(m.m42) !== prevY;
      },
      coordsBeforeDrag
    );

    // 4. Create the other 3 pastel notes, minimize all of them, and verify >= 4.5:1 contrast on all 4 surfaces
    for (const color of ["peach", "sage", "lavender"]) {
      await page.getByRole("button", { name: `New ${color} note` }).click();
      const card = page.locator(`article[data-note-color="${color}"]`).first();
      await card.waitFor();
      await card.getByRole("textbox", { name: "Note title" }).fill(`${color} note title`);
      await card.getByRole("textbox", { name: "Note title" }).blur();
      await card.getByText("Saved", { exact: true }).waitFor();
      await card.getByTestId("note-minimize-button").click();
      await page.waitForFunction((c) => {
        const el = document.querySelector(`article[data-note-color="${c}"]`);
        return el?.getAttribute("data-note-minimized") === "true";
      }, color);
    }

    for (const color of ["yellow", "peach", "sage", "lavender"]) {
      const card = page.locator(`article[data-note-color="${color}"]`).first();
      const m = await measureMinimizedTitleContrast(card);
      assert.ok(
        m.contrast >= 4.5,
        `Minimized ${color} title contrast ${m.contrast.toFixed(2)} < 4.5`
      );
      assert.ok(
        m.height <= 56,
        `Minimized ${color} card should collapse to compact header (got ${m.height}px)`
      );
    }

    // 5. Minimized note still matches body keyword & hashtag search filters
    const searchInput = page.getByTestId("workspace-search-input");
    await searchInput.fill("tag:#website landing");
    assert.equal(await page.locator("article[data-note-id]").count(), 1);
    assert.equal(await page.locator('article[data-note-color="yellow"]').count(), 1);
    await searchInput.fill("");
    assert.equal(await page.locator("article[data-note-id]").count(), 4);

    // 6. Expand yellow note -> restores flushed title, body, checklist, and saved 360x320 dimensions
    await yellowCard.getByTestId("note-expand-button").click();
    await page.waitForFunction(() => {
      const el = document.querySelector('article[data-note-color="yellow"]');
      return el?.getAttribute("data-note-minimized") === "false";
    });
    assert.equal(
      await yellowCard.getByRole("textbox", { name: "Note title" }).inputValue(),
      "Website refresh v2"
    );
    assert.equal(await yellowCard.getByTestId("note-checklist-item").count(), 1);
    assert.equal(await yellowCard.getAttribute("data-note-width"), "360");
    assert.equal(await yellowCard.getAttribute("data-note-height"), "320");
    await yellowCard.getByText("Saved", { exact: true }).waitFor();

    // 7. Reload persistence: expanded yellow keeps 360x320, minimized sage stays minimized
    await page.reload();
    const reloadedYellow = page.locator('article[data-note-color="yellow"]').first();
    const reloadedSage = page.locator('article[data-note-color="sage"]').first();
    await reloadedYellow.waitFor();
    await reloadedSage.waitFor();
    assert.equal(await reloadedYellow.getAttribute("data-note-minimized"), "false");
    assert.equal(await reloadedYellow.getAttribute("data-note-width"), "360");
    assert.equal(await reloadedYellow.getAttribute("data-note-height"), "320");
    assert.equal(await reloadedSage.getAttribute("data-note-minimized"), "true");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop: drag bottom-right resize handle at 100% and 125% zoom persists once on release, Escape cancels, double-click & keyboard resize work", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.addInitScript(() => {
      window.__noteItPutCount = 0;
      const origPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === "notes") {
          window.__noteItPutCount += 1;
        }
        return origPut.apply(this, args);
      };
    });

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await page.getByRole("button", { name: "New yellow note" }).click();
    const card = page.locator('article[data-note-color="yellow"]').first();
    await card.waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();

    const handle = card.getByTestId("note-resize-handle");
    await handle.waitFor();

    // 1. Drag resize at 100% zoom across 8 pointermove steps -> must write to IndexedDB ONCE on release
    const beforeBox = await card.boundingBox();
    const handleBox = await handle.boundingBox();
    assert.ok(beforeBox && handleBox);
    const startX = handleBox.x + handleBox.width / 2;
    const startY = handleBox.y + handleBox.height / 2;

    const putsBeforeDrag = await page.evaluate(() => window.__noteItPutCount);
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 120, startY + 90, { steps: 8 });
    // Mid-drag: zero storage writes so far
    const putsMidDrag = await page.evaluate(() => window.__noteItPutCount);
    assert.equal(putsMidDrag, putsBeforeDrag, "Resize drag must not persist per pointer frame");
    await page.mouse.up();
    await card.getByText("Saved", { exact: true }).waitFor();

    const putsAfterDrag = await page.evaluate(() => window.__noteItPutCount);
    assert.equal(
      putsAfterDrag,
      putsBeforeDrag + 1,
      "Resize drag must persist exactly once on pointer release"
    );

    const widthAfter100 = Number(await card.getAttribute("data-note-width"));
    const heightAfter100 = Number(await card.getAttribute("data-note-height"));
    assert.ok(
      Math.abs(widthAfter100 - (Math.round(beforeBox.width) + 120)) <= 4,
      `Expected width ~${Math.round(beforeBox.width) + 120}, got ${widthAfter100}`
    );
    assert.ok(
      Math.abs(heightAfter100 - (Math.round(beforeBox.height) + 90)) <= 4,
      `Expected height ~${Math.round(beforeBox.height) + 90}, got ${heightAfter100}`
    );

    // 2. Zoom to 125% and drag by +100 screen px -> world delta should be +80 px (100 / 1.25)
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    assert.equal(
      await page.getByTestId("note-canvas-viewport").getAttribute("data-zoom"),
      "1.250"
    );

    const handleBoxZoomed = await handle.boundingBox();
    assert.ok(handleBoxZoomed);
    const zStartX = handleBoxZoomed.x + handleBoxZoomed.width / 2;
    const zStartY = handleBoxZoomed.y + handleBoxZoomed.height / 2;
    const putsBeforeZoomDrag = await page.evaluate(() => window.__noteItPutCount);

    await page.mouse.move(zStartX, zStartY);
    await page.mouse.down();
    await page.mouse.move(zStartX + 100, zStartY + 50, { steps: 6 });
    await page.mouse.up();
    await card.getByText("Saved", { exact: true }).waitFor();

    assert.equal(
      await page.evaluate(() => window.__noteItPutCount),
      putsBeforeZoomDrag + 1
    );
    const widthAfter125 = Number(await card.getAttribute("data-note-width"));
    const heightAfter125 = Number(await card.getAttribute("data-note-height"));
    assert.ok(
      Math.abs(widthAfter125 - (widthAfter100 + 80)) <= 4,
      `Expected zoomed width ~${widthAfter100 + 80}, got ${widthAfter125}`
    );
    assert.ok(
      Math.abs(heightAfter125 - (heightAfter100 + 40)) <= 4,
      `Expected zoomed height ~${heightAfter100 + 40}, got ${heightAfter125}`
    );

    // 3. Pressing Escape mid-drag cancels cleanly without persisting
    const handleBoxEsc = await handle.boundingBox();
    assert.ok(handleBoxEsc);
    const putsBeforeEsc = await page.evaluate(() => window.__noteItPutCount);
    await page.mouse.move(
      handleBoxEsc.x + handleBoxEsc.width / 2,
      handleBoxEsc.y + handleBoxEsc.height / 2
    );
    await page.mouse.down();
    await page.mouse.move(
      handleBoxEsc.x + handleBoxEsc.width / 2 + 80,
      handleBoxEsc.y + handleBoxEsc.height / 2 + 80,
      { steps: 4 }
    );
    await page.keyboard.press("Escape");
    await page.mouse.up();

    assert.equal(Number(await card.getAttribute("data-note-width")), widthAfter125);
    assert.equal(Number(await card.getAttribute("data-note-height")), heightAfter125);
    assert.equal(await page.evaluate(() => window.__noteItPutCount), putsBeforeEsc);

    // 4. Double-clicking resize handle resets size to auto (width=280 default, height="auto")
    await handle.dblclick();
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await card.getAttribute("data-note-width"), "280");
    assert.equal(await card.getAttribute("data-note-height"), "auto");

    // 5. Keyboard Arrow / Shift+Arrow / 0 resize on handle
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await card.getAttribute("data-note-width"), "300");

    await page.keyboard.press("Shift+ArrowRight");
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await card.getAttribute("data-note-width"), "360");

    await page.keyboard.press("Shift+ArrowDown");
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.notEqual(await card.getAttribute("data-note-height"), "auto");

    // Reload and confirm keyboard-resized dimensions persist
    const savedWidth = await card.getAttribute("data-note-width");
    const savedHeight = await card.getAttribute("data-note-height");
    await page.reload();
    const reloadedCard = page.locator('article[data-note-color="yellow"]').first();
    await reloadedCard.waitFor();
    assert.equal(await reloadedCard.getAttribute("data-note-width"), savedWidth);
    assert.equal(await reloadedCard.getAttribute("data-note-height"), savedHeight);

    // Reset via keyboard "0"
    const reloadedHandle = reloadedCard.getByTestId("note-resize-handle");
    await reloadedHandle.focus();
    await page.keyboard.press("0");
    await reloadedCard.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await reloadedCard.getAttribute("data-note-width"), "280");
    assert.equal(await reloadedCard.getAttribute("data-note-height"), "auto");
  } finally {
    await context.close();
  }
});

test("desktop: Edit note Card size section validates bounds, preserves drafts on Minimize toggle, and resets size", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await page.getByRole("button", { name: "New sage note" }).click();
    const card = page.locator('article[data-note-color="sage"]').first();
    await card.waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();

    await card.getByRole("button", { name: "Edit note details and position" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();

    // Reset size starts disabled when width/height are auto
    const resetBtn = dialog.getByTestId("editor-reset-size");
    assert.equal(await resetBtn.isDisabled(), true);

    // Out-of-range inputs display honest safe validation copy and disable Save changes
    const widthInput = dialog.getByTestId("editor-note-width");
    const heightInput = dialog.getByTestId("editor-note-height");
    const saveBtn = dialog.getByRole("button", { name: "Save changes" });

    await widthInput.fill("150");
    await dialog.getByTestId("editor-width-error").waitFor();
    assert.equal(
      (await dialog.getByTestId("editor-width-error").textContent())?.trim(),
      "Note width must be between 220 and 680 px."
    );
    assert.equal(await saveBtn.isDisabled(), true);

    await widthInput.fill("440");
    await heightInput.fill("900");
    await dialog.getByTestId("editor-height-error").waitFor();
    assert.equal(
      (await dialog.getByTestId("editor-height-error").textContent())?.trim(),
      "Note height must be between 160 and 720 px."
    );
    assert.equal(await saveBtn.isDisabled(), true);

    // Type an unsaved title draft, then click Minimize toggle — draft must stay intact
    await dialog.getByLabel("Title").fill("Draft title preserved");
    await heightInput.fill("340");
    assert.equal(await saveBtn.isDisabled(), false);

    await dialog.getByTestId("editor-minimize-toggle").click();
    await page.waitForFunction(() => {
      const el = document.querySelector('article[data-note-color="sage"]');
      return el?.getAttribute("data-note-minimized") === "true";
    });
    assert.equal(await dialog.getByLabel("Title").inputValue(), "Draft title preserved");
    assert.equal(await widthInput.inputValue(), "440");
    assert.equal(await heightInput.inputValue(), "340");

    // Expand back and save title + custom size
    await dialog.getByTestId("editor-minimize-toggle").click();
    await saveBtn.click();
    await dialog.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();

    assert.equal(await card.getAttribute("data-note-width"), "440");
    assert.equal(await card.getAttribute("data-note-height"), "340");
    assert.equal(
      await card.getByRole("textbox", { name: "Note title" }).inputValue(),
      "Draft title preserved"
    );

    // Re-open Edit note and verify Reset size is enabled and resets to auto
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    await dialog.waitFor();
    assert.equal(await resetBtn.isDisabled(), false);
    await resetBtn.click();
    assert.equal(await widthInput.inputValue(), "");
    assert.equal(await heightInput.inputValue(), "");
    assert.equal(await resetBtn.isDisabled(), true);
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await card.getAttribute("data-note-width"), "280");
    assert.equal(await card.getAttribute("data-note-height"), "auto");
  } finally {
    await context.close();
  }
});

test("mobile 360x780 & narrow 320x600: List view Minimize/Expand, custom Canvas width never breaks mobile List layout, and zero dialog overflow", async () => {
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

    // Give the note a wide 640px Canvas width via Edit note and confirm List view ignores fixed px width
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();
    await dialog.getByLabel("Title").fill("Wide canvas card");
    await dialog.getByTestId("editor-note-width").fill("640");
    await dialog.getByTestId("editor-note-height").fill("420");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();

    // In List view (stack mode), resize handle is hidden and card fits 360px viewport cleanly
    assert.equal(await card.getByTestId("note-resize-handle").count(), 0);
    const listBox = await card.boundingBox();
    assert.ok(listBox && listBox.width <= 360, `List card must fit 360px width (got ${listBox?.width})`);
    const mobileNoOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    );
    assert.equal(mobileNoOverflow, true, "Mobile 360x780 List view must have zero horizontal overflow");

    // Minimize and Expand in List view
    await card.getByTestId("note-minimize-button").click();
    await page.waitForFunction(() => {
      const el = document.querySelector("article[data-note-id]");
      return el?.getAttribute("data-note-minimized") === "true";
    });
    assert.equal(
      (await card.getByTestId("note-minimized-title").textContent())?.trim(),
      "Wide canvas card"
    );
    await card.getByTestId("note-expand-button").click();
    await page.waitForFunction(() => {
      const el = document.querySelector("article[data-note-id]");
      return el?.getAttribute("data-note-minimized") === "false";
    });

    // Resize to ultra-narrow 320x600 and check Edit note dialog has 0px horizontal overflow and 0px footer inset
    await page.setViewportSize({ width: 320, height: 600 });
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    await dialog.waitFor();

    const dialogMetrics = await dialog.evaluate((el) => {
      const footer = el.querySelector('[data-slot="dialog-footer"]');
      const d = el.getBoundingClientRect();
      const f = footer.getBoundingClientRect();
      return {
        leftInset: f.left - d.left,
        rightInset: d.right - f.right,
        overflowX: el.scrollWidth - el.clientWidth,
        pageOverflowX: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    assert.ok(Math.abs(dialogMetrics.leftInset) <= 1, `320px footer leftInset=${dialogMetrics.leftInset}`);
    assert.ok(Math.abs(dialogMetrics.rightInset) <= 1, `320px footer rightInset=${dialogMetrics.rightInset}`);
    assert.ok(dialogMetrics.overflowX <= 1, `320px dialog overflowX=${dialogMetrics.overflowX}`);
    assert.ok(dialogMetrics.pageOverflowX <= 1, `320px page overflowX=${dialogMetrics.pageOverflowX}`);
  } finally {
    await mobileCtx.close();
  }
});

test("review regressions: cross-tab reverted editor & horizontal resize safety, window blur cancel, multi-touch guard, bottom-edge expand clamp, short-card wheel scroll, and Reset size UX", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const tabA = await context.newPage();
    tabA.setDefaultTimeout(10_000);
    await tabA.goto(workspaceUrl);
    await tabA.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Seed note with auto width and height 200 via v4 backup restore
    const noteId = "55555555-5555-4555-8555-555555555501";
    const shortNoteId = "55555555-5555-4555-8555-555555555502";
    const bottomNoteId = "55555555-5555-4555-8555-555555555503";
    const backup = {
      format: "note-it-backup",
      version: 4,
      notes: [
        {
          id: noteId,
          title: "Cross-tab size note",
          content: "Body",
          color: "yellow",
          status: null,
          priority: null,
          date: null,
          checklist: [],
          width: null,
          height: 200,
          isMinimized: false,
          x: 1540,
          y: 1850,
          zIndex: 1,
          createdAt: "2026-12-28T08:00:00.000Z",
          updatedAt: "2026-12-28T08:00:00.000Z",
        },
        {
          id: shortNoteId,
          title: "Short scrollable card",
          content: "Line 1\nLine 2\nLine 3\n#tag1 #tag2 #tag3 #tag4",
          color: "sage",
          status: "todo",
          priority: "high",
          date: "2026-12-29",
          checklist: [
            { id: "55555555-5555-4555-8555-000000000001", text: "Checklist row 1", checked: false },
            { id: "55555555-5555-4555-8555-000000000002", text: "Checklist row 2", checked: false },
            { id: "55555555-5555-4555-8555-000000000003", text: "Checklist row 3", checked: false },
            { id: "55555555-5555-4555-8555-000000000004", text: "Checklist row 4", checked: false },
          ],
          width: 220,
          height: 160,
          isMinimized: false,
          x: 2260,
          y: 1850,
          zIndex: 2,
          createdAt: "2026-12-28T08:05:00.000Z",
          updatedAt: "2026-12-28T08:05:00.000Z",
        },
        {
          id: bottomNoteId,
          title: "Bottom edge note",
          content: "Anchored at bottom",
          color: "peach",
          status: null,
          priority: null,
          date: null,
          checklist: [],
          width: 240,
          height: 200,
          isMinimized: true,
          x: 1560,
          y: 4054,
          zIndex: 3,
          createdAt: "2026-12-28T08:10:00.000Z",
          updatedAt: "2026-12-28T08:10:00.000Z",
        },
      ],
    };

    await tabA.getByRole("button", { name: "Restore backup", exact: true }).click();
    const backupDialog = tabA.getByRole("dialog", { name: "Backup & restore" });
    await backupDialog.waitFor();
    await backupDialog.getByTestId("backup-file-input").setInputFiles({
      name: "m4-regressions.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(backup)),
    });
    await backupDialog.getByRole("button", { name: "Confirm restore" }).click();
    await backupDialog.getByText("Backup restored", { exact: true }).waitFor();
    await backupDialog.getByRole("button", { name: "Done", exact: true }).click();
    await backupDialog.waitFor({ state: "hidden" });

    const cardA = tabA.locator(`article[data-note-id="${noteId}"]`);
    await cardA.waitFor();

    // 1. P1: Revert width & height in Tab A editor, save 480x360 in Tab B, save title only in Tab A -> 480x360 survives!
    await cardA.getByRole("button", { name: "Edit note details and position" }).click();
    const dialogA = tabA.getByRole("dialog", { name: "Edit note" });
    await dialogA.waitFor();
    await dialogA.getByTestId("editor-note-width").fill("340");
    await dialogA.getByTestId("editor-note-width").fill("");
    await dialogA.getByTestId("editor-note-height").fill("260");
    await dialogA.getByTestId("editor-note-height").fill("200");

    const tabB = await context.newPage();
    tabB.setDefaultTimeout(10_000);
    await tabB.goto(workspaceUrl);
    const cardB = tabB.locator(`article[data-note-id="${noteId}"]`);
    await cardB.waitFor();
    await cardB.getByRole("button", { name: "Edit note details and position" }).click();
    const dialogB = tabB.getByRole("dialog", { name: "Edit note" });
    await dialogB.waitFor();
    await dialogB.getByTestId("editor-note-width").fill("480");
    await dialogB.getByTestId("editor-note-height").fill("360");
    await dialogB.getByRole("button", { name: "Save changes" }).click();
    await dialogB.waitFor({ state: "hidden" });
    await cardB.getByText("Saved", { exact: true }).waitFor();

    await tabA.waitForFunction(
      () => document.querySelector('[data-testid="editor-note-width"]')?.value === "480"
    );
    await dialogA.getByLabel("Title").fill("Title saved from tab A");
    await dialogA.getByRole("button", { name: "Save changes" }).click();
    await dialogA.waitFor({ state: "hidden" });
    await cardA.getByText("Saved", { exact: true }).waitFor();

    assert.equal(await cardA.getAttribute("data-note-width"), "480");
    assert.equal(await cardA.getAttribute("data-note-height"), "360");

    // 2. P2: Horizontal resize in Tab A preserves Tab B's concurrent height update (410)
    const handleA = cardA.getByTestId("note-resize-handle");
    const box = await handleA.boundingBox();
    assert.ok(box);
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    await tabA.mouse.move(startX, startY);
    await tabA.mouse.down();
    await tabA.mouse.move(startX + 40, startY, { steps: 3 });

    // While holding pointer in Tab A, update height to 410 in Tab B
    await cardB.getByRole("button", { name: "Edit note details and position" }).click();
    await dialogB.waitFor();
    await dialogB.getByTestId("editor-note-height").fill("410");
    await dialogB.getByRole("button", { name: "Save changes" }).click();
    await dialogB.waitFor({ state: "hidden" });
    await cardB.getByText("Saved", { exact: true }).waitFor();
    await tabA.waitForFunction(
      (id) =>
        document.querySelector(`article[data-note-id="${id}"]`)?.getAttribute("data-note-height") === "410",
      noteId
    );
    await tabA.mouse.up();
    await cardA.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await cardA.getAttribute("data-note-width"), "520");
    assert.equal(await cardA.getAttribute("data-note-height"), "410");
    await tabB.close();

    // 3. P2: Window blur cancels active resize with zero writes
    const box2 = await handleA.boundingBox();
    assert.ok(box2);
    await tabA.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
    await tabA.mouse.down();
    await tabA.mouse.move(box2.x + box2.width / 2 + 60, box2.y + box2.height / 2 + 40, { steps: 3 });
    assert.equal(await cardA.getAttribute("data-resizing"), "true");
    await tabA.evaluate(() => window.dispatchEvent(new Event("blur")));
    assert.equal(await cardA.getAttribute("data-resizing"), "false");
    await tabA.mouse.up();
    assert.equal(await cardA.getAttribute("data-note-width"), "520");
    assert.equal(await cardA.getAttribute("data-note-height"), "410");

    // 4. P2: Second touch pointer on resize handle must NOT discard first finger's resize
    await handleA.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 101, pointerType: "touch", clientX: cx, clientY: cy }));
      el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, pointerId: 101, pointerType: "touch", clientX: cx + 30, clientY: cy }));
      // Second finger touches and lifts on moving handle
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 102, pointerType: "touch", clientX: cx + 30, clientY: cy }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: 102, pointerType: "touch", clientX: cx + 30, clientY: cy }));
      // First finger completes resize
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: 101, pointerType: "touch", clientX: cx + 30, clientY: cy }));
    });
    await cardA.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await cardA.getAttribute("data-note-width"), "550");
    assert.equal(await cardA.getAttribute("data-note-height"), "410");

    // 5. P2: Reset size enables on unsaved draft AND retains keyboard focus inside dialog after committed reset
    await cardA.getByRole("button", { name: "Edit note details and position" }).click();
    await dialogA.waitFor();
    const resetBtn = dialogA.getByTestId("editor-reset-size");
    await resetBtn.focus();
    await tabA.keyboard.press("Enter");
    assert.equal(await resetBtn.isDisabled(), true);
    const focusAfterReset = await tabA.evaluate(() => ({
      id: document.activeElement?.id,
      insideDialog: Boolean(document.querySelector('[role="dialog"]')?.contains(document.activeElement)),
    }));
    assert.equal(focusAfterReset.insideDialog, true, "Reset size must not drop focus to document.body");
    assert.equal(focusAfterReset.id, "editor-note-width");
    // Now on auto-sized note, typing incomplete numeric input ("-") enables Reset size and clears it
    await dialogA.getByTestId("editor-note-width").focus();
    await tabA.keyboard.type("-");
    assert.equal(await resetBtn.isDisabled(), false, 'Reset size must enable on incomplete "-" badInput');
    await resetBtn.click();
    assert.equal(
      await dialogA.getByTestId("editor-note-width").evaluate((el) => el.validity.badInput),
      false
    );
    // And typing a normal unsaved width enables Reset size and clears the draft
    await dialogA.getByTestId("editor-note-width").fill("400");
    assert.equal(await resetBtn.isDisabled(), false);
    await resetBtn.click();
    assert.equal(await dialogA.getByTestId("editor-note-width").inputValue(), "");
    await dialogA.getByRole("button", { name: "Close", exact: true }).first().click();
    await dialogA.waitFor({ state: "hidden" });

    // 6. P2: Wheeling over a short 220x160 card body scrolls the card body instead of panning the canvas
    const shortCard = tabA.locator(`article[data-note-id="${shortNoteId}"]`);
    await shortCard.waitFor();
    const panBeforeWheel = await tabA.getByTestId("note-canvas-viewport").getAttribute("data-pan-y");
    const shortTitleBox = await shortCard.getByRole("textbox", { name: "Note title" }).boundingBox();
    assert.ok(shortTitleBox);
    await tabA.mouse.move(shortTitleBox.x + shortTitleBox.width / 2, shortTitleBox.y + shortTitleBox.height / 2);
    await tabA.mouse.wheel(0, 120);
    await tabA.waitForFunction((id) => {
      const body = document.querySelector(`article[data-note-id="${id}"] .note-scrollbar.overflow-y-auto`);
      return Boolean(body && body.scrollTop > 0);
    }, shortNoteId);
    const panAfterWheel = await tabA.getByTestId("note-canvas-viewport").getAttribute("data-pan-y");
    assert.equal(panAfterWheel, panBeforeWheel, "Wheeling overflowing short card body must not pan canvas");

    // 7. P2: Expanding a bottom-edge minimized note via Edit note preserves pending X draft AND clamps actual rendered auto-height inside 4096x4096
    // First give bottomNoteId 8 checklist items & auto height so its rendered expanded height > 250px, then expand from Edit note while editing X
    await tabA.mouse.move(100, 400);
    await tabA.mouse.wheel(0, 2200);
    const bottomCard = tabA.locator(`article[data-note-id="${bottomNoteId}"]`);
    await bottomCard.getByRole("button", { name: "More note actions" }).click();
    await tabA.getByRole("menuitem", { name: "Edit note", exact: true }).click();
    await dialogA.waitFor();
    // Reset height to auto, set Y=3846 (where estimated 250px fits 4096, so only DOM measured clamp triggers), & add 8 checklist items while still minimized
    await dialogA.locator("#editor-note-y").fill("3846");
    await dialogA.getByTestId("editor-note-height").fill("");
    for (let i = 1; i <= 8; i += 1) {
      await dialogA.getByTestId("editor-checklist-add").click();
      await dialogA.getByTestId("editor-checklist-input").nth(i - 1).fill(`Bottom checklist item ${i}`);
    }
    await dialogA.getByRole("button", { name: "Save changes" }).click();
    await dialogA.waitFor({ state: "hidden" });

    // Re-open Edit note, type pending X = 1650 AND pending Y = 3847, click Expand ->
    // measured DOM clamp must reconcile Y draft while preserving pending X = 1650, AND Save + Reload must stay <= 4096!
    await bottomCard.getByRole("button", { name: "More note actions" }).click();
    await tabA.getByRole("menuitem", { name: "Edit note", exact: true }).click();
    await dialogA.waitFor();
    await dialogA.locator("#editor-note-x").fill("1650");
    await dialogA.locator("#editor-note-y").fill("3847");
    await dialogA.getByTestId("editor-minimize-toggle").click();
    await tabA.waitForFunction(
      (id) =>
        document.querySelector(`article[data-note-id="${id}"]`)?.getAttribute("data-note-minimized") === "false",
      bottomNoteId
    );
    await tabA.waitForFunction(
      () => Number(document.querySelector("#editor-note-y")?.value) < 3846
    );
    assert.equal(
      await dialogA.locator("#editor-note-x").inputValue(),
      "1650",
      "Expanding in Edit note when measured clamp adjusts Y must preserve pending X draft"
    );
    await dialogA.getByRole("button", { name: "Save changes" }).click();
    await dialogA.waitFor({ state: "hidden" });
    await bottomCard.getByText("Saved", { exact: true }).waitFor();

    // Reload and verify persisted X=1650 AND card bottom <= 4096 (zero 1px overflow!)
    await tabA.reload();
    const reloadedBottom = tabA.locator(`article[data-note-id="${bottomNoteId}"]`);
    await reloadedBottom.waitFor();
    await tabA.mouse.move(100, 400);
    await tabA.mouse.wheel(0, 2200);
    const [reloadedX, reloadedY] = await readCardCanvasCoords(reloadedBottom);
    assert.equal(reloadedX, 1650);
    const reloadedHeight = await reloadedBottom.evaluate((el) => Math.ceil(el.getBoundingClientRect().height));
    assert.ok(
      reloadedY + reloadedHeight <= 4096,
      `Reloaded expanded auto-height card must stay <= 4096 (got ${reloadedY} + ${reloadedHeight} = ${reloadedY + reloadedHeight})`
    );
    const bottomResizeBox = await reloadedBottom.getByTestId("note-resize-handle").boundingBox();
    assert.ok(
      bottomResizeBox && bottomResizeBox.y + bottomResizeBox.height <= 800,
      `Expanded auto-height bottom-edge resize handle must sit inside the 800px viewport (got bottom=${bottomResizeBox ? bottomResizeBox.y + bottomResizeBox.height : "null"})`
    );
  } finally {
    await context.close();
  }
});
