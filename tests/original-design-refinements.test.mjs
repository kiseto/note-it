import assert from "node:assert/strict";
import test, { after, before } from "node:test";

// Chromium regression suite for the five original design refinements.
// Uses isolated browser contexts with synthetic data only (no production storage).
const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");

const WORDMARK_ASSET = {
  naturalW: 2170,
  naturalH: 725,
  visibleLeftPx: 406,
  visibleRightPx: 1762,
};

const COMPACT_MARK_ASSET = {
  naturalW: 120,
  naturalH: 100,
  visibleLeftPx: 21,
  visibleRightPx: 96,
};

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
});

async function measureCardContrastAndRadii(locator) {
  return locator.evaluate((article) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    function compositeCssColors(layers) {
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

    function luminance(rgb) {
      return rgb.slice(0, 3).reduce((sum, val, i) => {
        const p = val / 255;
        const lin = p <= 0.04045 ? p / 12.92 : ((p + 0.055) / 1.055) ** 2.4;
        return sum + lin * [0.2126, 0.7152, 0.0722][i];
      }, 0);
    }

    function contrast(c1, c2) {
      const [dark, bright] = [luminance(c1), luminance(c2)].sort((a, b) => a - b);
      return (bright + 0.05) / (dark + 0.05);
    }

    function effectiveOpacity(el, stopAt) {
      let op = 1;
      let cur = el;
      while (cur && cur !== stopAt) {
        op *= parseFloat(getComputedStyle(cur).opacity || "1");
        cur = cur.parentElement;
      }
      return op;
    }

    const shell =
      parseFloat(getComputedStyle(article).borderTopWidth) > 0
        ? article
        : article.querySelector(":scope > div");
    const shellStyle = getComputedStyle(shell);
    const paperRgb = compositeCssColors([{ color: shellStyle.backgroundColor }]);

    const header = shell.children[0];
    const headerStyle = getComputedStyle(header);
    const statusBtn = header.querySelector('button[aria-label^="Status:"]');
    const statusStyle = getComputedStyle(statusBtn);
    const headerBg = compositeCssColors([
      { color: shellStyle.backgroundColor },
      { color: headerStyle.backgroundColor },
    ]);
    const pillBg = compositeCssColors([
      { color: shellStyle.backgroundColor },
      { color: headerStyle.backgroundColor },
      { color: statusStyle.backgroundColor },
    ]);
    const statusTextFg = compositeCssColors([
      { color: `rgb(${pillBg.join(",")})` },
      { color: statusStyle.color },
    ]);

    const statusIcon = statusBtn.querySelector("svg[data-status-icon]");
    const statusIconColor = statusIcon ? getComputedStyle(statusIcon).color : statusStyle.color;
    const iconFg = compositeCssColors([
      { color: `rgb(${headerBg.join(",")})` },
      { color: statusIconColor },
    ]);
    const checkPath = statusIcon?.querySelector('[data-status-part="check"]');
    const checkContrast = checkPath
      ? contrast(
          compositeCssColors([{ color: getComputedStyle(checkPath).stroke }]),
          iconFg,
        )
      : null;

    const textarea = article.querySelector("textarea");
    const placeholderStyle = getComputedStyle(textarea, "::placeholder");
    const phOpacity = parseFloat(placeholderStyle.opacity || "1") * effectiveOpacity(textarea, shell);
    const phFg = compositeCssColors([
      { color: shellStyle.backgroundColor },
      { color: placeholderStyle.color, opacity: phOpacity },
    ]);

    const children = [...shell.children];
    const hasFooter = children.length >= 3 && !children[children.length - 1].querySelector("textarea");
    const footer = hasFooter ? children[children.length - 1] : null;
    const footerSpans = footer ? [...footer.querySelectorAll("span")].filter((s) => s.textContent?.trim()) : [];
    const footerContrasts = footerSpans.map((span) => {
      const op = effectiveOpacity(span, shell);
      const fg = compositeCssColors([
        { color: shellStyle.backgroundColor },
        { color: getComputedStyle(span).color, opacity: op },
      ]);
      return {
        text: span.textContent.trim(),
        contrast: contrast(fg, paperRgb),
      };
    });

    const outerTopRadius = parseFloat(shellStyle.borderTopLeftRadius);
    const outerBottomRadius = parseFloat(shellStyle.borderBottomLeftRadius);
    const borderWidth = parseFloat(shellStyle.borderTopWidth);
    const headerTopLeft = parseFloat(headerStyle.borderTopLeftRadius);
    const headerTopRight = parseFloat(headerStyle.borderTopRightRadius);
    const footerStyle = footer ? getComputedStyle(footer) : null;
    const footerBottomLeft = footerStyle ? parseFloat(footerStyle.borderBottomLeftRadius) : null;
    const footerBottomRight = footerStyle ? parseFloat(footerStyle.borderBottomRightRadius) : null;

    return {
      placeholderContrast: contrast(phFg, paperRgb),
      statusIconContrast: contrast(iconFg, headerBg),
      statusLabelContrast: contrast(statusTextFg, headerBg),
      statusCheckContrast: checkContrast,
      statusBg: statusStyle.backgroundColor,
      statusBorderWidth: parseFloat(statusStyle.borderTopWidth || "0"),
      statusText: statusBtn.textContent.trim(),
      footerContrasts,
      outerTopRadius,
      outerBottomRadius,
      borderWidth,
      headerTopLeft,
      headerTopRight,
      footerBottomLeft,
      footerBottomRight,
      shellOverflow: shellStyle.overflow,
    };
  });
}

