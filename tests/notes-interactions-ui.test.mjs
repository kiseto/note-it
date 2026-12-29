import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// Runs against a disposable Next app with tests/fixtures/notes-backup-workspace.tsx
// mounted at app/notes-backup-fixture/page.tsx and the real workspace page (with intercepted
// /api/notes HTTP routes when NOTES_STORAGE=postgres).
const { chromium, devices } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const workspaceUrl = new URL("/workspace", origin).href;
const fixtureUrl = new URL("/notes-backup-fixture", origin).href;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
});

const NOTE_1 = {
  id: "1111111a-1111-4111-8111-11111111111b",
  title: "Alpha card",
  content: "Alpha body text",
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
  createdAt: "2026-11-30T08:00:00.000Z",
  updatedAt: "2026-11-30T08:00:00.000Z",
};

const NOTE_2 = {
  id: "2222222a-2222-4222-8222-22222222222b",
  title: "Beta card",
  content: "Beta body text",
  color: "peach",
  status: "in_progress",
  priority: null,
  date: null,
  checklist: [],
  width: null,
  height: null,
  isMinimized: false,
  x: 2140,
  y: 1960,
  zIndex: 2,
  createdAt: "2026-11-30T08:05:00.000Z",
  updatedAt: "2026-11-30T08:05:00.000Z",
};

async function openFixture(context, query = "") {
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  await page.goto(`${fixtureUrl}${query}`);
  await page.waitForFunction(() => Boolean(window.fixtureBackupControl));
  return page;
}

async function readCardCanvasCoords(card) {
  return card.evaluate((el) => {
    const matrix = new DOMMatrix(getComputedStyle(el).transform);
    return [Math.round(matrix.m41), Math.round(matrix.m42)];
  });
}

async function openSettingsItem(page, name) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

