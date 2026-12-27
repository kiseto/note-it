import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";

// Runs against the normal production workspace page (no fixture routes required).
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

async function readCardCanvasCoords(card) {
  return card.evaluate((el) => {
    const matrix = new DOMMatrix(getComputedStyle(el).transform);
    return [Math.round(matrix.m41), Math.round(matrix.m42)];
  });
}

async function readPersistedNoteCoords(page, id) {
  return page.evaluate((noteId) => {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("note-it");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("notes", "readonly");
        const getReq = tx.objectStore("notes").get(noteId);
        getReq.onerror = () => {
          db.close();
          reject(getReq.error);
        };
        getReq.onsuccess = () => {
          const note = getReq.result;
          db.close();
          resolve(note ? [note.x, note.y] : null);
        };
      };
    });
  }, id);
}

async function waitForCardCoordsChange(page, noteId, prevX, prevY) {
  await page.waitForFunction(
    ({ id, x, y }) => {
      const el = document.querySelector(`article[data-note-id="${id}"]`);
      if (!el) return false;
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return Math.round(m.m41) !== x || Math.round(m.m42) !== y;
    },
    { id: noteId, x: prevX, y: prevY },
  );
}

async function waitForCardCoords(page, noteId, targetX, targetY) {
  await page.waitForFunction(
    ({ id, x, y }) => {
      const el = document.querySelector(`article[data-note-id="${id}"]`);
      if (!el) return false;
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return Math.round(m.m41) === x && Math.round(m.m42) === y;
    },
    { id: noteId, x: targetX, y: targetY },
  );
}

async function openSettingsItem(page, name) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

