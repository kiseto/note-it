import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// Chromium regression suite for Note It! Manual Testing Refinements Phase 1:
// 1. Delete confirmation dialog single-line ellipsization & zero horizontal overflow (desktop/mobile)
// 2. Code-point-aware 120 / 10,000 title/body limits across inline, modal, paste, custom menu, IME & legacy records
// 3. Accessible info icon + shadcn tooltip (hover, keyboard focus, touch tap), safe error catalog & compact navbar aggregate
// 4. Redesigned SaveStatus across all 4 pastel palettes & dense mobile navbar (Saving… + Not saved coexisting)
// 5. Held PATCH/create responses, pre-queue inline draft indicator, obsolete validation vs persistence failure, no in-note persistence banner
// Uses isolated disposable contexts and synthetic data only.
const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const fixtureUrl = new URL("/notes-backup-fixture", origin).href;
const workspaceUrl = new URL("/workspace", origin).href;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
});

const NOTE_BASE = {
  id: "10000000-1111-4111-8111-111111111111",
  title: "Alpha",
  content: "Initial body",
  color: "yellow",
  status: "todo",
  priority: null,
  date: null,
  checklist: [],
  width: null,
  height: null,
  isMinimized: false,
  x: 1900,
  y: 1900,
  zIndex: 1,
  createdAt: "2026-11-24T09:00:00.000Z",
  updatedAt: "2026-11-24T09:00:00.000Z",
};

async function openSettingsItem(page, label) {
  await page.getByTestId("workspace-settings-trigger").click();
  const menu = page.getByTestId("workspace-settings-menu");
  await menu.waitFor();
  await menu.getByRole("menuitem", { name: label, exact: true }).click();
}

async function seedAndRefresh(page, notes) {
  await page.evaluate((list) => {
    window.fixtureBackupControl.seedNotes(list);
  }, notes);
  await openSettingsItem(page, "Refresh notes");
}

function boxesOverlap(a, b, tolerance = 0.5) {
  return (
    a.x < b.x + b.width - tolerance &&
    a.x + a.width > b.x + tolerance &&
    a.y < b.y + b.height - tolerance &&
    a.y + a.height > b.y + tolerance
  );
}

