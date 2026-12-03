import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// Chromium regression suite for Note It! Phase 1 Workspace UI:
// navbar logo/Settings dropdown, floating creation toolbar, Canvas & Empty List
// context menus, and scoped native context-menu suppression.
// Uses isolated browser contexts with default IndexedDB and synthetic data only.
const { chromium, devices } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const workspaceUrl = new URL("/workspace", origin).href;
const fixtureUrl = new URL("/notes-backup-fixture", origin).href;

const MARK_NATURAL_WIDTH = 120;
const MARK_NATURAL_HEIGHT = 100;
const MARK_VISIBLE_LEFT_PX = 21;
const MARK_VISIBLE_RIGHT_PX = 96;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
});

function boxesOverlap(a, b, tolerance = 0.5) {
  return (
    a.x < b.x + b.width - tolerance &&
    a.x + a.width > b.x + tolerance &&
    a.y < b.y + b.height - tolerance &&
    a.y + a.height > b.y + tolerance
  );
}

async function getMenuStructure(menuLocator) {
  return menuLocator.evaluate((menu) => {
    const labels = [...menu.querySelectorAll('[data-slot="context-menu-label"], [data-slot="dropdown-menu-label"]')].map(
      (el) => el.textContent?.trim() ?? ""
    );
    const groups = [...menu.querySelectorAll('[data-slot="context-menu-group"], [data-slot="dropdown-menu-group"]')].map(
      (group) =>
        [...group.querySelectorAll('[role="menuitem"]')].map((item) => ({
          text: item.textContent?.trim() ?? "",
          tag: item.tagName.toLowerCase(),
          href: item.getAttribute("href"),
          disabled: item.getAttribute("aria-disabled") === "true" || item.hasAttribute("data-disabled"),
        }))
    );
    const separators = [...menu.querySelectorAll('[data-slot="context-menu-separator"], [data-slot="dropdown-menu-separator"]')].map(
      (sep) => {
        const sr = sep.getBoundingClientRect();
        const mr = menu.getBoundingClientRect();
        return {
          leftGap: sr.left - mr.left,
          rightGap: mr.right - sr.right,
          height: sr.height,
        };
      }
    );
    return { labels, groups, separators };
  });
}

