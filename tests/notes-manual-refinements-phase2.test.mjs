import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// Chromium regression suite for Note It! Manual Testing Refinements Phase 2:
// 1. Shared theme defaults (public=system, workspace=dark), persistence across routes & reloads,
//    no flash, no note writes or workspace/store/canvas remount on theme toggle, and portal contrast/palettes.
// 2. Off-screen note alert monochrome theme-aware styling, dismissal surviving pan/zoom/count/view switches
//    without mutating note positions, persistent 'Off-screen note alerts' toggle & re-enable, both nav actions,
//    and one-time bottom-left info toast placement, duration, hover/focus pause, and Open Settings shortcut (desktop & mobile).
// 3. Branded GSAP workspace loader (centered no-panel, compact n! mark, asymmetrical handwritten warm-yellow stroke
//    with rounded caps, GSAP dash drawing, reduced-motion static fallback, clean unmount), fast/slow/error/retry
//    and manual refresh on empty initialized board using deterministic gates only.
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

const NOTE_BASE = {
  id: "40000000-1111-4111-8111-111111111111",
  title: "Phase 2 note",
  content: "Synthetic content for Phase 2 regression.",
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
  createdAt: "2026-12-01T08:00:00.000Z",
  updatedAt: "2026-12-01T08:00:00.000Z",
};

function boxesOverlap(a, b, tolerance = 0.5) {
  return (
    a.x < b.x + b.width - tolerance &&
    a.x + a.width > b.x + tolerance &&
    a.y < b.y + b.height - tolerance &&
    a.y + a.height > b.y + tolerance
  );
}

function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(rgbA, rgbB) {
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Resolves any CSS Color 4 computed color (rgb, oklab, oklch, color-mix, srgb)
 * to [r, g, b] via a 1x1 offscreen canvas inside the page.
 */
async function readResolvedColors(locator, properties = ["backgroundColor", "color"]) {
  return locator.evaluate((el, props) => {
    const style = getComputedStyle(el);
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d");
    const resolve = (value) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return { raw: value, rgb: [r, g, b], alpha: a };
    };
    const out = {};
    for (const prop of props) {
      out[prop] = resolve(style[prop]);
    }
    return out;
  }, properties);
}

async function openSettingsMenu(page) {
  await page.getByTestId("workspace-settings-trigger").click();
  const menu = page.getByTestId("workspace-settings-menu");
  await menu.waitFor();
  return menu;
}