test("desktop: grip handle drags note, click focuses for keyboard nudge, and zoom-scaled drags stay accurate", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await page.getByRole("button", { name: "New peach note" }).click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();
    const noteId = await card.getAttribute("data-note-id");
    await card.getByText("Saved", { exact: true }).waitFor();

    // New notes start as plain notes without a header status button
    assert.equal(await card.getAttribute("data-note-has-status"), "false");
    assert.equal(await card.locator('button[aria-label^="Status:"]').count(), 0);

    // Add task status via More note actions, then verify header interactive controls remain clickable without triggering drag
    await card.getByRole("button", { name: "More note actions" }).click();
    await page.getByRole("menuitem", { name: /To do/ }).click();
    await card.locator('button[aria-label^="Status:"]').waitFor();
    await card.locator('button[aria-label^="Status:"]').click();
    await card.getByText("In progress").waitFor();
    await card.getByRole("button", { name: "Change note color" }).click();
    await page.getByRole("radio", { name: "Lavender" }).click();
    assert.equal(await card.getAttribute("data-note-color"), "lavender");

    // Regression: dragging starting directly on the 6-dot GripHorizontal button moves the note
    assert.equal(await card.locator("span.tabular-nums").count(), 0);
    const gripBtn = card.locator('button[data-drag-grip="true"]');
    const gripBox = await gripBtn.boundingBox();
    assert.ok(gripBox);
    const [x0, y0] = await readCardCanvasCoords(card);

    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(gripBox.x + gripBox.width / 2 + 120, gripBox.y + gripBox.height / 2 + 80, { steps: 12 });
    await page.mouse.up();
    await waitForCardCoordsChange(page, noteId, x0, y0);
    const [x1, y1] = await readCardCanvasCoords(card);
    assert.ok(Math.abs((x1 - x0) - 120) <= 8 && Math.abs((y1 - y0) - 80) <= 8);

    // Focusing the grip button supports keyboard arrow nudging
    await gripBtn.focus();
    await page.keyboard.press("ArrowRight");
    await waitForCardCoords(page, noteId, x1 + 24, y1);
    await page.keyboard.press("Shift+ArrowDown");
    await waitForCardCoords(page, noteId, x1 + 24, y1 + 80);

    // Drag accuracy at 150% and 50% zoom
    const zoomIn = page.getByRole("button", { name: "Zoom in" });
    await zoomIn.click();
    await zoomIn.click();
    const viewport = page.getByTestId("note-canvas-viewport");
    assert.equal(Number(await viewport.getAttribute("data-zoom")), 1.5);

    const [zx0, zy0] = await readCardCanvasCoords(card);
    const handle150 = await card.locator("[data-drag-handle]").boundingBox();
    assert.ok(handle150);
    await page.mouse.move(handle150.x + handle150.width / 2, handle150.y + handle150.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle150.x + handle150.width / 2 + 150, handle150.y + handle150.height / 2 + 90, { steps: 12 });
    await page.mouse.up();
    await waitForCardCoordsChange(page, noteId, zx0, zy0);
    const [zx1, zy1] = await readCardCanvasCoords(card);
    assert.ok(Math.abs((zx1 - zx0) - 100) <= 8 && Math.abs((zy1 - zy0) - 60) <= 8);

    const zoomOut = page.getByRole("button", { name: "Zoom out" });
    for (let i = 0; i < 4; i++) await zoomOut.click();
    assert.equal(Number(await viewport.getAttribute("data-zoom")), 0.5);

    const handle50 = await card.locator("[data-drag-handle]").boundingBox();
    assert.ok(handle50);
    await page.mouse.move(handle50.x + handle50.width / 2, handle50.y + handle50.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle50.x + handle50.width / 2 + 80, handle50.y + handle50.height / 2 + 60, { steps: 12 });
    await page.mouse.up();
    await waitForCardCoordsChange(page, noteId, zx1, zy1);
    const [zx2, zy2] = await readCardCanvasCoords(card);
    assert.ok(Math.abs((zx2 - zx1) - 160) <= 12 && Math.abs((zy2 - zy1) - 120) <= 12);

    // Wait for IndexedDB commit confirmation before reloading
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.deepEqual(await readPersistedNoteCoords(page, noteId), [zx2, zy2]);
    await page.reload();
    await card.waitFor();
    await waitForCardCoords(page, noteId, zx2, zy2);
    assert.deepEqual(await readPersistedNoteCoords(page, noteId), [zx2, zy2]);
    assert.equal(await card.getAttribute("data-note-color"), "lavender");
    await card.getByText("In progress").waitFor();
    // Verify editor dialog still reflects exact persisted X/Y coordinates
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    const editor = page.getByRole("dialog", { name: "Edit note" });
    await editor.waitFor();
    assert.equal(Number(await editor.locator("#editor-note-x").inputValue()), zx2);
    assert.equal(Number(await editor.locator("#editor-note-y").inputValue()), zy2);
    await editor.getByRole("button", { name: "Close" }).first().click();
    await editor.waitFor({ state: "hidden" });
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop: failed refresh with existing notes shows non-blocking alert banner without obscuring notes", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    await page.goto(workspaceUrl);
    await page.getByRole("button", { name: "New note", exact: true }).first().click();

    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();
    await card.getByRole("textbox", { name: "Note title" }).fill("Keep me interactive");
    await card.getByRole("textbox", { name: "Note title" }).blur();
    await card.getByText("Saved", { exact: true }).waitFor();

    // Inject a one-shot IndexedDB objectStore.getAll failure on the next Refresh (notes.toArray())
    await page.evaluate(() => {
      const origGetAll = IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll = function () {
        IDBObjectStore.prototype.getAll = origGetAll;
        throw new DOMException("Synthetic read failure", "InvalidStateError");
      };
    });

    await openSettingsItem(page, "Refresh notes");
    const alertBanner = page.locator('main div[role="alert"][data-canvas-hud="true"]');
    await alertBanner.waitFor();
    // Full-canvas empty-board error heading must NOT cover populated notes
    assert.equal(await page.getByRole("heading", { name: "Could not load your notes" }).count(), 0);

    // Existing note title input must remain directly hittable and editable
    const titleInput = card.getByRole("textbox", { name: "Note title" });
    const titleBox = await titleInput.boundingBox();
    assert.ok(titleBox);
    const hitTag = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return el?.getAttribute("aria-label") ?? el?.tagName;
    }, { x: titleBox.x + titleBox.width / 2, y: titleBox.y + titleBox.height / 2 });
    assert.equal(hitTag, "Note title");

    // Clicking Try again in the banner recovers cleanly
    await alertBanner.getByRole("button", { name: "Try again" }).click();
    await alertBanner.waitFor({ state: "hidden" });
    assert.equal(await titleInput.inputValue(), "Keep me interactive");
  } finally {
    await context.close();
  }
});