test("1. Delete confirmation dialog ellipsizes unbroken, Unicode, and ordinary titles on one line with zero overflow on desktop & mobile", async () => {
  const cases = [
    {
      name: "unbroken-ascii",
      id: "10000000-1111-4111-8111-111111111111",
      title: "X".repeat(120),
    },
    {
      name: "unicode-emoji",
      id: "10000000-1111-4111-8111-111111111112",
      title: "🚀".repeat(120),
    },
    {
      name: "ordinary-multiword",
      id: "10000000-1111-4111-8111-111111111113",
      title:
        "Quarterly architecture and reliability review meeting agenda with design engineering product and operations stakeholders",
    },
  ];

  for (const vp of [
    { name: "desktop", width: 1280, height: 800, isMobile: false },
    { name: "mobile-360", width: 360, height: 780, isMobile: true },
  ]) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.isMobile,
      isMobile: vp.isMobile,
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      await page.goto(fixtureUrl);
      await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

      for (const sample of cases) {
        await seedAndRefresh(page, [{ ...NOTE_BASE, id: sample.id, title: sample.title }]);
        const card = page.locator(`article[data-note-id="${sample.id}"]`);
        await card.waitFor();

        // Make it have unsaved changes so the warning banner is also verified inside the dialog
        await page.evaluate(() => {
          window.fixtureBackupControl.setFailNextUpdate("Transient outage");
        });
        if (vp.isMobile) {
          await card.getByRole("button", { name: /Status:/ }).tap();
        } else {
          await card.getByRole("button", { name: /Status:/ }).click();
        }
        await card.getByText("Not saved", { exact: true }).waitFor();

        if (vp.isMobile) {
          await card.getByRole("button", { name: "More note actions" }).tap();
          await page.getByRole("menuitem", { name: "Delete note…" }).tap();
        } else {
          await card.getByRole("button", { name: "More note actions" }).click();
          await page.getByRole("menuitem", { name: "Delete note…" }).click();
        }

        const dialog = page.getByTestId("delete-note-dialog");
        await dialog.waitFor();

        const metrics = await dialog.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const titleEl = el.querySelector('[data-testid="delete-note-title"]');
          const innerTrunc = titleEl?.querySelector(".truncate");
          const titleRect = titleEl?.getBoundingClientRect();
          const innerStyle = innerTrunc ? getComputedStyle(innerTrunc) : null;
          const heading = el.querySelector('[data-slot="dialog-title"]')?.getBoundingClientRect();
          const warning = el.querySelector('[role="status"]')?.getBoundingClientRect();
          const footer = el.querySelector('[data-slot="dialog-footer"]');
          const footerRect = footer.getBoundingClientRect();
          const buttons = [...el.querySelectorAll("button")].map((b) => ({
            text: b.textContent?.trim(),
            rect: b.getBoundingClientRect(),
          }));
          return {
            dialogWidth: rect.width,
            dialogRight: rect.right,
            viewportWidth: window.innerWidth,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            docOverflow: document.documentElement.scrollWidth > window.innerWidth,
            titleHeight: titleRect?.height ?? 0,
            titleRight: titleRect?.right ?? 0,
            innerTruncated: innerTrunc ? innerTrunc.scrollWidth > innerTrunc.clientWidth : false,
            textOverflow: innerStyle?.textOverflow ?? "",
            whiteSpace: innerStyle?.whiteSpace ?? "",
            headingVisible: Boolean(heading && heading.width > 0 && heading.height > 0),
            warningVisible: Boolean(warning && warning.width > 0 && warning.height > 0),
            footerInsets: [footerRect.left - rect.left, rect.right - footerRect.right, rect.bottom - footerRect.bottom],
            footerDivider: getComputedStyle(footer).borderTopWidth,
            cancelVisible: buttons.some((b) => b.text === "Cancel" && b.rect.right <= rect.right + 1),
            deleteVisible: buttons.some(
              (b) => b.text?.includes("Delete permanently") && b.rect.right <= rect.right + 1
            ),
          };
        });

        assert.equal(
          metrics.scrollWidth <= metrics.clientWidth + 1,
          true,
          `${vp.name}/${sample.name}: dialog overflowed horizontally (${metrics.scrollWidth} > ${metrics.clientWidth})`
        );
        assert.equal(metrics.dialogRight <= metrics.viewportWidth + 1, true);
        assert.equal(metrics.docOverflow, false);
        assert.equal(metrics.textOverflow, "ellipsis");
        assert.equal(metrics.whiteSpace, "nowrap");
        assert.equal(metrics.innerTruncated, true, `${vp.name}/${sample.name}: expected title to ellipsize`);
        assert.ok(
          metrics.titleHeight <= 26,
          `${vp.name}/${sample.name}: expected single-line title, got height ${metrics.titleHeight}px`
        );
        assert.equal(metrics.headingVisible, true);
        assert.equal(metrics.warningVisible, true);
        assert.ok(metrics.footerInsets.every((inset) => Math.abs(inset) <= 1), `Footer must meet dialog edges: ${metrics.footerInsets}`);
        assert.equal(metrics.footerDivider, "1px");
        assert.equal(metrics.cancelVisible, true);
        assert.equal(metrics.deleteVisible, true);

        await dialog.getByRole("button", { name: "Cancel" }).click();
        await dialog.waitFor({ state: "hidden" });
      }
    } finally {
      await context.close();
    }
  }
});