test("1. Theme defaults (public=system, workspace=dark), cross-route & reload persistence, zero remount/writes, and portal/palette contrast", async () => {
  // 1a. With OS colorScheme="light" and NO explicit preference:
  // public routes default to system (light), workspace defaults to dark!
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: "light",
  });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(origin.href);
    const publicSite = page.locator(".public-site");
    await publicSite.waitFor();
    assert.equal(await publicSite.getAttribute("data-public-theme"), "system");
    assert.equal(
      await publicSite.evaluate((el) => getComputedStyle(el).colorScheme),
      "light"
    );
    assert.equal(
      await page.evaluate(() => localStorage.getItem("note-it:theme")),
      null,
      "Visiting public route without clicking theme toggle must not write localStorage"
    );

    // Navigate to /workspace without explicit preference -> preserves dark default
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
    const initialWsTheme = await page.evaluate(() => ({
      workspaceTheme: document.documentElement.dataset.workspaceTheme,
      hasDarkClass: document.documentElement.classList.contains("dark"),
    }));
    const initialBg = await readResolvedColors(page.getByTestId("note-canvas-viewport"), ["backgroundColor"]);
    assert.equal(initialWsTheme.workspaceTheme, "dark");
    assert.equal(initialWsTheme.hasDarkClass, true);
    assert.ok(relativeLuminance(initialBg.backgroundColor.rgb) < 0.08);

    // Create 4 notes (all pastel palettes) and track DOM identity + IndexedDB put count across theme toggle
    for (const color of ["yellow", "peach", "sage", "lavender"]) {
      await page.getByRole("button", { name: `New ${color} note`, exact: true }).click();
      await page.locator(`article[data-note-color="${color}"]`).first().waitFor();
    }
    await page.getByTestId("navbar-save-status").getByText("Saved", { exact: true }).waitFor();

    // Pan camera slightly so we verify canvas state is NOT reset on theme toggle
    const viewport = page.getByTestId("note-canvas-viewport");
    await viewport.focus();
    await page.keyboard.press("ArrowRight");
    const panBeforeToggle = await viewport.getAttribute("data-pan-x");

    await page.evaluate(() => {
      window.__wsViewportEl = document.querySelector('[data-testid="note-canvas-viewport"]');
      window.__wsNoteEl = document.querySelector("article[data-note-id]");
      window.__idbWriteCount = 0;
      const origPut = IDBObjectStore.prototype.put;
      const origAdd = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.put = function (...args) {
        window.__idbWriteCount += 1;
        return origPut.apply(this, args);
      };
      IDBObjectStore.prototype.add = function (...args) {
        window.__idbWriteCount += 1;
        return origAdd.apply(this, args);
      };
    });

    // Switch Appearance to Light inside Settings
    const menu = await openSettingsMenu(page);
    await menu.getByRole("menuitem", { name: "Refresh notes" }).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    const lightSetting = menu.getByRole("menuitemradio", { name: "Light" });
    assert.equal(await lightSetting.evaluate((item) => item === document.activeElement), true);
    await page.keyboard.press("Enter");
    assert.equal(await lightSetting.getAttribute("aria-checked"), "true");

    await page.waitForFunction(
      () =>
        document.documentElement.dataset.workspaceTheme === "light" &&
        !document.documentElement.classList.contains("dark")
    );

    // Verify ZERO remount of viewport or note card, ZERO camera reset, ZERO IndexedDB writes
    const postToggle = await page.evaluate(() => ({
      sameViewport: document.querySelector('[data-testid="note-canvas-viewport"]') === window.__wsViewportEl,
      sameNote: document.querySelector("article[data-note-id]") === window.__wsNoteEl,
      idbWrites: window.__idbWriteCount,
      storedTheme: localStorage.getItem("note-it:theme"),
      logoInk: getComputedStyle(document.querySelector('[data-slot="workspace-brand-logo"] feFlood')).floodColor,
    }));
    const lightBg = await readResolvedColors(viewport, ["backgroundColor"]);
    assert.equal(postToggle.sameViewport, true, "Theme toggle must not remount NoteCanvas");
    assert.equal(postToggle.sameNote, true, "Theme toggle must not remount note cards");
    assert.equal(postToggle.idbWrites, 0, "Theme toggle must not trigger any note writes");
    assert.equal(postToggle.storedTheme, "light");
    assert.equal(postToggle.logoInk, "rgb(24, 24, 27)");
    assert.ok(relativeLuminance(lightBg.backgroundColor.rgb) > 0.8);
    assert.equal(await viewport.getAttribute("data-pan-x"), panBeforeToggle);

    // Verify portal contrast in Light mode once the menu's 100ms transition settles
    await page.waitForFunction(() => {
      const m = document.querySelector('[data-testid="workspace-settings-menu"]');
      return m && getComputedStyle(m).backgroundColor === "rgb(255, 255, 255)";
    });
    const menuContrast = await readResolvedColors(menu);
    assert.ok(
      relativeLuminance(menuContrast.backgroundColor.rgb) > 0.85,
      `Light Settings portal should have light background: ${JSON.stringify(menuContrast)}`
    );
    assert.ok(
      contrastRatio(menuContrast.backgroundColor.rgb, menuContrast.color.rgb) >= 7,
      `Light Settings portal contrast too low: ${JSON.stringify(menuContrast)}`
    );

    // Close settings and verify pastel notes keep distinct light-mode-readable palettes
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });

    const noteCards = page.locator("article[data-note-id] > div");
    assert.equal(await noteCards.count(), 4);
    for (let i = 0; i < 4; i++) {
      const cardColors = await readResolvedColors(noteCards.nth(i));
      assert.ok(
        contrastRatio(cardColors.backgroundColor.rgb, cardColors.color.rgb) >= 7,
        `Pastel note #${i} lost contrast in light mode: ${JSON.stringify(cardColors)}`
      );
    }

    // Open Edit note dialog in Light mode and verify portal contrast
    await page.locator("article[data-note-id]").first().getByRole("button", { name: "Edit note details and position" }).click();
    const editor = page.getByRole("dialog", { name: "Edit note" });
    await editor.waitFor();
    const editorColors = await readResolvedColors(editor);
    assert.ok(relativeLuminance(editorColors.backgroundColor.rgb) > 0.85);
    assert.ok(contrastRatio(editorColors.backgroundColor.rgb, editorColors.color.rgb) >= 7);
    await page.keyboard.press("Escape");
    await editor.waitFor({ state: "hidden" });

    // Capture root mutations from first paint through hydration on a saved Light reload.
    await page.addInitScript(() => {
      window.__workspaceThemeTransitions = [];
      new MutationObserver((records) => {
        window.__workspaceThemeTransitions.push(...records.map((record) => record.oldValue));
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ["data-workspace-theme"],
      });
    });
    await page.reload();
    await page.locator("article[data-note-id]").first().waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.workspaceTheme), "light");
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), false);
    const transitions = await page.evaluate(() => window.__workspaceThemeTransitions);
    assert.ok(transitions.includes("dark"), "Pre-hydration bootstrap should apply the saved Light theme");
    assert.ok(!transitions.slice(transitions.indexOf("light") + 1).includes("dark"),
      `Hydration reverted Light to Dark: ${transitions.join(", ")}`);

    // Navigate to / via Settings -> Back to home: explicit Light preference carries to public routes
    const settings2 = await openSettingsMenu(page);
    await settings2.getByRole("menuitem", { name: "Back to home", exact: true }).click();
    await page.waitForURL(origin.href);
    assert.equal(await page.locator(".public-site").getAttribute("data-public-theme"), "light");

    await page.goto(new URL("/docs", origin).href);
    await page.waitForFunction(() => document.querySelector(".public-site")?.dataset.publicTheme === "light");
    const docsTransitions = await page.evaluate(() => window.__workspaceThemeTransitions);
    assert.ok(docsTransitions.includes("dark"));
    assert.ok(!docsTransitions.slice(docsTransitions.indexOf("light") + 1).includes("dark"),
      `Docs hydration reverted Light to Dark: ${docsTransitions.join(", ")}`);

    // Public Dark toggle carries back into /workspace
    await page.getByRole("button", { name: "Dark theme" }).first().click();
    assert.equal(await page.locator(".public-site").getAttribute("data-public-theme"), "dark");
    await page.goto(workspaceUrl);
    await page.locator("article[data-note-id]").first().waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.workspaceTheme), "dark");
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), true);

    // Back to / and select System -> clears explicit preference; public follows OS light, workspace returns to dark default
    await page.goto(origin.href);
    await page.getByRole("button", { name: "System theme" }).first().click();
    assert.equal(await page.locator(".public-site").getAttribute("data-public-theme"), "system");
    assert.equal(
      await page.locator(".public-site").evaluate((el) => getComputedStyle(el).colorScheme),
      "light"
    );
    assert.equal(await page.evaluate(() => localStorage.getItem("note-it:theme")), null);

    await page.goto(workspaceUrl);
    await page.locator("article[data-note-id]").first().waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.workspaceTheme), "dark");
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), true);

    assert.deepEqual(pageErrors, []);
  } finally {
    await ctx.close();
  }
});