test("desktop & mobile: enlarged cropped workspace logo without navbar growth, tight counter gap, and exact Gear Settings dropdown", async () => {
  for (const vp of [
    { name: "desktop", width: 1280, height: 800, isMobile: false },
    { name: "mobile-360", width: 360, height: 780, isMobile: true },
    { name: "mobile-320", width: 320, height: 600, isMobile: true },
  ]) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.isMobile,
      isMobile: vp.isMobile,
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      const pageErrors = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.goto(workspaceUrl);
      await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

      const header = page.getByTestId("workspace-navbar");
      const headerMetrics = await header.evaluate(
        async (hdr, { natW, visL, visR }) => {
          const hdrRect = hdr.getBoundingClientRect();
          const logoSpan = hdr.querySelector('[data-slot="workspace-brand-logo"]');
          const img = hdr.querySelector('h1 img[alt="Note It!"]');
          if (img && (!img.complete || img.naturalWidth === 0)) {
            await img.decode().catch(() => {});
          }
          const spanRect = logoSpan.getBoundingClientRect();
          const imgRect = img.getBoundingClientRect();
          const dividers = [...hdr.querySelectorAll('[data-testid="workspace-navbar-divider"]')];
          const divider = dividers[0];
          const dividerRect = divider?.getBoundingClientRect();
          const counter = hdr.querySelector('[data-testid="navbar-save-status"]');
          const counterRect = counter.getBoundingClientRect();

          const visLeft = imgRect.left + (visL / natW) * imgRect.width;
          const visRight = imgRect.left + (visR / natW) * imgRect.width;

          return {
            headerHeight: hdrRect.height,
            headerMidY: hdrRect.top + hdrRect.height / 2,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            src: img.getAttribute("src"),
            complete: img.complete,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            imgRatio: imgRect.width / imgRect.height,
            visibleWidth: visRight - visLeft,
            leftError: visLeft - spanRect.left,
            rightOverflow: visRight - spanRect.right,
            dividerCount: dividers.length,
            dividerWidth: dividerRect?.width ?? 0,
            dividerHeight: dividerRect?.height ?? 0,
            dividerMidY: dividerRect ? dividerRect.top + dividerRect.height / 2 : 0,
            dividerBg: divider ? getComputedStyle(divider).backgroundColor : "",
            gapLogoToDivider: dividerRect ? dividerRect.left - visRight : 0,
            gapDividerToCounter: dividerRect ? counterRect.left - dividerRect.right : 0,
            hasOldRefreshBtn: Boolean(hdr.querySelector('button[aria-label="Refresh notes"]')),
            hasOldBackupBtn: Boolean(hdr.querySelector('button[aria-label="Backup & restore"]')),
            hasOldNewNoteBtn: [...hdr.querySelectorAll("button")].some(
              (b) => b.textContent?.trim() === "New note"
            ),
            hasOldColorPill: Boolean(hdr.querySelector('[aria-label="Quick create note by color"]')),
          };
        },
        {
          natW: MARK_NATURAL_WIDTH,
          visL: MARK_VISIBLE_LEFT_PX,
          visR: MARK_VISIBLE_RIGHT_PX,
        }
      );

      assert.equal(headerMetrics.src, "/note-it-favicon.svg");
      assert.equal(headerMetrics.complete, true);
      assert.ok(headerMetrics.naturalWidth > 0 && headerMetrics.naturalHeight > 0);
      assert.ok(
        Math.abs(headerMetrics.naturalWidth / headerMetrics.naturalHeight - MARK_NATURAL_WIDTH / MARK_NATURAL_HEIGHT) < 0.02,
        `${vp.name}: SVG natural ratio unexpected (${headerMetrics.naturalWidth}x${headerMetrics.naturalHeight})`
      );
      assert.ok(
        Math.abs(headerMetrics.imgRatio - MARK_NATURAL_WIDTH / MARK_NATURAL_HEIGHT) < 0.05,
        `${vp.name}: image ratio distorted (${headerMetrics.imgRatio})`
      );
      assert.equal(headerMetrics.headerHeight, vp.isMobile ? 49 : 53, `${vp.name}: navbar height changed`);
      assert.ok(
        headerMetrics.visibleWidth >= 24 && headerMetrics.visibleWidth <= 27,
        `${vp.name}: visible compact logo outside 24-27px target (${headerMetrics.visibleWidth.toFixed(2)}px)`
      );
      assert.ok(Math.abs(headerMetrics.leftError) <= 1.5);
      assert.ok(headerMetrics.rightOverflow <= 1.5);
      assert.equal(headerMetrics.dividerCount, 1, `${vp.name}: expected exactly one navbar divider`);
      if (!vp.isMobile) {
        assert.equal(headerMetrics.dividerWidth, 1, `${vp.name}: divider must be 1px thick`);
        assert.ok(
          headerMetrics.dividerHeight >= 20 && headerMetrics.dividerHeight <= 24,
          `${vp.name}: divider height outside 20-24px (${headerMetrics.dividerHeight}px)`
        );
        assert.ok(
          Math.abs(headerMetrics.dividerMidY - headerMetrics.headerMidY) <= 1.5,
          `${vp.name}: divider not vertically centered`
        );
        assert.notEqual(headerMetrics.dividerBg, "rgba(0, 0, 0, 0)");
        assert.ok(
          headerMetrics.gapLogoToDivider >= 14 && headerMetrics.gapLogoToDivider <= 18,
          `${vp.name}: expected ~16px logo-to-divider gap, got ${headerMetrics.gapLogoToDivider.toFixed(2)}px`
        );
        assert.ok(
          headerMetrics.gapDividerToCounter >= 14 && headerMetrics.gapDividerToCounter <= 18,
          `${vp.name}: expected ~16px divider-to-counter gap, got ${headerMetrics.gapDividerToCounter.toFixed(2)}px`
        );
      } else {
        // On narrow empty workspace, counter is sr-only and save status is idle so divider stays hidden
        assert.equal(headerMetrics.dividerHeight, 0);
      }
      assert.ok(headerMetrics.overflowX <= 1, `${vp.name}: horizontal overflow ${headerMetrics.overflowX}px`);
      assert.equal(headerMetrics.hasOldRefreshBtn, false);
      assert.equal(headerMetrics.hasOldBackupBtn, false);
      assert.equal(headerMetrics.hasOldNewNoteBtn, false);
      assert.equal(headerMetrics.hasOldColorPill, false);

      // Open Gear Settings dropdown and verify exact items, edge-to-edge separator, link semantics, and zero clipping
      const settingsBtn = page.getByTestId("workspace-settings-trigger");
      assert.equal(await settingsBtn.getAttribute("aria-label"), "Settings");
      await settingsBtn.click();

      const settingsMenu = page.getByTestId("workspace-settings-menu");
      await settingsMenu.waitFor();

      const menuBox = await settingsMenu.boundingBox();
      assert.ok(menuBox);
      assert.ok(menuBox.x >= 0, `${vp.name}: settings menu clipped left (${menuBox.x})`);
      assert.ok(
        menuBox.x + menuBox.width <= vp.width + 1,
        `${vp.name}: settings menu clipped right (${menuBox.x + menuBox.width} > ${vp.width})`
      );
      assert.ok(
        menuBox.y + menuBox.height <= vp.height + 1,
        `${vp.name}: settings menu clipped bottom (${menuBox.y + menuBox.height} > ${vp.height})`
      );

      const structure = await getMenuStructure(settingsMenu);
      assert.deepEqual(structure.labels, []);
      assert.deepEqual(structure.groups, [
        [
          { text: "Refresh notes", tag: "div", href: null, disabled: false },
          { text: "Backup & restore", tag: "div", href: null, disabled: false },
        ],
        [],
        [
          { text: "Help & guide", tag: "a", href: "/docs", disabled: false },
          { text: "Back to home", tag: "a", href: "/", disabled: false },
        ],
      ]);
      assert.equal(structure.separators.length, 2);
      for (const sep of structure.separators) {
        assert.ok(
          sep.leftGap <= 2 && sep.rightGap <= 2,
          `${vp.name}: settings separator not edge-to-edge (${JSON.stringify(sep)})`
        );
      }
      assert.equal(await settingsMenu.getByTestId("settings-appearance-control").isVisible(), true);
      assert.equal(
        await settingsMenu.getByRole("menuitemcheckbox", { name: "Off-screen note alerts" }).getAttribute("aria-checked"),
        "true"
      );

      // Verify native link context menu is NOT suppressed on Settings links
      for (const linkName of ["Help & guide", "Back to home"]) {
        const prevented = await settingsMenu
          .getByRole("menuitem", { name: linkName, exact: true })
          .evaluate((el) => {
            const evt = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
            el.dispatchEvent(evt);
            return evt.defaultPrevented;
          });
        assert.equal(prevented, false, `${vp.name}: link "${linkName}" must preserve native context menu`);
      }

      // Dropdown-to-dialog focus return (Backup & restore -> Escape -> Settings button)
      await settingsMenu.getByRole("menuitem", { name: "Backup & restore", exact: true }).click();
      const backupDialog = page.getByRole("dialog", { name: "Backup & restore" });
      await backupDialog.waitFor();
      await page.keyboard.press("Escape");
      await backupDialog.waitFor({ state: "hidden" });
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("data-testid") === "workspace-settings-trigger"
      );

      // Empty-state Restore backup -> Escape returns focus to Restore backup button
      const emptyRestoreBtn = page.getByRole("button", { name: "Restore backup", exact: true });
      await emptyRestoreBtn.click();
      await backupDialog.waitFor();
      await page.keyboard.press("Escape");
      await backupDialog.waitFor({ state: "hidden" });
      await page.waitForFunction(
        () => document.activeElement?.textContent?.trim() === "Restore backup"
      );

      // Create a note so Saved status appears, then verify counter-to-Saved gap (~12px desktop) and narrow divider visibility
      await page.getByRole("button", { name: "New note", exact: true }).first().click();
      await header.getByTestId("navbar-save-status").getByText("Saved").waitFor();
      const savedHeaderMetrics = await header.evaluate((hdr) => {
        const hdrRect = hdr.getBoundingClientRect();
        const divider = hdr.querySelector('[data-testid="workspace-navbar-divider"]');
        const dividerRect = divider.getBoundingClientRect();
        const statusGroup = hdr.querySelector('[data-testid="navbar-save-status"]');
        const countSpan = statusGroup.children[0];
        const savedNode = statusGroup.children[1];
        const countRect = countSpan.getBoundingClientRect();
        const savedRect = savedNode.getBoundingClientRect();
        const layoutGroup = hdr.querySelector('[aria-label="Workspace layout"]');
        const layoutRect = layoutGroup.getBoundingClientRect();
        return {
          headerHeight: hdrRect.height,
          headerMidY: hdrRect.top + hdrRect.height / 2,
          dividerWidth: dividerRect.width,
          dividerHeight: dividerRect.height,
          dividerMidY: dividerRect.top + dividerRect.height / 2,
          counterToSavedGap: savedRect.left - countRect.right,
          savedRight: savedRect.right,
          layoutLeft: layoutRect.left,
        };
      });
      assert.ok(savedHeaderMetrics.headerHeight <= 56);
      assert.equal(savedHeaderMetrics.dividerWidth, 1);
      assert.ok(
        savedHeaderMetrics.dividerHeight >= 20 && savedHeaderMetrics.dividerHeight <= 24,
        `${vp.name}: saved-state divider height outside 20-24px (${savedHeaderMetrics.dividerHeight}px)`
      );
      assert.ok(Math.abs(savedHeaderMetrics.dividerMidY - savedHeaderMetrics.headerMidY) <= 1.5);
      assert.ok(savedHeaderMetrics.savedRight <= savedHeaderMetrics.layoutLeft + 0.5);
      if (!vp.isMobile) {
        assert.ok(
          savedHeaderMetrics.counterToSavedGap >= 10 && savedHeaderMetrics.counterToSavedGap <= 14,
          `${vp.name}: expected ~12px counter-to-Saved gap, got ${savedHeaderMetrics.counterToSavedGap.toFixed(2)}px`
        );
      }

      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  }
});