test("2. Code-point limits (120/10,000), 120-emoji validity, paste/selection/custom menu/IME, and legacy over-limit unrelated edits", async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(fixtureUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const emoji120 = "😀".repeat(120);
    await seedAndRefresh(page, [{ ...NOTE_BASE, title: "", content: "" }]);
    const card = page.locator(`article[data-note-id="${NOTE_BASE.id}"]`);
    const titleInput = card.getByRole("textbox", { name: "Note title" });

    // 2a. 120 astral emoji (240 UTF-16 units) are accepted natively and saved cleanly
    await titleInput.fill(emoji120);
    await titleInput.blur();
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await titleInput.inputValue(), emoji120);

    // Typing a 121st character is prevented cleanly without mutating the 120 emoji
    await titleInput.focus();
    await page.keyboard.press("End");
    await page.keyboard.type("Z");
    assert.equal(await titleInput.inputValue(), emoji120);

    // Editor modal shows 120/120 (code points, NOT 240/120) and Save changes stays enabled
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(await dialog.getByTestId("editor-title-count").textContent(), "120/120");
    assert.equal(await dialog.getByRole("button", { name: "Save changes" }).isDisabled(), false);

    // Custom context menu Paste respects code-point limit, preserves caret, and supports Undo/Redo
    const modalTitle = dialog.locator("#editor-note-title");
    await modalTitle.fill("Short title");
    assert.equal(await dialog.getByTestId("editor-title-count").count(), 0);
    assert.equal(await dialog.getByText("Saved", { exact: true }).count(), 0);
    await modalTitle.fill("A".repeat(118));
    await modalTitle.evaluate((el) => el.setSelectionRange(118, 118));
    await page.evaluate(() => navigator.clipboard.writeText("😀😁😂"));
    await modalTitle.click({ button: "right" });
    const textMenu = page.getByTestId("text-edit-context-menu");
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /^Paste/ }).click();
    await page.waitForFunction(
      () => document.getElementById("editor-note-title")?.value === "A".repeat(118) + "😀😁"
    );
    assert.equal(await dialog.getByTestId("editor-title-count").textContent(), "120/120");
    const caretAfterPaste = await modalTitle.evaluate((el) => [el.selectionStart, el.selectionEnd]);
    assert.deepEqual(caretAfterPaste, [122, 122]);

    // Undo restores pre-paste 118 chars, Redo restores 120-code-point pasted value
    await modalTitle.click({ button: "right" });
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /^Undo/ }).click();
    await page.waitForFunction(
      () => document.getElementById("editor-note-title")?.value === "A".repeat(118)
    );
    await modalTitle.click({ button: "right" });
    await textMenu.waitFor();
    await textMenu.getByRole("menuitem", { name: /^Redo/ }).click();
    await page.waitForFunction(
      () => document.getElementById("editor-note-title")?.value === "A".repeat(118) + "😀😁"
    );

    // Body 10,000 code-point cap in modal
    const modalContent = dialog.locator("#editor-note-content");
    await modalContent.fill("b".repeat(10_005));
    assert.equal((await modalContent.inputValue()).length, 10_000);
    assert.equal(await dialog.getByTestId("editor-content-count").textContent(), "10,000/10,000");

    await dialog.getByRole("button", { name: "Close" }).first().click();
    await dialog.waitFor({ state: "hidden" });

    // 2b. Genuinely over-limit legacy record (130-char title): NOT truncated, unrelated edits succeed
    const legacyTitle = "L".repeat(130);
    await seedAndRefresh(page, [{ ...NOTE_BASE, title: legacyTitle, content: "Legacy body" }]);
    await card.waitFor();
    assert.equal(await titleInput.inputValue(), legacyTitle);

    // Edit unrelated body inline -> saves without truncating legacyTitle
    const bodyInput = card.getByRole("textbox", { name: "Note content" });
    await bodyInput.fill("Updated legacy body");
    await bodyInput.blur();
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await titleInput.inputValue(), legacyTitle);
    const storedAfterBody = await page.evaluate(() => window.fixtureBackupControl.getStoredNotes());
    assert.equal(storedAfterBody[0].title, legacyTitle);
    assert.equal(storedAfterBody[0].content, "Updated legacy body");

    // Open editor modal on legacy record -> Save changes still allowed for untouched legacy title
    await card.getByRole("button", { name: "Edit note details and position" }).click();
    await dialog.waitFor();
    assert.equal(await dialog.getByTestId("editor-title-count").textContent(), "130/120");
    assert.equal(await dialog.getByRole("button", { name: "Save changes" }).isDisabled(), false);
    await dialog.locator("#editor-note-content").fill("Modal body edit on legacy record");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "hidden" });
    await card.getByText("Saved", { exact: true }).waitFor();
    const storedAfterModal = await page.evaluate(() => window.fixtureBackupControl.getStoredNotes());
    assert.equal(storedAfterModal[0].title, legacyTitle);
    assert.equal(storedAfterModal[0].content, "Modal body edit on legacy record");
  } finally {
    await context.close();
  }
});