test("2. Off-screen alert monochrome styling, session dismissal across pan/zoom/count/view, persistent Settings toggle, nav actions, and one-time bottom-left toast", async () => {
  // 2a. Desktop flow (Light + Dark)
  const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await desktopCtx.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(fixtureUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Seed 2 notes: one far off-screen at (120, 120), one near center at (1900, 1900)
    await page.evaluate((base) => {
      window.fixtureBackupControl.seedNotes([
        { ...base, id: "40000000-1111-4111-8111-111111111111", title: "Far note", x: 120, y: 120, zIndex: 1 },
        { ...base, id: "40000000-2222-4222-8222-222222222222", title: "Center note", x: 1900, y: 1900, zIndex: 2 },
      ]);
    }, NOTE_BASE);
    const sMenu = await openSettingsMenu(page);
    await sMenu.getByRole("menuitem", { name: "Refresh notes", exact: true }).click();

    const alert = page.getByTestId("offscreen-notes-alert");
    await alert.waitFor();
    assert.match(await alert.textContent(), /1 note is outside the current view\./);

    // Verify monochrome theme-aware surface (no amber/yellow tint) and no icons inside Bring into view / Switch to list
    const alertAudit = await alert.evaluate((el) => {
      const bringBtn = [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Bring into view");
      const listBtn = [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Switch to list");
      return {
        bringHasSvg: Boolean(bringBtn?.querySelector("svg")),
        listHasSvg: Boolean(listBtn?.querySelector("svg")),
      };
    });
    const alertColors = await readResolvedColors(alert);
    assert.equal(alertAudit.bringHasSvg, false);
    assert.equal(alertAudit.listHasSvg, false);
    const [r, g, b] = alertColors.backgroundColor.rgb;
    assert.ok(
      Math.abs(r - b) <= 15 && Math.abs(g - b) <= 15,
      `Expected monochrome alert bg, got ${JSON.stringify(alertColors.backgroundColor)}`
    );

    // Dismiss alert -> never mutates note positions, shows one-time bottom-left info toast
    const storedBeforeDismiss = await page.evaluate(() => window.fixtureBackupControl.getStoredNotes());
    await alert.getByTestId("offscreen-alert-dismiss").click();
    await alert.waitFor({ state: "hidden" });

    const storedAfterDismiss = await page.evaluate(() => window.fixtureBackupControl.getStoredNotes());
    assert.deepEqual(
      storedAfterDismiss.map((n) => [n.id, n.x, n.y]),
      storedBeforeDismiss.map((n) => [n.id, n.x, n.y]),
      "Dismissing off-screen alert must never mutate note positions"
    );

    // Verify compact bottom-left toast content, icons, and placement above coordinate indicator without collisions
    const toast = page.getByTestId("workspace-info-toast");
    await toast.waitFor();
    assert.match(await toast.textContent(), /Alert dismissed/);
    assert.match(await toast.textContent(), /You can turn off these alerts in Settings\./);
    const openSettingsAction = toast.getByTestId("workspace-toast-open-settings");
    assert.equal(await openSettingsAction.textContent(), "Open Settings");
    assert.equal(await openSettingsAction.locator("svg").count(), 1);
    assert.equal(await toast.getByTestId("workspace-toast-close").locator("svg").count(), 1);

    const [toastBox, coordsBox, toolbarBox, zoomBox] = await Promise.all([
      toast.boundingBox(),
      page.getByTestId("canvas-coords-indicator").boundingBox(),
      page.getByTestId("note-creation-toolbar").boundingBox(),
      page.getByRole("toolbar", { name: "Canvas zoom and navigation controls" }).boundingBox(),
    ]);
    assert.ok(toastBox && coordsBox && toolbarBox && zoomBox);
    assert.ok(toastBox.y + toastBox.height <= coordsBox.y - 4, "Toast must sit above coordinate indicator");
    assert.equal(boxesOverlap(toastBox, coordsBox), false);
    assert.equal(boxesOverlap(toastBox, toolbarBox), false);
    assert.equal(boxesOverlap(toastBox, zoomBox), false);

    // Hovering pauses the 5-second auto-dismiss timer; clicking Open Settings opens controlled Settings & focuses preference
    await toast.hover();
    await page.waitForTimeout(300);
    assert.equal(await toast.isVisible(), true);

    await openSettingsAction.click();
    await toast.waitFor({ state: "hidden" });
    const openedSettings = page.getByTestId("workspace-settings-menu");
    await openedSettings.waitFor();
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "settings-offscreen-alerts-toggle"
    );
    const prefToggle = openedSettings.getByTestId("settings-offscreen-alerts-toggle");
    assert.equal(await prefToggle.getAttribute("aria-checked"), "true");

    // Close Settings, verify dismissal survives panning, zoom, off-screen count changes, and Canvas <-> List switches
    await page.keyboard.press("Escape");
    await openedSettings.waitFor({ state: "hidden" });

    const viewport = page.getByTestId("note-canvas-viewport");
    await viewport.focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press("Shift+ArrowRight");
    await page.getByRole("button", { name: "Zoom in" }).click();
    assert.equal(await alert.count(), 0, "Dismissed alert must stay hidden after panning & zooming");

    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.getByTestId("note-stack-surface").waitFor();
    await page.getByRole("button", { name: "Canvas", exact: true }).click();
    assert.equal(await alert.count(), 0, "Dismissed alert must survive Canvas <-> List switch");

    // Toggle Off-screen note alerts OFF then back ON -> re-enabling clears temporary dismissal & immediately shows alert
    const menuToggle = await openSettingsMenu(page);
    const toggleItem = menuToggle.getByTestId("settings-offscreen-alerts-toggle");
    await toggleItem.click();
    assert.equal(await toggleItem.getAttribute("aria-checked"), "false");
    assert.equal(await alert.count(), 0);
    await toggleItem.click();
    assert.equal(await toggleItem.getAttribute("aria-checked"), "true");
    await page.keyboard.press("Escape");
    await alert.waitFor();

    // Dismissing a second time in the SAME workspace session must NOT show the one-time toast again
    await alert.getByTestId("offscreen-alert-dismiss").click();
    await alert.waitFor({ state: "hidden" });
    await page.waitForTimeout(200);
    assert.equal(await page.getByTestId("workspace-info-toast").count(), 0);

    const otherTab = await desktopCtx.newPage();
    await otherTab.goto(workspaceUrl);
    await otherTab.evaluate(() => localStorage.setItem("note-it:offscreen-note-alerts", "0"));
    const crossTabMenu = await openSettingsMenu(page);
    const crossTabToggle = crossTabMenu.getByTestId("settings-offscreen-alerts-toggle");
    await page.waitForFunction((item) => item.getAttribute("aria-checked") === "false", await crossTabToggle.elementHandle());
    await otherTab.evaluate(() => localStorage.setItem("note-it:offscreen-note-alerts", "1"));
    await page.waitForFunction((item) => item.getAttribute("aria-checked") === "true", await crossTabToggle.elementHandle());
    await page.keyboard.press("Escape");
    await alert.waitFor();
    await otherTab.close();

    // Disable preference persistently -> survives reload and keeps alert hidden
    const menuDisable = await openSettingsMenu(page);
    await menuDisable.getByTestId("settings-offscreen-alerts-toggle").click();
    assert.equal(await menuDisable.getByTestId("settings-offscreen-alerts-toggle").getAttribute("aria-checked"), "false");
    await page.keyboard.press("Escape");

    // Reload with seeded off-screen note -> preference stays disabled, alert stays hidden
    await page.addInitScript((base) => {
      window.__fixtureInitOptions = {
        seedNotes: [{ ...base, x: 120, y: 120 }],
      };
    }, NOTE_BASE);
    await page.reload();
    await page.locator("article[data-note-id]").first().waitFor();
    assert.equal(await page.getByTestId("offscreen-notes-alert").count(), 0);

    // Re-enable in Settings -> alert reappears -> verify both existing navigation actions work
    const menuReenable = await openSettingsMenu(page);
    await menuReenable.getByTestId("settings-offscreen-alerts-toggle").click();
    assert.equal(await menuReenable.getByTestId("settings-offscreen-alerts-toggle").getAttribute("aria-checked"), "true");
    await page.keyboard.press("Escape");
    await alert.waitFor();

    // Action 1: Switch to list
    await alert.getByRole("button", { name: "Switch to list", exact: true }).click();
    await page.getByTestId("note-stack-surface").waitFor();
    await page.getByRole("button", { name: "Canvas", exact: true }).click();
    await alert.waitFor();

    // Action 2: Bring into view moves the off-screen note into viewport and clears the alert
    await alert.getByRole("button", { name: "Bring into view", exact: true }).click();
    await alert.waitFor({ state: "hidden" });
    const afterBring = await page.evaluate(() => window.fixtureBackupControl.getStoredNotes()[0]);
    assert.ok(afterBring.x > 1000 && afterBring.y > 1000, "Bring into view should move note into visible camera bounds");

    assert.deepEqual(pageErrors, []);
  } finally {
    await desktopCtx.close();
  }

  // 2b. Toast auto-dismiss (~5s) with keyboard focus pause + mobile short-viewport collision check (Light theme)
  const mobileCtx = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 360, height: 520 },
  });
  try {
    const page = await mobileCtx.newPage();
    page.setDefaultTimeout(10_000);
    await page.addInitScript((base) => {
      localStorage.setItem("note-it:theme", "light");
      window.__fixtureInitOptions = {
        seedNotes: [{ ...base, x: 100, y: 100 }],
      };
    }, NOTE_BASE);

    await page.goto(fixtureUrl);
    await page.locator("article[data-note-id]").first().waitFor();
    // Switch mobile to Canvas to trigger off-screen alert
    await page.getByRole("button", { name: "Canvas", exact: true }).tap();
    const alert = page.getByTestId("offscreen-notes-alert");
    await alert.waitFor();

    await alert.getByTestId("offscreen-alert-dismiss").tap();
    const toast = page.getByTestId("workspace-info-toast");
    await toast.waitFor();

    // Verify ZERO collision with navbar, coords indicator, zoom HUD, or creation toolbar on 360x520 mobile
    const [tBox, navBox, cBox, zBox, tbBox] = await Promise.all([
      toast.boundingBox(),
      page.getByTestId("workspace-navbar").boundingBox(),
      page.getByTestId("canvas-coords-indicator").boundingBox(),
      page.getByRole("toolbar", { name: "Canvas zoom and navigation controls" }).boundingBox(),
      page.getByTestId("note-creation-toolbar").boundingBox(),
    ]);
    assert.ok(tBox && navBox && cBox && zBox && tbBox);
    assert.ok(tBox.x >= 0 && tBox.x + tBox.width <= 361);
    assert.equal(boxesOverlap(tBox, navBox), false, "Mobile toast overlapped navbar");
    assert.equal(boxesOverlap(tBox, cBox), false, "Mobile toast overlapped coords");
    assert.equal(boxesOverlap(tBox, zBox), false, "Mobile toast overlapped zoom HUD");
    assert.equal(boxesOverlap(tBox, tbBox), false, "Mobile toast overlapped creation toolbar");

    // Verify Light theme contrast on toast
    const toastColors = await readResolvedColors(toast);
    assert.ok(relativeLuminance(toastColors.backgroundColor.rgb) > 0.85);
    assert.ok(contrastRatio(toastColors.backgroundColor.rgb, toastColors.color.rgb) >= 7);

    // Verify Close button dismisses toast immediately
    await toast.getByTestId("workspace-toast-close").tap();
    await toast.waitFor({ state: "hidden" });
  } finally {
    await mobileCtx.close();
  }

  // 2c. Deterministic toast duration (~5s) & keyboard focus pause/resume
  const timerCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await timerCtx.newPage();
    page.setDefaultTimeout(12_000);
    await page.addInitScript((base) => {
      window.__fixtureInitOptions = {
        seedNotes: [{ ...base, x: 100, y: 100 }],
      };
    }, NOTE_BASE);

    await page.goto(fixtureUrl);
    const alert = page.getByTestId("offscreen-notes-alert");
    await alert.waitFor();
    await alert.getByTestId("offscreen-alert-dismiss").click();
    const toast = page.getByTestId("workspace-info-toast");
    await toast.waitFor();

    // Keyboard focus via F6 (Base UI toast viewport shortcut) pauses auto-dismiss past 5s
    await page.keyboard.press("F6");
    await page.waitForTimeout(5300);
    assert.equal(await toast.isVisible(), true, "Toast must remain open while keyboard-focused");

    // Move focus away -> timer resumes and auto-dismisses within ~5.5s
    await page.getByTestId("note-canvas-viewport").focus();
    await toast.waitFor({ state: "hidden", timeout: 7_000 });
  } finally {
    await timerCtx.close();
  }
});

