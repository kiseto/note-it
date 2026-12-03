import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// Chromium regression suite for Note It! Phase 2:
// Unified status icons, removed note footer coordinates, scoped scrollbars + Base UI ScrollArea,
// nested Canvas wheel/zoom boundaries, and synchronized public showcase/demos.
// Uses isolated browser contexts with default IndexedDB and synthetic data only.
const { chromium, devices } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const workspaceUrl = new URL("/workspace", origin).href;
const homeUrl = origin.href;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
});

async function openSettingsItem(page, name) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function inspectStatusControl(cardLocator) {
  return cardLocator.evaluate((article) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    function composite(layers) {
      ctx.clearRect(0, 0, 1, 1);
      for (const { color, opacity = 1 } of layers) {
        ctx.globalAlpha = opacity;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
      }
      ctx.globalAlpha = 1;
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    }

    function luminance([r, g, b]) {
      return [r, g, b].reduce((sum, v, i) => {
        const p = v / 255;
        const lin = p <= 0.04045 ? p / 12.92 : ((p + 0.055) / 1.055) ** 2.4;
        return sum + lin * [0.2126, 0.7152, 0.0722][i];
      }, 0);
    }

    function contrast(c1, c2) {
      const [dark, bright] = [luminance(c1), luminance(c2)].sort((a, b) => a - b);
      return (bright + 0.05) / (dark + 0.05);
    }

    const shell =
      parseFloat(getComputedStyle(article).borderTopWidth) > 0
        ? article
        : article.querySelector(":scope > div");
    const header = shell.children[0];
    const btn = header.querySelector('button[aria-label^="Status:"]');
    const svg = btn.querySelector("svg[data-status-icon]");
    const headerBg = composite([
      { color: getComputedStyle(shell).backgroundColor },
      { color: getComputedStyle(header).backgroundColor },
    ]);
    const btnStyle = getComputedStyle(btn);
    const fg = composite([
      { color: `rgb(${headerBg.join(",")})` },
      { color: btnStyle.color },
    ]);
    const svgRect = svg.getBoundingClientRect();
    const circle = svg.querySelector("circle");
    const halfFill = svg.querySelector('[data-status-part="half-fill"]');
    const check = svg.querySelector('[data-status-part="check"]');
    const checkContrast = check
      ? contrast(
          composite([{ color: getComputedStyle(check).stroke }]),
          fg,
        )
      : null;

    const titleInput = article.querySelector('input[aria-label="Note title"]');
    const titleLineThrough = titleInput
      ? getComputedStyle(titleInput).textDecorationLine.includes("line-through")
      : false;

    const footer = shell.children[shell.children.length - 1];
    const footerText = footer?.textContent?.trim() ?? "";

    return {
      statusAttr: btn.getAttribute("data-note-status"),
      iconStatus: svg.getAttribute("data-status-icon"),
      ariaHidden: svg.getAttribute("aria-hidden"),
      ariaLabel: btn.getAttribute("aria-label"),
      text: btn.textContent.trim(),
      bg: btnStyle.backgroundColor,
      borderWidth: parseFloat(btnStyle.borderTopWidth || "0"),
      svgWidth: Math.round(svgRect.width * 10) / 10,
      svgHeight: Math.round(svgRect.height * 10) / 10,
      circleFill: circle?.getAttribute("fill"),
      circleR: circle?.getAttribute("r"),
      hasHalfFill: Boolean(halfFill),
      hasCheck: Boolean(check),
      fgContrast: contrast(fg, headerBg),
      checkContrast,
      titleLineThrough,
      footerText,
      footerCoordCount: article.querySelectorAll("span.tabular-nums").length,
    };
  });
}