async function measureLogoAlignment(containerLocator, asset = WORDMARK_ASSET) {
  return containerLocator.evaluate(
    async (container, { naturalW, visibleLeftPx, visibleRightPx }) => {
      const img = container.querySelector('img[alt="Note It!"]');
      if (img && (!img.complete || img.naturalWidth === 0)) {
        await img.decode().catch(() => {});
      }
      const containerRect = container.getBoundingClientRect();
      const imgRect = img.getBoundingClientRect();
      const visibleLeft = imgRect.left + (visibleLeftPx / naturalW) * imgRect.width;
      const visibleRight = imgRect.left + (visibleRightPx / naturalW) * imgRect.width;
      const midpointY = containerRect.top + containerRect.height / 2;
      const leftHit = document.elementFromPoint(containerRect.left + 1, midpointY);
      const rightHit = document.elementFromPoint(containerRect.right - 1, midpointY);
      return {
        src: img.getAttribute("src") ?? "",
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        imgWidth: imgRect.width,
        imgHeight: imgRect.height,
        containerLeft: containerRect.left,
        containerRight: containerRect.right,
        containerWidth: containerRect.width,
        containerHeight: containerRect.height,
        visibleLeft,
        visibleRight,
        leftError: visibleLeft - containerRect.left,
        rightOverflow: visibleRight - containerRect.right,
        bothEdgesClickable: container.contains(leftHit) && container.contains(rightHit),
      };
    },
    asset,
  );
}