test("desktop: canvas pan/zoom/recenter, view switching, pre-debounce flush, and high-zIndex HUD isolation", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    await page.goto(workspaceUrl);
    const viewport = page.getByTestId("note-canvas-viewport");
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    assert.equal(Number(await viewport.getAttribute("data-world-center-x")), 2048);
    assert.equal(Number(await viewport.getAttribute("data-world-center-y")), 2048);

    const newNoteBtn = page.getByRole("button", { name: "New note", exact: true }).first();
    for (let i = 0; i < 6; i++) await newNoteBtn.click();
    await page.locator("article[data-note-id]").nth(5).waitFor();

    // Keyboard pan & zoom
    await viewport.focus();
    const cx0 = Number(await viewport.getAttribute("data-world-center-x"));
    await page.keyboard.press("ArrowRight");
    assert.ok(Number(await viewport.getAttribute("data-world-center-x")) > cx0);
    await page.keyboard.press("+");
    assert.equal(Number(await viewport.getAttribute("data-zoom")), 1.25);
    await page.keyboard.press("0");
    assert.equal(Number(await viewport.getAttribute("data-zoom")), 1);

    // Pan far away -> off-screen banner -> switch to List, scroll down, switch back to Canvas
    for (let i = 0; i < 12; i++) await page.keyboard.press("Shift+ArrowLeft");
    await page.getByText(/outside the current view/i).waitFor();

    const panBefore = await viewport.getAttribute("data-pan-x");
    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.getByTestId("note-stack-surface").waitFor();
    await viewport.evaluate((el) => { el.scrollTop = 250; });

    await page.getByRole("button", { name: "Canvas", exact: true }).click();
    assert.equal(await viewport.getAttribute("data-pan-x"), panBefore);

    // Recenter restores (2048, 2048)
    await page.getByRole("button", { name: "Recenter canvas" }).click();
    assert.equal(Number(await viewport.getAttribute("data-world-center-x")), 2048);

    // Pre-debounce inline edit is flushed on immediate view switch (use topmost note card)
    const topCard = page.locator("article[data-note-id]").last();
    const topId = await topCard.getAttribute("data-note-id");
    await topCard.getByRole("textbox", { name: "Note title" }).click();
    await page.keyboard.type("Flushed on switch");
    await page.getByRole("button", { name: "List", exact: true }).click();
    const listCard = page.locator(`article[data-note-id="${topId}"]`);
    await listCard.waitFor();
    assert.equal(await listCard.getByRole("textbox", { name: "Note title" }).inputValue(), "Flushed on switch");
    await listCard.getByText("Saved", { exact: true }).waitFor();

    // High-zIndex note stays below floating canvas HUD
    await page.getByRole("button", { name: "Canvas", exact: true }).click();
    await openSettingsItem(page, "Backup & restore");
    const dialog = page.getByRole("dialog", { name: "Backup & restore" });
    await dialog.getByTestId("backup-file-input").setInputFiles({
      name: "high-z.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({
        format: "note-it-backup",
        version: 1,
        notes: [{
          id: randomUUID(),
          title: "High z note",
          content: "",
          color: "sage",
          status: "todo",
          x: 2350,
          y: 2250,
          zIndex: 50000,
          createdAt: "2026-11-28T08:00:00.000Z",
          updatedAt: "2026-11-28T08:00:00.000Z",
        }],
      })),
    });
    await dialog.getByRole("button", { name: "Confirm restore" }).click();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });

    const zoomInBox = await page.getByRole("button", { name: "Zoom in" }).boundingBox();
    assert.ok(zoomInBox);
    const hit = await page.evaluate(({ x, y }) =>
      Boolean(document.elementFromPoint(x, y)?.closest('[data-canvas-hud="true"]')),
      { x: zoomInBox.x + zoomInBox.width / 2, y: zoomInBox.y + zoomInBox.height / 2 },
    );
    assert.equal(hit, true);
  } finally {
    await context.close();
  }
});