test("workspace: unified status icons across all 4 colors x 3 statuses, menus, editor, strike, contrast, and no footer coords", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const colors = ["yellow", "peach", "sage", "lavender"];
    const expectedSequence = [
      { id: "todo", label: "To do", fill: "none", half: false, check: false, strike: false },
      { id: "in_progress", label: "In progress", fill: "none", half: true, check: false, strike: false },
      { id: "done", label: "Done", fill: "currentColor", half: false, check: true, strike: true },
    ];

    async function verifyAllStatusesOnCard(card, viewLabel, color) {
      await card.locator(":scope > div").evaluate(
        (el) =>
          new Promise((resolve) => {
            const check = () => {
              if (getComputedStyle(el).transform === "none") resolve();
              else requestAnimationFrame(check);
            };
            check();
          }),
      );
      const statusBtn = card.locator('button[aria-label^="Status:"]');
      const sizes = [];

      for (let idx = 0; idx < expectedSequence.length; idx++) {
        const step = expectedSequence[idx];
        const nextStep = expectedSequence[(idx + 1) % expectedSequence.length];
        await page.mouse.move(0, 0);
        await statusBtn.evaluate(
          (btn) =>
            new Promise((resolve) => {
              const check = () => {
                if (getComputedStyle(btn).backgroundColor === "rgba(0, 0, 0, 0)") resolve();
                else requestAnimationFrame(check);
              };
              check();
            }),
        );
        const info = await inspectStatusControl(card);
        assert.equal(info.statusAttr, step.id);
        assert.equal(info.iconStatus, step.id);
        assert.equal(info.ariaHidden, "true");
        assert.equal(info.text, step.label);
        assert.equal(info.ariaLabel, `Status: ${step.label}. Activate to change status.`);
        assert.equal(info.bg, "rgba(0, 0, 0, 0)", `${viewLabel} ${color} ${step.id} should have no pill bg`);
        assert.equal(info.borderWidth, 0, `${viewLabel} ${color} ${step.id} should have no pill border`);
        assert.equal(info.circleFill, step.fill);
        assert.equal(info.circleR, "6");
        assert.equal(info.hasHalfFill, step.half);
        assert.equal(info.hasCheck, step.check);
        assert.equal(info.titleLineThrough, step.strike);
        assert.equal(info.footerCoordCount, 0, `${viewLabel} ${color} must omit footer coordinates`);
        assert.ok(info.fgContrast >= 4.5, `${viewLabel} ${color} ${step.id} contrast ${info.fgContrast}`);
        if (step.check) {
          assert.ok(info.checkContrast >= 4.5, `${viewLabel} ${color} done check contrast ${info.checkContrast}`);
        }
        sizes.push(`${info.svgWidth}x${info.svgHeight}`);
        await statusBtn.click();
        await card.locator(`button[data-note-status="${nextStep.id}"]`).waitFor();
        await card.getByText("Saved", { exact: true }).waitFor();
      }
      // All 3 status glyphs share identical rendered dimensions
      assert.equal(new Set(sizes).size, 1, `${viewLabel} ${color} status icon sizes drifted: ${sizes}`);
    }

    // Create each color note and verify all 3 statuses on Canvas while topmost
    for (const color of colors) {
      await page.getByRole("button", { name: `New ${color} note` }).click();
      const card = page.locator(`article[data-note-color="${color}"]`).first();
      await card.waitFor();
      await card.locator(":scope > div").evaluate(
        (el) =>
          new Promise((resolve) => {
            const check = () => {
              if (getComputedStyle(el).transform === "none") resolve();
              else requestAnimationFrame(check);
            };
            check();
          }),
      );
      await card.getByRole("textbox", { name: "Note title" }).fill(`Palette ${color}`);
      await card.getByRole("textbox", { name: "Note title" }).blur();
      await card.getByText("Saved", { exact: true }).waitFor();
      await verifyAllStatusesOnCard(card, "Canvas", color);
    }

    // Switch to List view and verify all 4 colors x 3 statuses cleanly
    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.getByTestId("note-stack-surface").waitFor();
    for (const color of colors) {
      const card = page.locator(`article[data-note-color="${color}"]`).first();
      await verifyAllStatusesOnCard(card, "List", color);
    }

    // Set lavender note to Done via More actions dropdown and verify icons inside dropdown
    await page.getByRole("button", { name: "Canvas", exact: true }).click();
    const lavender = page.locator('article[data-note-color="lavender"]').first();
    await lavender.getByRole("button", { name: "More note actions" }).click();
    const dropdown = page.locator('[data-slot="dropdown-menu-content"]');
    await dropdown.waitFor();
    assert.deepEqual(
      await dropdown.locator("svg[data-status-icon]").evaluateAll((els) => els.map((e) => e.getAttribute("data-status-icon"))),
      ["todo", "in_progress", "done"],
    );
    await dropdown.getByRole("menuitem", { name: /Done/ }).click();
    await lavender.getByText("Saved", { exact: true }).waitFor();

    // Verify Note context menu Status submenu icons
    const headerBox = await lavender.locator('[data-drag-handle="true"]').boundingBox();
    assert.ok(headerBox);
    await page.mouse.click(headerBox.x + headerBox.width / 2, headerBox.y + headerBox.height / 2, { button: "right" });
    const noteMenu = page.getByTestId("note-context-menu");
    await noteMenu.waitFor();
    await noteMenu.getByRole("menuitem", { name: "Status" }).hover();
    const statusSub = page.locator('[data-slot="context-menu-sub-content"]');
    await statusSub.waitFor();
    assert.deepEqual(
      await statusSub.locator("svg[data-status-icon]").evaluateAll((els) => els.map((e) => e.getAttribute("data-status-icon"))),
      ["todo", "in_progress", "done"],
    );
    await statusSub.getByRole("menuitemradio", { name: "In progress" }).click();
    await noteMenu.waitFor({ state: "hidden" });
    await lavender.getByText("Saved", { exact: true }).waitFor();

    // Verify NoteEditorDialog status radiogroup icons & Done selection
    await lavender.getByRole("button", { name: "Edit note details and position" }).click();
    const editor = page.getByRole("dialog", { name: "Edit note" });
    await editor.waitFor();
    assert.deepEqual(
      await editor.locator("svg[data-status-icon]").evaluateAll((els) => els.map((e) => e.getAttribute("data-status-icon"))),
      ["todo", "in_progress", "done"],
    );
    const statusChoices = editor.getByRole("radiogroup", { name: "Note status" });
    const doneChoice = statusChoices.getByRole("radio", { name: "Done" });
    await doneChoice.click();
    await editor.getByRole("heading", { name: "Edit note" }).hover();
    assert.equal(await doneChoice.getAttribute("aria-checked"), "true");
    await page.waitForFunction(
      (el) => getComputedStyle(el).backgroundColor === "rgba(0, 0, 0, 0)",
      await doneChoice.elementHandle(),
    );
    for (const radio of await statusChoices.getByRole("radio").all()) {
      const restingStyle = await radio.evaluate((el) => ({
        background: getComputedStyle(el).backgroundColor,
        border: getComputedStyle(el).borderTopColor,
        labelDecoration: getComputedStyle(el.querySelector("span")).textDecorationLine,
      }));
      assert.equal(restingStyle.background, "rgba(0, 0, 0, 0)");
      assert.equal(restingStyle.border, "rgba(0, 0, 0, 0)");
      assert.equal(restingStyle.labelDecoration, (await radio.getAttribute("aria-checked")) === "true" ? "underline" : "none");
    }
    await editor.getByRole("button", { name: "Close" }).first().click();
    await editor.waitFor({ state: "hidden" });
    await lavender.getByText("Saved", { exact: true }).waitFor();

    // Reload: verify Done status + title strike persist, Manila timestamp appears, and zero footer coords
    await page.reload();
    const reloadedLavender = page.locator('article[data-note-color="lavender"]').first();
    await reloadedLavender.waitFor();
    const reloadedInfo = await inspectStatusControl(reloadedLavender);
    assert.equal(reloadedInfo.statusAttr, "done");
    assert.equal(reloadedInfo.titleLineThrough, true);
    assert.equal(reloadedInfo.footerCoordCount, 0);
    assert.match(reloadedInfo.footerText, /[A-Z][a-z]{2}\s+\d{1,2},\s+\d{1,2}:\d{2}\s+[AP]M/);
    assert.doesNotMatch(reloadedInfo.footerText, /^\d+,\s*\d+$/);
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("workspace: scrollbar treatments, overflowing note editing/caret/selection, nested wheel vs Ctrl+zoom, List scroll, Backup ScrollArea, and popup overflow", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // 1. Canvas viewport itself stays scrollbar-free and non-scrollable
    const viewport = page.getByTestId("note-canvas-viewport");
    const canvasOverflow = await viewport.evaluate((el) => {
      el.scrollTop = 100;
      el.scrollLeft = 100;
      return {
        overflowX: getComputedStyle(el).overflowX,
        overflowY: getComputedStyle(el).overflowY,
        scrollTop: el.scrollTop,
        scrollLeft: el.scrollLeft,
      };
    });
    assert.equal(canvasOverflow.overflowX, "clip");
    assert.equal(canvasOverflow.overflowY, "clip");
    assert.equal(canvasOverflow.scrollTop, 0);
    assert.equal(canvasOverflow.scrollLeft, 0);

    // 2. Create overflowing long note & test native editing, caret, selection, wrapping, and nested wheel/zoom
    await page.getByRole("button", { name: "New yellow note" }).click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();
    const textarea = card.getByRole("textbox", { name: "Note content" });
    const longText = [
      "Line 1: alpha beta gamma",
      ...Array.from({ length: 18 }, (_, i) => `Line ${i + 2}: repeating scrollable task detail item ${i + 2}`),
      "UnbrokenToken_" + "x".repeat(80),
    ].join("\n");
    await textarea.fill(longText);
    await textarea.blur();
    await card.getByText("Saved", { exact: true }).waitFor();

    const taMetrics = await textarea.evaluate((el) => ({
      hasClass: el.classList.contains("note-scrollbar"),
      webkitBarWidth: getComputedStyle(el, "::-webkit-scrollbar").width,
      webkitThumbRadius: getComputedStyle(el, "::-webkit-scrollbar-thumb").borderRadius,
      webkitBtnDisplay: getComputedStyle(el, "::-webkit-scrollbar-button").display,
      overscrollY: getComputedStyle(el).overscrollBehaviorY,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    assert.equal(taMetrics.hasClass, true);
    assert.equal(taMetrics.webkitBarWidth, "7px");
    assert.equal(taMetrics.webkitThumbRadius, "9999px");
    assert.equal(taMetrics.webkitBtnDisplay, "none");
    assert.equal(taMetrics.overscrollY, "contain");
    assert.ok(taMetrics.scrollHeight > taMetrics.clientHeight + 40, "Long note should overflow vertically");
    assert.ok(taMetrics.scrollWidth <= taMetrics.clientWidth + 2, "Long unbroken token should wrap without horizontal overflow");

    // Native selection & caret editing inside overflowing textarea
    await textarea.click();
    await textarea.evaluate((el) => {
      el.setSelectionRange(8, 13);
    });
    assert.equal(
      await textarea.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
      "alpha",
    );
    await page.keyboard.type("ALPHA");
    assert.ok((await textarea.inputValue()).startsWith("Line 1: ALPHA beta"));

    // Reset scrollTop to 0, wheel vertically over overflowing textarea -> scrolls textarea, does NOT pan canvas
    await textarea.evaluate((el) => { el.scrollTop = 0; });
    const taBox = await textarea.boundingBox();
    assert.ok(taBox);
    const panBefore = Number(await viewport.getAttribute("data-pan-y"));
    await page.mouse.move(taBox.x + taBox.width / 2, taBox.y + taBox.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => {
      const ta = document.querySelector('article[data-note-id] textarea');
      return ta && ta.scrollTop > 0;
    });
    assert.equal(Number(await viewport.getAttribute("data-pan-y")), panBefore);

    // A diagonal trackpad-style wheel gesture still scrolls the note without moving the board.
    const panXBefore = await viewport.getAttribute("data-pan-x");
    await textarea.evaluate((el) => { el.scrollTop = 0; });
    await page.mouse.wheel(90, 30);
    await page.waitForFunction((el) => el.scrollTop > 0, await textarea.elementHandle());
    assert.equal(await viewport.getAttribute("data-pan-x"), panXBefore);
    assert.equal(Number(await viewport.getAttribute("data-pan-y")), panBefore);

    // Ctrl+wheel over the same overflowing textarea -> zooms the canvas cleanly
    const zoomBefore = Number(await viewport.getAttribute("data-zoom"));
    await textarea.dispatchEvent("wheel", {
      deltaY: -120,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
      clientX: taBox.x + taBox.width / 2,
      clientY: taBox.y + taBox.height / 2,
    });
    await page.waitForFunction(
      (prev) => Number(document.querySelector('[data-testid="note-canvas-viewport"]')?.getAttribute("data-zoom")) > prev,
      zoomBefore,
    );

    // Wheel over empty canvas still pans canvas
    const vpBox = await viewport.boundingBox();
    const panBeforeBg = Number(await viewport.getAttribute("data-pan-y"));
    await page.mouse.move(vpBox.x + 24, vpBox.y + 24);
    await page.mouse.wheel(0, 140);
    await page.waitForFunction(
      (prev) => Number(document.querySelector('[data-testid="note-canvas-viewport"]')?.getAttribute("data-pan-y")) !== prev,
      panBeforeBg,
    );

    // 3. Create enough notes for List scroll and verify List uses .workspace-scrollbar
    for (let i = 0; i < 6; i++) {
      await page.getByTestId("creation-toolbar-new-note").click();
    }
    await page.locator("article[data-note-id]").nth(6).waitFor();
    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.getByTestId("note-stack-surface").waitFor();

    const listScroll = await viewport.evaluate((el) => ({
      hasClass: el.classList.contains("workspace-scrollbar"),
      webkitBarWidth: getComputedStyle(el, "::-webkit-scrollbar").width,
      webkitThumbRadius: getComputedStyle(el, "::-webkit-scrollbar-thumb").borderRadius,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }));
    assert.equal(listScroll.hasClass, true);
    assert.equal(listScroll.webkitBarWidth, "8px");
    assert.equal(listScroll.webkitThumbRadius, "9999px");
    assert.ok(listScroll.scrollHeight > listScroll.clientHeight);
    assert.ok(listScroll.overflowX <= 1);

    // 4. Editor dialog uses .workspace-scrollbar on both dialog and capped textarea
    const firstCard = page.locator("article[data-note-id]").first();
    await firstCard.getByRole("button", { name: "Edit note details and position" }).click();
    const editor = page.getByRole("dialog", { name: "Edit note" });
    await editor.waitFor();
    const editorScroll = await editor.evaluate((el) => {
      const ta = el.querySelector("#editor-note-content");
      return {
        dialogClass: el.classList.contains("workspace-scrollbar"),
        dialogBarWidth: getComputedStyle(el, "::-webkit-scrollbar").width,
        taClass: ta.classList.contains("workspace-scrollbar"),
        taScrollH: ta.scrollHeight,
        taClientH: ta.clientHeight,
      };
    });
    assert.equal(editorScroll.dialogClass, true);
    assert.equal(editorScroll.dialogBarWidth, "8px");
    assert.equal(editorScroll.taClass, true);
    assert.ok(editorScroll.taScrollH > editorScroll.taClientH);
    await editor.getByRole("button", { name: "Close" }).first().click();
    await editor.waitFor({ state: "hidden" });

    // 5. NotesBackupDialog uses Base UI ScrollArea for overflowing conflict list
    const existingIds = await page.locator("article[data-note-id]").evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-note-id")).filter(Boolean),
    );
    await openSettingsItem(page, "Backup & restore");
    const backupDialog = page.getByRole("dialog", { name: "Backup & restore" });
    await backupDialog.waitFor();
    assert.equal(
      await backupDialog.evaluate((el) => el.classList.contains("workspace-scrollbar")),
      true,
    );
    const conflictingNotes = existingIds.map((id, idx) => ({
      id,
      title: `Conflicting title ${idx}`,
      content: `Different content ${idx}`,
      color: "yellow",
      status: "todo",
      x: 1900 + idx * 10,
      y: 1900 + idx * 10,
      zIndex: idx + 1,
      createdAt: "2026-11-28T08:00:00.000Z",
      updatedAt: "2026-11-28T08:00:00.000Z",
    }));
    await backupDialog.getByTestId("backup-file-input").setInputFiles({
      name: "many-conflicts.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ format: "note-it-backup", version: 1, notes: conflictingNotes })),
    });
    const conflictPanel = backupDialog.getByTestId("backup-conflict-panel");
    await conflictPanel.waitFor();

    const scrollAreaMetrics = await conflictPanel.evaluate((panel) => {
      const root = panel.querySelector('[data-slot="scroll-area"]');
      const vp = panel.querySelector('[data-slot="scroll-area-viewport"]');
      const bar = panel.querySelector('[data-slot="scroll-area-scrollbar"][data-orientation="vertical"]');
      const thumb = bar?.querySelector('[data-slot="scroll-area-thumb"]');
      return {
        hasRoot: Boolean(root),
        hasViewport: Boolean(vp),
        hasBar: Boolean(bar),
        hasThumb: Boolean(thumb),
        scrollHeight: vp?.scrollHeight ?? 0,
        clientHeight: vp?.clientHeight ?? 0,
        tabIndex: vp?.getAttribute("tabindex"),
      };
    });
    assert.equal(scrollAreaMetrics.hasRoot, true);
    assert.equal(scrollAreaMetrics.hasViewport, true);
    assert.equal(scrollAreaMetrics.hasBar, true);
    assert.equal(scrollAreaMetrics.hasThumb, true);
    assert.ok(scrollAreaMetrics.scrollHeight > scrollAreaMetrics.clientHeight);
    assert.equal(scrollAreaMetrics.tabIndex, "0");

    // Scroll conflict ScrollArea viewport via keyboard / scrollTop
    await conflictPanel.locator('[data-slot="scroll-area-viewport"]').evaluate((vp) => {
      vp.scrollTop = 120;
    });
    assert.ok(
      (await conflictPanel.locator('[data-slot="scroll-area-viewport"]').evaluate((vp) => vp.scrollTop)) > 0,
    );
    await backupDialog.getByRole("button", { name: "Close" }).first().click();
    await backupDialog.waitFor({ state: "hidden" });

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("workspace: a touch swipe scrolls overflowing note text in Canvas and List", async () => {
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 390, height: 780 },
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
    await page.getByTestId("creation-toolbar-new-note").tap();

    const viewport = page.getByTestId("note-canvas-viewport");
    const textarea = page.getByRole("textbox", { name: "Note content", exact: true });
    await textarea.fill(Array.from({ length: 30 }, (_, index) => `Scrollable line ${index + 1}`).join("\n"));
    await textarea.blur();
    await page.locator("article[data-note-id]").getByText("Saved", { exact: true }).waitFor();

    const client = await context.newCDPSession(page);
    for (const [name, mode] of [["List", "stack"], ["Canvas", "canvas"]]) {
      await page.getByRole("button", { name, exact: true }).click();
      await page.waitForFunction(
        (expected) => document.querySelector("main[data-view-mode]")?.dataset.viewMode === expected,
        mode,
      );
      await textarea.evaluate((el) => { el.scrollTop = 0; });
      const box = await textarea.boundingBox();
      assert.ok(box);
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height * 0.82);
      const camera = () => viewport.evaluate((el) => [el.dataset.panX, el.dataset.panY, el.dataset.zoom]);
      const before = await camera();

      await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let dy = 8; dy <= 64; dy += 8) {
        await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - dy }] });
      }
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

      await page.waitForFunction((el) => el.scrollTop > 0, await textarea.elementHandle());
      assert.deepEqual(await camera(), before);
    }
  } finally {
    await context.close();
  }
});