test("workspace: placeholder, footer, in-progress dot contrast, inner radii, menus, and drag across all 4 colors", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(new URL("/workspace", origin).href);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();

    const colors = ["yellow", "peach", "sage", "lavender"];
    for (const color of colors) {
      await page.getByRole("button", { name: `New ${color} note` }).click();
      const card = page.locator(`article[data-note-color="${color}"]`).first();
      await card.waitFor();
      await card.getByRole("button", { name: "More note actions" }).click();
      await page.locator('[data-slot="dropdown-menu-content"]').getByRole("menuitem", { name: /In progress/ }).click();
      await card.getByText("In progress").waitFor();
      await card.getByText("Saved", { exact: true }).waitFor();
    }

    // Reload so notes render idle timestamp + coordinates in footer
    await page.reload();
    for (const color of colors) {
      await page.locator(`article[data-note-color="${color}"]`).first().waitFor();
    }

    for (const viewLabel of ["Canvas", "List"]) {
      await page.getByRole("button", { name: viewLabel, exact: true }).click();
      for (const color of colors) {
        const card = page.locator(`article[data-note-color="${color}"]`).first();
        const m = await measureCardContrastAndRadii(card);
        assert.equal(m.statusText, "In progress");
        assert.equal(m.statusBg, "rgba(0, 0, 0, 0)");
        assert.equal(m.statusBorderWidth, 0);
        assert.ok(
          m.placeholderContrast >= 4.5,
          `${viewLabel} ${color} body placeholder contrast ${m.placeholderContrast.toFixed(2)} < 4.5`,
        );
        assert.ok(
          m.statusIconContrast >= 4.5,
          `${viewLabel} ${color} status icon contrast ${m.statusIconContrast.toFixed(2)} < 4.5`,
        );
        assert.ok(
          m.statusLabelContrast >= 4.5,
          `${viewLabel} ${color} status label contrast ${m.statusLabelContrast.toFixed(2)} < 4.5`,
        );
        assert.equal(m.footerContrasts.length, 1, `${viewLabel} ${color} expected timestamp only (no coords) in footer`);
        for (const item of m.footerContrasts) {
          assert.ok(
            item.contrast >= 4.5,
            `${viewLabel} ${color} footer "${item.text}" contrast ${item.contrast.toFixed(2)} < 4.5`,
          );
        }

        const expectedInnerTop = m.outerTopRadius - m.borderWidth;
        const expectedInnerBottom = m.outerBottomRadius - m.borderWidth;
        assert.ok(
          Math.abs(m.headerTopLeft - expectedInnerTop) <= 0.25 &&
            Math.abs(m.headerTopRight - expectedInnerTop) <= 0.25,
          `${viewLabel} ${color} header radii (${m.headerTopLeft}, ${m.headerTopRight}) != ${expectedInnerTop}`,
        );
        assert.ok(
          Math.abs(m.footerBottomLeft - expectedInnerBottom) <= 0.25 &&
            Math.abs(m.footerBottomRight - expectedInnerBottom) <= 0.25,
          `${viewLabel} ${color} footer radii (${m.footerBottomLeft}, ${m.footerBottomRight}) != ${expectedInnerBottom}`,
        );
      }
    }

    // Verify action menu, keyboard focus, and canvas drag remain usable
    await page.getByRole("button", { name: "Canvas", exact: true }).click();
    const topCard = page.locator('article[data-note-color="lavender"]').first();
    await topCard.getByRole("button", { name: "More note actions" }).click();
    await page.getByRole("menuitem", { name: "Bring to front" }).click();

    const grip = topCard.locator('button[data-drag-grip="true"]');
    await grip.focus();
    const focusedLabel = await page.locator(":focus").getAttribute("aria-label");
    assert.match(focusedLabel ?? "", /^Move note/);
    assert.equal(await topCard.locator("span.tabular-nums").count(), 0);
    const coordsBefore = await topCard.evaluate((el) => {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return [Math.round(m.m41), Math.round(m.m42)];
    });
    const gripBox = await grip.boundingBox();
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(gripBox.x + gripBox.width / 2 + 50, gripBox.y + gripBox.height / 2 + 30, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(
      ([prevX, prevY]) => {
        const el = document.querySelector('article[data-note-color="lavender"]');
        if (!el) return false;
        const m = new DOMMatrix(getComputedStyle(el).transform);
        return Math.round(m.m41) !== prevX || Math.round(m.m42) !== prevY;
      },
      coordsBefore,
    );
  } finally {
    await context.close();
  }
});