test("desktop: Settings navigation links navigate to /docs and / and support new-tab modifier clicks", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    // Ctrl+click opens /docs in a new tab while keeping workspace open
    await page.getByTestId("workspace-settings-trigger").click();
    const docsItem = page.getByTestId("workspace-settings-menu").getByRole("menuitem", {
      name: "Help & guide",
      exact: true,
    });
    const [newTab] = await Promise.all([
      context.waitForEvent("page"),
      docsItem.click({ modifiers: ["Control"] }),
    ]);
    await newTab.waitForLoadState("domcontentloaded");
    assert.equal(new URL(newTab.url()).pathname, "/docs");
    await newTab.close();

    // Normal click navigates cleanly to /docs
    await page.goto(workspaceUrl);
    await page.getByTestId("workspace-settings-trigger").click();
    await page
      .getByTestId("workspace-settings-menu")
      .getByRole("menuitem", { name: "Help & guide", exact: true })
      .click();
    await page.waitForURL(new URL("/docs", origin).href);

    // Back to /workspace, then normal click Back to home -> /
    await page.goto(workspaceUrl);
    await page.getByTestId("workspace-settings-trigger").click();
    await page
      .getByTestId("workspace-settings-menu")
      .getByRole("menuitem", { name: "Back to home", exact: true })
      .click();
    await page.waitForURL(origin.href);
  } finally {
    await context.close();
  }
});