test("3 & 4. Accessible error info icon + shadcn tooltip (keyboard, touch, safe catalog, compact aggregate), all 4 palettes & dense mobile navbar", async () => {
  // Desktop keyboard + hover + safe error catalog + deduplicated aggregate + all 4 palettes
  const desktopContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await desktopContext.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(fixtureUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const fourNotes = [
      { ...NOTE_BASE, id: "20000000-1111-4111-8111-111111111111", title: "Yellow", color: "yellow", x: 1700, y: 1750, zIndex: 1 },
      { ...NOTE_BASE, id: "20000000-2222-4222-8222-222222222222", title: "Peach", color: "peach", x: 2020, y: 1750, zIndex: 2 },
      { ...NOTE_BASE, id: "20000000-3333-4333-8333-333333333333", title: "Sage", color: "sage", x: 1700, y: 2050, zIndex: 3 },
      { ...NOTE_BASE, id: "20000000-4444-4444-8444-444444444444", title: "Lavender", color: "lavender", x: 2020, y: 2050, zIndex: 4 },
    ];
    await seedAndRefresh(page, fourNotes);

    const yellowCard = page.locator(`article[data-note-id="${fourNotes[0].id}"]`);
    const peachCard = page.locator(`article[data-note-id="${fourNotes[1].id}"]`);

    // Inject an arbitrary secret/raw storage error on Yellow -> NEVER exposed in tooltip or modal, no in-note persistence banner
    await page.evaluate(() => {
      window.fixtureBackupControl.setNextUpdateError({
        code: "STORAGE_UNAVAILABLE",
        message: "LEAKED_INTERNAL_SQL_SECRET_12345",
      });
    });
    await yellowCard.getByRole("button", { name: /Status:/ }).click();
    await yellowCard.getByText("Not saved", { exact: true }).waitFor();

    // No ordinary in-note persistence alert banner inside the card body
    assert.equal(await yellowCard.getByTestId("note-field-validation").count(), 0);
    assert.equal(await page.getByText(/LEAKED_INTERNAL_SQL_SECRET_12345/).count(), 0);

    // Keyboard focus on card info icon opens shadcn tooltip with safe fallback
    const cardInfo = yellowCard.getByTestId("save-error-info-trigger");
    const describedText = await cardInfo.evaluate((trigger) =>
      document.getElementById(trigger.getAttribute("aria-describedby"))?.textContent
    );
    assert.match(describedText ?? "", /Browser storage could not save this note/i);
    await cardInfo.focus();
    const tooltip = page.getByRole("tooltip");
    await tooltip.waitFor();
    const cardTipText = (await tooltip.textContent()) ?? "";
    assert.equal(cardTipText.includes("LEAKED_INTERNAL_SQL_SECRET_12345"), false);
    assert.match(cardTipText, /Browser storage could not save this note/i);
    await page.keyboard.press("Escape");
    await tooltip.waitFor({ state: "hidden" });

    // Modal also stays safe (never leaks arbitrary message)
    await yellowCard.getByRole("button", { name: "Edit note details and position" }).click();
    const modal = page.getByRole("dialog");
    await modal.waitFor();
    const modalAlertText = (await modal.getByTestId("editor-error-banner").textContent()) ?? "";
    assert.equal(modalAlertText.includes("LEAKED_INTERNAL_SQL_SECRET_12345"), false);
    assert.match(modalAlertText, /Browser storage could not save this note/i);
    await modal.getByRole("button", { name: "Close" }).first().click();
    await modal.waitFor({ state: "hidden" });

    // Inject known quota error on Peach -> navbar deduplicated aggregate shows both distinct causes cleanly
    await page.evaluate(() => {
      window.fixtureBackupControl.setNextUpdateError({
        code: "STORAGE_UNAVAILABLE",
        message: "Browser storage is full. Free up space and try again.",
      });
    });
    await peachCard.getByRole("button", { name: /Status:/ }).click();
    await peachCard.getByText("Not saved", { exact: true }).waitFor();

    const navStatus = page.getByTestId("navbar-save-status");
    const navInfo = navStatus.getByTestId("save-error-info-trigger");
    await navInfo.focus();
    await tooltip.waitFor();
    const navTipText = (await tooltip.textContent()) ?? "";
    assert.match(navTipText, /2 notes not saved:/i);
    assert.match(navTipText, /Browser storage is full/i);
    assert.equal(navTipText.includes("LEAKED_INTERNAL_SQL_SECRET_12345"), false);
    await page.keyboard.press("Escape");

    // Navbar Retry saves both failed notes and switches to muted double-check Saved
    await navStatus.getByRole("button", { name: "Retry" }).click();
    await navStatus.getByText("Saved", { exact: true }).waitFor();
  } finally {
    await desktopContext.close();
  }

  // Mobile touch tooltip toggle + dense 320px navbar where Saving… and Not saved coexist
  const mobileContext = await browser.newContext({
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await mobileContext.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(fixtureUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const pair = [
      { ...NOTE_BASE, id: "30000000-1111-4111-8111-111111111111", title: "Failed note", color: "peach", zIndex: 1 },
      { ...NOTE_BASE, id: "30000000-2222-4222-8222-222222222222", title: "Saving note", color: "sage", zIndex: 2 },
    ];
    await seedAndRefresh(page, pair);

    const failedCard = page.locator(`article[data-note-id="${pair[0].id}"]`);
    const savingCard = page.locator(`article[data-note-id="${pair[1].id}"]`);

    // Trigger network error on first note
    await page.evaluate(() => {
      window.fixtureBackupControl.setNextUpdateError({
        code: "STORAGE_UNAVAILABLE",
        message: "network down",
        isNetworkError: true,
      });
    });
    await failedCard.getByRole("button", { name: /Status:/ }).tap();
    await failedCard.getByText("Not saved", { exact: true }).waitFor();

    // Hold second note in Saving… so pending and failed coexist in dense 320px navbar
    const gateId = await page.evaluate(() => window.fixtureBackupControl.queueUpdateGate());
    await savingCard.getByRole("button", { name: /Status:/ }).tap();

    const navStatus = page.getByTestId("navbar-save-status");
    await navStatus.getByText("Saving…", { exact: true }).waitFor();
    await navStatus.getByText("Not saved", { exact: true }).waitFor();

    // Explicit touch tap opens navbar info tooltip with network cause and keeps it open until outside tap
    const navInfo = navStatus.getByTestId("save-error-info-trigger");
    await navInfo.tap();
    const tooltip = page.getByTestId("save-error-tooltip");
    await tooltip.waitFor();
    assert.match((await tooltip.textContent()) ?? "", /connection/i);

    // Verify no horizontal overflow and no overlap with workspace layout switcher
    const switcher = page.getByRole("group", { name: "Workspace layout" });
    const navBox = await navStatus.boundingBox();
    const switcherBox = await switcher.boundingBox();
    assert.ok(navBox && switcherBox);
    assert.equal(boxesOverlap(navBox, switcherBox), false);
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert.equal(hasOverflow, false);

    // Tap outside dismisses pinned touch tooltip
    await page.locator("h1").tap();
    await tooltip.waitFor({ state: "hidden" });

    // Release held write and retry failed note
    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), gateId);
    await navStatus.getByRole("button", { name: "Retry" }).tap();
    await navStatus.getByText("Saved", { exact: true }).waitFor();
  } finally {
    await mobileContext.close();
  }
});