test("landing interactive demo: contrast and derived inner radii in Canvas and List views across all 4 colors", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 840 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(origin.href);

    const preview = page.getByRole("region", { name: "Interactive sticky-note workspace preview" });
    await preview.scrollIntoViewIfNeeded();
    // Add a peach note so all 4 colors exist simultaneously (seeds are yellow, sage, lavender)
    await preview.getByRole("button", { name: "Add peach demo note" }).click();

    const cards = preview.getByRole("article");
    assert.equal(await cards.count(), 4);

    // Clear bodies to expose body placeholders and cycle every card to In progress
    for (let i = 0; i < 4; i++) {
      const card = cards.nth(i);
      await card.getByRole("textbox", { name: "Preview note content" }).fill("");
      const statusBtn = card.locator('button[aria-label^="Status:"]');
      for (let step = 0; step < 3; step++) {
        if ((await statusBtn.textContent())?.trim() === "In progress") break;
        await statusBtn.click();
      }
      assert.equal((await statusBtn.textContent())?.trim(), "In progress");
    }
    // Move pointer off the last clicked status button so hover transition settles before resting measurement
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => {
      const region = document.querySelector('section[aria-label="Interactive sticky-note workspace preview"]');
      if (!region) return false;
      return [...region.querySelectorAll('button[aria-label^="Status:"]')].every(
        (btn) => getComputedStyle(btn).backgroundColor === "rgba(0, 0, 0, 0)",
      );
    });

    // Check Canvas view (header + footer radii, placeholder, footer, unified status icon contrast)
    for (let i = 0; i < 4; i++) {
      const m = await measureCardContrastAndRadii(cards.nth(i));
      assert.equal(m.statusBg, "rgba(0, 0, 0, 0)");
      assert.equal(m.statusBorderWidth, 0);
      assert.ok(m.placeholderContrast >= 4.5, `Demo canvas card ${i} placeholder ${m.placeholderContrast.toFixed(2)}`);
      assert.ok(m.statusIconContrast >= 4.5, `Demo canvas card ${i} status icon ${m.statusIconContrast.toFixed(2)}`);
      assert.equal(m.footerContrasts.length, 1, `Demo canvas card ${i} expected Preview only without footer coords`);
      for (const item of m.footerContrasts) {
        assert.ok(item.contrast >= 4.5, `Demo canvas card ${i} footer "${item.text}" ${item.contrast.toFixed(2)}`);
      }
      const expectedInnerTop = m.outerTopRadius - m.borderWidth;
      const expectedInnerBottom = m.outerBottomRadius - m.borderWidth;
      assert.ok(Math.abs(m.headerTopLeft - expectedInnerTop) <= 0.25);
      assert.ok(Math.abs(m.headerTopRight - expectedInnerTop) <= 0.25);
      assert.ok(Math.abs(m.footerBottomLeft - expectedInnerBottom) <= 0.25);
      assert.ok(Math.abs(m.footerBottomRight - expectedInnerBottom) <= 0.25);
    }

    // Check List view (header radii, placeholder, unified status icon contrast)
    await preview.getByRole("button", { name: "List", exact: true }).click();
    for (let i = 0; i < 4; i++) {
      const m = await measureCardContrastAndRadii(cards.nth(i));
      assert.equal(m.statusBg, "rgba(0, 0, 0, 0)");
      assert.equal(m.statusBorderWidth, 0);
      assert.ok(m.placeholderContrast >= 4.5, `Demo list card ${i} placeholder ${m.placeholderContrast.toFixed(2)}`);
      assert.ok(m.statusIconContrast >= 4.5, `Demo list card ${i} status icon ${m.statusIconContrast.toFixed(2)}`);
      const expectedInnerTop = m.outerTopRadius - m.borderWidth;
      assert.ok(Math.abs(m.headerTopLeft - expectedInnerTop) <= 0.25);
      assert.ok(Math.abs(m.headerTopRight - expectedInnerTop) <= 0.25);
    }
  } finally {
    await context.close();
  }
});

test("note editor dialog: full-width footer on desktop and zero horizontal overflow with scrollable save at 320x600", async () => {
  // Desktop 1280x800 check
  const desktopContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await desktopContext.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(new URL("/workspace", origin).href);
    await page.getByRole("button", { name: "New note", exact: true }).first().click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();
    await card.getByRole("button", { name: "Edit note details and position" }).click();

    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();
    const metrics = await dialog.evaluate((el) => {
      const footer = el.querySelector('[data-slot="dialog-footer"]');
      const d = el.getBoundingClientRect();
      const f = footer.getBoundingClientRect();
      return {
        leftInset: f.left - d.left,
        rightInset: d.right - f.right,
        bottomInset: d.bottom - f.bottom,
        overflowX: el.scrollWidth - el.clientWidth,
      };
    });
    assert.ok(Math.abs(metrics.leftInset) <= 1, `Desktop editor footer leftInset=${metrics.leftInset}`);
    assert.ok(Math.abs(metrics.rightInset) <= 1, `Desktop editor footer rightInset=${metrics.rightInset}`);
    assert.ok(Math.abs(metrics.bottomInset) <= 1, `Desktop editor footer bottomInset=${metrics.bottomInset}`);
    assert.ok(metrics.overflowX <= 1, `Desktop editor horizontal overflow=${metrics.overflowX}`);
  } finally {
    await desktopContext.close();
  }

  // Narrow mobile 320x600 check including long content scrolling, focus, and save
  const mobileContext = await browser.newContext({
    viewport: { width: 320, height: 600 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await mobileContext.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(new URL("/workspace", origin).href);
    await page.getByRole("button", { name: "New note", exact: true }).first().click();
    const card = page.locator("article[data-note-id]").first();
    await card.waitFor();
    await card.getByRole("button", { name: "Edit note details and position" }).click();

    const dialog = page.getByRole("dialog", { name: "Edit note" });
    await dialog.waitFor();

    const longBody = Array.from({ length: 12 }, (_, i) => `Line ${i + 1}: verify scrollable editor on 320px`).join("\n");
    await dialog.locator("#editor-note-title").fill("Narrow title");
    await dialog.locator("#editor-note-content").fill(longBody);

    const mobileMetrics = await dialog.evaluate((el) => {
      const footer = el.querySelector('[data-slot="dialog-footer"]');
      const d = el.getBoundingClientRect();
      const f = footer.getBoundingClientRect();
      return {
        leftInset: f.left - d.left,
        rightInset: d.right - f.right,
        overflowX: el.scrollWidth - el.clientWidth,
        pageOverflowX: document.documentElement.scrollWidth - window.innerWidth,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      };
    });
    assert.ok(Math.abs(mobileMetrics.leftInset) <= 1, `320px editor footer leftInset=${mobileMetrics.leftInset}`);
    assert.ok(Math.abs(mobileMetrics.rightInset) <= 1, `320px editor footer rightInset=${mobileMetrics.rightInset}`);
    assert.ok(mobileMetrics.overflowX <= 1, `320px editor dialog overflowX=${mobileMetrics.overflowX}`);
    assert.ok(mobileMetrics.pageOverflowX <= 1, `320px page overflowX=${mobileMetrics.pageOverflowX}`);
    assert.ok(mobileMetrics.scrollHeight >= mobileMetrics.clientHeight);

    const saveBtn = dialog.getByRole("button", { name: "Save changes" });
    await saveBtn.scrollIntoViewIfNeeded();
    await saveBtn.focus();
    const saveBox = await saveBtn.boundingBox();
    assert.ok(saveBox && saveBox.y >= 0 && saveBox.y + saveBox.height <= 600);
    assert.ok(saveBox.x >= 0 && saveBox.x + saveBox.width <= 320);

    await saveBtn.click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await card.getByRole("textbox", { name: "Note title" }).inputValue(), "Narrow title");
    assert.equal(await card.getByRole("textbox", { name: "Note content" }).inputValue(), longBody);
  } finally {
    await mobileContext.close();
  }
});

