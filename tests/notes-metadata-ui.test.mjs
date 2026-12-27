import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// End-to-end Milestone 1 Playwright verification:
// Optional task status, task-only priority, general-purpose calendar date,
// redesigned Edit Note dialog pill bar, shadcn Calendar Date Picker (zero native
// <input type="date">), 1-click inline card affordances, contrast, reload, and mobile viewports.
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

async function measureMetadataChipContrasts(cardLocator) {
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
    const headerEl = article.querySelector('[data-drag-handle="true"]');
    const headerCss = headerEl ? getComputedStyle(headerEl).backgroundColor : paperCss;

    const measureChip = (el, baseCss = paperCss) => {
      if (!el) return null;
      const style = getComputedStyle(el);
      const bg = compositeCssLayers([baseCss, style.backgroundColor]);
      const fg = compositeCssLayers([baseCss, style.backgroundColor, style.color]);
      return {
        text: el.textContent?.trim() ?? "",
        contrast: contrast(fg, bg),
        hasSvg: Boolean(el.querySelector("svg")),
        borderStyle: style.borderTopStyle,
      };
    };

    return {
      addStatus: measureChip(article.querySelector('[data-testid="note-add-status-chip"]'), headerCss),
      priority: measureChip(article.querySelector('[data-testid="note-priority-badge"]')),
      addPriority: measureChip(article.querySelector('[data-testid="note-add-priority-chip"]')),
      date: measureChip(article.querySelector('[data-testid="note-date-badge"]')),
      addDate: measureChip(article.querySelector('[data-testid="note-add-date-chip"]')),
    };
  });
}

async function pickDayInCalendarPopover(page, dayNumber) {
  const popover = page.getByTestId("note-date-popover");
  await popover.waitFor();
  assert.equal(await popover.locator('input[type="date"]').count(), 0, "Popover must not render native <input type=date>");
  await popover.locator('[data-slot="calendar"]').waitFor();
  const dayButton = popover
    .locator('[data-slot="calendar"] td[data-day]:not([data-outside="true"]) button')
    .filter({ hasText: new RegExp(`^${dayNumber}$`) })
    .first();
  await dayButton.click();
  await popover.waitFor({ state: "hidden" });
}