test("5. Pre-queue inline debounce reflects Saving… immediately, held PATCH + obsolete validation flushes newer valid edit", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(fixtureUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await seedAndRefresh(page, [NOTE_BASE]);
    const card = page.locator(`article[data-note-id="${NOTE_BASE.id}"]`);
    const navStatus = page.getByTestId("navbar-save-status");
    const titleInput = card.getByRole("textbox", { name: "Note title" });

    // First save to get into "Saved" state
    await titleInput.fill("Alpha 1");
    await titleInput.blur();
    await card.getByText("Saved", { exact: true }).waitFor();
    await navStatus.getByText("Saved", { exact: true }).waitFor();

    // Hold the browser clock so the debounce cannot expire before the assertion.
    await page.clock.install();
    const pauseAt = await page.evaluate(() => new Date(Date.now() + 1_000).toISOString());
    await page.clock.pauseAt(new Date(pauseAt));
    await titleInput.press("End");
    await titleInput.pressSequentially("!");
    await card.getByText("Saving…", { exact: true }).waitFor();
    await navStatus.getByText("Saving…", { exact: true }).waitFor();
    assert.equal(await card.getByText("Saved", { exact: true }).count(), 0);
    const storedWhileDebouncing = await page.evaluate(() =>
      window.fixtureBackupControl.getStoredNotes()[0].title
    );
    assert.equal(storedWhileDebouncing, "Alpha 1");
    await page.clock.resume();
    await titleInput.blur();
    await card.getByText("Saved", { exact: true }).waitFor();

    // 5b. Held PATCH configured to reject with raw server VALIDATION_ERROR; newer valid edit supersedes it and saves cleanly
    const gateId = await page.evaluate(() => {
      window.fixtureBackupControl.setNextUpdateError({
        code: "VALIDATION_ERROR",
        message: "Too big: expected string to have <=120 characters",
        fieldErrors: { title: ["Too big: expected string to have <=120 characters"] },
      });
      return window.fixtureBackupControl.queueUpdateGate();
    });

    await titleInput.fill("Stale bad title");
    await titleInput.blur();
    await page.waitForFunction(
      (id) => window.fixtureBackupControl.getWaitingGateIds().includes(id),
      gateId
    );

    // While PATCH #1 is held, user commits a newer valid title
    await titleInput.fill("Recovered clean title");
    await titleInput.blur();

    // Release PATCH #1 (which rejects with VALIDATION_ERROR) -> obsolete validation must NOT stall; PATCH #2 flushes automatically
    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), gateId);
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await card.getByText(/<=120/).count(), 0);
    const stored = await page.evaluate(() => window.fixtureBackupControl.getStoredNotes());
    assert.equal(stored[0].title, "Recovered clean title");
  } finally {
    await context.close();
  }
});