test("branding logo: optical alignment, native aspect ratio, focus, navigation, and narrow fit across public and workspace", async () => {
  for (const viewport of [
    { width: 1280, height: 800, label: "desktop" },
    { width: 320, height: 800, label: "mobile" },
  ]) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      hasTouch: viewport.width === 320,
      isMobile: viewport.width === 320,
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      await page.goto(origin.href);

      const headerLink = page.locator("header").getByRole("link", { name: "Note It! home" });
      const headerLogo = await measureLogoAlignment(headerLink, COMPACT_MARK_ASSET);
      assert.equal(headerLogo.src, "/note-it-favicon.svg");
      assert.equal(headerLogo.complete, true);
      assert.ok(headerLogo.naturalWidth > 0 && headerLogo.naturalHeight > 0);
      const compactRatio = COMPACT_MARK_ASSET.naturalW / COMPACT_MARK_ASSET.naturalH;
      const wordmarkRatio = WORDMARK_ASSET.naturalW / WORDMARK_ASSET.naturalH;
      assert.ok(
        Math.abs(headerLogo.naturalWidth / headerLogo.naturalHeight - compactRatio) < 0.02,
        `${viewport.label} public header SVG natural ratio unexpected`,
      );
      assert.ok(
        Math.abs(headerLogo.imgWidth / headerLogo.imgHeight - compactRatio) < 0.08,
        `${viewport.label} public header logo aspect ratio distorted`,
      );
      assert.ok(
        Math.abs(headerLogo.leftError) <= 1.5,
        `${viewport.label} public header visible logo left offset=${headerLogo.leftError.toFixed(2)}px`,
      );
      assert.ok(headerLogo.rightOverflow <= 1.5, `${viewport.label} public header visible logo clipped on right`);
      assert.ok(headerLogo.containerLeft >= 0, `${viewport.label} public header link clipped on left`);
      const headerCrop = await headerLink.locator('[data-slot="brand-mark"][data-brand-mark-fit="tight"]').boundingBox();
      assert.ok(headerCrop);
      assert.equal(headerCrop.height, viewport.width === 320 ? 21 : 26);
      assert.equal(headerLogo.containerWidth, viewport.width === 320 ? 34 : 41);
      assert.equal(headerLogo.containerHeight, viewport.width === 320 ? 36 : 42);
      assert.ok(headerLogo.containerRight >= headerLogo.visibleRight);
      assert.ok(headerLogo.imgHeight > headerCrop.height);
      assert.ok(headerLogo.bothEdgesClickable);

      // Verify focus & last nav link fit inside viewport
      await headerLink.focus();
      assert.equal(await page.locator(":focus").getAttribute("aria-label"), "Note It! home");
      const lastNavLink = page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: /workspace/i });
      const lastNavBox = await lastNavLink.boundingBox();
      assert.ok(lastNavBox && lastNavBox.x + lastNavBox.width <= viewport.width);

      // Footer logo (unchanged wordmark) aligns with its link and the description text below it
      const footerLink = page.locator("footer").getByRole("link", { name: "Note It! home" });
      await footerLink.scrollIntoViewIfNeeded();
      const footerLogo = await measureLogoAlignment(footerLink, WORDMARK_ASSET);
      assert.equal(footerLogo.naturalWidth, WORDMARK_ASSET.naturalW);
      assert.equal(footerLogo.naturalHeight, WORDMARK_ASSET.naturalH);
      assert.ok(Math.abs(footerLogo.imgWidth / footerLogo.imgHeight - wordmarkRatio) < 0.08);
      assert.ok(Math.abs(footerLogo.containerWidth - footerLogo.imgWidth) <= 1);
      assert.ok(Math.abs(footerLogo.containerHeight - footerLogo.imgHeight) <= 1);
      assert.ok(footerLogo.bothEdgesClickable);
      assert.ok(
        Math.abs(footerLogo.leftError) <= 1.5,
        `${viewport.label} public footer visible logo left offset=${footerLogo.leftError.toFixed(2)}px`,
      );
      const footerCopyLeft = await page
        .locator("footer p")
        .first()
        .evaluate((el) => el.getBoundingClientRect().left);
      assert.ok(
        Math.abs(footerLogo.visibleLeft - footerCopyLeft) <= 1.5,
        `${viewport.label} footer logo (${footerLogo.visibleLeft.toFixed(2)}) misaligned with footer text (${footerCopyLeft.toFixed(2)})`,
      );
      if (viewport.width === 1280) {
        assert.ok(
          Math.abs(headerLogo.visibleLeft - footerLogo.visibleLeft) <= 1.5,
          `desktop header logo (${headerLogo.visibleLeft.toFixed(2)}) misaligned with footer grid (${footerLogo.visibleLeft.toFixed(2)})`,
        );
      }

      // Navigate to /docs (shared compact n! navbar) and click logo link back to /
      await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Docs", exact: true }).click();
      await page.waitForURL(new URL("/docs", origin).href);
      const docsLogoLink = page.locator("header").getByRole("link", { name: "Note It! home" });
      const docsLogo = await measureLogoAlignment(docsLogoLink, COMPACT_MARK_ASSET);
      assert.equal(docsLogo.src, "/note-it-favicon.svg");
      assert.equal(docsLogo.complete, true);
      assert.ok(docsLogo.naturalWidth > 0 && docsLogo.naturalHeight > 0);
      assert.ok(Math.abs(docsLogo.naturalWidth / docsLogo.naturalHeight - compactRatio) < 0.02);
      const docsCrop = await docsLogoLink.locator('[data-slot="brand-mark"][data-brand-mark-fit="tight"]').boundingBox();
      assert.ok(docsCrop);
      assert.equal(docsCrop.height, viewport.width === 320 ? 21 : 26);
      assert.equal(docsLogo.containerWidth, viewport.width === 320 ? 34 : 41);
      assert.equal(docsLogo.containerHeight, viewport.width === 320 ? 36 : 42);
      assert.ok(docsLogo.bothEdgesClickable);
      await docsLogoLink.click();
      await page.waitForURL(origin.href);

      // Workspace compact n! mark alignment & aspect ratio
      await page.goto(new URL("/workspace", origin).href);
      await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
      const workspaceHeading = page.locator("header h1");
      const wsLogo = await measureLogoAlignment(workspaceHeading, COMPACT_MARK_ASSET);
      assert.equal(wsLogo.src, "/note-it-favicon.svg");
      assert.equal(wsLogo.complete, true);
      assert.ok(wsLogo.naturalWidth > 0 && wsLogo.naturalHeight > 0);
      assert.ok(Math.abs(wsLogo.naturalWidth / wsLogo.naturalHeight - compactRatio) < 0.02);
      assert.ok(Math.abs(wsLogo.imgWidth / wsLogo.imgHeight - compactRatio) < 0.08);
      assert.ok(
        Math.abs(wsLogo.leftError) <= 1.5,
        `${viewport.label} workspace logo visible left offset=${wsLogo.leftError.toFixed(2)}px`,
      );
      assert.ok(wsLogo.rightOverflow <= 1.5);
    } finally {
      await context.close();
    }
  }
});
