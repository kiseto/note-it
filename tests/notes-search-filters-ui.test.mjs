import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// End-to-end Milestone 2 Playwright verification:
// Search bar + autocomplete, 5-category vertical Filter panel (including 5-row tag cap
// and shadcn Calendar date range), two-way sync, card #tag chips + contrast >= 4.5:1,
// inline & dialog # body suggestions, M of N count, Canvas<->List preservation,
// preserved hidden-note coordinates, No matching notes + Clear all, Light/Dark themes,
// 360px mobile UX, and /docs#search-and-filters.
const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const workspaceUrl = new URL("/workspace", origin).href;
const docsUrl = new URL("/docs", origin).href;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
});

const SEEDED_NOTES = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Website refresh",
    content: "Tidy up the landing page before sharing it with the team.\n#website",
    color: "yellow",
    status: "in_progress",
    priority: "high",
    date: "2026-12-06",
    checklist: [],
    width: null,
    height: null,
    isMinimized: false,
    x: 1680,
    y: 1860,
    zIndex: 5,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-01T08:00:00.000Z",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    title: "Backend cleanup",
    content: "Review query timing and connection pooling.\n#dev #ops",
    color: "lavender",
    status: "todo",
    priority: "medium",
    date: "2026-12-12",
    checklist: [],
    width: null,
    height: null,
    isMinimized: false,
    x: 1980,
    y: 1850,
    zIndex: 4,
    createdAt: "2026-12-01T08:01:00.000Z",
    updatedAt: "2026-12-01T08:01:00.000Z",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    title: "Reference links",
    content: "Save a few examples of friendly onboarding.\n#research #design",
    color: "lavender",
    status: null,
    priority: null,
    date: null,
    checklist: [],
    width: null,
    height: null,
    isMinimized: false,
    x: 2260,
    y: 1860,
    zIndex: 3,
    createdAt: "2026-12-01T08:02:00.000Z",
    updatedAt: "2026-12-01T08:02:00.000Z",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    title: "Weekend reading",
    content: "Pick up the essay collection from the library.\n#reading #ideas",
    color: "peach",
    status: null,
    priority: null,
    date: null,
    checklist: [],
    width: null,
    height: null,
    isMinimized: false,
    x: 1940,
    y: 2130,
    zIndex: 2,
    createdAt: "2026-12-01T08:03:00.000Z",
    updatedAt: "2026-12-01T08:03:00.000Z",
  },
  {
    id: "55555555-5555-4555-8555-555555555555",
    title: "Homepage ideas",
    content: "Lead with one strong example. Put the longer walkthrough in the guide.\n#website",
    color: "sage",
    status: "done",
    priority: "low",
    date: "2026-12-09",
    checklist: [],
    width: null,
    height: null,
    isMinimized: false,
    x: 2220,
    y: 2110,
    zIndex: 1,
    createdAt: "2026-12-01T08:04:00.000Z",
    updatedAt: "2026-12-01T08:04:00.000Z",
  },
];