test("workspace: short mobile viewport (360x320) keeps sticky dropdown & context menu scrollable with workspace-scrollbar and keyboard navigable", async () => {
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 360, height: 320 },
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await page.getByTestId("creation-toolbar-new-note").click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();

    await card.getByRole("button", { name: "More note actions" }).click();
    const menu = page.locator('[data-slot="dropdown-menu-content"]');
    await menu.waitFor();
    const menuInfo = await menu.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        hasClass: el.classList.contains("workspace-scrollbar"),
        webkitBarWidth: getComputedStyle(el, "::-webkit-scrollbar").width,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        fitsViewport: r.top >= 0 && r.bottom <= window.innerHeight + 1,
      };
    });
    assert.equal(menuInfo.hasClass, true);
    assert.equal(menuInfo.webkitBarWidth, "8px");
    assert.ok(menuInfo.scrollHeight > menuInfo.clientHeight, "Sticky dropdown should scroll on 320px tall viewport");
    assert.equal(menuInfo.fitsViewport, true);

    // Keyboard navigation reaches Delete note item at the bottom of the overflowing menu
    await page.keyboard.press("End");
    const activeText = await page.locator(":focus").textContent();
    assert.match(activeText ?? "", /Delete note/);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
  } finally {
    await context.close();
  }
});