test("desktop: supplied logo proportions, SVG favicon, X/Y indicator accuracy across zoom/pan/edges, zero pointer rerenders, and List hiding", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await context.addInitScript(note => { window.__fixtureInitOptions = { seedNotes: [note] }; }, NOTE_1);
    const page = await openFixture(context);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. SVG favicon link in document head + valid SVG response
    const faviconHref = await page.evaluate(() => {
      const link = document.querySelector('link[rel="icon"]');
      return link ? { href: link.getAttribute("href"), type: link.getAttribute("type") } : null;
    });
    assert.ok(faviconHref?.href?.includes("/note-it-favicon-adaptive-transparent.svg"));
    assert.equal(faviconHref?.type, "image/svg+xml");
    const faviconResp = await page.request.get(new URL("/note-it-favicon-adaptive-transparent.svg", origin).href);
    assert.equal(faviconResp.status(), 200);
    assert.match(await faviconResp.text(), /<svg/);

    // 2. Compact n! workspace mark renders with exact 120:100 aspect ratio and accessible heading
    await page.getByRole("heading", { name: "Note It!" }).waitFor();
    const logoImg = page.locator('h1 img[alt="Note It!"]');
    const logoMetrics = await logoImg.evaluate(async (el) => {
      await el.decode();
      const rect = el.getBoundingClientRect();
      return {
        src: el.getAttribute("src"),
        complete: el.complete,
        naturalWidth: el.naturalWidth,
        naturalHeight: el.naturalHeight,
        width: rect.width,
        height: rect.height,
        filter: getComputedStyle(el).filter,
      };
    });
    assert.equal(logoMetrics.src, "/note-it-favicon.svg");
    assert.equal(logoMetrics.complete, true);
    assert.ok(logoMetrics.naturalWidth > 0 && logoMetrics.naturalHeight > 0);
    const naturalRatio = logoMetrics.naturalWidth / logoMetrics.naturalHeight;
    assert.ok(
      Math.abs(naturalRatio - 1.2) < 0.02,
      `Compact SVG natural ratio unexpected: got ${naturalRatio.toFixed(3)}`
    );
    const renderedRatio = logoMetrics.width / logoMetrics.height;
    assert.ok(
      Math.abs(renderedRatio - naturalRatio) < 0.08,
      `Logo aspect ratio distorted: expected ~${naturalRatio.toFixed(3)}, got ${renderedRatio.toFixed(3)}`
    );
    const logoInk = await page.getByTestId("note-canvas-viewport").evaluate((board) => {
      const filter = document.querySelector('[data-slot="workspace-brand-logo"] filter');
      return {
        expectedFilter: `url("#${filter.id}")`,
        actualInk: getComputedStyle(filter.querySelector("feFlood")).floodColor,
        foreground: getComputedStyle(board).color,
      };
    });
    assert.equal(logoMetrics.filter, logoInk.expectedFilter);
    assert.equal(logoInk.actualInk, logoInk.foreground);

    // 3. Bottom-left X/Y coordinate indicator starts at viewport center (2048, 2048)
    const viewport = page.getByTestId("note-canvas-viewport");
    const indicator = page.getByTestId("canvas-coords-indicator");
    await indicator.waitFor();
    assert.equal(await indicator.getAttribute("data-coord-source"), "center");
    assert.equal(Number(await indicator.getAttribute("data-coord-x")), 2048);
    assert.equal(Number(await indicator.getAttribute("data-coord-y")), 2048);

    // 4. Desktop pointer movement updates X/Y accurately with ZERO React rerenders
    const vpBox = await viewport.boundingBox();
    assert.ok(vpBox);
    const rendersBefore = await page.evaluate(() => window.fixtureBackupControl.getRenderCount());

    for (let step = 0; step < 15; step++) {
      await page.mouse.move(vpBox.x + 120 + step * 35, vpBox.y + 100 + step * 20);
    }

    const rendersAfter = await page.evaluate(() => window.fixtureBackupControl.getRenderCount());
    assert.equal(
      rendersAfter,
      rendersBefore,
      `Expected 0 React rerenders on pointer move, got ${rendersAfter - rendersBefore}`
    );

    const checkPointerMatchesTransform = async (screenOffsetX, screenOffsetY) => {
      await page.mouse.move(vpBox.x + screenOffsetX, vpBox.y + screenOffsetY);
      const panX = Number(await viewport.getAttribute("data-pan-x"));
      const panY = Number(await viewport.getAttribute("data-pan-y"));
      const zoom = Number(await viewport.getAttribute("data-zoom"));
      const expectedX = Math.max(0, Math.min(4096, Math.round((screenOffsetX - panX) / zoom)));
      const expectedY = Math.max(0, Math.min(4096, Math.round((screenOffsetY - panY) / zoom)));
      const actualX = Number(await indicator.getAttribute("data-coord-x"));
      const actualY = Number(await indicator.getAttribute("data-coord-y"));
      assert.equal(await indicator.getAttribute("data-coord-source"), "pointer");
      assert.ok(
        Math.abs(actualX - expectedX) <= 2 && Math.abs(actualY - expectedY) <= 2,
        `Zoom ${zoom}: expected (${expectedX}, ${expectedY}), got (${actualX}, ${actualY})`
      );
      return { expectedX, expectedY };
    };

    // Check at 100% zoom
    await checkPointerMatchesTransform(300, 220);

    // Check at 150% zoom after panning
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();
    assert.equal(Number(await viewport.getAttribute("data-zoom")), 1.5);
    await viewport.focus();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    await checkPointerMatchesTransform(500, 340);

    // Check at 50% zoom
    const zoomOut = page.getByRole("button", { name: "Zoom out" });
    for (let i = 0; i < 4; i++) await zoomOut.click();
    assert.equal(Number(await viewport.getAttribute("data-zoom")), 0.5);
    await checkPointerMatchesTransform(260, 180);

    // Check world edge clamping when panned all the way to (0, 0)
    await page.getByRole("button", { name: "Reset zoom to 100% (currently 50%)" }).click();
    await viewport.focus();
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press("Shift+ArrowLeft");
      await page.keyboard.press("Shift+ArrowUp");
    }
    await checkPointerMatchesTransform(8, 8);
    assert.ok(Number(await indicator.getAttribute("data-coord-x")) <= 12);
    assert.ok(Number(await indicator.getAttribute("data-coord-y")) <= 12);

    // Leaving the viewport returns indicator to viewport center
    await page.mouse.move(10, 10);
    assert.equal(await indicator.getAttribute("data-coord-source"), "center");

    // Switching to List hides the coordinate indicator
    await page.getByRole("button", { name: "List", exact: true }).click();
    assert.equal(await indicator.count(), 0);

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop: canvas & note context menus, contextual creation across zoom/pan/edges, editable menu isolation, collision, keyboard & focus return", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    // Seed a note beyond the visible viewport so the first click still hits the background.
    await context.addInitScript(note => { window.__fixtureInitOptions = { seedNotes: [note] }; }, {
      ...NOTE_2, x: 3000, y: 3000,
    });
    const page = await openFixture(context);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const viewport = page.getByTestId("note-canvas-viewport");
    const vpBox = await viewport.boundingBox();
    assert.ok(vpBox);

    // 1. Pan & zoom to 150%, then right-click empty canvas to create note at exact world coordinates
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await viewport.focus();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");

    const panX150 = Number(await viewport.getAttribute("data-pan-x"));
    const panY150 = Number(await viewport.getAttribute("data-pan-y"));
    const clickOffsetX = 360;
    const clickOffsetY = 240;
    const expectedWorldX = Math.round((clickOffsetX - panX150) / 1.5);
    const expectedWorldY = Math.round((clickOffsetY - panY150) / 1.5);

    await page.mouse.click(vpBox.x + clickOffsetX, vpBox.y + clickOffsetY, { button: "right" });
    const canvasMenu = page.getByTestId("canvas-context-menu");
    await canvasMenu.waitFor();
    // Phase 1: Canvas background menu omits title/coordinate header while retaining HUD coords & contextual spawn
    assert.equal(await canvasMenu.locator('[data-slot="context-menu-label"]').count(), 0);
    await canvasMenu.getByRole("menuitem", { name: "New note here" }).click();
    await canvasMenu.waitFor({ state: "hidden" });

    const createdCard = page.locator(`article[data-note-id]:not([data-note-id="${NOTE_2.id}"])`);
    await createdCard.waitFor();
    await createdCard.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await createdCard.locator("span.tabular-nums").count(), 0);
    const [cx, cy] = await readCardCanvasCoords(createdCard);
    assert.ok(
      Math.abs(cx - expectedWorldX) <= 2 && Math.abs(cy - expectedWorldY) <= 2,
      `Expected contextual note spawn near (${expectedWorldX}, ${expectedWorldY}), got (${cx}, ${cy})`
    );

    // 2. Reset zoom and recenter from the background context menu
    await page.mouse.click(vpBox.x + 120, vpBox.y + 120, { button: "right" });
    await canvasMenu.waitFor();
    await canvasMenu.getByRole("menuitem", { name: "Reset zoom (100%)" }).click();
    assert.equal(Number(await viewport.getAttribute("data-zoom")), 1);

    await page.mouse.click(vpBox.x + 120, vpBox.y + 120, { button: "right" });
    await canvasMenu.waitFor();
    await canvasMenu.getByRole("menuitem", { name: "Recenter canvas" }).click();
    assert.equal(Number(await viewport.getAttribute("data-world-center-x")), 2048);

    // 3. Viewport collision handling near bottom-right corner
    await page.mouse.click(vpBox.x + vpBox.width - 8, vpBox.y + vpBox.height - 8, {
      button: "right",
    });
    await canvasMenu.waitFor();
    const menuBox = await canvasMenu.boundingBox();
    assert.ok(menuBox);
    assert.ok(menuBox.x >= 0 && menuBox.y >= 0);
    assert.ok(menuBox.x + menuBox.width <= 1280 + 1, `Menu overflowed right: ${menuBox.x + menuBox.width}`);
    assert.ok(menuBox.y + menuBox.height <= 800 + 1, `Menu overflowed bottom: ${menuBox.y + menuBox.height}`);

    // Outside click dismisses context menu
    await page.mouse.click(vpBox.x + 40, vpBox.y + 40);
    await canvasMenu.waitFor({ state: "hidden" });

    // 4. Keyboard Shift+F10 on canvas viewport + Escape focus return
    await viewport.focus();
    await page.keyboard.press("Shift+F10");
    await canvasMenu.waitFor();
    await page.keyboard.press("Escape");
    await canvasMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "note-canvas-viewport"
    );

    // 5. Desktop editable fields open the dedicated text editing context menu instead of the note menu
    await page.evaluate((notes) => {
      window.fixtureBackupControl.seedNotes(notes);
    }, [NOTE_1, NOTE_2]);
    await openSettingsItem(page, "Refresh notes");

    const alphaCard = page.locator(`article[data-note-id="${NOTE_1.id}"]`);
    await alphaCard.waitFor();
    const titleInput = alphaCard.getByRole("textbox", { name: "Note title" });
    const contentArea = alphaCard.getByRole("textbox", { name: "Note content" });
    const textEditMenu = page.getByTestId("text-edit-context-menu");

    for (const field of [titleInput, contentArea]) {
      const prevented = await field.evaluate((el) => {
        const evt = new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 300,
          clientY: 300,
        });
        el.dispatchEvent(evt);
        return evt.defaultPrevented;
      });
      assert.equal(prevented, true, "Desktop editable fields should open the dedicated text menu");
      await textEditMenu.waitFor();
      assert.equal(await page.getByTestId("note-context-menu").count(), 0);
      await page.keyboard.press("Escape");
      await textEditMenu.waitFor({ state: "hidden" });
    }

    // 6. Note context menu: right-click on header opens note menu & exercises Status, Color, Bring to front, Move to center, Edit note
    const alphaHeader = alphaCard.locator('[data-drag-handle="true"]');
    const alphaHeaderBox = await alphaHeader.boundingBox();
    assert.ok(alphaHeaderBox);
    await page.mouse.click(
      alphaHeaderBox.x + alphaHeaderBox.width / 2,
      alphaHeaderBox.y + alphaHeaderBox.height / 2,
      { button: "right" }
    );
    const noteMenu = page.getByTestId("note-context-menu");
    await noteMenu.waitFor();

    await noteMenu.getByRole("menuitem", { name: "Color" }).hover();
    await page.getByRole("menuitemradio", { name: "Sage" }).click();
    await noteMenu.waitFor({ state: "hidden" });
    assert.equal(await alphaCard.getAttribute("data-note-color"), "sage");

    // Keyboard Shift+F10 on note grip button + Escape returns focus to exact grip button
    const gripBtn = alphaCard.locator('button[data-drag-grip="true"]');
    await gripBtn.focus();
    await page.keyboard.press("Shift+F10");
    await noteMenu.waitFor();
    await page.keyboard.press("Escape");
    await noteMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(
      (id) =>
        document.activeElement?.getAttribute("data-drag-grip") === "true" &&
        document.activeElement?.closest("article")?.getAttribute("data-note-id") === id,
      NOTE_1.id
    );

    // Note context menu -> Edit note flushes pre-debounce text and opens editor dialog
    await titleInput.click();
    await page.keyboard.type(" flush");
    await page.mouse.click(
      alphaHeaderBox.x + alphaHeaderBox.width / 2,
      alphaHeaderBox.y + alphaHeaderBox.height / 2,
      { button: "right" }
    );
    await noteMenu.waitFor();
    await noteMenu.getByRole("menuitem", { name: "Edit note" }).click();
    const editor = page.getByRole("dialog", { name: "Edit note" });
    await editor.waitFor();
    assert.equal(await editor.locator("#editor-note-title").inputValue(), "Alpha card flush");
    await editor.getByRole("button", { name: "Close" }).first().click();
    await editor.waitFor({ state: "hidden" });

    await page.mouse.click(vpBox.x + 40, vpBox.y + 40, { button: "right" });
    await canvasMenu.getByRole("menuitem", { name: "Switch to List view", exact: true }).click();
    await page.getByTestId("note-stack-surface").waitFor();
    assert.equal(await page.getByTestId("canvas-coords-indicator").count(), 0);

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop: deletion confirmation, cancellation, delayed/failed/retry with pending edit, ambiguous create, stale list, remote dirty-note removal, and reserved-ID backup conflict copy", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await openFixture(context);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.evaluate((notes) => {
      window.fixtureBackupControl.seedNotes(notes);
    }, [NOTE_1, NOTE_2]);
    await openSettingsItem(page, "Refresh notes");

    const alphaCard = page.locator(`article[data-note-id="${NOTE_1.id}"]`);
    const betaCard = page.locator(`article[data-note-id="${NOTE_2.id}"]`);
    await alphaCard.waitFor();
    await betaCard.waitFor();

    // 1. Cancel deletion confirmation -> zero DELETE calls, card untouched
    await alphaCard.getByRole("button", { name: "More note actions" }).click();
    await page.getByRole("menuitem", { name: "Delete note…" }).click();
    const deleteDialog = page.getByTestId("delete-note-dialog");
    await deleteDialog.waitFor();
    await deleteDialog.getByRole("button", { name: "Cancel" }).click();
    await deleteDialog.waitFor({ state: "hidden" });
    assert.deepEqual(await page.evaluate(() => window.fixtureBackupControl.getDeleteCalls()), []);
    await alphaCard.waitFor();

    // 2. Force failed PATCH on NOTE_1, then attempt delayed + failing DELETE -> keeps card & pending edit, Retry delete confirms
    await page.evaluate(() => {
      window.fixtureBackupControl.setFailNextUpdate("Offline edit failure");
    });
    const alphaTitle = alphaCard.getByRole("textbox", { name: "Note title" });
    await alphaTitle.fill("Unsaved edit kept on failed delete");
    await alphaTitle.blur();
    await alphaCard.getByText("Not saved", { exact: true }).waitFor();

    const deleteGateId = await page.evaluate(() => {
      window.fixtureBackupControl.setFailNextDelete("Temporary delete outage");
      return window.fixtureBackupControl.queueDeleteGate();
    });

    await alphaCard.getByRole("button", { name: "More note actions" }).click();
    await page.getByRole("menuitem", { name: "Delete note…" }).click();
    await deleteDialog.waitFor();
    await deleteDialog.getByText(/unsaved changes/i).waitFor();
    await deleteDialog.getByRole("button", { name: "Delete permanently" }).click();
    await deleteDialog.waitFor({ state: "hidden" });

    // While DELETE is pending: card remains mounted, shows Deleting…, inputs disabled, no success notice
    await page.waitForFunction(
      (id) => window.fixtureBackupControl.getWaitingGateIds().includes(id),
      deleteGateId
    );
    assert.equal(await alphaCard.getAttribute("data-delete-status"), "deleting");
    await alphaCard.getByText("Deleting…").waitFor();
    assert.equal(await alphaTitle.isDisabled(), true);
    assert.equal(await page.getByTestId("delete-confirmed-status").count(), 0);

    // Release failed DELETE -> card stays mounted with error, Retry delete, AND preserved failed edit
    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), deleteGateId);
    const deleteErr = alphaCard.getByTestId("note-delete-error");
    await deleteErr.waitFor();
    await deleteErr.getByText(/Temporary delete outage/).waitFor();
    assert.equal(await alphaTitle.inputValue(), "Unsaved edit kept on failed delete");
    await alphaCard.getByText("Not saved", { exact: true }).waitFor();
    assert.equal(await page.getByTestId("delete-confirmed-status").count(), 0);

    // Start a stale list request before confirming retry delete, then release stale list after confirmation
    const staleListGateId = await page.evaluate(() => window.fixtureBackupControl.queueListGate());
    await openSettingsItem(page, "Refresh notes");
    await page.waitForFunction(
      (id) => window.fixtureBackupControl.getWaitingGateIds().includes(id),
      staleListGateId
    );

    await deleteErr.getByRole("button", { name: "Retry delete" }).click();
    await alphaCard.waitFor({ state: "hidden" });
    await page.getByTestId("delete-confirmed-status").waitFor();

    // Release stale list response containing NOTE_1 -> must NOT resurrect NOTE_1
    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), staleListGateId);
    await page.waitForFunction(
      (id) => !window.fixtureBackupControl.getWaitingGateIds().includes(id),
      staleListGateId
    );
    assert.equal(await alphaCard.count(), 0);

    // 3. Reserved-ID backup conflict copy covers permanently deleted note IDs
    await openSettingsItem(page, "Backup & restore");
    const backupDialog = page.getByRole("dialog", { name: "Backup & restore" });
    await backupDialog.waitFor();
    await backupDialog.getByTestId("backup-file-input").setInputFiles({
      name: "deleted-note-backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ format: "note-it-backup", version: 1, notes: [NOTE_1] }),
        "utf8"
      ),
    });
    const conflictPanel = backupDialog.getByTestId("backup-conflict-panel");
    await conflictPanel.waitFor();
    await conflictPanel.getByText(/permanently reserved/i).first().waitFor();
    assert.equal(await backupDialog.getByRole("button", { name: "Confirm restore" }).count(), 0);
    await backupDialog.getByRole("button", { name: "Close" }).first().click();
    await backupDialog.waitFor({ state: "hidden" });

    // 4. Reproduced defect UI regression: failed PATCH on NOTE_2 + remote deletion + Refresh removes NOTE_2
    await page.evaluate(() => {
      window.fixtureBackupControl.setFailNextUpdate("Offline PATCH");
    });
    const betaTitle = betaCard.getByRole("textbox", { name: "Note title" });
    await betaTitle.fill("Dirty beta edit");
    await betaTitle.blur();
    await betaCard.getByText("Not saved", { exact: true }).waitFor();

    await page.evaluate((id) => {
      window.fixtureBackupControl.removeStoredNoteRemotely(id);
    }, NOTE_2.id);
    await openSettingsItem(page, "Refresh notes");
    await betaCard.waitFor({ state: "hidden" });

    // 5. Ambiguous create (committed on storage, lost response) -> Delete permanently retires ID
    await page.evaluate(() => {
      window.fixtureBackupControl.setFailAfterCreateCommit("Lost create response");
    });
    await page.getByRole("button", { name: "New note", exact: true }).first().click();
    const draftCard = page.locator("article[data-note-id]").first();
    await draftCard.waitFor();
    const draftId = await draftCard.getAttribute("data-note-id");
    await draftCard.getByText("Not saved", { exact: true }).waitFor();

    await draftCard.getByRole("button", { name: "More note actions" }).click();
    await page.getByRole("menuitem", { name: "Delete note…" }).click();
    await deleteDialog.waitFor();
    await deleteDialog.getByRole("button", { name: "Delete permanently" }).click();
    await draftCard.waitFor({ state: "hidden" });
    const retired = await page.evaluate(() => window.fixtureBackupControl.getRetiredIds());
    assert.ok(retired.includes(draftId));

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop multi-tab (intercepted HTTP contract): cross-tab confirmed deletion reconciles dirty note immediately and persists on reload", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const store = new Map([[NOTE_1.id, { ...NOTE_1 }]]);
    const retired = new Set();
    let failNextPatch = false;

    await context.route("**/api/notes**", async (route) => {
      const req = route.request();
      const method = req.method();
      const url = new URL(req.url());
      if (url.pathname === "/api/notes" && method === "GET") {
        const data = Array.from(store.values()).sort((a, b) => a.zIndex - b.zIndex);
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ data }),
        });
      }
      if (url.pathname.startsWith("/api/notes/")) {
        const id = decodeURIComponent(url.pathname.slice("/api/notes/".length)).toLowerCase();
        if (method === "PATCH") {
          if (failNextPatch) {
            failNextPatch = false;
            return route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({
                error: { code: "DATABASE_UNAVAILABLE", message: "Simulated patch failure" },
              }),
            });
          }
          if (retired.has(id)) {
            return route.fulfill({
              status: 410,
              contentType: "application/json",
              body: JSON.stringify({
                error: { code: "NOTE_DELETED", message: "Note permanently deleted" },
              }),
            });
          }
          const existing = store.get(id);
          if (!existing) {
            return route.fulfill({
              status: 404,
              contentType: "application/json",
              body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Not found" } }),
            });
          }
          const patch = JSON.parse(req.postData() ?? "{}");
          const updated = { ...existing, ...patch, updatedAt: new Date().toISOString() };
          store.set(id, updated);
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ data: updated }),
          });
        }
        if (method === "DELETE") {
          assert.equal(req.postData(), null, "DELETE must send no request body");
          store.delete(id);
          retired.add(id);
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ data: { id } }),
          });
        }
      }
      return route.continue();
    });

    const tabA = await context.newPage();
    const tabB = await context.newPage();
    tabA.setDefaultTimeout(8_000);
    tabB.setDefaultTimeout(8_000);

    await tabA.goto(workspaceUrl);
    await tabB.goto(workspaceUrl);

    const cardA = tabA.locator(`article[data-note-id="${NOTE_1.id}"]`);
    const cardB = tabB.locator(`article[data-note-id="${NOTE_1.id}"]`);
    await cardA.waitFor();
    await cardB.waitFor();

    // Make Tab A's copy dirty with a failed PATCH
    failNextPatch = true;
    await cardA.getByRole("textbox", { name: "Note title" }).fill("Dirty Tab A edit");
    await cardA.getByRole("textbox", { name: "Note title" }).blur();
    await cardA.getByText("Not saved", { exact: true }).waitFor();

    // Delete from Tab B via context menu -> confirmation dialog -> HTTP DELETE
    const headerB = cardB.locator('[data-drag-handle="true"]');
    const boxB = await headerB.boundingBox();
    assert.ok(boxB);
    await tabB.mouse.click(boxB.x + boxB.width / 2, boxB.y + boxB.height / 2, { button: "right" });
    await tabB.getByTestId("note-context-menu").getByRole("menuitem", { name: "Delete note…" }).click();
    await tabB.getByTestId("delete-note-dialog").getByRole("button", { name: "Delete permanently" }).click();

    await cardB.waitFor({ state: "hidden" });
    // Tab A reconciles confirmed deletion immediately via same-origin BroadcastChannel
    await cardA.waitFor({ state: "hidden" });

    // Reload Tab B -> permanently deleted note does not return
    await tabB.reload();
    await tabB.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
    assert.equal(await tabB.locator("article[data-note-id]").count(), 0);
  } finally {
    await context.close();
  }
});