async function seedNotesAndReload(page, notes = SEEDED_NOTES) {
  await page.goto(workspaceUrl);
  await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
  await page.evaluate(async (seed) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("note-it");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("notes", "readwrite");
      const store = tx.objectStore("notes");
      store.clear();
      for (const note of seed) {
        store.put(note);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, notes);
  await page.reload();
  await page.locator(`article[data-note-id="${notes[0].id}"]`).waitFor();
}

async function measureTagChipContrasts(cardLocator) {
  return cardLocator.evaluate((article) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const composite = (layers) => {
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
    const chips = [...article.querySelectorAll('[data-testid="note-tag-chip"]')];
    return chips.map((chip) => {
      const style = getComputedStyle(chip);
      const bg = composite([paperCss, style.backgroundColor]);
      const fg = composite([paperCss, style.backgroundColor, style.color]);
      return {
        tag: chip.getAttribute("data-note-tag"),
        active: chip.getAttribute("data-active"),
        contrast: contrast(fg, bg),
      };
    });
  });
}

test("desktop: search bar autocomplete, exact phrases, 5-category vertical filter panel, two-way sync, preserved coordinates, and No matching notes", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await seedNotesAndReload(page);

    const searchInput = page.getByTestId("workspace-search-input");
    const noteCount = page.getByTestId("navbar-note-count");
    assert.equal((await noteCount.textContent())?.trim(), "5 notes");

    // 1. Verify card #tag chips render and meet WCAG AA >= 4.5:1 across all 4 pastel surfaces
    const contrastReport = {};
    for (const color of ["yellow", "peach", "sage", "lavender"]) {
      const card = page.locator(`article[data-note-color="${color}"]`).first();
      const chips = await measureTagChipContrasts(card);
      assert.ok(chips.length > 0, `Expected at least one #tag chip on ${color} card`);
      contrastReport[color] = chips;
      for (const chip of chips) {
        assert.ok(
          chip.contrast >= 4.5,
          `Expected >= 4.5:1 contrast on ${color} #${chip.tag}, got ${chip.contrast.toFixed(2)}`
        );
      }
    }

    // 2. Autocomplete keyboard & click selection + surgical token replacement
    await searchInput.click();
    await page.getByTestId("workspace-search-autocomplete").waitFor();
    await searchInput.fill("tag:#we");
    const firstSuggestion = page.getByTestId("workspace-search-suggestion").first();
    assert.equal(await firstSuggestion.getAttribute("data-suggestion-insert"), "tag:#website");
    await searchInput.press("Enter");
    assert.equal(await searchInput.inputValue(), "tag:#website");
    assert.equal((await noteCount.textContent())?.trim(), "2 of 5 notes");
    assert.equal(await page.locator("article[data-note-id]").count(), 2);

    // Check active chip contrast when highlighted
    const activeYellowChips = await measureTagChipContrasts(
      page.locator('article[data-note-color="yellow"]').first()
    );
    assert.equal(activeYellowChips[0].active, "true");
    assert.ok(activeYellowChips[0].contrast >= 4.5);

    // Clicking an active #tag chip on a card toggles it back off without starting a drag
    await page
      .locator('article[data-note-color="yellow"] [data-testid="note-tag-chip"][data-note-tag="website"]')
      .click();
    assert.equal(await searchInput.inputValue(), "");
    assert.equal((await noteCount.textContent())?.trim(), "5 notes");

    // Clicking a #tag chip on a card applies tag:#reading immediately
    await page
      .locator('article[data-note-color="peach"] [data-testid="note-tag-chip"][data-note-tag="reading"]')
      .click();
    assert.equal(await searchInput.inputValue(), "tag:#reading");
    assert.equal((await noteCount.textContent())?.trim(), "1 of 5 notes");

    // Verify exact phrase + keyword search
    await searchInput.fill('"landing page"');
    assert.equal((await noteCount.textContent())?.trim(), "1 of 5 notes");
    assert.equal(
      await page.locator(`article[data-note-id="${SEEDED_NOTES[0].id}"]`).count(),
      1
    );

    // 3. Vertical-nav Filter Panel: Tags (search + 5-row scrollable cap + most-used order + multi-select)
    await searchInput.fill("");
    const filterTrigger = page
      .getByTestId("workspace-navbar-search-center")
      .getByTestId("workspace-filter-trigger");
    await filterTrigger.click();
    const filterPanel = page.getByTestId("workspace-filter-panel");
    await filterPanel.waitFor();

    const tagList = filterPanel.getByTestId("filter-tags-list");
    const tagMetrics = await tagList.evaluate((el) => ({
      count: el.querySelectorAll('[data-testid="filter-tag-option"]').length,
      firstTag: el.querySelector('[data-testid="filter-tag-option"]')?.getAttribute("data-tag"),
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    assert.equal(tagMetrics.count, 7, "Seeded notes contain 7 unique tags");
    assert.equal(tagMetrics.firstTag, "website", "Most-used tag (#website, 2) must appear first");
    assert.ok(
      tagMetrics.scrollHeight > tagMetrics.clientHeight,
      `Expected 5-row scrollable cap when 7 tags exist (${tagMetrics.scrollHeight} <= ${tagMetrics.clientHeight})`
    );
    assert.ok(tagMetrics.clientHeight <= 174, `Tag list height exceeded 5 rows (${tagMetrics.clientHeight}px)`);

    // Filter tags list using Find a tag…
    const tagSearchInput = filterPanel.getByTestId("filter-tags-search");
    await tagSearchInput.fill("dev");
    assert.equal(await filterPanel.getByTestId("filter-tag-option").count(), 1);
    await filterPanel.getByTestId("filter-tag-option").first().click();
    await tagSearchInput.fill("");
    await filterPanel.locator('[data-testid="filter-tag-option"][data-tag="website"]').click();

    // Two-way sync: tag:#dev tag:#website -> OR within Tags -> 3 of 5 notes
    assert.equal(await searchInput.inputValue(), "tag:#dev tag:#website");
    assert.equal((await filterPanel.getByTestId("filter-tags-summary").textContent())?.trim(), "2 tags selected");
    assert.equal((await noteCount.textContent())?.trim(), "3 of 5 notes");

    // 4. Status tab (including No status) + Clear all
    await filterPanel.getByTestId("filter-panel-clear-all").click();
    assert.equal(await searchInput.inputValue(), "");
    await filterPanel.getByTestId("filter-tab-status").click();
    await filterPanel.getByTestId("filter-status-none").click();
    assert.equal(await searchInput.inputValue(), "status:none");
    assert.equal((await noteCount.textContent())?.trim(), "2 of 5 notes");

    // 5. Color tab (OR within Color)
    await filterPanel.getByTestId("filter-panel-clear-all").click();
    await filterPanel.getByTestId("filter-tab-color").click();
    await filterPanel.getByTestId("filter-color-peach").click();
    await filterPanel.getByTestId("filter-color-sage").click();
    assert.equal(await searchInput.inputValue(), "color:peach color:sage");
    assert.equal((await noteCount.textContent())?.trim(), "2 of 5 notes");

    // 6. Priority tab (including No priority) + keyword preservation
    await filterPanel.getByTestId("filter-panel-clear-all").click();
    await searchInput.click();
    await filterPanel.waitFor({ state: "hidden" });
    await searchInput.fill('"landing page"');
    await filterTrigger.click();
    await filterPanel.waitFor();
    await filterPanel.getByTestId("filter-tab-priority").click();
    await filterPanel.getByTestId("filter-priority-high").click();
    assert.equal(await searchInput.inputValue(), '"landing page" priority:high');
    assert.equal((await noteCount.textContent())?.trim(), "1 of 5 notes");

    await filterPanel.getByTestId("filter-panel-clear-all").click();
    await filterPanel.getByTestId("filter-priority-none").click();
    assert.equal(await searchInput.inputValue(), "priority:none");
    assert.equal((await noteCount.textContent())?.trim(), "2 of 5 notes");

    // 7. Date tab: existing dates, shadcn Calendar range (zero native <input type="date">), No date
    await filterPanel.getByTestId("filter-panel-clear-all").click();
    await filterPanel.getByTestId("filter-tab-date").click();
    assert.equal(await filterPanel.getByTestId("filter-date-option").count(), 3);
    await filterPanel.getByTestId("filter-date-range-toggle").click();
    const rangeCal = filterPanel.getByTestId("filter-date-range-calendar");
    await rangeCal.waitFor();
    assert.equal(await rangeCal.locator('input[type="date"]').count(), 0);
    // Select Dec 6 and Dec 9 on the shadcn Calendar (auto-opened to Dec 2026)
    await rangeCal
      .locator('[data-slot="calendar"] td[data-day]:not([data-outside="true"]) button')
      .filter({ hasText: /^6$/ })
      .first()
      .click();
    await rangeCal
      .locator('[data-slot="calendar"] td[data-day]:not([data-outside="true"]) button')
      .filter({ hasText: /^9$/ })
      .first()
      .click();
    assert.equal(await searchInput.inputValue(), "date:2026-12-06..2026-12-09");
    assert.equal((await noteCount.textContent())?.trim(), "2 of 5 notes");

    await filterPanel.getByTestId("filter-date-none").click();
    assert.equal(await searchInput.inputValue(), "date:2026-12-06..2026-12-09 date:none");
    assert.equal((await noteCount.textContent())?.trim(), "4 of 5 notes");

    // Close filter panel
    await page.keyboard.press("Escape");
    await filterPanel.waitFor({ state: "hidden" });

    // 8. Canvas <-> List view preserves active filter
    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.getByTestId("note-stack-surface").waitFor();
    assert.equal(await searchInput.inputValue(), "date:2026-12-06..2026-12-09 date:none");
    assert.equal(await page.locator("article[data-note-id]").count(), 4);
    await page.getByRole("button", { name: "Canvas", exact: true }).click();
    await page.getByTestId("note-canvas-surface").waitFor();
    assert.equal(await page.locator("article[data-note-id]").count(), 4);

    // 9. No matching notes state in Canvas and List + Clear all restores hidden notes with exact preserved coordinates
    await searchInput.fill("tag:#garden");
    assert.equal((await noteCount.textContent())?.trim(), "0 of 5 notes");
    await page.getByTestId("workspace-no-results").waitFor();
    assert.equal(await page.getByRole("heading", { name: "No matching notes" }).isVisible(), true);

    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.getByTestId("workspace-no-results").waitFor();
    await page.getByTestId("no-results-clear-all").click();
    assert.equal(await searchInput.inputValue(), "");
    assert.equal((await noteCount.textContent())?.trim(), "5 notes");

    await page.getByRole("button", { name: "Canvas", exact: true }).click();
    await page.locator(`article[data-note-id="${SEEDED_NOTES[1].id}"]`).waitFor();
    const hiddenNoteCoords = await page
      .locator(`article[data-note-id="${SEEDED_NOTES[1].id}"]`)
      .evaluate((el) => {
        const m = new DOMMatrix(getComputedStyle(el).transform);
        return { x: Math.round(m.m41), y: Math.round(m.m42) };
      });
    assert.deepEqual(hiddenNoteCoords, { x: SEEDED_NOTES[1].x, y: SEEDED_NOTES[1].y });

    // 10. Light workspace theme keeps search bar, filter panel, and no-results clean
    await page.getByTestId("workspace-settings-trigger").click();
    await page.getByTestId("settings-theme-light").click();
    await page.keyboard.press("Escape");
    assert.equal(
      await page.locator("[data-workspace-theme]").first().getAttribute("data-workspace-theme"),
      "light"
    );
    await filterTrigger.click();
    await filterPanel.waitFor();
    const lightPanelBox = await filterPanel.boundingBox();
    assert.ok(lightPanelBox && lightPanelBox.width > 300);
    await page.keyboard.press("Escape");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("desktop: typing # in note body (inline card & Edit Note dialog) offers keyboard/click tag suggestions", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await seedNotesAndReload(page);

    // 1. Inline card textarea # suggestion -> keyboard Enter inserts #website
    const peachCard = page.locator(`article[data-note-id="${SEEDED_NOTES[3].id}"]`);
    const textarea = peachCard.getByLabel("Note content");
    await textarea.click();
    await textarea.press("End");
    await textarea.type(" #web");

    const inlineMenu = peachCard.getByTestId("body-tag-suggestions");
    await inlineMenu.waitFor();
    assert.equal(
      await inlineMenu.getByTestId("body-tag-suggestion").first().getAttribute("data-tag"),
      "website"
    );
    await textarea.press("Enter");
    await inlineMenu.waitFor({ state: "hidden" });
    assert.match(await textarea.inputValue(), /#website\s*$/);
    // Card now displays #website chip immediately
    await peachCard.locator('[data-testid="note-tag-chip"][data-note-tag="website"]').waitFor();

    // 2. Edit Note dialog textarea # suggestion -> click inserts #design & Escape dismisses popup without closing dialog
    await peachCard.getByRole("button", { name: "Edit note details and position" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();
    const dialogTextarea = dialog.locator("#editor-note-content");
    await dialogTextarea.click();
    await dialogTextarea.press("End");
    await dialogTextarea.type(" #des");
    const dialogMenu = dialog.getByTestId("body-tag-suggestions");
    await dialogMenu.waitFor();
    // Escape closes tag popup without closing the Edit Note dialog
    await dialogTextarea.press("Escape");
    await dialogMenu.waitFor({ state: "hidden" });
    assert.equal(await dialog.isVisible(), true);
    // Typing again and clicking inserts #design
    await dialogTextarea.type("i");
    await dialogMenu.waitFor();
    await dialogMenu.locator('[data-testid="body-tag-suggestion"][data-tag="design"]').click();
    assert.match(await dialogTextarea.inputValue(), /#design\s*$/);

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("mobile (360x780): overflow-free search toggle, overlay search bar, and vertical filter panel", async () => {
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

    await seedNotesAndReload(page);

    const checkNoOverflow = async (label) => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      assert.ok(overflow <= 1, `${label}: horizontal overflow ${overflow}px at 360px`);
    };

    await checkNoOverflow("initial");

    // Open mobile search overlay
    await page.getByTestId("workspace-mobile-search-toggle").click();
    const mobileBar = page.getByTestId("workspace-mobile-search-bar");
    await mobileBar.waitFor();
    await checkNoOverflow("mobile search open");

    const mobileInput = mobileBar.getByTestId("workspace-search-input");
    await mobileInput.fill("tag:#website");
    assert.equal(await page.locator("article[data-note-id]").count(), 2);
    assert.equal(
      (await mobileBar.getByTestId("mobile-navbar-note-count").textContent())?.trim(),
      "2/5"
    );

    // Open Filter panel on 360px mobile and verify it fits inside viewport
    await page.locator('[data-testid="workspace-filter-trigger"]:visible').click();
    const filterPanel = page.getByTestId("workspace-filter-panel");
    await filterPanel.waitFor();
    const panelBox = await filterPanel.boundingBox();
    assert.ok(panelBox);
    assert.ok(panelBox.x >= 0 && panelBox.x + panelBox.width <= 360 + 1);
    await checkNoOverflow("mobile filter panel open");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("/docs#search-and-filters renders documentation section and TOC anchor", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(docsUrl);

    const tocLink = page.locator('aside a[href="#search-and-filters"]');
    await tocLink.waitFor();
    assert.equal((await tocLink.textContent())?.trim(), "Search, tags & filters");
    await tocLink.click();
    await page.waitForURL(new URL("/docs#search-and-filters", origin).href);

    const heading = page.locator("#search-and-filters");
    await heading.waitFor();
    assert.equal(await heading.isVisible(), true);
    const sectionText = await page.locator('section[aria-labelledby="search-and-filters"]').textContent();
    assert.ok(sectionText?.includes("tag:#development"));
    assert.ok(sectionText?.includes("date:2026-12-01..2026-12-31"));
    assert.ok(sectionText?.includes("status:none"));
    assert.ok(sectionText?.includes("#aabbcc"));
    assert.ok(sectionText?.includes("#ff00aa88"));
  } finally {
    await context.close();
  }
});

test("regression: editing a filtered note past 450ms autosave keeps card mounted & focused until blur", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await seedNotesAndReload(page);

    const searchInput = page.getByTestId("workspace-search-input");
    const noteCount = page.getByTestId("navbar-note-count");
    await searchInput.fill("tag:#website");
    assert.equal((await noteCount.textContent())?.trim(), "2 of 5 notes");

    const yellowCard = page.locator(`article[data-note-id="${SEEDED_NOTES[0].id}"]`);
    const textarea = yellowCard.getByLabel("Note content");
    await textarea.click();
    await textarea.fill("Updated copy without matching tag");

    // Wait well past 450ms debounce autosave
    await page.waitForTimeout(700);

    // Card must stay mounted and textarea must stay focused (never dropped to document.body)
    assert.equal(await yellowCard.isVisible(), true);
    const isStillFocused = await textarea.evaluate((el) => document.activeElement === el);
    assert.equal(isStillFocused, true, "Expected edited textarea to remain focused after autosave");
    // Counter truthfully reflects matching notes count
    assert.equal((await noteCount.textContent())?.trim(), "1 of 5 notes");

    // Continue typing without interruption
    await textarea.type(" still typing");
    assert.match(await textarea.inputValue(), /still typing$/);

    // Blur out to canvas viewport -> card settles out cleanly
    await page.getByTestId("note-canvas-viewport").click({ position: { x: 24, y: 24 } });
    await yellowCard.waitFor({ state: "hidden" });
    assert.equal(await page.locator("article[data-note-id]").count(), 1);
    assert.equal((await noteCount.textContent())?.trim(), "1 of 5 notes");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression: creating a new note under active filters pins it immediately, focuses it, and shows Show all notes toast", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await seedNotesAndReload(page);

    const searchInput = page.getByTestId("workspace-search-input");
    const noteCount = page.getByTestId("navbar-note-count");
    await searchInput.fill("tag:#website");
    assert.equal((await noteCount.textContent())?.trim(), "2 of 5 notes");
    assert.equal(await page.locator("article[data-note-id]").count(), 2);

    // Click New note while filter is active
    await page.getByRole("button", { name: "New note", exact: true }).click();

    // New note renders immediately (3 visible: 2 matching + 1 pinned) and counter truthfully shows 2 of 6 notes
    await page.waitForFunction(() => document.querySelectorAll("article[data-note-id]").length === 3);
    assert.equal((await noteCount.textContent())?.trim(), "2 of 6 notes");

    // Newly created note's title input receives focus and is immediately editable
    const activeNoteId = await page.evaluate(() => {
      const el = document.activeElement;
      if (!(el instanceof HTMLInputElement)) return null;
      return el.closest("article[data-note-id]")?.getAttribute("data-note-id") ?? null;
    });
    assert.ok(activeNoteId, "Expected newly created note title input to receive focus");
    assert.ok(
      !SEEDED_NOTES.some((n) => n.id === activeNoteId),
      "Focused note must be the newly created note"
    );
    await page.keyboard.type("Filtered draft note");
    const newCardTitle = page
      .locator(`article[data-note-id="${activeNoteId}"]`)
      .getByLabel("Note title");
    assert.equal(await newCardTitle.inputValue(), "Filtered draft note");

    // Non-blocking info toast appears with "Show all notes" action
    const toast = page.getByTestId("workspace-info-toast");
    await toast.waitFor();
    const toastText = await toast.textContent();
    assert.ok(toastText?.includes("New note created"));
    assert.ok(toastText?.includes("Shown temporarily while filters are active."));

    await page.getByTestId("workspace-toast-show-all-notes").click();
    assert.equal(await searchInput.inputValue(), "");
    assert.equal((await noteCount.textContent())?.trim(), "6 notes");
    assert.equal(await page.locator("article[data-note-id]").count(), 6);

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression: body tag suggestion respects IME composition, supports Ctrl+Z/Ctrl+Shift+Z undo/redo, and yields Tab at code-point cap", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await seedNotesAndReload(page);

    const peachCard = page.locator(`article[data-note-id="${SEEDED_NOTES[3].id}"]`);
    const textarea = peachCard.getByLabel("Note content");
    await textarea.click();
    await textarea.press("End");
    await textarea.type(" #des");

    const inlineMenu = peachCard.getByTestId("body-tag-suggestions");
    await inlineMenu.waitFor();

    // 1. IME isComposing === true Enter MUST NOT accept #design
    await textarea.evaluate((el) => {
      el.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
          isComposing: true,
        })
      );
      const legacy = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(legacy, "keyCode", { value: 229 });
      el.dispatchEvent(legacy);
    });
    assert.match(await textarea.inputValue(), /#des$/);
    assert.equal(await inlineMenu.isVisible(), true);

    // Real compositionstart suppresses suggestion menu until compositionend
    await textarea.evaluate((el) => {
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    });
    await inlineMenu.waitFor({ state: "hidden" });
    await textarea.evaluate((el) => {
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    });
    await inlineMenu.waitFor();

    // 2. Accept #website from #web, then Ctrl+Z undoes back to #web and Ctrl+Shift+Z redoes #website
    await textarea.fill("Check #web");
    await textarea.click();
    await textarea.press("End");
    await inlineMenu.waitFor();
    assert.equal(
      await inlineMenu.getByTestId("body-tag-suggestion").first().getAttribute("data-tag"),
      "website"
    );
    await textarea.press("Enter");
    await inlineMenu.waitFor({ state: "hidden" });
    assert.equal(await textarea.inputValue(), "Check #website ");

    await textarea.press("Control+z");
    assert.equal(await textarea.inputValue(), "Check #web");

    await textarea.press("Control+Shift+z");
    assert.equal(await textarea.inputValue(), "Check #website ");

    // 3. Near 10,000 code-point limit where inserting #website would overflow: Tab dismisses menu & moves focus
    const nearLimitPrefix = `${"a".repeat(9995)} #web`;
    await textarea.fill(nearLimitPrefix);
    await textarea.press("Control+End");
    await inlineMenu.waitFor();
    await textarea.press("Tab");
    await inlineMenu.waitFor({ state: "hidden" });
    assert.equal(await textarea.inputValue(), nearLimitPrefix);
    const focusMovedOut = await textarea.evaluate((el) => document.activeElement !== el);
    assert.equal(focusMovedOut, true, "Expected Tab to move focus when tag insertion exceeds limit");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression: absent tag/date filters render as checked 0-count rows, unclosed quote toggles cleanly, and keyboard nav works", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await seedNotesAndReload(page);

    const searchInput = page.getByTestId("workspace-search-input");
    const filterTrigger = page
      .getByTestId("workspace-navbar-search-center")
      .getByTestId("workspace-filter-trigger");

    // 1. Empty search bar Tab moves focus to Filter button without auto-applying suggestion #1
    await searchInput.click();
    await page.getByTestId("workspace-search-autocomplete").waitFor();
    await page.keyboard.press("Tab");
    assert.equal(await searchInput.inputValue(), "");
    const filterFocused = await filterTrigger.evaluate((el) => document.activeElement === el);
    assert.equal(filterFocused, true, "Expected Tab on empty search to focus Filter trigger");

    // 2. Absent tag:#absent and date:2026-12-31 render as checked 0-count rows and can be unchecked
    await searchInput.fill("tag:#absent date:2026-12-31");
    await filterTrigger.click();
    const filterPanel = page.getByTestId("workspace-filter-panel");
    await filterPanel.waitFor();

    const absentTagRow = filterPanel.locator('[data-testid="filter-tag-option"][data-tag="absent"]');
    await absentTagRow.waitFor();
    assert.equal(await absentTagRow.getAttribute("aria-checked"), "true");
    assert.match((await absentTagRow.textContent()) ?? "", /#absent\s*0/);
    await absentTagRow.click();
    assert.equal(await searchInput.inputValue(), "date:2026-12-31");

    // 3. ArrowDown/ArrowUp/Home/End navigate Filter category tabs
    const tagsTab = filterPanel.getByTestId("filter-tab-tags");
    await tagsTab.focus();
    await page.keyboard.press("ArrowDown");
    assert.equal(
      await filterPanel.getByTestId("filter-tab-status").getAttribute("aria-selected"),
      "true"
    );
    await page.keyboard.press("End");
    assert.equal(
      await filterPanel.getByTestId("filter-tab-date").getAttribute("aria-selected"),
      "true"
    );
    await page.keyboard.press("Home");
    assert.equal(
      await filterPanel.getByTestId("filter-tab-tags").getAttribute("aria-selected"),
      "true"
    );
    await page.keyboard.press("ArrowUp");
    assert.equal(
      await filterPanel.getByTestId("filter-tab-date").getAttribute("aria-selected"),
      "true"
    );

    // Now on Date tab: absent date:2026-12-31 renders checked with count 0 and can be unchecked
    const absentDateRow = filterPanel.locator(
      '[data-testid="filter-date-option"][data-date="2026-12-31"]'
    );
    await absentDateRow.waitFor();
    assert.equal(await absentDateRow.getAttribute("aria-checked"), "true");
    assert.match((await absentDateRow.textContent()) ?? "", /0$/);
    await absentDateRow.click();
    assert.equal(await searchInput.inputValue(), "");

    // 4. Unclosed quote + toggling No date in Filters panel closes the quote and checks No date
    await page.keyboard.press("Escape");
    await filterPanel.waitFor({ state: "hidden" });
    await searchInput.fill('"status:todo #website');
    await filterTrigger.click();
    await filterPanel.waitFor();
    await filterPanel.getByTestId("filter-tab-date").click();
    await filterPanel.getByTestId("filter-date-none").click();
    assert.equal(await searchInput.inputValue(), '"status:todo #website" date:none');
    assert.equal(
      await filterPanel.getByTestId("filter-date-none").getAttribute("aria-checked"),
      "true"
    );

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (320x600): Filters Date range calendar has 0px horizontal overflow and mobile search Escape restores focus", async () => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 600 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await seedNotesAndReload(page);

    // 1. Mobile search Escape returns focus directly to mobile search trigger (never document.body)
    const mobileToggle = page.getByTestId("workspace-mobile-search-toggle");
    await mobileToggle.click();
    const mobileBar = page.getByTestId("workspace-mobile-search-bar");
    await mobileBar.waitFor();
    // First Escape closes autocomplete dropdown; second closes mobile search bar
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await mobileBar.waitFor({ state: "hidden" });
    const toggleFocused = await mobileToggle.evaluate((el) => document.activeElement === el);
    assert.equal(
      toggleFocused,
      true,
      "Expected Escape closing mobile search bar to focus mobile search trigger"
    );

    // 2. Open Filters -> Date -> Date range at 320x600 and assert 0px horizontal overflow everywhere
    await page.locator('[data-testid="workspace-filter-trigger"]:visible').click();
    const filterPanel = page.getByTestId("workspace-filter-panel");
    await filterPanel.waitFor();

    // Horizontal arrow keys navigate stacked category tabs on narrow screen
    const tagsTab = filterPanel.getByTestId("filter-tab-tags");
    await tagsTab.focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(
      await filterPanel.getByTestId("filter-tab-status").getAttribute("aria-selected"),
      "true"
    );

    await filterPanel.getByTestId("filter-tab-date").click();
    await filterPanel.getByTestId("filter-date-range-toggle").click();
    const rangeCal = filterPanel.getByTestId("filter-date-range-calendar");
    await rangeCal.waitFor();

    const overflowMetrics = await page.evaluate(() => {
      const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
      const panel = document.querySelector('[data-testid="workspace-filter-panel"]');
      const tabpanel = panel?.querySelector('[role="tabpanel"]');
      const calWrap = panel?.querySelector('[data-testid="filter-date-range-calendar"]');
      const calSlot = calWrap?.querySelector('[data-slot="calendar"]');
      const panelRect = panel?.getBoundingClientRect();
      const calRect = calSlot?.getBoundingClientRect();
      return {
        docOverflow,
        panelScrollOverflow: panel ? panel.scrollWidth - panel.clientWidth : -1,
        tabpanelScrollOverflow: tabpanel ? tabpanel.scrollWidth - tabpanel.clientWidth : -1,
        calWrapScrollOverflow: calWrap ? calWrap.scrollWidth - calWrap.clientWidth : -1,
        panelFitsViewport: Boolean(panelRect && panelRect.left >= 0 && panelRect.right <= 320.5),
        calFitsPanel: Boolean(
          panelRect && calRect && calRect.left >= panelRect.left - 0.5 && calRect.right <= panelRect.right + 0.5
        ),
      };
    });

    assert.ok(
      overflowMetrics.docOverflow <= 0,
      `Document overflowed horizontally at 320x600: ${overflowMetrics.docOverflow}px`
    );
    assert.ok(
      overflowMetrics.panelScrollOverflow <= 0,
      `Filter panel overflowed horizontally: ${overflowMetrics.panelScrollOverflow}px`
    );
    assert.ok(
      overflowMetrics.tabpanelScrollOverflow <= 0,
      `Filter tabpanel overflowed horizontally: ${overflowMetrics.tabpanelScrollOverflow}px`
    );
    assert.ok(
      overflowMetrics.calWrapScrollOverflow <= 0,
      `Date range calendar wrapper overflowed horizontally: ${overflowMetrics.calWrapScrollOverflow}px`
    );
    assert.equal(overflowMetrics.panelFitsViewport, true, "Filter panel must fit inside 320px viewport");
    assert.equal(overflowMetrics.calFitsPanel, true, "Calendar must fit inside filter panel");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("regression (re-check): cross-tab edit blocks stale tag completion, same-card Edit click survives blur, multiple date ranges show individually, and rapid creation toasts/pins clean up", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page1 = await context.newPage();
    page1.setDefaultTimeout(10_000);
    const pageErrors = [];
    page1.on("pageerror", (err) => pageErrors.push(err.message));

    await seedNotesAndReload(page1);

    // 1. P1: Cross-tab edit while #web suggestion is open must NEVER corrupt the synced text
    const page2 = await context.newPage();
    page2.setDefaultTimeout(10_000);
    await page2.goto(workspaceUrl);
    await page2.locator(`article[data-note-id="${SEEDED_NOTES[2].id}"]`).waitFor();

    const p1Card = page1.locator(`article[data-note-id="${SEEDED_NOTES[2].id}"]`);
    const p1Body = p1Card.getByRole("textbox", { name: "Note content" });
    await p1Body.click();
    await p1Body.fill("#web");
    await page1.getByTestId("body-tag-suggestions").waitFor();

    // Wait for page1's edit to save so page1 is clean when page2 writes a remote update
    await p1Card.getByText("Saved", { exact: true }).waitFor();

    // Second tab overwrites the same note remotely
    const p2Card = page2.locator(`article[data-note-id="${SEEDED_NOTES[2].id}"]`);
    const p2Body = p2Card.getByRole("textbox", { name: "Note content" });
    await p2Body.click();
    await p2Body.fill("Completely changed remotely and longer");
    await p2Body.blur();
    await p2Card.getByText("Saved", { exact: true }).waitFor();

    // Wait for page1 to receive the cross-tab update
    await page1.waitForFunction(
      (id) => {
        const ta = document.querySelector(`article[data-note-id="${id}"] textarea[aria-label="Note content"]`);
        return ta && ta.value === "Completely changed remotely and longer";
      },
      SEEDED_NOTES[2].id
    );
    await p1Body.press("Enter");
    assert.ok(
      !(await p1Body.inputValue()).includes("#website"),
      `Stale tag completion corrupted cross-tab text: ${await p1Body.inputValue()}`
    );
    await page2.close();

    // 2. P2: Same-card Edit button click survives blur after autosave makes the focused card non-matching
    const searchInput = page1.getByTestId("workspace-search-input");
    await searchInput.fill("tag:#website");
    const yellowCard = page1.locator(`article[data-note-id="${SEEDED_NOTES[0].id}"]`);
    await yellowCard.waitFor();
    const yellowBody = yellowCard.getByRole("textbox", { name: "Note content" });
    await yellowBody.click();
    await yellowBody.fill("Removed website tag before clicking edit");
    await page1.waitForTimeout(700);
    await yellowCard.getByText("Saved", { exact: true }).waitFor();

    // Clicking the same card's Edit button must open Edit Note dialog (not unmount card on blur)
    await yellowCard.getByRole("button", { name: "Edit note details and position" }).click();
    const editorDialog = page1.getByRole("dialog", { name: "Edit note" });
    await editorDialog.waitFor();
    await editorDialog.getByRole("button", { name: "Close" }).first().click();
    await editorDialog.waitFor({ state: "hidden" });

    // 3. P2: Multiple date ranges render individually and unchecking one preserves the other
    await searchInput.fill("date:2026-12-01..2026-12-05 date:2026-12-10..2026-12-15");
    const filterTrigger = page1
      .getByTestId("workspace-navbar-search-center")
      .getByTestId("workspace-filter-trigger");
    await filterTrigger.click();
    const filterPanel = page1.getByTestId("workspace-filter-panel");
    await filterPanel.waitFor();
    await filterPanel.getByTestId("filter-tab-date").click();
    assert.equal(await filterPanel.getByTestId("filter-date-range-item").count(), 2);
    await filterPanel
      .locator('[data-testid="filter-date-range-item"][data-range="2026-12-01..2026-12-05"]')
      .click();
    assert.equal(await searchInput.inputValue(), "date:2026-12-10..2026-12-15");
    await page1.keyboard.press("Escape");
    await filterPanel.waitFor({ state: "hidden" });

    // 4. P2: Rapid double creation under 0-match filter cleans up toasts on query change and restores No matching notes after toast close + blur
    await searchInput.fill("tag:#garden");
    await page1.getByTestId("workspace-no-results").waitFor();
    await page1.getByRole("button", { name: "New note", exact: true }).click();
    await page1.getByRole("button", { name: "New note", exact: true }).click();
    const activeToast = page1.locator('[data-testid="workspace-info-toast"]:not([data-ending-style])');
    await activeToast.waitFor();
    // Dismiss toast and blur away -> No matching notes returns at 0 matches
    await activeToast.getByTestId("workspace-toast-close").click();
    await page1.waitForFunction(() => document.querySelectorAll('[data-testid="workspace-info-toast"]').length === 0);
    await page1.mouse.click(20, 120);
    await page1.getByTestId("workspace-no-results").waitFor();

    // Rapid double creation followed by query change closes the latest toast cleanly
    await page1.getByRole("button", { name: "New note", exact: true }).click();
    await page1.getByRole("button", { name: "New note", exact: true }).click();
    await activeToast.waitFor();
    await searchInput.fill("tag:#dev");
    await page1.waitForFunction(() => document.querySelectorAll('[data-testid="workspace-info-toast"]').length === 0);

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});