test("desktop: floating creation toolbar expanded/collapsed states, all 4 colors, GSAP rapid toggle + focus stability, reduced motion, tooltips, and persistence", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const toolbar = page.getByTestId("note-creation-toolbar");
    const createBtn = page.getByTestId("creation-toolbar-new-note");
    const toggleBtn = page.getByTestId("creation-toolbar-toggle");
    await toolbar.waitFor();

    // Default expanded, centered horizontally, outside canvas camera transform
    assert.equal(await toolbar.getAttribute("data-toolbar-state"), "expanded");
    assert.equal(await toggleBtn.getAttribute("aria-expanded"), "true");
    const expandedBox = await toolbar.boundingBox();
    assert.ok(expandedBox);
    assert.ok(
      Math.abs(expandedBox.x + expandedBox.width / 2 - 640) <= 2,
      `Toolbar not centered: center=${expandedBox.x + expandedBox.width / 2}`
    );

    // Verify full-height dividers in expanded state (2 visible dividers)
    const expandedDividers = await toolbar.evaluate((tb) => {
      const tbRect = tb.getBoundingClientRect();
      return [...tb.querySelectorAll("[data-toolbar-divider]")].map((d) => {
        const r = d.getBoundingClientRect();
        return {
          kind: d.getAttribute("data-toolbar-divider"),
          height: r.height,
          innerHeight: tbRect.height - 2,
        };
      });
    });
    assert.equal(expandedDividers.length, 2);
    for (const div of expandedDividers) {
      assert.ok(div.height >= div.innerHeight - 2, `Divider ${div.kind} not full height`);
    }

    // All 4 color presets + default New note work from the floating toolbar
    for (const color of ["yellow", "peach", "sage", "lavender"]) {
      await toolbar.getByRole("button", { name: `New ${color} note`, exact: true }).click();
      await page.locator(`article[data-note-color="${color}"]`).first().waitFor();
    }
    assert.equal(await page.locator("article[data-note-id]").count(), 4);

    // Verify toolbar stays fixed when canvas pans & zooms (outside camera transform)
    await page.getByRole("button", { name: "Zoom in" }).click();
    const viewport = page.getByTestId("note-canvas-viewport");
    await viewport.focus();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    const boxAfterPan = await toolbar.boundingBox();
    assert.ok(
      Math.abs(boxAfterPan.x - expandedBox.x) <= 1 && Math.abs(boxAfterPan.y - expandedBox.y) <= 1,
      "Toolbar moved with canvas camera transform"
    );

    // Store DOM node identities of create & toggle buttons across collapse/expand
    await page.evaluate(() => {
      window.__createBtnRef = document.querySelector('[data-testid="creation-toolbar-new-note"]');
      window.__toggleBtnRef = document.querySelector('[data-testid="creation-toolbar-toggle"]');
    });

    // Collapse toolbar -> contracts symmetrically, keeps same DOM nodes, hides presets cleanly
    await toggleBtn.focus();
    await toggleBtn.click();
    await page.waitForFunction(() => {
      const tb = document.querySelector('[data-testid="note-creation-toolbar"]');
      const presets = document.querySelector('[data-testid="creation-toolbar-presets"]');
      return (
        tb?.getAttribute("data-toolbar-state") === "collapsed" &&
        presets &&
        getComputedStyle(presets).visibility === "hidden" &&
        presets.getBoundingClientRect().width <= 1
      );
    });

    const collapsedBox = await toolbar.boundingBox();
    assert.ok(collapsedBox);
    assert.ok(collapsedBox.width < expandedBox.width * 0.5, `Collapsed toolbar did not contract (${collapsedBox.width})`);
    assert.ok(
      Math.abs(collapsedBox.x + collapsedBox.width / 2 - 640) <= 2,
      `Collapsed toolbar drifted off-center (${collapsedBox.x + collapsedBox.width / 2})`
    );

    // Same button instances, focus stayed on toggle button, chevron rotated to 180deg
    const collapsedIdentity = await page.evaluate(() => {
      const createEl = document.querySelector('[data-testid="creation-toolbar-new-note"]');
      const toggleEl = document.querySelector('[data-testid="creation-toolbar-toggle"]');
      const chevron = document.querySelector('[data-testid="creation-toolbar-chevron"]');
      const presets = document.querySelector('[data-testid="creation-toolbar-presets"]');
      const presetBtns = [...presets.querySelectorAll("button")];
      return {
        sameCreateNode: createEl === window.__createBtnRef,
        sameToggleNode: toggleEl === window.__toggleBtnRef,
        focusOnToggle: document.activeElement === toggleEl,
        chevronTransform: getComputedStyle(chevron).transform,
        presetsInert: presets.hasAttribute("inert"),
        presetsAriaHidden: presets.getAttribute("aria-hidden"),
        allPresetsDisabled: presetBtns.every((b) => b.disabled && b.tabIndex === -1),
      };
    });
    assert.equal(collapsedIdentity.sameCreateNode, true);
    assert.equal(collapsedIdentity.sameToggleNode, true);
    assert.equal(collapsedIdentity.focusOnToggle, true);
    assert.match(collapsedIdentity.chevronTransform, /matrix\(-1,/);
    assert.equal(collapsedIdentity.presetsInert, true);
    assert.equal(collapsedIdentity.presetsAriaHidden, "true");
    assert.equal(collapsedIdentity.allPresetsDisabled, true);

    // Keyboard Shift+Tab from toggle lands directly on collapsed '+' (skipping hidden presets),
    // exposes its keyboard focus tooltip, Tab skips back to toggle, and click creates a default note
    await page.keyboard.press("Shift+Tab");
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "creation-toolbar-new-note"
    );
    await page.locator('[data-slot="tooltip-content"]', { hasText: "New note" }).waitFor();
    await page.keyboard.press("Tab");
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "creation-toolbar-toggle"
    );
    await createBtn.click();
    assert.equal(await page.locator("article[data-note-id]").count(), 5);

    // Preference persists across Canvas -> List -> Canvas AND across page reload
    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.getByTestId("note-stack-surface").waitFor();
    assert.equal(await toolbar.getAttribute("data-toolbar-state"), "collapsed");

    await page.reload();
    await page.locator("article[data-note-id]").first().waitFor();
    await toolbar.waitFor();
    assert.equal(await toolbar.getAttribute("data-toolbar-state"), "collapsed");
    assert.equal(await toggleBtn.getAttribute("aria-expanded"), "false");
    const reloadedBox = await toolbar.boundingBox();
    assert.ok(reloadedBox.width < expandedBox.width * 0.5);

    // Rapid toggling (5 rapid clicks mid-flight) settles cleanly to expanded with stable focus on toggle
    await toggleBtn.focus();
    for (let i = 0; i < 5; i++) {
      await toggleBtn.click();
      await page.waitForTimeout(45);
    }
    await page.waitForFunction(() => {
      const tb = document.querySelector('[data-testid="note-creation-toolbar"]');
      const presets = document.querySelector('[data-testid="creation-toolbar-presets"]');
      const label = document.querySelector('[data-testid="creation-toolbar-new-note-label"]');
      return (
        tb?.getAttribute("data-toolbar-state") === "expanded" &&
        presets &&
        label &&
        getComputedStyle(presets).visibility === "visible" &&
        presets.style.width === "auto" &&
        label.style.width === "auto"
      );
    });
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
      "creation-toolbar-toggle"
    );
    const settledExpandedBox = await toolbar.boundingBox();
    assert.ok(
      Math.abs(settledExpandedBox.width - expandedBox.width) <= 2,
      `Expected settled width ~${expandedBox.width}, got ${settledExpandedBox.width}`
    );

    // Expanded preference persists across reload
    await page.reload();
    await toolbar.waitFor();
    assert.equal(await toolbar.getAttribute("data-toolbar-state"), "expanded");

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("reduced motion: creation toolbar toggles instantaneously without lingering animation", async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const toolbar = page.getByTestId("note-creation-toolbar");
    const toggleBtn = page.getByTestId("creation-toolbar-toggle");
    const expandedBox = await toolbar.boundingBox();

    await toggleBtn.click();
    const collapsedMetrics = await page.evaluate(() => {
      const presets = document.querySelector('[data-testid="creation-toolbar-presets"]');
      const label = document.querySelector('[data-testid="creation-toolbar-new-note-label"]');
      const chevron = document.querySelector('[data-testid="creation-toolbar-chevron"]');
      return {
        presetsWidth: presets.getBoundingClientRect().width,
        presetsVisibility: getComputedStyle(presets).visibility,
        labelWidth: label.getBoundingClientRect().width,
        chevronTransform: getComputedStyle(chevron).transform,
      };
    });
    assert.equal(collapsedMetrics.presetsWidth, 0);
    assert.equal(collapsedMetrics.presetsVisibility, "hidden");
    assert.equal(collapsedMetrics.labelWidth, 0);
    assert.match(collapsedMetrics.chevronTransform, /matrix\(-1,/);

    await toggleBtn.click();
    const reExpandedBox = await toolbar.boundingBox();
    assert.ok(Math.abs(reExpandedBox.width - expandedBox.width) <= 2);
  } finally {
    await context.close();
  }
});