test("public sync: WorkspaceShowcase revised navbar, collapsible bottom creation toolbar, unified statuses, no footer coords, note-scrollbar, and isolated data", async () => {
  for (const vp of [
    { name: "desktop", width: 1280, height: 840, isMobile: false },
    { name: "tablet", width: 800, height: 800, isMobile: false },
    { name: "mobile", width: 360, height: 780, isMobile: true },
  ]) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.isMobile,
      isMobile: vp.isMobile,
    });
    await context.addInitScript(() => {
      window.__localStorageWrites = [];
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        window.__localStorageWrites.push(k);
        return setItem.call(this, k, v);
      };
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      const pageErrors = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.goto(homeUrl);
      const preview = page.getByRole("region", { name: "Interactive sticky-note workspace preview" });
      await preview.scrollIntoViewIfNeeded();

      // Revised preview navbar and autosave demo reuse compact n! logo (no old color dots or New note button)
      const topBar = preview.locator("[data-preview-toolbar]");
      assert.equal(await topBar.locator('[data-slot="workspace-brand-logo"]').count(), 1);
      assert.equal(await page.locator('[data-demo-workspace-header] [data-slot="workspace-brand-logo"]').count(), 1);
      const demoLogos = await page.evaluate(async () => {
        const imgs = [
          document.querySelector('[data-preview-toolbar] [data-slot="workspace-brand-logo"] img'),
          document.querySelector('[data-demo-workspace-header] [data-slot="workspace-brand-logo"] img'),
        ];
        return Promise.all(
          imgs.map(async (img) => {
            if (img && (!img.complete || img.naturalWidth === 0)) {
              await img.decode().catch(() => {});
            }
            const r = img.getBoundingClientRect();
            return {
              src: img.getAttribute("src"),
              complete: img.complete,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight,
              ratio: r.width / r.height,
            };
          }),
        );
      });
      for (const logo of demoLogos) {
        assert.equal(logo.src, "/note-it-favicon.svg");
        assert.equal(logo.complete, true);
        assert.ok(logo.naturalWidth > 0 && logo.naturalHeight > 0);
        assert.ok(Math.abs(logo.naturalWidth / logo.naturalHeight - 1.2) < 0.02);
        assert.ok(Math.abs(logo.ratio - 1.2) < 0.05);
      }
      assert.equal(await topBar.getByRole("button", { name: "New note", exact: true }).count(), 0);
      assert.equal(await topBar.locator('[aria-label="Add demo note by color"]').count(), 0);

      // Viewport-relative bottom creation toolbar: expanded by default, all 4 color presets present even on mobile
      const creationBar = preview.locator("[data-preview-creation-toolbar]");
      await creationBar.waitFor();
      assert.equal(await creationBar.getAttribute("data-toolbar-state"), "expanded");
      assert.equal(await creationBar.locator("[data-preview-color-preset]").count(), 4);

      // On desktop & tablet Canvas view, creation toolbar does not overlap bottom-left coords or bottom-right zoom HUD
      if (!vp.isMobile) {
        const coordsBox = await preview.getByLabel("Preview canvas coordinates").boundingBox();
        const creationBox = await creationBar.boundingBox();
        const zoomBox = await preview.getByRole("toolbar", { name: "Preview zoom controls" }).boundingBox();
        assert.ok(coordsBox && creationBox && zoomBox);
        assert.ok(coordsBox.x + coordsBox.width < creationBox.x, `${vp.name}: coords overlap creation toolbar`);
        assert.ok(creationBox.x + creationBox.width < zoomBox.x, `${vp.name}: creation toolbar overlaps zoom HUD`);
      }

      // Collapse & expand preview creation toolbar without writing workspace localStorage
      const toggle = creationBar.locator("[data-preview-toolbar-toggle]");
      await toggle.click();
      assert.equal(await creationBar.getAttribute("data-toolbar-state"), "collapsed");
      assert.equal(await creationBar.locator("[data-preview-color-preset]").count(), 0);
      await toggle.click();
      assert.equal(await creationBar.getAttribute("data-toolbar-state"), "expanded");
      assert.equal(await creationBar.locator("[data-preview-color-preset]").count(), 4);
      assert.deepEqual(
        (await page.evaluate(() => window.__localStorageWrites)).filter((k) => k.includes("creation-toolbar")),
        [],
      );

      // Preview note cards: unified status icons (no pill bg/border), no footer coords, note-scrollbar on textarea
      const cardChecks = await preview.locator("article").evaluateAll((articles) =>
        articles.map((article) => {
          const btn = article.querySelector('button[aria-label^="Status:"]');
          const style = getComputedStyle(btn);
          const svg = btn.querySelector("svg[data-status-icon]");
          const ta = article.querySelector("textarea");
          return {
            hasIcon: Boolean(svg),
            bg: style.backgroundColor,
            border: parseFloat(style.borderTopWidth || "0"),
            coordSpans: article.querySelectorAll("span.tabular-nums").length,
            hasNoteScrollbar: Boolean(ta?.classList.contains("note-scrollbar")),
          };
        }),
      );
      assert.ok(cardChecks.length >= 3);
      for (const c of cardChecks) {
        assert.equal(c.hasIcon, true);
        assert.equal(c.bg, "rgba(0, 0, 0, 0)");
        assert.equal(c.border, 0);
        assert.equal(c.coordSpans, 0);
        assert.equal(c.hasNoteScrollbar, true);
      }

      // Animated feature demos & Hero NoteStack use unified NoteStatusIcon without pill borders
      const demoStatusIcons = await page.evaluate(() => {
        const selectors = [
          '.public-note-stack svg[data-status-icon]',
          '[data-demo-kind="freeform-canvas"] svg[data-status-icon]',
          '[data-demo-kind="list-view"] svg[data-status-icon]',
          '[data-demo-kind="autosave-backup"] svg[data-status-icon]',
        ];
        return selectors.map((sel) => {
          const svgs = [...document.querySelectorAll(sel)];
          return {
            sel,
            count: svgs.length,
            zeroBorderAndBg: svgs.every((svg) => {
              const wrap = svg.parentElement;
              const s = getComputedStyle(wrap);
              return s.backgroundColor === "rgba(0, 0, 0, 0)" && parseFloat(s.borderTopWidth || "0") === 0;
            }),
          };
        });
      });
      for (const entry of demoStatusIcons) {
        assert.ok(entry.count >= 3, `${vp.name}: expected >= 3 status icons for ${entry.sel}, got ${entry.count}`);
        assert.equal(entry.zeroBorderAndBg, true, `${vp.name}: ${entry.sel} should have no pill bg or border`);
      }

      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  }
});