test("6. Real /workspace IndexedDB provider: QuotaExceededError surfaces specific safe quota cause and recovers on Retry", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    await page.getByRole("button", { name: "New note", exact: true }).first().click();
    const card = page.locator("article[data-note-id]");
    await card.getByText("Saved", { exact: true }).waitFor();

    // Inject a genuine QuotaExceededError on next IndexedDB put
    await page.evaluate(() => {
      const origPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () {
        IDBObjectStore.prototype.put = origPut;
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      };
    });

    const title = card.getByRole("textbox", { name: "Note title" });
    await title.fill("Quota test edit");
    await title.blur();
    await card.getByText("Not saved", { exact: true }).waitFor();

    await card.getByTestId("save-error-info-trigger").focus();
    const tooltip = page.getByTestId("save-error-tooltip");
    await tooltip.waitFor();
    assert.match((await tooltip.textContent()) ?? "", /Browser storage is full/i);
    await page.keyboard.press("Escape");

    // Retry succeeds cleanly and persists across reload
    await card.getByRole("button", { name: "Retry" }).click();
    await card.getByText("Saved", { exact: true }).waitFor();

    await page.reload();
    await card.waitFor();
    assert.equal(await card.getByRole("textbox", { name: "Note title" }).inputValue(), "Quota test edit");
  } finally {
    await context.close();
  }
});

test("Inline IME candidates are never persisted before composition commits", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto(fixtureUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
    await seedAndRefresh(page, [NOTE_BASE]);
    const card = page.locator(`article[data-note-id="${NOTE_BASE.id}"]`);
    const title = card.getByRole("textbox", { name: "Note title" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "workspace-settings-trigger"
    );
    await title.focus();
    await page.keyboard.press("End");
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.imeSetComposition", {
      text: "編集中",
      selectionStart: 3,
      selectionEnd: 3,
    });
    assert.equal(await title.inputValue(), "Alpha編集中");
    const saving = card.getByText("Saving…", { exact: true });
    await saving.waitFor();
    // Keep the candidate open beyond the existing 450 ms autosave debounce.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 600)));
    const readStoredTitle = () =>
      page.evaluate(() => window.fixtureBackupControl.getStoredNotes()[0].title);
    assert.equal(await readStoredTitle(), "Alpha");
    assert.equal(await saving.isVisible(), true);

    await cdp.send("Input.insertText", { text: "完成" });
    await card.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await title.inputValue(), "Alpha完成");
    assert.equal(await readStoredTitle(), "Alpha完成");
  } finally {
    await context.close();
  }
});

test("Blurring a clean focused title preserves a newer cross-tab edit", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const first = await context.newPage();
    await first.goto(workspaceUrl);
    await first.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
    await first.getByRole("button", { name: "New note", exact: true }).first().click();
    const firstCard = first.locator("article[data-note-id]");
    await firstCard.getByText("Saved", { exact: true }).waitFor();
    const localTitle = firstCard.getByRole("textbox", { name: "Note title" });

    const second = await context.newPage();
    await second.goto(workspaceUrl);
    const secondCard = second.locator("article[data-note-id]");
    const remoteTitle = secondCard.getByRole("textbox", { name: "Note title" });
    await remoteTitle.waitFor();
    await localTitle.focus();
    await remoteTitle.fill("Confirmed in the other tab");
    await remoteTitle.blur();
    await secondCard.getByText("Saved", { exact: true }).waitFor();
    await first.waitForFunction(
      () => document.querySelector('input[aria-label="Note title"]')?.value === "Confirmed in the other tab"
    );
    assert.equal(await localTitle.evaluate((element) => element === document.activeElement), true);
    assert.equal(await firstCard.getByText("Saving…", { exact: true }).count(), 0);
    await localTitle.blur();
    await first.reload();
    await localTitle.waitFor();
    assert.equal(await localTitle.inputValue(), "Confirmed in the other tab");
  } finally {
    await context.close();
  }
});