test("mobile & short-height layout: narrow color presets, zero HUD collisions, unobscured last List item, and accessible empty-state buttons", async () => {
  // 1. Mobile 360x640: color presets exposed at narrow width, last List note scrolls unobscured, Canvas HUD collision-free
  const mobileCtx = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 360, height: 640 },
  });
  try {
    const page = await mobileCtx.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const toolbar = page.getByTestId("note-creation-toolbar");
    await toolbar.waitFor();

    // All 4 color presets are visible and usable at 360px
    for (const color of ["yellow", "peach", "sage", "lavender"]) {
      const btn = toolbar.getByRole("button", { name: `New ${color} note`, exact: true });
      await btn.waitFor({ state: "visible" });
      await btn.click();
    }
    // Create 4 more so the List definitely scrolls beyond 640px height
    const createBtn = page.getByTestId("creation-toolbar-new-note");
    for (let i = 0; i < 4; i++) {
      await createBtn.click();
    }
    await page.locator("article[data-note-id]").nth(7).waitFor();

    // Scroll List to absolute bottom and verify last card sits completely above the floating toolbar
    const viewport = page.getByTestId("note-canvas-viewport");
    await viewport.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const lastCardBox = await page.locator("article[data-note-id]").last().boundingBox();
    const toolbarBoxList = await toolbar.boundingBox();
    assert.ok(lastCardBox && toolbarBoxList);
    assert.ok(
      lastCardBox.y + lastCardBox.height <= toolbarBoxList.y - 4,
      `Last List note bottom (${lastCardBox.y + lastCardBox.height}) obscured by toolbar top (${toolbarBoxList.y})`
    );

    // Switch to Canvas at 360px and 320px: verify ZERO overlap among coords, zoom toolbar, and creation toolbar
    await page.getByRole("button", { name: "Canvas", exact: true }).tap();
    const coords = page.getByTestId("canvas-coords-indicator");
    const zoomBar = page.getByRole("toolbar", { name: "Canvas zoom and navigation controls" });
    await coords.waitFor();
    await zoomBar.waitFor();

    for (const width of [360, 320]) {
      await page.setViewportSize({ width, height: 568 });
      const cBox = await coords.boundingBox();
      const zBox = await zoomBar.boundingBox();
      const tBox = await toolbar.boundingBox();
      assert.ok(cBox && zBox && tBox);
      assert.equal(boxesOverlap(cBox, zBox), false, `Coords & zoom overlapped at ${width}px`);
      assert.equal(boxesOverlap(cBox, tBox), false, `Coords & creation toolbar overlapped at ${width}px`);
      assert.equal(boxesOverlap(zBox, tBox), false, `Zoom & creation toolbar overlapped at ${width}px`);
      assert.ok(tBox.x >= 0 && tBox.x + tBox.width <= width + 1, `Toolbar overflowed at ${width}px`);
    }
  } finally {
    await mobileCtx.close();
  }

  // 2. Short-height empty workspace (desktop 1280x520 & mobile 360x520): empty-state affordances stay unobscured
  for (const vp of [
    { width: 1280, height: 520, isMobile: false },
    { width: 360, height: 520, isMobile: true },
    { width: 360, height: 320, isMobile: true },
    { width: 320, height: 320, isMobile: true },
  ]) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.isMobile,
      isMobile: vp.isMobile,
    });
    try {
      const page = await ctx.newPage();
      page.setDefaultTimeout(8_000);
      await page.goto(workspaceUrl);
      await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

      const toolbarBox = await page.getByTestId("note-creation-toolbar").boundingBox();
      const restoreBtn = page.getByRole("button", { name: "Restore backup", exact: true });
      const restoreBox = await restoreBtn.boundingBox();
      assert.ok(toolbarBox && restoreBox);
      assert.equal(
        boxesOverlap(restoreBox, toolbarBox),
        false,
        `Empty-state Restore backup overlapped creation toolbar at ${vp.width}x${vp.height}`
      );
      await restoreBtn.click({ trial: true });
      await page.getByRole("button", { name: "Canvas", exact: true }).click();
      const zoom = page.getByRole("toolbar", { name: "Canvas zoom and navigation controls" });
      assert.equal(await zoom.count(), 0);
      assert.equal(await page.getByTestId("canvas-coords-indicator").count(), 0);
      assert.deepEqual(await restoreBtn.boundingBox(), restoreBox);
      await restoreBtn.click({ trial: true });

      await page.getByTestId("workspace-empty-state").getByRole("button", { name: "New note", exact: true }).click();
      await zoom.waitFor();
      const dividerHeight = await zoom.locator("span.w-px").evaluate((divider) => ({
        divider: divider.getBoundingClientRect().height,
        interior: divider.parentElement.clientHeight,
      }));
      assert.equal(dividerHeight.divider, dividerHeight.interior);
    } finally {
      await ctx.close();
    }
  }
});