test("mobile/touch (360x780): accessible view-switcher names, zero overflow, stack editor, and touch canvas gestures", async () => {
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 360, height: 780 },
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const viewport = page.getByTestId("note-canvas-viewport");
    assert.equal(await viewport.getAttribute("data-view-mode"), "stack");

    // Regression: Canvas & List switcher buttons expose consistent accessible names on narrow viewports
    const canvasBtn = page.getByRole("button", { name: "Canvas", exact: true });
    const listBtn = page.getByRole("button", { name: "List", exact: true });
    await canvasBtn.waitFor();
    await listBtn.waitFor();
    assert.equal(await listBtn.getAttribute("aria-pressed"), "true");

    await page.getByRole("button", { name: "New note", exact: true }).first().click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `Horizontal overflow at 360px: ${overflow}px`);

    // Tapping stack handle opens editor dialog directly
    await card.locator('button[aria-label^="Open note"]').tap();
    const editor = page.getByRole("dialog", { name: "Edit note" });
    await editor.waitFor();
    await editor.locator("#editor-note-title").fill("Mobile edited");
    await editor.getByRole("button", { name: "Save changes" }).tap();
    await editor.waitFor({ state: "hidden" });
    assert.equal(await card.getByRole("textbox", { name: "Note title" }).inputValue(), "Mobile edited");

    // Switch to Canvas via accessible button name & verify touch pan + pinch zoom
    await canvasBtn.tap();
    assert.equal(await viewport.getAttribute("data-view-mode"), "canvas");
    const vpBox = await viewport.boundingBox();
    assert.ok(vpBox);
    const panBefore = Number(await viewport.getAttribute("data-pan-x"));
    await page.evaluate(({ x, y }) => {
      const el = document.querySelector('[data-testid="note-canvas-viewport"]');
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: x, clientY: y, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: x + 90, clientY: y + 60, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: x + 90, clientY: y + 60, isPrimary: true }));
    }, { x: vpBox.x + 15, y: vpBox.y + 15 });
    assert.ok(Number(await viewport.getAttribute("data-pan-x")) > panBefore + 50);
  } finally {
    await context.close();
  }
});

test("reduced motion: disables entrance and drag scale animations while keeping full usability", async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    await page.goto(workspaceUrl);
    await page.getByRole("button", { name: "New note", exact: true }).first().click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();

    const opacity = await card.locator("> div").evaluate((el) => getComputedStyle(el).opacity);
    assert.equal(opacity, "1");

    const cardId = await card.getAttribute("data-note-id");
    const gripBox = await card.locator('button[data-drag-grip="true"]').boundingBox();
    assert.ok(gripBox);
    const [beforeX, beforeY] = await readCardCanvasCoords(card);
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(gripBox.x + gripBox.width / 2 + 80, gripBox.y + gripBox.height / 2 + 50, { steps: 8 });
    const midTransform = await card.locator("> div").evaluate((el) => getComputedStyle(el).transform);
    assert.equal(midTransform, "none");
    await page.mouse.up();
    await waitForCardCoordsChange(page, cardId, beforeX, beforeY);
    await card.getByText("Saved", { exact: true }).waitFor();
    const persistedAfter = await readPersistedNoteCoords(page, cardId);
    assert.ok(persistedAfter && (persistedAfter[0] !== beforeX || persistedAfter[1] !== beforeY));
  } finally {
    await context.close();
  }
});