test("desktop: plain note outline chips, 1-click inline priority & shadcn Calendar picker, redesigned Edit Note dialog, contrast, and reload persistence", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // 1. Newly created notes start as plain notes with "Add date" outline chip and NO status/priority chips
    await page.getByRole("button", { name: "New yellow note" }).click();
    const card = page.locator('article[data-note-color="yellow"]').first();
    await card.waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();

    assert.equal(await card.getAttribute("data-note-has-status"), "false");
    assert.equal(await card.locator('button[aria-label^="Status:"]').count(), 0);
    await card.getByTestId("note-add-status-chip").waitFor();
    assert.equal((await card.getByTestId("note-add-status-chip").textContent())?.trim(), "Add status");
    assert.equal(await card.getByTestId("note-priority-badge").count(), 0);
    assert.equal(await card.getByTestId("note-add-priority-chip").count(), 0);
    assert.equal(await card.getByTestId("note-date-badge").count(), 0);
    await card.getByTestId("note-add-date-chip").waitFor();
    assert.equal((await card.getByTestId("note-add-date-chip").textContent())?.trim(), "Add date");

    // Verify Add status chip contrast & 1-click add/remove round-trip without dragging
    const addStatusMetrics = await measureMetadataChipContrasts(card);
    assert.ok(addStatusMetrics.addStatus && addStatusMetrics.addStatus.hasSvg);
    assert.equal(addStatusMetrics.addStatus.borderStyle, "dashed");
    assert.ok(addStatusMetrics.addStatus.contrast >= 4.5, `yellow add-status contrast ${addStatusMetrics.addStatus.contrast.toFixed(2)} < 4.5`);
    await card.getByTestId("note-add-status-chip").click();
    await card.locator('button[data-note-status="todo"]').waitFor();
    await card.getByTestId("note-add-priority-chip").waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();
    await card.getByRole("button", { name: "More note actions" }).click();
    await page.locator('[data-slot="dropdown-menu-content"]').getByRole("menuitem", { name: "Remove task status" }).click();
    await card.getByTestId("note-add-status-chip").waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();

    // Verify 1-click Add date outline chip on card opens shadcn Calendar popover without dragging the card
    const posBeforeDateClick = await card.evaluate((el) => {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return [Math.round(m.m41), Math.round(m.m42)];
    });
    await card.getByTestId("note-add-date-chip").click();
    const cardDatePopover = page.getByTestId("note-date-popover");
    await cardDatePopover.waitFor();
    assert.equal(await page.locator('input[type="date"]').count(), 0);
    await cardDatePopover.getByRole("button", { name: "Today", exact: true }).click();
    await cardDatePopover.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();

    const dateBadge = card.getByTestId("note-date-badge");
    await dateBadge.waitFor();
    const todayIso = await card.getAttribute("data-note-date");
    assert.match(todayIso ?? "", /^\d{4}-\d{2}-\d{2}$/);
    const posAfterDateClick = await card.evaluate((el) => {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return [Math.round(m.m41), Math.round(m.m42)];
    });
    assert.deepEqual(posAfterDateClick, posBeforeDateClick, "Using card date popover must not drag card");

    // Clicking the filled date chip reopens shadcn Calendar popover; Clear returns to Add date outline chip
    await dateBadge.click();
    await cardDatePopover.waitFor();
    await cardDatePopover.getByRole("button", { name: "Clear", exact: true }).click();
    await cardDatePopover.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();
    await card.getByTestId("note-add-date-chip").waitFor();
    assert.equal(await card.getByTestId("note-date-badge").count(), 0);

    // 2. Redesigned Edit Note dialog on plain note: pill bar (Status, disabled Priority + hint, shadcn Calendar Date)
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    const editor = page.getByRole("dialog", { name: "Edit note" });
    await editor.waitFor();
    assert.equal(await editor.locator('input[type="date"]').count(), 0, "Edit dialog must not render native <input type=date>");

    const statusTrigger = editor.getByTestId("editor-status-trigger");
    assert.match((await statusTrigger.textContent()) ?? "", /Add task status/);

    const priorityTrigger = editor.getByTestId("editor-priority-trigger");
    assert.equal(await priorityTrigger.isDisabled(), true);
    await editor.getByTestId("editor-priority-hint").waitFor();
    assert.match((await editor.getByTestId("editor-priority-hint").textContent()) ?? "", /Add a task status to set priority/);

    // Set calendar date via shadcn Calendar Popover inside Edit Note dialog (no status required)
    const editorDateTrigger = editor.getByTestId("editor-date-trigger");
    assert.match((await editorDateTrigger.textContent()) ?? "", /Add date/);
    await editorDateTrigger.click();
    await pickDayInCalendarPopover(page, 15);
    const pickedIso = await editorDateTrigger.getAttribute("data-date");
    assert.match(pickedIso ?? "", /^\d{4}-\d{2}-15$/, `Expected 15th day without timezone drift, got ${pickedIso}`);

    await editor.getByRole("button", { name: "Close" }).first().click();
    await editor.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();
    await dateBadge.waitFor();
    assert.equal(await card.getAttribute("data-note-date"), pickedIso);

    // 3. Plain note menus: More actions hides Priority; adding task status reveals Add priority outline chip on card
    await card.getByRole("button", { name: "More note actions" }).click();
    const dropdown = page.locator('[data-slot="dropdown-menu-content"]');
    await dropdown.waitFor();
    assert.equal(await dropdown.getByText("Priority", { exact: true }).count(), 0);
    await dropdown.getByRole("menuitem", { name: /To do/ }).click();
    await card.locator('button[data-note-status="todo"]').waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();

    // Add priority outline chip appears immediately on the task note card
    const addPriorityChip = card.getByTestId("note-add-priority-chip");
    await addPriorityChip.waitFor();
    assert.equal((await addPriorityChip.textContent())?.trim(), "Add priority");

    // 4. 1-click inline Priority DropdownMenu right on the card (no Edit Note dialog!)
    await addPriorityChip.click();
    const cardPriorityMenu = page.getByTestId("note-priority-menu");
    await cardPriorityMenu.waitFor();
    assert.equal(await page.getByRole("dialog", { name: "Edit note" }).count(), 0);
    await cardPriorityMenu.getByRole("menuitem", { name: "High" }).click();
    await cardPriorityMenu.waitFor({ state: "hidden" });

    const priorityBadge = card.getByTestId("note-priority-badge");
    await priorityBadge.waitFor();
    assert.equal((await priorityBadge.textContent())?.trim(), "High");
    assert.equal(await card.getAttribute("data-note-priority"), "high");
    assert.equal(await priorityBadge.locator('svg[data-priority-icon="high"]').count(), 1);
    await card.getByText("Saved", { exact: true }).waitFor();

    // Clicking the filled priority badge opens the same 1-click inline menu to change priority
    await priorityBadge.click();
    await cardPriorityMenu.waitFor();
    await cardPriorityMenu.getByRole("menuitem", { name: "Medium" }).click();
    await cardPriorityMenu.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.equal((await priorityBadge.textContent())?.trim(), "Medium");

    // 5. Contrast check across all 4 pastel surfaces for BOTH outline placeholder chips AND filled chips in Canvas & List views
    // Clear priority & date on yellow while it is unobstructed so all 4 pastel colors expose both outline chips
    await priorityBadge.click();
    await cardPriorityMenu.waitFor();
    await cardPriorityMenu.getByRole("menuitem", { name: "Clear priority" }).click();
    await card.getByTestId("note-add-priority-chip").waitFor();
    await dateBadge.click();
    await cardDatePopover.waitFor();
    await cardDatePopover.getByRole("button", { name: "Clear", exact: true }).click();
    await card.getByTestId("note-add-date-chip").waitFor();
    await card.getByText("Saved", { exact: true }).waitFor();

    for (const color of ["peach", "sage", "lavender"]) {
      await page.getByRole("button", { name: `New ${color} note` }).click();
      const c = page.locator(`article[data-note-color="${color}"]`).first();
      await c.waitFor();
      await c.getByText("Saved", { exact: true }).waitFor();
      // Give each card task status (no priority/date yet) to measure BOTH Add priority + Add date outline chips
      await c.getByRole("button", { name: "More note actions" }).click();
      await page.locator('[data-slot="dropdown-menu-content"]').getByRole("menuitem", { name: /In progress/ }).click();
      await c.getByTestId("note-add-priority-chip").waitFor();
      await c.getByTestId("note-add-date-chip").waitFor();
      await c.getByText("Saved", { exact: true }).waitFor();
    }

    const contrastReport = { outline: {}, filled: {} };
    for (const viewName of ["Canvas", "List"]) {
      await page.getByRole("button", { name: viewName, exact: true }).click();
      for (const color of ["yellow", "peach", "sage", "lavender"]) {
        const c = page.locator(`article[data-note-color="${color}"]`).first();
        const m = await measureMetadataChipContrasts(c);
        assert.ok(m.addPriority && m.addPriority.hasSvg, `${viewName} ${color} add-priority outline chip should show icon + text`);
        assert.equal(m.addPriority.borderStyle, "dashed");
        assert.ok(m.addPriority.contrast >= 4.5, `${viewName} ${color} add-priority contrast ${m.addPriority.contrast.toFixed(2)} < 4.5`);
        assert.ok(m.addDate && m.addDate.hasSvg, `${viewName} ${color} add-date outline chip should show icon + text`);
        assert.equal(m.addDate.borderStyle, "dashed");
        assert.ok(m.addDate.contrast >= 4.5, `${viewName} ${color} add-date contrast ${m.addDate.contrast.toFixed(2)} < 4.5`);
        if (viewName === "Canvas") {
          contrastReport.outline[color] = {
            addPriority: Number(m.addPriority.contrast.toFixed(2)),
            addDate: Number(m.addDate.contrast.toFixed(2)),
          };
        }
      }
    }

    // Now set filled Priority (High/Medium/Low) + Date on all 4 cards via Edit Note dialog pill bar (while in List view so none overlap)
    const priorityPlan = { yellow: "High", peach: "High", sage: "Medium", lavender: "Low" };
    for (const color of ["yellow", "peach", "sage", "lavender"]) {
      const c = page.locator(`article[data-note-color="${color}"]`).first();
      await c.getByRole("button", { name: "Edit note details and position" }).click();
      await editor.waitFor();
      await editor.getByTestId("editor-priority-trigger").click();
      await page.getByTestId("editor-priority-menu").getByRole("menuitem", { name: priorityPlan[color] }).click();
      await editor.getByTestId("editor-date-trigger").click();
      await pickDayInCalendarPopover(page, color === "yellow" ? 15 : 20);
      await editor.getByRole("button", { name: "Close" }).first().click();
      await editor.waitFor({ state: "hidden" });
      await c.getByText("Saved", { exact: true }).waitFor();
    }

    for (const viewName of ["Canvas", "List"]) {
      await page.getByRole("button", { name: viewName, exact: true }).click();
      for (const color of ["yellow", "peach", "sage", "lavender"]) {
        const c = page.locator(`article[data-note-color="${color}"]`).first();
        const m = await measureMetadataChipContrasts(c);
        assert.ok(m.priority && m.priority.hasSvg, `${viewName} ${color} priority chip should show icon + text`);
        assert.ok(m.priority.contrast >= 4.5, `${viewName} ${color} priority contrast ${m.priority.contrast.toFixed(2)} < 4.5`);
        assert.ok(m.date && m.date.hasSvg, `${viewName} ${color} date chip should show icon + text`);
        assert.ok(m.date.contrast >= 4.5, `${viewName} ${color} date contrast ${m.date.contrast.toFixed(2)} < 4.5`);
        if (viewName === "Canvas") {
          contrastReport.filled[color] = {
            priority: Number(m.priority.contrast.toFixed(2)),
            date: Number(m.date.contrast.toFixed(2)),
          };
        }
      }
    }

    // 6. Removing task status clears priority while preserving calendar date (in List view so yellow is unobstructed)
    const yellowDateText = (await card.getByTestId("note-date-badge").textContent())?.trim();
    await card.getByRole("button", { name: "More note actions" }).click();
    await dropdown.waitFor();
    await dropdown.getByRole("menuitem", { name: "Remove task status" }).click();
    await card.getByText("Saved", { exact: true }).waitFor();

    assert.equal(await card.getAttribute("data-note-has-status"), "false");
    assert.equal(await card.locator('button[aria-label^="Status:"]').count(), 0);
    await card.getByTestId("note-add-status-chip").waitFor();
    assert.equal(await card.getByTestId("note-priority-badge").count(), 0);
    assert.equal(await card.getByTestId("note-add-priority-chip").count(), 0);
    assert.equal((await card.getByTestId("note-date-badge").textContent())?.trim(), yellowDateText);

    // 7. Reload verifies persisted plain note (with date) and task notes (with status + priority + date)
    await page.reload();
    const reloadedYellow = page.locator('article[data-note-color="yellow"]').first();
    await reloadedYellow.waitFor();
    assert.equal(await reloadedYellow.getAttribute("data-note-has-status"), "false");
    await reloadedYellow.getByTestId("note-add-status-chip").waitFor();
    assert.equal(await reloadedYellow.getByTestId("note-priority-badge").count(), 0);
    assert.equal(await reloadedYellow.getByTestId("note-add-priority-chip").count(), 0);
    assert.equal((await reloadedYellow.getByTestId("note-date-badge").textContent())?.trim(), yellowDateText);

    const reloadedPeach = page.locator('article[data-note-color="peach"]').first();
    assert.equal(await reloadedPeach.getAttribute("data-note-has-status"), "true");
    assert.equal((await reloadedPeach.getByTestId("note-priority-badge").textContent())?.trim(), "High");
    assert.match((await reloadedPeach.getAttribute("data-note-date")) ?? "", /^\d{4}-\d{2}-20$/);

    console.log("METADATA_CONTRAST_REPORT", JSON.stringify(contrastReport));
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("mobile (360x780): metadata chips, inline pickers, and Edit Note dialog stay overflow-free in List view", async () => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 780 },
    hasTouch: true,
    isMobile: true,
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
    await card.getByText("Saved", { exact: true }).waitFor();
    await card.getByTestId("note-add-date-chip").waitFor();

    // Open editor via touch, use pill bar dropdowns + shadcn Calendar Popover, verify zero horizontal overflow
    await card.getByRole("button", { name: "Edit note details and position" }).tap();
    const editor = page.getByRole("dialog", { name: "Edit note" });
    await editor.waitFor();
    assert.equal(await editor.locator('input[type="date"]').count(), 0);

    await editor.getByTestId("editor-status-trigger").tap();
    await page.getByTestId("editor-status-menu").getByRole("menuitem", { name: "To do" }).tap();
    await editor.getByTestId("editor-priority-trigger").tap();
    await page.getByTestId("editor-priority-menu").getByRole("menuitem", { name: "High" }).tap();
    await editor.getByTestId("editor-date-trigger").tap();
    await page.getByTestId("note-date-popover").getByRole("button", { name: "Today", exact: true }).tap();
    await page.getByTestId("note-date-popover").waitFor({ state: "hidden" });

    const dialogOverflow = await editor.evaluate((el) => el.scrollWidth > el.clientWidth);
    assert.equal(dialogOverflow, false, "Edit dialog should not horizontally overflow at 360px");

    await editor.getByRole("button", { name: "Close" }).first().tap();
    await editor.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();

    await card.getByTestId("note-priority-badge").waitFor();
    await card.getByTestId("note-date-badge").waitFor();

    const docOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert.equal(docOverflow, false, "Workspace list view should not horizontally overflow at 360px");
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});