test("320px navbar: a failed create leaves retry and both workspace views usable", async () => {
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 320, height: 568 },
  });
  try {
    const page = await context.newPage();
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
    await page.evaluate(() => {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        const request = add.apply(this, args);
        if (this.name === "notes") {
          IDBObjectStore.prototype.add = add;
          this.transaction.abort();
        }
        return request;
      };
    });

    await page.getByTestId("creation-toolbar-new-note").tap();
    const status = page.getByTestId("navbar-save-status");
    await status.getByText("Not saved", { exact: true }).waitFor();
    const retry = status.getByRole("button", { name: "Retry" });
    const switcher = page.getByRole("group", { name: "Workspace layout" });
    const retryBox = await retry.boundingBox();
    const switcherBox = await switcher.boundingBox();
    assert.ok(retryBox && switcherBox);
    assert.equal(boxesOverlap(retryBox, switcherBox), false);
    await switcher.getByRole("button", { name: "Canvas", exact: true }).click({ trial: true });
    await switcher.getByRole("button", { name: "List", exact: true }).click({ trial: true });
    await retry.tap();
    await status.getByText("Saved", { exact: true }).waitFor();
  } finally {
    await context.close();
  }
});

test("desktop: Canvas background menu exact groups, Empty List menu exact groups, keyboard/focus/collision/isolation, and scoped native suppression", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const viewport = page.getByTestId("note-canvas-viewport");
    const vpBox = await viewport.boundingBox();
    assert.ok(vpBox);

    // 1. Canvas background menu exact groups (no header label, 3 groups separated by 2 separators)
    await page.mouse.click(vpBox.x + 160, vpBox.y + 160, { button: "right" });
    const canvasMenu = page.getByTestId("canvas-context-menu");
    await canvasMenu.waitFor();
    const canvasStructure = await getMenuStructure(canvasMenu);
    assert.deepEqual(canvasStructure.labels, []);
    assert.deepEqual(canvasStructure.groups, [
      [{ text: "New note here", tag: "div", href: null, disabled: false }],
      [
        { text: "Refresh notes", tag: "div", href: null, disabled: false },
      ],
      [{ text: "Switch to List view", tag: "div", href: null, disabled: false }],
    ]);
    assert.equal(canvasStructure.separators.length, 2);

    // Switch to List view via Canvas context menu
    await canvasMenu.getByRole("menuitem", { name: "Switch to List view", exact: true }).click();
    await canvasMenu.waitFor({ state: "hidden" });
    assert.equal(await viewport.getAttribute("data-view-mode"), "stack");

    // 2. Empty List background menu exact groups (no header label, 3 groups separated by 2 separators)
    await page.mouse.click(vpBox.x + 80, vpBox.y + 120, { button: "right" });
    const listMenu = page.getByTestId("list-context-menu");
    await listMenu.waitFor();
    const listStructure = await getMenuStructure(listMenu);
    assert.deepEqual(listStructure.labels, []);
    assert.deepEqual(listStructure.groups, [
      [{ text: "New note", tag: "div", href: null, disabled: false }],
      [{ text: "Refresh notes", tag: "div", href: null, disabled: false }],
      [{ text: "Switch to Canvas view", tag: "div", href: null, disabled: false }],
    ]);
    assert.equal(listStructure.separators.length, 2);

    // Outside click dismisses Empty List menu immediately
    await page.mouse.click(vpBox.x + 40, vpBox.y + 40);
    await listMenu.waitFor({ state: "hidden" });

    // Viewport collision avoidance near bottom-right corner in List mode
    await page.mouse.click(vpBox.x + vpBox.width - 6, vpBox.y + vpBox.height - 6, {
      button: "right",
    });
    await listMenu.waitFor();
    const listMenuBox = await listMenu.boundingBox();
    assert.ok(listMenuBox);
    assert.ok(listMenuBox.x >= 0 && listMenuBox.y >= 0);
    assert.ok(listMenuBox.x + listMenuBox.width <= 1280 + 1);
    assert.ok(listMenuBox.y + listMenuBox.height <= 800 + 1);

    // Empty-state button right-click does NOT open List menu
    await page.mouse.click(vpBox.x + 40, vpBox.y + 40);
    await listMenu.waitFor({ state: "hidden" });
    const emptyNewNoteBtn = page.locator("main").getByRole("button", { name: "New note", exact: true });
    const emptyBtnPrevented = await emptyNewNoteBtn.evaluate((el) => {
      const evt = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      el.dispatchEvent(evt);
      return evt.defaultPrevented;
    });
    assert.equal(emptyBtnPrevented, false);
    assert.equal(await listMenu.count(), 0);

    // Keyboard Shift+F10 on focused List viewport + Escape focus return
    await viewport.focus();
    await page.keyboard.press("Shift+F10");
    await listMenu.waitFor();
    await page.keyboard.press("Escape");
    await listMenu.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "note-canvas-viewport"
    );

    // Create note from List context menu -> verify note menu & text menu are NOT overridden in List mode
    await page.mouse.click(vpBox.x + 80, vpBox.y + 120, { button: "right" });
    await listMenu.waitFor();
    await listMenu.getByRole("menuitem", { name: "New note", exact: true }).click();
    await listMenu.waitFor({ state: "hidden" });

    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();

    // Right-click note header in List -> opens note-context-menu, NOT list-context-menu
    const cardHeaderBox = await card.locator('[data-drag-handle="true"]').boundingBox();
    assert.ok(cardHeaderBox);
    await page.mouse.click(
      cardHeaderBox.x + cardHeaderBox.width / 2,
      cardHeaderBox.y + cardHeaderBox.height / 2,
      { button: "right" }
    );
    await page.getByTestId("note-context-menu").waitFor();
    assert.equal(await listMenu.count(), 0);
    await page.keyboard.press("Escape");
    await page.getByTestId("note-context-menu").waitFor({ state: "hidden" });

    // Right-click note title input in List -> opens text-edit-context-menu, NOT list-context-menu
    const titleBox = await card.getByRole("textbox", { name: "Note title" }).boundingBox();
    assert.ok(titleBox);
    await page.mouse.click(titleBox.x + 12, titleBox.y + 10, { button: "right" });
    await page.getByTestId("text-edit-context-menu").waitFor();
    assert.equal(await listMenu.count(), 0);
    await page.keyboard.press("Escape");
    await page.getByTestId("text-edit-context-menu").waitFor({ state: "hidden" });

    // Right-click empty margin outside card grid in List -> opens list-context-menu -> Switch to Canvas view
    await page.mouse.click(vpBox.x + 40, vpBox.y + 200, { button: "right" });
    await listMenu.waitFor();
    await listMenu.getByRole("menuitem", { name: "Switch to Canvas view", exact: true }).click();
    await listMenu.waitFor({ state: "hidden" });
    assert.equal(await viewport.getAttribute("data-view-mode"), "canvas");

    // 3. Scoped native suppression: ONLY non-interactive navbar & floating toolbar surfaces
    const suppressionChecks = await page.evaluate(() => {
      const dispatchCtx = (el) => {
        const evt = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
        el.dispatchEvent(evt);
        return evt.defaultPrevented;
      };
      const header = document.querySelector('[data-testid="workspace-navbar"]');
      const counter = document.querySelector('[data-testid="navbar-save-status"]');
      const settingsBtn = document.querySelector('[data-testid="workspace-settings-trigger"]');
      const toolbar = document.querySelector('[data-testid="note-creation-toolbar"]');
      const divider = toolbar.querySelector('[data-toolbar-divider="primary"]');
      const toolbarCreateBtn = document.querySelector('[data-testid="creation-toolbar-new-note"]');
      return {
        headerBgSuppressed: dispatchCtx(header),
        counterSuppressed: dispatchCtx(counter),
        settingsBtnSuppressed: dispatchCtx(settingsBtn),
        toolbarBgSuppressed: dispatchCtx(toolbar),
        toolbarDividerSuppressed: dispatchCtx(divider),
        toolbarBtnSuppressed: dispatchCtx(toolbarCreateBtn),
      };
    });
    assert.deepEqual(suppressionChecks, {
      headerBgSuppressed: true,
      counterSuppressed: true,
      settingsBtnSuppressed: false,
      toolbarBgSuppressed: true,
      toolbarDividerSuppressed: true,
      toolbarBtnSuppressed: false,
    });
    // Ensure none of those opened any custom workspace context menu
    assert.equal(await page.getByTestId("canvas-context-menu").count(), 0);
    assert.equal(await page.getByTestId("list-context-menu").count(), 0);
    assert.equal(await page.getByTestId("note-context-menu").count(), 0);

    // 4. Public routes (/ and /docs) preserve native context menus everywhere
    for (const path of ["/", "/docs"]) {
      await page.goto(new URL(path, origin).href);
      const publicChecks = await page.evaluate(() => {
        const dispatchCtx = (el) => {
          const evt = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
          el.dispatchEvent(evt);
          return evt.defaultPrevented;
        };
        const header = document.querySelector("header");
        const main = document.querySelector("main");
        const firstLink = document.querySelector("a[href]");
        return {
          headerSuppressed: header ? dispatchCtx(header) : false,
          mainSuppressed: main ? dispatchCtx(main) : false,
          linkSuppressed: firstLink ? dispatchCtx(firstLink) : false,
        };
      });
      assert.deepEqual(publicChecks, {
        headerSuppressed: false,
        mainSuppressed: false,
        linkSuppressed: false,
      });
    }

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("fixture: Settings and context-menu Refresh notes disable while loading and recover cleanly", async (t) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const res = await page.goto(fixtureUrl);
    if (res?.status() === 404) {
      t.skip("Backup fixture route is only available in the disposable app");
      return;
    }
    assert.ok(res?.ok());
    await page.waitForFunction(() => Boolean(window.fixtureBackupControl));

    // Queue a list gate so Refresh stays in boardStatus="loading"
    const gateId = await page.evaluate(() => window.fixtureBackupControl.queueListGate());
    await page.getByTestId("workspace-settings-trigger").click();
    await page.getByTestId("workspace-settings-menu").getByRole("menuitem", {
      name: "Refresh notes",
      exact: true,
    }).click();

    await page.waitForFunction(
      (id) => window.fixtureBackupControl.getWaitingGateIds().includes(id),
      gateId
    );

    // Settings Refresh item is disabled while loading
    await page.getByTestId("workspace-settings-trigger").click();
    const settingsRefresh = page.getByTestId("workspace-settings-menu").getByRole("menuitem", {
      name: "Refresh notes",
      exact: true,
    });
    assert.equal(await settingsRefresh.getAttribute("aria-disabled"), "true");
    await page.keyboard.press("Escape");

    // Canvas context menu Refresh item is also disabled while loading
    const vpBox = await page.getByTestId("note-canvas-viewport").boundingBox();
    await page.mouse.click(vpBox.x + 120, vpBox.y + 120, { button: "right" });
    const canvasRefresh = page.getByTestId("canvas-context-menu").getByRole("menuitem", {
      name: "Refresh notes",
      exact: true,
    });
    assert.equal(await canvasRefresh.getAttribute("aria-disabled"), "true");
    await page.keyboard.press("Escape");

    await page.evaluate((id) => window.fixtureBackupControl.releaseGate(id), gateId);
    await page.waitForFunction(
      (id) => !window.fixtureBackupControl.getWaitingGateIds().includes(id),
      gateId
    );
  } finally {
    await context.close();
  }
});