for (const { viewport, theme } of [
  { viewport: { width: 1280, height: 800 }, theme: "dark" },
  { viewport: { width: 360, height: 520 }, theme: "light" },
]) {
  test(`empty ${theme} workspace centers in both views and enables navigation only after creation`, async () => {
    const mobile = viewport.width < 768;
    const context = await browser.newContext({
      ...(mobile ? devices["Pixel 7"] : {}),
      viewport,
    });
    try {
      await context.addInitScript((preference) => localStorage.setItem("note-it:theme", preference), theme);
      const page = await context.newPage();
      page.setDefaultTimeout(8_000);
      await page.goto(workspaceUrl);
      const empty = page.getByTestId("workspace-empty-state");
      await empty.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
      const board = page.getByTestId("note-canvas-viewport");
      const canvas = page.getByRole("button", { name: "Canvas", exact: true });
      const list = page.getByRole("button", { name: "List", exact: true });
      const coordinates = page.getByTestId("canvas-coords-indicator");
      const navigation = page.getByRole("toolbar", { name: "Canvas zoom and navigation controls" });
      const camera = () => board.evaluate(({ dataset }) => [dataset.panX, dataset.panY, dataset.zoom]);

      const initialBox = await empty.boundingBox();
      const boardBox = await board.boundingBox();
      assert.equal(initialBox.x + initialBox.width / 2, boardBox.x + boardBox.width / 2);
      assert.equal(initialBox.y + initialBox.height / 2, boardBox.y + boardBox.height / 2);
      const initialCamera = await camera();
      const initialElement = await empty.elementHandle();
      for (const switcher of [canvas, list, canvas]) {
        await switcher.click();
        assert.deepEqual(await empty.boundingBox(), initialBox);
        assert.equal(await empty.evaluate((element, initial) => element === initial, initialElement), true);
        assert.deepEqual(await camera(), initialCamera);
        assert.equal(await coordinates.count(), 0);
        assert.equal(await navigation.count(), 0);
      }
      assert.doesNotMatch(await board.getAttribute("aria-label"), /pan|zoom|recenter/i);

      await board.focus();
      for (const key of ["ArrowRight", "Shift+ArrowDown", "+", "0", "Home"]) {
        await page.keyboard.press(key);
      }
      assert.deepEqual(await camera(), initialCamera);

      const x = boardBox.x + 30;
      const y = boardBox.y + 30;
      await page.mouse.move(x, y);
      for (const button of ["left", "middle"]) {
        await page.mouse.down({ button });
        await page.mouse.move(x + 65, y + 50, { steps: 4 });
        await page.mouse.up({ button });
        await page.mouse.move(x, y);
      }
      assert.deepEqual(await camera(), initialCamera);

      await page.mouse.wheel(90, 110);
      await board.evaluate((el) => {
        for (const modifier of ["ctrlKey", "metaKey"]) {
          el.dispatchEvent(new WheelEvent("wheel", {
            bubbles: true, cancelable: true, deltaY: -150, [modifier]: true,
          }));
        }
      });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual(await camera(), initialCamera);

      if (mobile) {
        const cdp = await context.newCDPSession(page);
        const touch = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
        const first = { id: 1, x, y };
        const second = { id: 2, x: x + 50, y };
        await touch("touchStart", [first]);
        await touch("touchMove", [{ ...first, y: y + 55 }]);
        await touch("touchEnd", []);
        await touch("touchStart", [first, second]);
        await touch("touchMove", [{ ...first, y: y + 70 }, { ...second, x: x + 128 }]);
        await touch("touchEnd", []);
        assert.deepEqual(await camera(), initialCamera);
      }

      await board.focus();
      await page.keyboard.press("Shift+F10");
      const menu = page.getByTestId("canvas-context-menu");
      await menu.waitFor();
      assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), [
        "New note here", "Refresh notes", "Switch to List view",
      ]);
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "hidden" });

      await empty.getByRole("button", { name: "New note", exact: true }).click();
      await page.locator("article[data-note-id]").getByText("Saved", { exact: true }).waitFor();
      await coordinates.waitFor();
      await navigation.waitFor();
      assert.equal(await empty.count(), 0);
      assert.deepEqual(await camera(), initialCamera);
      await board.focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("+");
      const navigatedCamera = await camera();
      assert.notEqual(navigatedCamera[0], initialCamera[0]);
      assert.equal(navigatedCamera[2], "1.250");

      const card = page.locator("article[data-note-id]");
      await card.getByRole("button", { name: "More note actions" }).click();
      await page.getByRole("menuitem", { name: "Delete note…" }).press("Enter");
      await page.getByTestId("delete-note-dialog").getByRole("button", { name: "Delete permanently" }).click();
      await empty.waitFor();
      assert.equal(await navigation.count(), 0);
      assert.equal(await coordinates.count(), 0);
      assert.deepEqual(await camera(), navigatedCamera);
      await board.focus();
      await page.keyboard.press("0");
      await page.keyboard.press("Home");
      assert.deepEqual(await camera(), navigatedCamera);
      await empty.getByRole("button", { name: "New note", exact: true }).click();
      await navigation.waitFor();
      assert.deepEqual(await camera(), navigatedCamera);
    } finally {
      await context.close();
    }
  });
}

test("workspace initialization failure keeps the empty state and canvas navigation unavailable until retry succeeds", async () => {
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function () {
        throw new DOMException("Synthetic IndexedDB initialization failure", "UnknownError");
      };
      window.__restoreIndexedDbOpen = () => { IDBFactory.prototype.open = open; };
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    await page.goto(workspaceUrl);
    const empty = page.getByTestId("workspace-empty-state");
    const navigation = page.getByRole("toolbar", { name: "Canvas zoom and navigation controls" });
    const coordinates = page.getByTestId("canvas-coords-indicator");
    const unavailable = page.getByRole("heading", { name: "Could not load your notes" });
    await unavailable.waitFor();
    assert.equal(await empty.count(), 0);
    assert.equal(await navigation.count(), 0);
    assert.equal(await coordinates.count(), 0);
    await page.evaluate(() => window.__restoreIndexedDbOpen());
    await page.getByRole("button", { name: "Try again" }).click();
    await empty.waitFor();
    assert.equal(await unavailable.count(), 0);
    assert.equal(await navigation.count(), 0);
    assert.equal(await coordinates.count(), 0);
  } finally {
    await context.close();
  }
});