test("3. Branded GSAP workspace loader: slow/fast/error/retry, empty-board manual refresh, SVG stroke shape, reduced motion, and clean unmount", async () => {
  // 3a. Slow initial load (controlled gate): verify centered no-panel loader, n! mark, asymmetrical handwritten stroke, GSAP dash progress, and immediate removal on release
  const slowCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await slowCtx.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      window.__fixtureInitOptions = { holdInitialList: true };
    });
    await page.goto(fixtureUrl);

    await page.waitForFunction(() => Boolean(window.fixtureBackupControl));
    const loader = page.getByTestId("workspace-loader");
    await loader.waitFor();
    assert.equal(await page.getByTestId("workspace-empty-state").count(), 0);
    assert.equal(await loader.getAttribute("data-loader-motion"), "animated");
    assert.match(await loader.textContent(), /Loading your workspace…/);
    assert.doesNotMatch(await loader.textContent(), /\d+%/, "Loader must not show fabricated percentages");

    // Verify centered no-panel layout, compact approved n! asset, and single horizontal asymmetrical warm-yellow stroke with rounded caps
    const loaderMetrics = await loader.evaluate(() => {
      const mainRect = document.querySelector('[data-testid="workspace-loader"]').getBoundingClientRect();
      const statusBox = document.querySelector('[data-testid="workspace-loader"] [role="status"]');
      const statusStyle = getComputedStyle(statusBox);
      const statusRect = statusBox.getBoundingClientRect();
      const logoImg = document.querySelector('[data-testid="workspace-loader-logo"] img');
      const svg = document.querySelector('[data-testid="workspace-loader-stroke-svg"]');
      const paths = [...svg.querySelectorAll("path")];
      const path = paths[0];
      const pathStyle = getComputedStyle(path);
      const totalLen = path.getTotalLength();
      const pt = (frac) => {
        const p = path.getPointAtLength(totalLen * frac);
        return { x: p.x, y: p.y };
      };
      const pStart = pt(0);
      const pCrest = pt(0.34);
      const pDip = pt(0.72);
      const pEnd = pt(1);
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = pathStyle.stroke;
      ctx.fillRect(0, 0, 1, 1);
      const strokeRgb = [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      return {
        centerDeltaX: Math.abs((statusRect.left + statusRect.width / 2) - (mainRect.left + mainRect.width / 2)),
        centerDeltaY: Math.abs((statusRect.top + statusRect.height / 2) - (mainRect.top + mainRect.height / 2)),
        panelBg: statusStyle.backgroundColor,
        panelBorder: statusStyle.borderTopWidth,
        logoSrc: logoImg?.getAttribute("src"),
        pathCount: paths.length,
        logoBottom: logoImg.closest('[data-slot="workspace-brand-logo"]').getBoundingClientRect().bottom,
        labelTop: statusBox.querySelector("p").getBoundingClientRect().top,
        labelBottom: statusBox.querySelector("p").getBoundingClientRect().bottom,
        strokeTop: svg.getBoundingClientRect().top,
        stroke: pathStyle.stroke,
        strokeRgb,
        linecap: pathStyle.strokeLinecap,
        dasharray: pathStyle.strokeDasharray,
        initialOffset: parseFloat(pathStyle.strokeDashoffset),
        width: path.getBoundingClientRect().width,
        height: path.getBoundingClientRect().height,
        pStart,
        pCrest,
        pDip,
        pEnd,
      };
    });

    assert.ok(loaderMetrics.centerDeltaX <= 2, "Loader must be horizontally centered");
    assert.ok(loaderMetrics.centerDeltaY <= 2, "Loader must be vertically centered");
    assert.equal(loaderMetrics.panelBg, "rgba(0, 0, 0, 0)", "Loader must be no-panel (transparent background)");
    assert.equal(loaderMetrics.panelBorder, "0px", "Loader must have no panel border");
    assert.equal(loaderMetrics.logoSrc, "/note-it-favicon.svg");
    assert.equal(loaderMetrics.pathCount, 1);
    assert.ok(loaderMetrics.logoBottom < loaderMetrics.labelTop);
    assert.ok(loaderMetrics.labelBottom < loaderMetrics.strokeTop);
    assert.equal(loaderMetrics.linecap, "round");
    assert.ok(loaderMetrics.width > loaderMetrics.height * 4, "Stroke must be clearly horizontal");
    // Starts low (high Y) -> rises to crest (low Y) -> descends to dip (high Y) -> gentle rising sweep (lower Y than dip)
    assert.ok(loaderMetrics.pStart.y > loaderMetrics.pCrest.y + 6, "Stroke must start low and rise to a crest");
    assert.ok(loaderMetrics.pDip.y > loaderMetrics.pCrest.y + 6, "Stroke must descend from crest into a dip");
    assert.ok(loaderMetrics.pEnd.y < loaderMetrics.pDip.y - 3, "Stroke must end in a gentle rising sweep");
    const [sr, sg, sb] = loaderMetrics.strokeRgb;
    assert.ok(sr > 200 && sg > 160 && sr - sb > 60, `Expected warm yellow stroke, got ${loaderMetrics.stroke}`);
    assert.notEqual(loaderMetrics.dasharray, "none", "Animated loader must use SVG stroke-dasharray");

    // Confirm GSAP actually animates strokeDashoffset over time
    const offsetChanged = await page.waitForFunction((startVal) => {
      const p = document.querySelector('[data-testid="workspace-loader-stroke-path"]');
      if (!p) return false;
      const curr = parseFloat(getComputedStyle(p).strokeDashoffset);
      return Number.isFinite(curr) && Math.abs(curr - startVal) > 5;
    }, loaderMetrics.initialOffset);
    assert.ok(offsetChanged);

    const strokeElement = await page.getByTestId("workspace-loader-stroke-path").elementHandle();
    // Release initial list gate -> loader unmounts immediately and empty workspace renders
    await page.waitForFunction(() => window.fixtureBackupControl?.getWaitingGateIds().length === 1);
    const gateId = await page.evaluate(() => window.fixtureBackupControl.getWaitingGateIds()[0]);
    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), gateId);
    await loader.waitFor({ state: "hidden" });
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    assert.deepEqual(await strokeElement.evaluate((node) => ({
      connected: node.isConnected,
      dashArray: node.style.strokeDasharray,
      dashOffset: node.style.strokeDashoffset,
    })), { connected: false, dashArray: "", dashOffset: "" });
    await strokeElement.dispose();

    // Manual Refresh on an EMPTY initialized board must NOT mount the full workspace loader
    const refreshGateId = await page.evaluate(() => window.fixtureBackupControl.queueListGate());
    const menu = await openSettingsMenu(page);
    await menu.getByRole("menuitem", { name: "Refresh notes", exact: true }).click();
    await page.waitForFunction(
      (id) => window.fixtureBackupControl.getWaitingGateIds().includes(id),
      refreshGateId
    );
    assert.equal(await page.getByTestId("workspace-loader").count(), 0, "Manual refresh on empty board must NOT mount full loader");
    assert.equal(await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).isVisible(), true);
    await page.getByTestId("navbar-refreshing-status").waitFor();

    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), refreshGateId);
    await page.getByTestId("navbar-refreshing-status").waitFor({ state: "hidden" });
    assert.equal(await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).isVisible(), true);
    assert.deepEqual(pageErrors, []);
  } finally {
    await slowCtx.close();
  }

  // 3b. Reduced motion: loader renders full static stroke with no dash animation
  const reducedCtx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  try {
    const page = await reducedCtx.newPage();
    page.setDefaultTimeout(10_000);
    await page.addInitScript(() => {
      localStorage.setItem("note-it:theme", "light");
      window.__fixtureInitOptions = { holdInitialList: true };
    });
    await page.goto(fixtureUrl);
    await page.waitForFunction(() => Boolean(window.fixtureBackupControl));
    const loader = page.getByTestId("workspace-loader");
    await loader.waitFor();
    assert.equal(await page.getByTestId("workspace-empty-state").count(), 0);
    assert.equal(await loader.getAttribute("data-loader-motion"), "reduced");

    const staticCheck = await loader.evaluate(() => {
      const path = document.querySelector('[data-testid="workspace-loader-stroke-path"]');
      const s = getComputedStyle(path);
      return {
        dasharray: s.strokeDasharray,
        dashoffset: parseFloat(s.strokeDashoffset),
        workspaceTheme: document.documentElement.dataset.workspaceTheme,
        logoInk: getComputedStyle(document.querySelector('[data-testid="workspace-loader-logo"] feFlood')).floodColor,
      };
    });
    assert.equal(staticCheck.dasharray, "none");
    assert.equal(staticCheck.dashoffset, 0);
    assert.equal(staticCheck.workspaceTheme, "light");
    assert.equal(staticCheck.logoInk, "rgb(24, 24, 27)");

    await page.waitForFunction(() => window.fixtureBackupControl?.getWaitingGateIds().length === 1);
    const gateId = await page.evaluate(() => window.fixtureBackupControl.getWaitingGateIds()[0]);
    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), gateId);
    await loader.waitFor({ state: "hidden" });
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
  } finally {
    await reducedCtx.close();
  }

  // 3c. Initial load failure -> loader immediately unmounts -> Could not load your notes -> Retry does NOT remount full loader -> recovers cleanly
  const errorCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await errorCtx.newPage();
    page.setDefaultTimeout(10_000);
    await page.addInitScript(() => {
      window.__fixtureInitOptions = { failInitialList: "Synthetic initial failure" };
    });
    await page.goto(fixtureUrl);
    await page.getByRole("heading", { name: "Could not load your notes" }).waitFor();
    assert.equal(await page.getByTestId("workspace-loader").count(), 0);
    assert.equal(await page.getByTestId("workspace-empty-state").count(), 0);
    assert.equal(await page.getByTestId("canvas-coords-indicator").count(), 0);

    // Queue a gate on Try again -> stays on error screen (no full loader), then recovers to empty workspace
    const retryGateId = await page.evaluate(() => window.fixtureBackupControl.queueListGate());
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.waitForFunction(
      (id) => window.fixtureBackupControl.getWaitingGateIds().includes(id),
      retryGateId
    );
    assert.equal(await page.getByTestId("workspace-loader").count(), 0, "Retry must not remount full loader");
    assert.equal(await page.getByRole("heading", { name: "Could not load your notes" }).isVisible(), true);
    assert.equal(await page.getByRole("button", { name: "Try again", exact: true }).isDisabled(), true);

    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), retryGateId);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
  } finally {
    await errorCtx.close();
  }
});