test("mobile/touch (360x780): viewport-center indicator through pan/pinch/resize, dropdown delete without long-press, logo & zero overflow", async () => {
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 360, height: 780 },
  });
  try {
    const page = await openFixture(context);
    await page.evaluate((notes) => {
      window.fixtureBackupControl.seedNotes(notes);
    }, [NOTE_1]);
    await openSettingsItem(page, "Refresh notes");

    // 1. Mobile layout at 360px has zero horizontal overflow and crisp logo
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    assert.ok(overflow <= 1, `Horizontal overflow at 360px: ${overflow}px`);
    await page.locator('h1 img[alt="Note It!"]').waitFor();

    // 2. Switch to Canvas on touch: indicator reports viewport center through pan, pinch, and resize
    await page.getByRole("button", { name: "Canvas", exact: true }).tap();
    const viewport = page.getByTestId("note-canvas-viewport");
    const indicator = page.getByTestId("canvas-coords-indicator");
    await indicator.waitFor();
    assert.equal(await indicator.getAttribute("data-coord-source"), "center");
    assert.equal(Number(await indicator.getAttribute("data-coord-x")), 2048);

    // Ensure bottom-left indicator and bottom-right zoom toolbar do not overlap at 360px
    const indBox = await indicator.boundingBox();
    const zoomBox = await page.getByRole("toolbar", { name: "Canvas zoom and navigation controls" }).boundingBox();
    assert.ok(indBox && zoomBox);
    assert.ok(indBox.x + indBox.width < zoomBox.x, "Coordinate indicator overlapped zoom toolbar at 360px");

    // Touch pan updates viewport-center indicator
    const vpBox = await viewport.boundingBox();
    assert.ok(vpBox);
    await page.evaluate(({ x, y }) => {
      const el = document.querySelector('[data-testid="note-canvas-viewport"]');
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: x, clientY: y, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: x + 80, clientY: y + 60, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: x + 80, clientY: y + 60, isPrimary: true }));
    }, { x: vpBox.x + 20, y: vpBox.y + 20 });
    assert.equal(await indicator.getAttribute("data-coord-source"), "center");
    assert.equal(
      Number(await indicator.getAttribute("data-coord-x")),
      Number(await viewport.getAttribute("data-world-center-x"))
    );
    assert.equal(
      Number(await indicator.getAttribute("data-coord-y")),
      Number(await viewport.getAttribute("data-world-center-y"))
    );

    // Touch pinch zoom updates zoom & keeps viewport-center indicator accurate
    await page.evaluate(({ x, y }) => {
      const el = document.querySelector('[data-testid="note-canvas-viewport"]');
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 10, pointerType: "touch", clientX: x - 30, clientY: y, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 11, pointerType: "touch", clientX: x + 30, clientY: y, isPrimary: false }));
      el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 10, pointerType: "touch", clientX: x - 60, clientY: y, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 11, pointerType: "touch", clientX: x + 60, clientY: y, isPrimary: false }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 10, pointerType: "touch", clientX: x - 60, clientY: y, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 11, pointerType: "touch", clientX: x + 60, clientY: y, isPrimary: false }));
    }, { x: vpBox.x + 180, y: vpBox.y + 220 });
    assert.ok(Number(await viewport.getAttribute("data-zoom")) > 1.2);
    assert.equal(await indicator.getAttribute("data-coord-source"), "center");
    assert.equal(
      Number(await indicator.getAttribute("data-coord-x")),
      Number(await viewport.getAttribute("data-world-center-x"))
    );

    // Resize updates viewport-center indicator cleanly
    await page.setViewportSize({ width: 412, height: 915 });
    await page.waitForFunction(() => {
      const vp = document.querySelector('[data-testid="note-canvas-viewport"]');
      const ind = document.querySelector('[data-testid="canvas-coords-indicator"]');
      return vp && ind && vp.getAttribute("data-world-center-x") === ind.getAttribute("data-coord-x");
    });

    // 3. Switch back to List -> indicator hidden, delete via note dropdown without long-press
    await page.getByRole("button", { name: "List", exact: true }).tap();
    assert.equal(await indicator.count(), 0);
    const card = page.locator(`article[data-note-id="${NOTE_1.id}"]`);
    await card.waitFor();
    await card.getByRole("button", { name: "More note actions" }).tap();
    await page.getByRole("menuitem", { name: "Delete note…" }).tap();
    const deleteDialog = page.getByTestId("delete-note-dialog");
    await deleteDialog.waitFor();
    await deleteDialog.getByRole("button", { name: "Delete permanently" }).tap();
    await card.waitFor({ state: "hidden" });
  } finally {
    await context.close();
  }
});
