import assert from "node:assert/strict";
import test, { after, before } from "node:test";

const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => { await browser?.close(); });

test("public navigation and preview leave the workspace and notes storage untouched until opened", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => {
    window.indexedDbOpens = [];
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, ...args) {
      window.indexedDbOpens.push(name);
      return open.call(this, name, ...args);
    };
  });

  try {
    const page = await context.newPage();
    const github = "https://github.com/kiseto/note-it";
    const externalLinks = () => page.locator('a[target="_blank"]').evaluateAll(
      (links) => [...new Set(links.map((link) => link.href))].sort(),
    );
    const storageRequests = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path === "/workspace" || path.startsWith("/api/")) storageRequests.push(path);
    });

    await page.goto(origin.href);
    assert.deepEqual(await externalLinks(), [github, github + "#local-setup"]);
    await page.keyboard.press("Tab");
    assert.equal(await page.locator(":focus").textContent(), "Skip to content");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator(":focus").evaluate((element) => element.tagName), "MAIN");

    // Ownership guide links point to the right /docs anchors without triggering workspace prefetch
    for (const hash of ["#storage-and-offline", "#backup-and-restore", "#self-hosting"]) {
      assert.ok(await page.locator(`a[href="/docs${hash}"]`).first().isVisible());
    }
    await page.locator('[data-demo-kind="list-view"]').scrollIntoViewIfNeeded();
    await page.locator('[data-demo-kind="list-view"][data-demo-list-state="running"]').waitFor();
    await page.locator("[data-closing-cta]").scrollIntoViewIfNeeded();
    await page.locator("[data-closing-cta]").hover();

    const preview = page.getByRole("region", { name: "Interactive sticky-note workspace preview" });
    await preview.scrollIntoViewIfNeeded();

    // Preview toolbar omits the redundant "Interactive preview" and "N notes · In-memory only" labels
    const toolbar = preview.locator("[data-preview-toolbar]");
    const toolbarText = (await toolbar.textContent()) ?? "";
    assert.doesNotMatch(toolbarText, /Interactive preview/i);
    assert.doesNotMatch(toolbarText, /\d+\s+notes?\s*·\s*In-memory only/i);
    assert.doesNotMatch(toolbarText, /In-memory only/i);
    assert.equal(await toolbar.locator(".w-px").count(), 0);
    await preview.getByText(/This preview runs only in page memory\./i).waitFor({ state: "visible" });

    await preview.getByRole("button", { name: "List", exact: true }).click();
    await preview.getByRole("textbox", { name: "Preview note title" }).first().fill("Transient synthetic edit");
    await preview.getByRole("button", { name: "Canvas", exact: true }).click();
    assert.equal(await preview.getByRole("textbox", { name: "Preview note title" }).first().inputValue(), "Transient synthetic edit");
    const editedCard = preview.getByRole("article", { name: "Preview note: Transient synthetic edit" });
    const grip = editedCard.getByRole("button", { name: /^Move preview note/ });
    await grip.scrollIntoViewIfNeeded();
    const originalPosition = await editedCard.boundingBox();
    await grip.press("ArrowRight");
    assert.ok((await editedCard.boundingBox()).x > originalPosition.x);

    const gripBounds = await grip.boundingBox();
    const gripCenter = { x: gripBounds.x + gripBounds.width / 2, y: gripBounds.y + gripBounds.height / 2 };
    await page.mouse.move(gripCenter.x, gripCenter.y);
    await page.mouse.down();
    await page.mouse.move(gripCenter.x, gripCenter.y + 35, { steps: 4 });
    await page.mouse.up();
    assert.ok((await editedCard.boundingBox()).y > originalPosition.y);
    await preview.getByRole("button", { name: "Reset preview notes" }).click();
    assert.equal(await preview.getByRole("textbox", { name: "Preview note title" }).first().inputValue(), "Morning priorities");
    await page.getByRole("button", { name: "Light theme" }).first().click();

    const nav = page.getByRole("navigation", { name: "Primary navigation" });
    await nav.getByRole("link", { name: "Docs", exact: true }).click();
    await page.waitForURL(new URL("/docs", origin).href);
    assert.deepEqual(await externalLinks(), [
      github,
      github + "#backup-and-restore",
      github + "#local-setup",
      github + "#optional-postgresql",
    ]);
    assert.equal(await nav.getByRole("link", { name: "Docs", exact: true }).getAttribute("aria-current"), "page");
    assert.equal(await page.locator(".public-site").getAttribute("data-public-theme"), "light");
    await page.locator('a[href="#backup-and-restore"]').filter({ visible: true }).first().click();
    await page.waitForURL(new URL("/docs#backup-and-restore", origin).href);
    await nav.getByRole("link", { name: "Open workspace" }).hover();
    assert.deepEqual(await page.evaluate(() => window.indexedDbOpens), []);
    assert.deepEqual(storageRequests, []);

    await nav.getByRole("link", { name: "Open workspace" }).click();
    await page.waitForURL(new URL("/workspace", origin).href);
    await page.getByText("Your workspace is clear").waitFor();
    assert.ok((await page.evaluate(() => window.indexedDbOpens)).includes("note-it"));
    assert.deepEqual(storageRequests, ["/workspace"]);
  } finally {
    await context.close();
  }
});

for (const width of [320, 800]) {
  test(`public pages fit a ${width}px viewport and respect reduced motion`, async () => {
    const context = await browser.newContext({
      viewport: { width, height: 800 },
      colorScheme: "light",
      reducedMotion: "reduce",
      hasTouch: width === 320,
      isMobile: width === 320,
    });
    try {
      const page = await context.newPage();
      const preview = page.getByRole("region", { name: "Interactive sticky-note workspace preview" });
      await page.goto(origin.href);
      const expectedView = width === 320 ? "List" : "Canvas";
      await preview.getByRole("button", { name: expectedView, exact: true, pressed: true }).waitFor();
      const header = page.getByRole("navigation", { name: "Primary navigation" });
      const workspaceLink = header.getByRole("link", { name: /workspace/i });
      const workspaceBounds = await workspaceLink.boundingBox();
      assert.ok(workspaceBounds && workspaceBounds.x + workspaceBounds.width <= width);
      assert.equal(await page.locator(".public-site").evaluate((element) => getComputedStyle(element).colorScheme), "light");
      await page.getByRole("button", { name: "Dark theme" }).filter({ visible: true }).click();
      assert.equal(await page.locator(".public-site").evaluate((element) => getComputedStyle(element).colorScheme), "dark");

      const headline = page.getByRole("heading", { name: "A calm sticky-note canvas that stays on your device." });
      assert.equal(await headline.locator(".public-blur-word").first().evaluate((word) => getComputedStyle(word).animationName), "none");

      // ClickSpark stays silent on add under reduced motion
      const sparkRoot = preview.locator("[data-click-spark]");
      await preview.getByRole("button", { name: "New note", exact: true }).click();
      assert.equal(await sparkRoot.getAttribute("data-click-spark-count"), "0");
      await preview.getByRole("button", { name: "Reset preview notes" }).click();

      // Open editorial feature showcase keeps all 4 demonstrations legible with zero motion under reduced motion
      assert.equal(await page.locator("[data-magic-bento], [data-magic-bento-card]").count(), 0);
      const showcase = page.locator("[data-feature-showcase]");
      await showcase.scrollIntoViewIfNeeded();
      const featureItems = showcase.locator("[data-feature-item]");
      assert.equal(await featureItems.count(), 4);
      const reducedFeatureStyles = await showcase.locator(".public-animated-content").evaluateAll((elements) =>
        elements.map((el) => {
          const style = getComputedStyle(el);
          const visual = el.querySelector(".public-feature-visual");
          const visualStyle = visual ? getComputedStyle(visual) : null;
          return {
            animationName: style.animationName,
            opacity: style.opacity,
            transform: style.transform,
            visualAnimationName: visualStyle?.animationName ?? null,
            visualOpacity: visualStyle?.opacity ?? null,
          };
        })
      );
      assert.ok(
        reducedFeatureStyles.every(
          (entry) =>
            entry.animationName === "none" &&
            entry.opacity === "1" &&
            entry.transform === "none" &&
            entry.visualAnimationName === "none" &&
            entry.visualOpacity === "1"
        )
      );
      const reducedDemoParts = await showcase
        .locator(
          '[data-demo-canvas-world], [data-demo-canvas-note="peach"], [data-demo-canvas-note="yellow"], [data-demo-list-note="yellow"], [data-demo-list-note="peach"], [data-demo-list-note="sage"], [data-demo-save-spinner], [data-demo-save-step="saved"], [data-demo-backup-file], [data-demo-backup-stat="to-add"], [data-demo-backup-footer]'
        )
        .evaluateAll((elements) =>
          elements.map((el) => {
            const style = getComputedStyle(el);
            return {
              animationName: style.animationName,
              opacity: style.opacity,
              transform: style.transform,
              activeAnimations: el.getAnimations().filter((a) => !(a instanceof CSSTransition)).length,
            };
          })
        );
      assert.equal(reducedDemoParts.length, 11);
      assert.ok(
        reducedDemoParts.every(
          (part) =>
            part.animationName === "none" &&
            part.opacity === "1" &&
            part.transform === "none" &&
            part.activeAnimations === 0
        )
      );
      const reducedList = await showcase.locator('[data-demo-kind="list-view"]').evaluate((board) => {
        const cursor = board.querySelector("[data-demo-list-cursor]");
        return {
          state: board.getAttribute("data-demo-list-state"),
          phase: board.getAttribute("data-demo-phase"),
          view: board.getAttribute("data-demo-view"),
          cursorMode: cursor?.getAttribute("data-demo-cursor-mode"),
          cursorOpacity: cursor ? getComputedStyle(cursor).opacity : null,
          yellowBody: board.querySelector("[data-demo-list-body-text]")?.textContent,
          yellowStatus: board.querySelector("[data-demo-status-badge]")?.getAttribute("data-demo-status-badge"),
          boardCursor: getComputedStyle(board).cursor,
        };
      });
      assert.equal(reducedList.state, "static");
      assert.equal(reducedList.phase, "static");
      assert.equal(reducedList.view, "list");
      assert.equal(reducedList.cursorMode, "hidden");
      assert.equal(reducedList.cursorOpacity, "0");
      assert.equal(reducedList.yellowBody, "Draft agenda");
      assert.equal(reducedList.yellowStatus, "todo");
      assert.notEqual(reducedList.boardCursor, "none");
      const reducedCanvas = await showcase.locator('[data-demo-kind="freeform-canvas"]').evaluate((board) => {
        const cursor = board.querySelector("[data-demo-canvas-cursor]");
        return {
          state: board.getAttribute("data-demo-canvas-state"),
          phase: board.getAttribute("data-demo-phase"),
          cursorMode: cursor?.getAttribute("data-demo-cursor-mode"),
          cursorOpacity: cursor ? getComputedStyle(cursor).opacity : null,
          hudX: board.querySelector("[data-demo-hud-x]")?.textContent,
          hudY: board.querySelector("[data-demo-hud-y]")?.textContent,
          hudZoom: board.querySelector("[data-demo-hud-zoom]")?.textContent,
          boardCursor: getComputedStyle(board).cursor,
        };
      });
      assert.equal(reducedCanvas.state, "static");
      assert.equal(reducedCanvas.phase, "static");
      assert.equal(reducedCanvas.cursorMode, "hidden");
      assert.equal(reducedCanvas.cursorOpacity, "0");
      assert.equal(reducedCanvas.hudX, "2048");
      assert.equal(reducedCanvas.hudY, "2048");
      assert.equal(reducedCanvas.hudZoom, "100%");
      assert.notEqual(reducedCanvas.boardCursor, "none");
      assert.equal(
        await showcase.locator('[data-feature-visual] :is(button, a[href], input, textarea, select, [tabindex])').count(),
        0
      );
      assert.equal(await page.locator("[data-demo-motion-toggle]").count(), 0);
      const reducedStagePlaybacks = await showcase
        .locator("[data-demo-stage]")
        .evaluateAll((stages) => stages.map((el) => el.getAttribute("data-demo-playback")));
      assert.deepEqual(reducedStagePlaybacks, [null, null, null, null]);

      // AnimatedContent & refined Stack respect reduced motion without peeking rear text
      const stackSection = page.locator('section[aria-labelledby="stack-heading"]');
      const sectionReveal = stackSection.locator(".public-animated-content");
      await page.getByRole("heading", { name: /Big ideas\./i }).scrollIntoViewIfNeeded();
      await stackSection.locator(".public-animated-content[data-revealed]").waitFor();
      assert.equal(await sectionReveal.evaluate((section) => getComputedStyle(section).animationName), "none");

      const stack = page.locator(".public-note-stack");
      const next = stack.getByRole("button", { name: "Next example note" });
      if (width === 320) await next.tap();
      else await next.press("Enter");
      const activeNote = stack.locator('[data-depth="0"]');
      assert.match(await activeNote.textContent(), /Kitchen shelf project/);
      await activeNote.getByText("Kitchen shelf project").waitFor({ state: "visible" });
      await stack.getByText("Weekend errands").waitFor({ state: "hidden" });

      // ScrollReveal headline stays crisp at full opacity with no blur under reduced motion
      const ownershipHeading = page.locator("#ownership-heading");
      await ownershipHeading.scrollIntoViewIfNeeded();
      const firstPieceStyle = await ownershipHeading.locator("[data-piece]").first().evaluate((el) => {
        const s = getComputedStyle(el);
        return { opacity: s.opacity, filter: s.filter, transform: s.transform };
      });
      assert.equal(firstPieceStyle.opacity, "1");
      assert.equal(firstPieceStyle.filter, "none");
      assert.equal(firstPieceStyle.transform, "none");

      // Closing StickerPeel uses static fallback and Magnet stays stationary under reduced motion
      const closingCta = page.locator("[data-closing-cta]");
      await closingCta.scrollIntoViewIfNeeded();
      assert.equal(await page.locator("[data-sticker-peel]").getAttribute("data-sticker-mode"), "static");
      assert.equal(await page.locator("[data-sticker-fallback]").evaluate((el) => getComputedStyle(el).opacity), "1");
      if (width === 800) {
        const ctaBox = await closingCta.boundingBox();
        await page.mouse.move(ctaBox.x + ctaBox.width / 2 + 12, ctaBox.y + ctaBox.height / 2 + 6);
        assert.equal(await page.locator("[data-magnet]").getAttribute("data-magnet-active"), null);
        assert.equal(await page.locator("[data-magnet-inner]").evaluate((el) => getComputedStyle(el).transform), "none");
      }

      // Seamless 24px lattice phase alignment & zero landing dividers hold at narrow and tablet widths
      const landingLayout = await page.evaluate(() => {
        const site = document.querySelector(".public-site");
        const hero = document.querySelector("[data-landing-hero]");
        const footer = document.querySelector("footer");
        const siteStyle = getComputedStyle(site);
        const heroOffset = hero.getBoundingClientRect().top - site.getBoundingClientRect().top;
        const bgPosY = parseFloat(siteStyle.backgroundPositionY);
        return {
          siteBgSize: siteStyle.backgroundSize,
          phaseDeltaY: ((heroOffset - bgPosY) % 24 + 24) % 24,
          footerBorderTop: getComputedStyle(footer).borderTopWidth,
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      assert.equal(landingLayout.siteBgSize, "24px 24px");
      assert.ok(Math.min(landingLayout.phaseDeltaY, 24 - landingLayout.phaseDeltaY) < 0.5);
      assert.equal(landingLayout.footerBorderTop, "0px");
      assert.equal(landingLayout.overflow, false);

      await header.getByRole("link", { name: "Docs", exact: true }).click();
      await page.waitForURL(new URL("/docs", origin).href);
      await page.getByText("Jump to a section", { exact: true }).click();
      await page.getByRole("link", { name: "Keyboard & mobile controls" }).filter({ visible: true }).click();
      await page.waitForURL(new URL("/docs#controls", origin).href);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.equal(await page.locator(".public-site").evaluate((el) => getComputedStyle(el).backgroundImage), "none");
      assert.equal(await page.locator("footer").evaluate((el) => getComputedStyle(el).borderTopWidth), "1px");

      // Navigating back from /docs to / via client link restores the continuous landing backdrop
      await page.getByRole("link", { name: "Note It! home" }).first().click();
      await page.waitForURL(origin.href);
      assert.match(await page.locator(".public-site").evaluate((el) => getComputedStyle(el).backgroundImage), /radial-gradient/);
      assert.equal(await page.locator("footer").evaluate((el) => getComputedStyle(el).borderTopWidth), "0px");
    } finally {
      await context.close();
    }
  });
}

test("landing animations respond to the pointer and scroll, and the note stack supports keyboard and swipe", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 840 } });
  try {
    const page = await context.newPage();
    await page.goto(origin.href);

    const headline = page.getByRole("heading", { name: "A calm sticky-note canvas that stays on your device." });
    const words = await headline.locator(".public-blur-word").evaluateAll((elements) => elements.map((word) => {
      const style = getComputedStyle(word);
      return { animation: style.animationName, delay: parseFloat(style.animationDelay) };
    }));
    assert.equal(words.length, 9);
    assert.ok(words.every((word, index) => word.animation === "public-blur-in" && (index === 0 || word.delay > words[index - 1].delay)));

    const grid = page.locator(".public-dot-grid");
    // DotGrid sets the canvas backing size when its pointer listener is ready.
    await page.waitForFunction(() => document.querySelector(".public-dot-grid")?.width > 300);
    const hasActiveDots = () => grid.evaluate((canvas) => {
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.some((value, index) => index % 4 === 3 && value > 40);
    });
    assert.equal(await hasActiveDots(), false);
    await page.mouse.move(102, 165);
    await page.waitForFunction(() => {
      const canvas = document.querySelector(".public-dot-grid");
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.some((value, index) => index % 4 === 3 && value > 40);
    });
    const transform = await grid.evaluate((canvas) => canvas.style.transform);
    await page.mouse.move(180, 240);
    await page.waitForFunction((value) => document.querySelector(".public-dot-grid").style.transform !== value, transform);

    // Moving the pointer below the hero seam fades DotGrid out (pointer effect stays confined to hero)
    const featuresHeading = page.locator("#features-heading");
    await featuresHeading.scrollIntoViewIfNeeded();
    const headingBox = await featuresHeading.boundingBox();
    await page.mouse.move(headingBox.x + 24, headingBox.y + 12);
    await page.waitForFunction(() => {
      const canvas = document.querySelector(".public-dot-grid");
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      return !pixels.some((value, index) => index % 4 === 3 && value > 10);
    });

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(120, 180);
    await page.waitForFunction(() => {
      const canvas = document.querySelector(".public-dot-grid");
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.some((value, index) => index % 4 === 3 && value > 40);
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => {
      const canvas = document.querySelector(".public-dot-grid");
      return !canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean);
    });
    assert.equal(await hasActiveDots(), false);
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // Feature showcase rows reveal with restrained staggered entrance animation on scroll
    const firstFeatureReveal = page.locator("[data-feature-showcase] .public-animated-content").first();
    await page.locator('[data-feature-item="freeform-canvas"]').scrollIntoViewIfNeeded();
    await page.locator("[data-feature-showcase] .public-animated-content[data-revealed]").first().waitFor();
    const featureMotion = await firstFeatureReveal.evaluate((el) => {
      const style = getComputedStyle(el);
      const visual = el.querySelector(".public-feature-visual");
      const visualStyle = getComputedStyle(visual);
      return {
        rowAnim: style.animationName,
        rowIterations: style.animationIterationCount,
        visualAnim: visualStyle.animationName,
        visualDelay: parseFloat(visualStyle.animationDelay),
        visualIterations: visualStyle.animationIterationCount,
      };
    });
    assert.equal(featureMotion.rowAnim, "public-content-in");
    assert.equal(featureMotion.rowIterations, "1");
    assert.equal(featureMotion.visualAnim, "public-feature-visual-in");
    assert.ok(featureMotion.visualDelay > 0);
    assert.equal(featureMotion.visualIterations, "1");

    const stackSection = page.locator('section[aria-labelledby="stack-heading"]');
    const reveal = stackSection.locator(".public-animated-content");
    assert.equal(await reveal.getAttribute("data-revealed"), null);
    await page.getByRole("heading", { name: /Big ideas\./i }).scrollIntoViewIfNeeded();
    await stackSection.locator(".public-animated-content[data-revealed]").waitFor();
    assert.equal(await reveal.evaluate((element) => getComputedStyle(element).animationName), "public-content-in");

    const stack = page.locator(".public-note-stack");
    const activeNote = stack.locator('[data-depth="0"]');
    const next = stack.getByRole("button", { name: "Next example note" });
    assert.match(await activeNote.textContent(), /Weekend errands/);
    await next.press("ArrowRight");
    assert.match(await activeNote.textContent(), /Kitchen shelf project/);
    await next.press("ArrowLeft");
    assert.match(await activeNote.textContent(), /Weekend errands/);
    await next.scrollIntoViewIfNeeded();
    const bounds = await next.boundingBox();
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(bounds.x + bounds.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2 - 65, y, { steps: 4 });
    await page.mouse.up();
    assert.match(await activeNote.textContent(), /Kitchen shelf project/);

    // Explicit deck controls also cycle cleanly
    await page.getByRole("button", { name: "Cycle to next example note" }).click();
    assert.match(await activeNote.textContent(), /Ideas to come back to/);
    await page.getByRole("button", { name: "Previous example note" }).click();
    assert.match(await activeNote.textContent(), /Kitchen shelf project/);
  } finally {
    await context.close();
  }
});

for (const colorScheme of ["dark", "light"]) {
  test(`open editorial features, seamless 24px dotted backdrop, and divider-free landing sections render cleanly in ${colorScheme} theme`, async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 840 }, colorScheme });
    try {
      const page = await context.newPage();
      await page.goto(origin.href);
      await page.locator("[data-demo-motion-toggle]").waitFor({ state: "visible" });

      // Magic Bento has been completely removed
      assert.equal(await page.locator("[data-magic-bento], [data-magic-bento-card]").count(), 0);

      const showcase = page.locator("[data-feature-showcase]");
      await showcase.scrollIntoViewIfNeeded();
      const items = showcase.locator("[data-feature-item]");
      assert.equal(await items.count(), 4);

      const canvasItem = showcase.locator('[data-feature-item="freeform-canvas"]');
      const listItem = showcase.locator('[data-feature-item="list-view"]');
      const saveItem = showcase.locator('[data-feature-item="save-feedback"]');
      const backupItem = showcase.locator('[data-feature-item="backup-restore"]');

      // Verify open editorial alternating desktop composition without outer card chrome
      const itemGeometry = await items.evaluateAll((elements) =>
        elements.map((el) => {
          const style = getComputedStyle(el);
          const headingBox = el.querySelector("h3").getBoundingClientRect();
          const visualBox = el.querySelector("[data-feature-visual]").getBoundingClientRect();
          return {
            id: el.getAttribute("data-feature-item"),
            bg: style.backgroundColor,
            borderTop: style.borderTopWidth,
            borderBottom: style.borderBottomWidth,
            headingX: headingBox.x,
            visualX: visualBox.x,
          };
        })
      );
      for (const [index, entry] of itemGeometry.entries()) {
        assert.equal(entry.bg, "rgba(0, 0, 0, 0)", `${entry.id} should sit openly on the canvas without outer card fill`);
        assert.equal(entry.borderTop, "0px");
        assert.equal(entry.borderBottom, "0px");
        if (index % 2 === 0) {
          assert.ok(entry.headingX < entry.visualX, `Expected copy left of visual on row ${index}`);
        } else {
          assert.ok(entry.visualX < entry.headingX, `Expected visual left of copy on row ${index}`);
        }
      }

      // Verify Freeform Canvas & List View both use matching ~30/70 (and 70/30) desktop tracks with identical stage geometry
      const prominentRowMetrics = await showcase.evaluate((root) => {
        const measureRow = (id, demoKind) => {
          const item = root.querySelector(`[data-feature-item="${id}"]`);
          const copyBox = item.querySelector("[data-feature-copy]").getBoundingClientRect();
          const visualBox = item.querySelector("[data-feature-visual]").getBoundingClientRect();
          const board = item.querySelector(`[data-demo-kind="${demoKind}"]`);
          const boardBox = board.getBoundingClientRect();
          const boardStyle = getComputedStyle(board);
          const totalTracks = copyBox.width + visualBox.width;
          return {
            copyShare: copyBox.width / totalTracks,
            visualShare: visualBox.width / totalTracks,
            boardWidth: boardBox.width,
            boardHeight: boardBox.height,
            borderRadius: boardStyle.borderRadius,
            borderWidth: boardStyle.borderTopWidth,
            boxShadow: boardStyle.boxShadow,
            boardCursor: boardStyle.cursor,
          };
        };
        const saveBoardBox = root.querySelector('[data-demo-kind="save-feedback"]').getBoundingClientRect();
        return {
          canvas: measureRow("freeform-canvas", "freeform-canvas"),
          list: measureRow("list-view", "list-view"),
          saveBoardHeight: saveBoardBox.height,
        };
      });
      for (const [label, metrics] of [
        ["freeform-canvas", prominentRowMetrics.canvas],
        ["list-view", prominentRowMetrics.list],
      ]) {
        assert.ok(
          metrics.copyShare >= 0.27 && metrics.copyShare <= 0.33,
          `${label}: Expected ~30% desktop copy track, got ${(metrics.copyShare * 100).toFixed(1)}%`
        );
        assert.ok(
          metrics.visualShare >= 0.67 && metrics.visualShare <= 0.73,
          `${label}: Expected ~70% desktop visual track, got ${(metrics.visualShare * 100).toFixed(1)}%`
        );
        assert.ok(metrics.boardWidth >= 700, `${label}: Expected prominent width >= 700px, got ${metrics.boardWidth}`);
        assert.ok(metrics.boardHeight >= 400, `${label}: Expected prominent height >= 400px, got ${metrics.boardHeight}`);
        assert.notEqual(metrics.boardCursor, "none");
      }
      assert.ok(
        Math.abs(prominentRowMetrics.list.boardWidth - prominentRowMetrics.canvas.boardWidth) <= 1,
        `List width (${prominentRowMetrics.list.boardWidth}) must match Canvas width (${prominentRowMetrics.canvas.boardWidth})`
      );
      assert.ok(
        Math.abs(prominentRowMetrics.list.boardHeight - prominentRowMetrics.canvas.boardHeight) <= 1,
        `List height (${prominentRowMetrics.list.boardHeight}) must match Canvas height (${prominentRowMetrics.canvas.boardHeight})`
      );
      assert.equal(prominentRowMetrics.list.borderRadius, prominentRowMetrics.canvas.borderRadius);
      assert.equal(prominentRowMetrics.list.borderWidth, prominentRowMetrics.canvas.borderWidth);
      assert.equal(prominentRowMetrics.list.boxShadow, prominentRowMetrics.canvas.boxShadow);
      assert.ok(prominentRowMetrics.saveBoardHeight <= 260, "Save feedback demo height should remain unchanged");

      // Verify accurate product demonstration content
      assert.match(await canvasItem.textContent(), /Freeform canvas/);
      assert.match(await canvasItem.textContent(), /2048/);
      assert.match(await listItem.textContent(), /List view/);
      assert.match(await listItem.textContent(), /From scattered thoughts to a clear list/);
      assert.match(await listItem.textContent(), /Switch between a freeform canvas and an organized list without losing your notes or their original positions\./);
      assert.match(await listItem.textContent(), /In progress/);
      assert.match(await saveItem.textContent(), /Saving…/);
      assert.match(await saveItem.textContent(), /Saved/);
      assert.match(await saveItem.textContent(), /Try again/);
      assert.match(await backupItem.textContent(), /note-it-backup-2026-12-01\.json/);
      assert.match(await backupItem.textContent(), /Additive/);

      // Verify heading and body contrast >= 4.5:1 directly against the landing canvas background
      const contrast = await items.evaluateAll((elements) => {
        function channels(rgb) {
          return rgb.match(/[\d.]+/g).map(Number);
        }
        function luminance(rgb) {
          return rgb.slice(0, 3).reduce((result, value, index) => {
            const proportion = value / 255;
            const linear = proportion <= 0.04045 ? proportion / 12.92 : ((proportion + 0.055) / 1.055) ** 2.4;
            return result + linear * [0.2126, 0.7152, 0.0722][index];
          }, 0);
        }
        function ratio(a, b) {
          const [dark, bright] = [luminance(a), luminance(b)].sort((x, y) => x - y);
          return (bright + 0.05) / (dark + 0.05);
        }
        const pageBg = channels(getComputedStyle(document.querySelector(".public-site")).backgroundColor);
        return elements.map((el) => {
          const heading = channels(getComputedStyle(el.querySelector("h3")).color);
          const body = channels(getComputedStyle(el.querySelector("[data-feature-description]")).color);
          return { heading: ratio(pageBg, heading), body: ratio(pageBg, body) };
        });
      });
      assert.ok(
        contrast.every((entry) => entry.heading >= 4.5 && entry.body >= 4.5),
        `Insufficient feature contrast in ${colorScheme}: ${JSON.stringify(contrast)}`
      );

      // Verify no horizontal dividers between landing sections or above footer, while navbar border remains
      const backdropAndDividers = await page.evaluate(() => {
        const site = document.querySelector(".public-site");
        const header = document.querySelector("header");
        const hero = document.querySelector("[data-landing-hero]");
        const heroDots = document.querySelector("[data-landing-hero-dots]");
        const ownershipGrid = document.querySelector("[data-ownership-grid]");
        const footer = document.querySelector("footer");
        const sections = [...document.querySelectorAll("main[data-landing-page] > section")];

        const siteStyle = getComputedStyle(site);
        const heroDotsStyle = getComputedStyle(heroDots);
        const siteRect = site.getBoundingClientRect();
        const heroRect = hero.getBoundingClientRect();
        const bgPosX = parseFloat(siteStyle.backgroundPositionX);
        const bgPosY = parseFloat(siteStyle.backgroundPositionY);

        return {
          headerBorderBottom: getComputedStyle(header).borderBottomWidth,
          footerBorderTop: getComputedStyle(footer).borderTopWidth,
          footerBg: getComputedStyle(footer).backgroundColor,
          ownershipGridBorderTop: getComputedStyle(ownershipGrid).borderTopWidth,
          sectionBorders: sections.map((s) => ({
            top: getComputedStyle(s).borderTopWidth,
            bottom: getComputedStyle(s).borderBottomWidth,
            bg: getComputedStyle(s).backgroundColor,
          })),
          siteBgImage: siteStyle.backgroundImage,
          siteBgSize: siteStyle.backgroundSize,
          heroDotsBgImage: heroDotsStyle.backgroundImage,
          heroDotsBgSize: heroDotsStyle.backgroundSize,
          heroDotsMask: heroDotsStyle.maskImage || heroDotsStyle.webkitMaskImage,
          phaseDeltaX: (((heroRect.left - siteRect.left) - bgPosX) % 24 + 24) % 24,
          phaseDeltaY: (((heroRect.top - siteRect.top) - bgPosY) % 24 + 24) % 24,
          heroBottom: heroRect.bottom - siteRect.top,
        };
      });

      assert.equal(backdropAndDividers.headerBorderBottom, "1px");
      assert.equal(backdropAndDividers.footerBorderTop, "0px");
      assert.equal(backdropAndDividers.footerBg, "rgba(0, 0, 0, 0)");
      assert.equal(backdropAndDividers.ownershipGridBorderTop, "0px");
      assert.equal(backdropAndDividers.sectionBorders.length, 5);
      for (const section of backdropAndDividers.sectionBorders) {
        assert.equal(section.top, "0px");
        assert.equal(section.bottom, "0px");
        assert.equal(section.bg, "rgba(0, 0, 0, 0)");
      }
      assert.match(backdropAndDividers.siteBgImage, /radial-gradient/);
      assert.equal(backdropAndDividers.siteBgSize, "24px 24px");
      assert.match(backdropAndDividers.heroDotsBgImage, /radial-gradient/);
      assert.equal(backdropAndDividers.heroDotsBgSize, "24px 24px");
      assert.match(backdropAndDividers.heroDotsMask, /linear-gradient/);
      assert.ok(Math.min(backdropAndDividers.phaseDeltaX, 24 - backdropAndDividers.phaseDeltaX) < 0.5);
      assert.ok(Math.min(backdropAndDividers.phaseDeltaY, 24 - backdropAndDividers.phaseDeltaY) < 0.5);

      // Verify phase stays locked when scrolling right across the hero-to-features seam
      for (const offset of [-180, 120]) {
        await page.evaluate((y) => window.scrollTo(0, Math.max(0, y)), backdropAndDividers.heroBottom + offset);
        const seamCheck = await page.evaluate(() => {
          const site = document.querySelector(".public-site");
          const hero = document.querySelector("[data-landing-hero]");
          const siteStyle = getComputedStyle(site);
          const heroOffset = hero.getBoundingClientRect().top - site.getBoundingClientRect().top;
          const bgPosY = parseFloat(siteStyle.backgroundPositionY);
          return ((heroOffset - bgPosY) % 24 + 24) % 24;
        });
        assert.ok(Math.min(seamCheck, 24 - seamCheck) < 0.5);
      }

      // Verify /docs visuals remain completely unchanged (no page-wide dot continuation, footer divider intact)
      await page.goto(new URL("/docs", origin).href);
      const docsCheck = await page.evaluate(() => ({
        siteBgImage: getComputedStyle(document.querySelector(".public-site")).backgroundImage,
        docsHeaderBgImage: getComputedStyle(document.querySelector(".public-dot-surface")).backgroundImage,
        footerBorderTop: getComputedStyle(document.querySelector("footer")).borderTopWidth,
      }));
      assert.equal(docsCheck.siteBgImage, "none");
      assert.match(docsCheck.docsHeaderBgImage, /radial-gradient/);
      assert.equal(docsCheck.footerBorderTop, "1px");
    } finally {
      await context.close();
    }
  });
}

test("landing page feature showcase and continuous backdrop stay immediately legible with JavaScript disabled", async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 840 },
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    await page.goto(origin.href);
    const items = page.locator("[data-feature-showcase] [data-feature-item]");
    assert.equal(await items.count(), 4);
    const styles = await page.locator("[data-feature-showcase] .public-animated-content").evaluateAll((elements) =>
      elements.map((el) => ({
        opacity: getComputedStyle(el).opacity,
        transform: getComputedStyle(el).transform,
      }))
    );
    assert.ok(styles.every((entry) => entry.opacity === "1" && entry.transform === "none"));
    const noJsDemoParts = await page
      .locator(
        '[data-feature-showcase] :is([data-demo-canvas-world], [data-demo-canvas-note="yellow"], [data-demo-canvas-note="peach"], [data-demo-canvas-note="sage"], [data-demo-list-note="yellow"], [data-demo-list-note="peach"], [data-demo-list-note="sage"], [data-demo-save-step="saved"], [data-demo-backup-file], [data-demo-backup-stat="to-add"], [data-demo-backup-footer])'
      )
      .evaluateAll((elements) =>
        elements.map((el) => ({
          opacity: getComputedStyle(el).opacity,
          transform: getComputedStyle(el).transform,
        }))
      );
    assert.equal(noJsDemoParts.length, 11);
    assert.ok(noJsDemoParts.every((entry) => entry.opacity === "1" && entry.transform === "none"));
    const noJsListStage = await page.locator('[data-demo-kind="list-view"]').evaluate((board) => ({
      cursorOpacity: getComputedStyle(board.querySelector("[data-demo-list-cursor]")).opacity,
      yellowStatus: board.querySelector("[data-demo-status-badge]")?.textContent?.trim(),
      listActive: board.querySelector('[data-demo-view-tab="list"]')?.getAttribute("data-active"),
      yellowBody: board.querySelector("[data-demo-list-body-text]")?.textContent,
    }));
    assert.equal(noJsListStage.cursorOpacity, "0");
    assert.equal(noJsListStage.yellowStatus, "To do");
    assert.equal(noJsListStage.listActive, "true");
    assert.equal(noJsListStage.yellowBody, "Draft agenda");
    const noJsCanvasHud = await page.locator('[data-demo-kind="freeform-canvas"]').evaluate((board) => ({
      cursorOpacity: getComputedStyle(board.querySelector("[data-demo-canvas-cursor]")).opacity,
      hudX: board.querySelector("[data-demo-hud-x]")?.textContent,
      hudY: board.querySelector("[data-demo-hud-y]")?.textContent,
      hudZoom: board.querySelector("[data-demo-hud-zoom]")?.textContent,
    }));
    assert.equal(noJsCanvasHud.cursorOpacity, "0");
    assert.equal(noJsCanvasHud.hudX, "2048");
    assert.equal(noJsCanvasHud.hudY, "2048");
    assert.equal(noJsCanvasHud.hudZoom, "100%");
    assert.equal(await page.locator("[data-demo-motion-toggle]").count(), 0);
    const noJsStagePlaybacks = await page
      .locator("[data-feature-showcase] [data-demo-stage]")
      .evaluateAll((stages) => stages.map((el) => el.getAttribute("data-demo-playback")));
    assert.deepEqual(noJsStagePlaybacks, [null, null, null, null]);
    const showcaseText = (await page.locator("[data-feature-showcase]").textContent()) ?? "";
    for (const expected of [
      "Shelf layout",
      "Morning priorities",
      "Saving…",
      "Saved",
      "Try again",
      "In backup",
      "To add",
      "Already saved",
      "Conflicts",
      "Additive restore in one transaction",
    ]) {
      assert.ok(showcaseText.includes(expected), `Expected no-JS demo copy to include "${expected}"`);
    }
    assert.match(
      await page.locator(".public-site").evaluate((el) => getComputedStyle(el).backgroundImage),
      /radial-gradient/
    );
    assert.equal(
      await page.locator("footer").evaluate((el) => getComputedStyle(el).borderTopWidth),
      "0px"
    );

    await page.goto(new URL("/docs", origin).href);
    assert.equal(
      await page.locator(".public-site").evaluate((el) => getComputedStyle(el).backgroundImage),
      "none"
    );
    assert.equal(
      await page.locator("footer").evaluate((el) => getComputedStyle(el).borderTopWidth),
      "1px"
    );
  } finally {
    await context.close();
  }
});

test("selective ClickSpark, ScrollReveal, StickerPeel, and Magnet CTA work cleanly across normal and reduced motion", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 840 } });
  try {
    const page = await context.newPage();
    await page.goto(origin.href);

    // 1. Selective ClickSpark: responds ONLY to successful preview add actions
    const preview = page.getByRole("region", { name: "Interactive sticky-note workspace preview" });
    const toolbar = preview.locator("[data-preview-toolbar]");
    const sparkRoot = preview.locator("[data-click-spark]");
    assert.equal(await sparkRoot.getAttribute("data-click-spark-count"), "0");

    // Non-add controls must NOT fire ClickSpark
    await preview.getByRole("button", { name: "List", exact: true }).click();
    await preview.getByRole("button", { name: "Canvas", exact: true }).click();
    await preview.getByRole("button", { name: "Zoom in preview" }).click();
    await preview.getByRole("button", { name: "Reset preview notes" }).click();
    await preview.getByRole("button", { name: /^Status:/ }).first().click();
    assert.equal(await sparkRoot.getAttribute("data-click-spark-count"), "0");

    // Successful add via New note button fires ClickSpark once
    const addBtn = preview.getByRole("button", { name: "New note", exact: true });
    await addBtn.click();
    assert.equal(await sparkRoot.getAttribute("data-click-spark-count"), "1");
    assert.equal(await preview.getByRole("article").count(), 4);
    assert.doesNotMatch((await toolbar.textContent()) ?? "", /Interactive preview|In-memory only|\d+\s+notes?/i);

    // Successful add via quick color dot fires ClickSpark
    await preview.getByRole("button", { name: "Add yellow demo note" }).click();
    assert.equal(await sparkRoot.getAttribute("data-click-spark-count"), "2");
    assert.equal(await preview.getByRole("article").count(), 5);

    // Keyboard Enter on New note creates 6th note and fires ClickSpark
    await addBtn.focus();
    await addBtn.press("Enter");
    assert.equal(await sparkRoot.getAttribute("data-click-spark-count"), "3");
    assert.equal(await preview.getByRole("article").count(), 6);
    assert.equal(await addBtn.isDisabled(), true);

    // Deleting a note or clicking Reset does NOT fire ClickSpark
    await preview.getByRole("button", { name: /^Remove preview note/ }).first().click();
    assert.equal(await sparkRoot.getAttribute("data-click-spark-count"), "3");

    // Switching to reduced motion suppresses ClickSpark even on successful add
    await page.emulateMedia({ reducedMotion: "reduce" });
    await addBtn.click();
    assert.equal(await preview.getByRole("article").count(), 6);
    assert.equal(await sparkRoot.getAttribute("data-click-spark-count"), "3");
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // 2. ScrollReveal headline progresses to full clarity on scroll + preserves warnings
    const ownershipHeading = page.locator("#ownership-heading");
    await ownershipHeading.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForFunction(() => {
      const heading = document.querySelector("#ownership-heading");
      const progress = parseFloat(heading?.getAttribute("data-reveal-progress") ?? "0");
      return progress >= 0.999;
    });
    const revealedStyles = await ownershipHeading.locator("[data-piece]").evaluateAll((pieces) =>
      pieces.map((el) => ({
        opacity: parseFloat(getComputedStyle(el).opacity),
        filter: getComputedStyle(el).filter,
      }))
    );
    assert.ok(revealedStyles.every((s) => s.opacity >= 0.99 && s.filter === "none"));
    await page.getByText("No built-in access control:").waitFor({ state: "visible" });
    await page.getByText(/browser profile and website origin/i).waitFor({ state: "visible" });

    // 3. Closing section: StickerPeel stage does not overlap CTA & responds cleanly
    const stickerStage = page.locator("[data-sticker-stage]");
    const stickerPeel = page.locator("[data-sticker-peel]");
    const closingCta = page.locator("[data-closing-cta]");
    await closingCta.scrollIntoViewIfNeeded();
    const [stageBox, ctaBox] = await Promise.all([
      stickerStage.boundingBox(),
      closingCta.boundingBox(),
    ]);
    assert.ok(stageBox.y + stageBox.height <= ctaBox.y, "Sticker stage must not overlap closing CTA");

    // Wait deterministically for the sticker artwork or WebGL texture to be ready
    await page.waitForFunction(() => {
      const peel = document.querySelector("[data-sticker-peel]");
      const img = document.querySelector("[data-sticker-fallback] img");
      return peel?.getAttribute("data-sticker-mode") === "webgl" || (img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0);
    });
    const stickerMode = await stickerPeel.getAttribute("data-sticker-mode");
    assert.ok(stickerMode === "webgl" || stickerMode === "static");
    if (stickerMode === "webgl") {
      const hitBox = await page.locator("[data-sticker-hit]").boundingBox();
      await page.mouse.move(hitBox.x + hitBox.width / 2, hitBox.y + hitBox.height / 2);
      await page.waitForFunction(() => document.querySelector("[data-sticker-peel]")?.hasAttribute("data-sticker-hover"));
    }

    // 4. Magnet engages around closing Open workspace CTA, stays bounded, and preserves keyboard focus
    await page.mouse.move(ctaBox.x + ctaBox.width / 2 + 18, ctaBox.y + ctaBox.height / 2 + 6);
    await page.waitForFunction(() => {
      const m = document.querySelector("[data-magnet]");
      const inner = document.querySelector("[data-magnet-inner]");
      return m?.hasAttribute("data-magnet-active") && inner && getComputedStyle(inner).transform !== "none";
    });

    // Keyboard focus remains accessible with visible focus ring
    await page.mouse.move(10, 10);
    await closingCta.focus();
    const focusedInfo = await page.locator(":focus").evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        href: el.getAttribute("href"),
        text: el.textContent?.trim(),
        boxShadow: s.boxShadow,
        outlineStyle: s.outlineStyle,
      };
    });
    assert.equal(focusedInfo.href, "/workspace");
    assert.equal(focusedInfo.text, "Open workspace");
    assert.ok(focusedInfo.boxShadow !== "none" || focusedInfo.outlineStyle !== "none");

    // Dynamic reduced-motion toggle immediately resets Magnet and switches StickerPeel to static
    await page.mouse.move(ctaBox.x + ctaBox.width / 2 + 12, ctaBox.y + ctaBox.height / 2 + 4);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => {
      const m = document.querySelector("[data-magnet]");
      const inner = document.querySelector("[data-magnet-inner]");
      const sticker = document.querySelector("[data-sticker-peel]");
      return (
        !m?.hasAttribute("data-magnet-active") &&
        inner &&
        getComputedStyle(inner).transform === "none" &&
        sticker?.getAttribute("data-sticker-mode") === "static"
      );
    });
  } finally {
    await context.close();
  }
});

test("StickerPeel defers GPU setup and restores its artwork after context loss", async () => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 800 },
    reducedMotion: "reduce",
    hasTouch: true,
    isMobile: true,
  });
  await context.addInitScript(() => {
    window.stickerContextAttempts = 0;
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (type === "webgl2" && this.closest("[data-sticker-peel]")) {
        window.stickerContextAttempts++;
      }
      return getContext.call(this, type, ...args);
    };
  });

  try {
    const page = await context.newPage();
    await page.goto(origin.href, { waitUntil: "networkidle" });
    const stage = page.locator("[data-sticker-stage]");
    const sticker = page.locator("[data-sticker-peel]");
    await stage.scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => window.stickerContextAttempts), 0);
    assert.equal(await sticker.getAttribute("data-sticker-mode"), "static");

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.waitForFunction(() => {
      const stageEl = document.querySelector("[data-sticker-stage]");
      const word = document.querySelector(".public-blur-word");
      return (
        window.matchMedia("(prefers-reduced-motion: no-preference)").matches &&
        word &&
        getComputedStyle(word).animationName === "public-blur-in" &&
        stageEl &&
        stageEl.getBoundingClientRect().top > window.innerHeight
      );
    });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => window.stickerContextAttempts), 0);

    await stage.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => window.stickerContextAttempts > 0);
    const status = await sticker.locator("canvas").evaluate((canvas) => {
      const gl = canvas.getContext("webgl2");
      return { available: Boolean(gl), canLoseContext: Boolean(gl?.getExtension("WEBGL_lose_context")) };
    });

    if (status.available) {
      await page.waitForFunction(() => document.querySelector("[data-sticker-peel]")?.dataset.stickerMode === "webgl");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
      const hit = await sticker.locator("[data-sticker-hit]").boundingBox();
      const cdp = await context.newCDPSession(page);
      const startingScroll = await page.evaluate(() => window.scrollY);
      const stickerCenter = { x: hit.x + hit.width / 2, y: hit.y + hit.height / 2 };
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [stickerCenter] });
      for (const offset of [12, 26, 46, 68, 90, 120]) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: stickerCenter.x, y: stickerCenter.y + offset }],
        });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForFunction((start) => window.scrollY < start, startingScroll);
      await cdp.detach();

      if (status.canLoseContext) {
        await sticker.locator("canvas").evaluate((canvas) => {
          canvas.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext();
        });
        await page.waitForFunction(() => document.querySelector("[data-sticker-peel]")?.dataset.stickerMode === "static");
      }
    }
    if (!status.available || status.canLoseContext) {
      const fallback = page.locator("[data-sticker-fallback]");
      await fallback.locator("img").evaluate((img) => img.decode());
      await page.waitForFunction(() => getComputedStyle(document.querySelector("[data-sticker-fallback]")).opacity === "1");
    }
  } finally {
    await context.close();
  }
});

test("all three sample cards are unobstructed on the default tablet canvas", async () => {
  const context = await browser.newContext({ viewport: { width: 768, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(origin.href);
    const preview = page.getByRole("region", { name: "Interactive sticky-note workspace preview" });
    const cards = preview.getByRole("article");
    await cards.last().waitFor();
    const bounds = await cards.evaluateAll((notes) =>
      notes.map((note) => {
        const { left, right } = note.getBoundingClientRect();
        return { left, right };
      }),
    );
    assert.equal(bounds.length, 3);
    assert.ok(bounds[0].right < bounds[1].left);
    assert.ok(bounds[1].right < bounds[2].left);
    await cards.nth(1).getByRole("button", { name: "Change preview note color" }).click();
    await cards.nth(1).getByRole("radiogroup").waitFor();
  } finally {
    await context.close();
  }
});

test("feature demonstrations loop calmly while in view, pause offscreen/hidden/user-paused, respect live reduced motion, and stay bounded across breakpoints", async () => {
  // 1. Desktop (1280x840): looping cycles, offscreen pause, keyboard control, tab visibility, live reduced motion
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 840 } });
  try {
    const page = await desktop.newPage();
    await page.goto(origin.href);

    // Off-screen demos start paused at t=0 and do not advance before scrolling into view
    await page.waitForFunction(() => {
      const stages = [...document.querySelectorAll("[data-feature-showcase] [data-demo-stage]")];
      return stages.length === 4 && stages.every((el) => el.getAttribute("data-demo-playback") === "paused");
    });
    const initialStates = await page.locator("[data-feature-showcase] [data-demo-stage]").evaluateAll((stages) =>
      stages.map((el) => {
        const id = el.getAttribute("data-demo-stage");
        if (id === "freeform-canvas") {
          const board = el.querySelector('[data-demo-kind="freeform-canvas"]');
          const world = el.querySelector("[data-demo-canvas-world]");
          const cursor = el.querySelector("[data-demo-canvas-cursor]");
          return {
            id,
            inView: el.getAttribute("data-demo-in-view"),
            playback: el.getAttribute("data-demo-playback"),
            playState: board?.getAttribute("data-demo-canvas-state") ?? null,
            currentTime: parseFloat(board?.getAttribute("data-demo-time") ?? "-1"),
            cursorMode: cursor?.getAttribute("data-demo-cursor-mode") ?? null,
            worldTransform: world ? getComputedStyle(world).transform : null,
          };
        }
        if (id === "list-view") {
          const board = el.querySelector('[data-demo-kind="list-view"]');
          const cursor = el.querySelector("[data-demo-list-cursor]");
          return {
            id,
            inView: el.getAttribute("data-demo-in-view"),
            playback: el.getAttribute("data-demo-playback"),
            playState: board?.getAttribute("data-demo-list-state") ?? null,
            currentTime: parseFloat(board?.getAttribute("data-demo-time") ?? "-1"),
            cursorMode: cursor?.getAttribute("data-demo-cursor-mode") ?? null,
            worldTransform: null,
          };
        }
        const anim = el.querySelector('[class*="public-demo-"]')?.getAnimations()[0];
        return {
          id,
          inView: el.getAttribute("data-demo-in-view"),
          playback: el.getAttribute("data-demo-playback"),
          playState: anim?.playState ?? null,
          currentTime: anim?.currentTime ?? null,
          cursorMode: null,
          worldTransform: null,
        };
      })
    );
    assert.ok(
      initialStates.every(
        (s) => s.inView === "false" && s.playback === "paused" && s.playState === "paused" && s.currentTime === 0
      ),
      `Expected all offscreen stages paused at t=0, got ${JSON.stringify(initialStates)}`
    );
    const initialCanvas = initialStates.find((s) => s.id === "freeform-canvas");
    assert.equal(initialCanvas?.cursorMode, "hidden");
    assert.equal(initialCanvas?.worldTransform, "none");
    const initialList = initialStates.find((s) => s.id === "list-view");
    assert.equal(initialList?.cursorMode, "hidden");

    // Demos never introduce faux interactive/focusable controls inside visual stages
    assert.equal(
      await page.locator('[data-feature-visual] :is(button, a[href], input, textarea, select, [tabindex])').count(),
      0
    );

    // One accessible Pause/Resume toggle controls the four feature animations
    const motionToggle = page.getByRole("button", { name: "Pause feature animations" });
    assert.equal(await page.locator("[data-demo-motion-toggle]").count(), 1);
    assert.equal(await motionToggle.getAttribute("aria-controls"), "feature-showcase-demos");
    assert.equal(await motionToggle.getAttribute("data-demo-motion-state"), "playing");

    // Scroll helper positioning a single target demo cleanly in view while keeping later demos below the fold
    const scrollDemoIntoView = async (kind) => {
      await page.evaluate((targetKind) => {
        const el = document.querySelector(`[data-demo-kind="${targetKind}"]`);
        const rect = el.getBoundingClientRect();
        const desiredTop = Math.max(76, window.innerHeight - rect.height - 80);
        window.scrollTo(0, Math.max(0, window.scrollY + rect.top - desiredTop));
      }, kind);
    };

    // Demo 1: Freeform canvas — GSAP ~9.2s choreography with cursor, drag, pan (notes + grid), cursor-anchored zoom, live HUD & seamless reset
    await scrollDemoIntoView("freeform-canvas");
    await page.locator('[data-demo-stage="freeform-canvas"][data-demo-playback="running"]').waitFor();
    await page.locator('[data-demo-kind="freeform-canvas"][data-demo-canvas-state="running"]').waitFor();

    const canvasChoreography = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="freeform-canvas"]');
      const world = board.querySelector("[data-demo-canvas-world]");
      const grid = board.querySelector("[data-demo-canvas-grid]");
      const yellow = board.querySelector('[data-demo-canvas-note="yellow"]');
      const peach = board.querySelector('[data-demo-canvas-note="peach"]');
      const peachSurface = board.querySelector("[data-demo-canvas-peach-surface]");
      const peachHeader = board.querySelector("[data-demo-canvas-peach-header]");
      const peachGrip = board.querySelector("[data-demo-canvas-grip]");
      const sage = board.querySelector('[data-demo-canvas-note="sage"]');
      const cursor = board.querySelector("[data-demo-canvas-cursor]");
      const pressRing = board.querySelector("[data-demo-canvas-press-ring]");
      const zoomCue = board.querySelector("[data-demo-canvas-zoom-cue]");
      const hudX = board.querySelector("[data-demo-hud-x]");
      const hudY = board.querySelector("[data-demo-hud-y]");
      const hudZoom = board.querySelector("[data-demo-hud-zoom]");

      const phasesSeen = new Set();
      const cursorModesSeen = new Set();
      let maxRingOpacity = 0;
      let maxZoomCueOpacity = 0;
      let maxPeachLiftScale = 1;
      let maxPeachDist = 0;
      let maxYellowDriftDuringDrag = 0;
      let maxCursorHeaderErrorDuringDrag = 0;
      let dragOverlapFailure = null;
      let dragBoundsFailure = null;
      let panGrabInsideNote = false;
      let maxPanCamX = 0;
      let maxGridPanDeltaX = 0;
      let maxYellowPanDeltaX = 0;
      let maxSagePanDeltaX = 0;
      let hudCoherenceErrors = [];
      let maxZoom = 1;
      let minZoomAfterPeak = 99;
      let maxHudZoomPct = 100;
      let minHudZoomPctAfterPeak = 999;
      let zoomAnchorScreenAtEntry = null;
      let zoomAnchorLocalAtEntry = null;
      let maxZoomAnchorDrift = 0;
      let sawCycle2Wrap = false;
      let resetPoseNearStart = false;
      let boardCursorValue = getComputedStyle(board).cursor;

      const b0 = board.getBoundingClientRect();
      const y0 = yellow.getBoundingClientRect();
      const s0 = sage.getBoundingClientRect();
      const g0 = grid.getBoundingClientRect();
      const baseline = {
        yellowLeft: y0.left - b0.left,
        yellowTop: y0.top - b0.top,
        sageLeft: s0.left - b0.left,
        gridLeft: g0.left - b0.left,
      };
      let dragHeaderOffset = null;

      const overlaps = (a, b) =>
        !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);

      await new Promise((resolve) => {
        const deadline = performance.now() + 14000;
        const step = () => {
          const phase = board.getAttribute("data-demo-phase") ?? "";
          const time = parseFloat(board.getAttribute("data-demo-time") ?? "0");
          const cycle = parseInt(board.getAttribute("data-demo-cycle") ?? "0", 10);
          const camX = parseFloat(board.getAttribute("data-demo-cam-x") ?? "0");
          const camY = parseFloat(board.getAttribute("data-demo-cam-y") ?? "0");
          const zoom = parseFloat(board.getAttribute("data-demo-zoom") ?? "1");
          const peachX = parseFloat(board.getAttribute("data-demo-peach-x") ?? "0");
          const peachY = parseFloat(board.getAttribute("data-demo-peach-y") ?? "0");
          const cursorMode = cursor.getAttribute("data-demo-cursor-mode") ?? "";
          const cursorX = parseFloat(cursor.getAttribute("data-demo-cursor-x") ?? "0");
          const cursorY = parseFloat(cursor.getAttribute("data-demo-cursor-y") ?? "0");

          if (phase) phasesSeen.add(phase);
          if (cursorMode) cursorModesSeen.add(cursorMode);

          maxRingOpacity = Math.max(maxRingOpacity, parseFloat(getComputedStyle(pressRing).opacity));
          maxZoomCueOpacity = Math.max(maxZoomCueOpacity, parseFloat(getComputedStyle(zoomCue).opacity));

          const bRect = board.getBoundingClientRect();
          const yRect = yellow.getBoundingClientRect();
          const pRect = peach.getBoundingClientRect();
          const sRect = sage.getBoundingClientRect();
          const gRect = grid.getBoundingClientRect();
          const hRect = peachHeader.getBoundingClientRect();

          // Verify HUD coherence against actual rendered board camera transform
          const worldMatrix = new DOMMatrixReadOnly(getComputedStyle(world).transform);
          const actualCamX = worldMatrix.m41;
          const actualCamY = worldMatrix.m42;
          const actualZoom = worldMatrix.a;
          const expectedHudX = Math.round(
            2048 + (board.clientWidth / 2 - actualCamX) / actualZoom - board.clientWidth / 2
          );
          const expectedHudY = Math.round(
            2048 + (board.clientHeight / 2 - actualCamY) / actualZoom - board.clientHeight / 2
          );
          // The computed matrix can round a half-percent tie infinitesimally down.
          // Recover the four-decimal CSS scale before checking the exact readout.
          const expectedHudZoom = `${Math.round(Math.round(actualZoom * 10_000) / 100)}%`;
          const actualHudX = parseInt(hudX.textContent ?? "0", 10);
          const actualHudY = parseInt(hudY.textContent ?? "0", 10);
          const actualHudZoom = hudZoom.textContent?.trim() ?? "";

          if (
            Math.abs(actualHudX - expectedHudX) > 2 ||
            Math.abs(actualHudY - expectedHudY) > 2 ||
            actualHudZoom !== expectedHudZoom
          ) {
            if (hudCoherenceErrors.length < 5) {
              hudCoherenceErrors.push({
                phase,
                actualHudX,
                expectedHudX,
                actualHudY,
                expectedHudY,
                actualHudZoom,
                expectedHudZoom,
              });
            }
          }

          if (phase === "grab-note" || phase === "drag-note") {
            const surfMatrix = new DOMMatrixReadOnly(getComputedStyle(peachSurface).transform);
            const scale = Math.hypot(surfMatrix.a, surfMatrix.b);
            maxPeachLiftScale = Math.max(maxPeachLiftScale, scale);

            const yellowDrift = Math.hypot(
              yRect.left - bRect.left - baseline.yellowLeft,
              yRect.top - bRect.top - baseline.yellowTop
            );
            maxYellowDriftDuringDrag = Math.max(maxYellowDriftDuringDrag, yellowDrift);

            const gIconRect = peachGrip.getBoundingClientRect();
            const gripCenterX = gIconRect.left + gIconRect.width / 2 - bRect.left;
            const gripCenterY = gIconRect.top + gIconRect.height / 2 - bRect.top;
            const headerRelX = cursorX - gripCenterX;
            const headerRelY = cursorY - gripCenterY;
            const cursorScreenX = bRect.left + cursorX;
            const cursorScreenY = bRect.top + cursorY;
            if (
              cursorScreenX < hRect.left - 2 ||
              cursorScreenX > hRect.right + 2 ||
              cursorScreenY < hRect.top - 2 ||
              cursorScreenY > hRect.bottom + 2
            ) {
              maxCursorHeaderErrorDuringDrag = Math.max(maxCursorHeaderErrorDuringDrag, 99);
            }
            if (!dragHeaderOffset && phase === "grab-note") {
              dragHeaderOffset = { x: headerRelX, y: headerRelY };
            }
            if (phase === "drag-note" && dragHeaderOffset) {
              const err = Math.hypot(headerRelX - dragHeaderOffset.x, headerRelY - dragHeaderOffset.y);
              maxCursorHeaderErrorDuringDrag = Math.max(maxCursorHeaderErrorDuringDrag, err);
            }

            maxPeachDist = Math.max(maxPeachDist, Math.hypot(peachX, peachY));
            if (overlaps(pRect, yRect) || overlaps(pRect, sRect)) {
              dragOverlapFailure = { phase, time };
            }
            if (
              pRect.left < bRect.left - 2 ||
              pRect.right > bRect.right + 2 ||
              pRect.top < bRect.top - 2 ||
              pRect.bottom > bRect.bottom + 2
            ) {
              dragBoundsFailure = { phase, time };
            }
          }

          if (phase === "grab-board") {
            const cx = bRect.left + cursorX;
            const cy = bRect.top + cursorY;
            const inRect = (r) => cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
            if (inRect(yRect) || inRect(pRect) || inRect(sRect)) {
              panGrabInsideNote = true;
            }
          }

          if (phase === "pan-board" || phase === "release-board") {
            maxPanCamX = Math.max(maxPanCamX, Math.abs(camX));
            maxGridPanDeltaX = Math.max(maxGridPanDeltaX, Math.abs(gRect.left - bRect.left - baseline.gridLeft));
            maxYellowPanDeltaX = Math.max(maxYellowPanDeltaX, Math.abs(yRect.left - bRect.left - baseline.yellowLeft));
            maxSagePanDeltaX = Math.max(maxSagePanDeltaX, Math.abs(sRect.left - bRect.left - baseline.sageLeft));
          }

          if (phase === "zoom-in" || phase === "zoom-hold" || phase === "zoom-out") {
            if (!zoomAnchorScreenAtEntry) {
              zoomAnchorScreenAtEntry = { x: cursorX, y: cursorY };
              zoomAnchorLocalAtEntry = {
                x: (cursorX - actualCamX) / actualZoom,
                y: (cursorY - actualCamY) / actualZoom,
              };
            } else {
              const projectedX = actualCamX + zoomAnchorLocalAtEntry.x * actualZoom;
              const projectedY = actualCamY + zoomAnchorLocalAtEntry.y * actualZoom;
              const drift = Math.hypot(
                projectedX - zoomAnchorScreenAtEntry.x,
                projectedY - zoomAnchorScreenAtEntry.y
              );
              maxZoomAnchorDrift = Math.max(maxZoomAnchorDrift, drift);
            }

            maxZoom = Math.max(maxZoom, zoom);
            const pct = parseInt(actualHudZoom, 10);
            if (Number.isFinite(pct)) maxHudZoomPct = Math.max(maxHudZoomPct, pct);
            if (phase === "zoom-out") {
              minZoomAfterPeak = Math.min(minZoomAfterPeak, zoom);
              if (Number.isFinite(pct)) minHudZoomPctAfterPeak = Math.min(minHudZoomPctAfterPeak, pct);
            }
          }

          if (cycle >= 1 && time >= 0.05 && time <= 0.6) {
            sawCycle2Wrap = true;
            if (
              Math.abs(camX) < 1 &&
              Math.abs(camY) < 1 &&
              Math.abs(zoom - 1) < 0.01 &&
              Math.abs(peachX) < 1 &&
              Math.abs(peachY) < 1 &&
              actualHudX === 2048 &&
              actualHudY === 2048 &&
              actualHudZoom === "100%"
            ) {
              resetPoseNearStart = true;
            }
            if (time >= 0.35) {
              resolve();
              return;
            }
          }

          if (performance.now() >= deadline) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      return {
        phasesSeen: [...phasesSeen],
        cursorModesSeen: [...cursorModesSeen],
        maxRingOpacity,
        maxZoomCueOpacity,
        maxPeachLiftScale,
        maxPeachDist,
        maxYellowDriftDuringDrag,
        maxCursorHeaderErrorDuringDrag,
        dragOverlapFailure,
        dragBoundsFailure,
        panGrabInsideNote,
        maxPanCamX,
        maxGridPanDeltaX,
        maxYellowPanDeltaX,
        maxSagePanDeltaX,
        hudCoherenceErrors,
        maxZoom,
        minZoomAfterPeak,
        maxHudZoomPct,
        minHudZoomPctAfterPeak,
        maxZoomAnchorDrift,
        sawCycle2Wrap,
        resetPoseNearStart,
        boardCursorValue,
      };
    });

    for (const requiredPhase of [
      "approach-note",
      "grab-note",
      "drag-note",
      "release-note",
      "approach-board",
      "grab-board",
      "pan-board",
      "zoom-in",
      "zoom-out",
      "reset",
    ]) {
      assert.ok(
        canvasChoreography.phasesSeen.includes(requiredPhase),
        `Expected choreography to traverse "${requiredPhase}", saw ${JSON.stringify(canvasChoreography.phasesSeen)}`
      );
    }
    for (const requiredMode of ["pointer", "grab", "grabbing", "zoom"]) {
      assert.ok(
        canvasChoreography.cursorModesSeen.includes(requiredMode),
        `Expected decorative cursor mode "${requiredMode}", saw ${JSON.stringify(canvasChoreography.cursorModesSeen)}`
      );
    }
    assert.ok(canvasChoreography.maxRingOpacity > 0.15, "Expected visible press feedback ripple");
    assert.ok(canvasChoreography.maxZoomCueOpacity > 0.5, "Expected visible scroll-zoom cursor cue");
    assert.ok(canvasChoreography.maxPeachLiftScale > 1.015, "Expected Peach note lift scale on grab/drag");
    assert.ok(canvasChoreography.maxPeachDist >= 100, `Expected substantial Peach drag distance, got ${canvasChoreography.maxPeachDist}`);
    assert.ok(
      canvasChoreography.maxYellowDriftDuringDrag < 0.75,
      `Yellow note should stay anchored during Peach drag, drifted ${canvasChoreography.maxYellowDriftDuringDrag}px`
    );
    assert.ok(
      canvasChoreography.maxCursorHeaderErrorDuringDrag < 5,
      `Cursor slipped off Peach header during drag by ${canvasChoreography.maxCursorHeaderErrorDuringDrag}px`
    );
    assert.equal(canvasChoreography.dragOverlapFailure, null);
    assert.equal(canvasChoreography.dragBoundsFailure, null);
    assert.equal(canvasChoreography.panGrabInsideNote, false, "Pan grab must occur on empty board canvas");
    assert.ok(canvasChoreography.maxPanCamX >= 50, `Expected visible board pan, got ${canvasChoreography.maxPanCamX}px`);
    assert.ok(
      Math.abs(canvasChoreography.maxGridPanDeltaX - canvasChoreography.maxPanCamX) < 3 &&
        Math.abs(canvasChoreography.maxYellowPanDeltaX - canvasChoreography.maxPanCamX) < 3 &&
        Math.abs(canvasChoreography.maxSagePanDeltaX - canvasChoreography.maxPanCamX) < 3,
      `Expected grid and all notes to pan rigidly together: ${JSON.stringify({
        cam: canvasChoreography.maxPanCamX,
        grid: canvasChoreography.maxGridPanDeltaX,
        yellow: canvasChoreography.maxYellowPanDeltaX,
        sage: canvasChoreography.maxSagePanDeltaX,
      })}`
    );
    assert.deepEqual(canvasChoreography.hudCoherenceErrors, []);
    assert.ok(canvasChoreography.maxZoom >= 1.24, `Expected peak zoom >= 1.24, got ${canvasChoreography.maxZoom}`);
    assert.ok(canvasChoreography.maxHudZoomPct >= 124, `Expected zoom HUD >= 124%, got ${canvasChoreography.maxHudZoomPct}%`);
    assert.ok(canvasChoreography.minZoomAfterPeak <= 1.08, `Expected zoom to return toward 1.0, min was ${canvasChoreography.minZoomAfterPeak}`);
    assert.ok(
      canvasChoreography.maxZoomAnchorDrift < 1.5,
      `Expected cursor-anchored zoom point to remain pinned (<1.5px), drifted ${canvasChoreography.maxZoomAnchorDrift}px`
    );
    assert.equal(canvasChoreography.sawCycle2Wrap, true, "Expected GSAP timeline to loop cleanly into cycle 2");
    assert.equal(canvasChoreography.resetPoseNearStart, true, "Expected seamless reset to identical starting composition");
    assert.notEqual(canvasChoreography.boardCursorValue, "none");

    // Actual offscreen pause: scrolling back to top pauses Demo 1 and freezes its GSAP time
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('[data-demo-stage="freeform-canvas"][data-demo-playback="paused"]').waitFor();
    await page.locator('[data-demo-kind="freeform-canvas"][data-demo-canvas-state="paused"]').waitFor();
    const offscreenPause = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="freeform-canvas"]');
      const before = parseFloat(board.getAttribute("data-demo-time") ?? "0");
      const state = board.getAttribute("data-demo-canvas-state");
      await new Promise((resolve) => setTimeout(resolve, 220));
      const after = parseFloat(board.getAttribute("data-demo-time") ?? "0");
      return { state, delta: Math.abs(after - before) };
    });
    assert.equal(offscreenPause.state, "paused");
    assert.ok(offscreenPause.delta < 0.001, `Expected offscreen GSAP time to freeze, drifted by ${offscreenPause.delta}s`);

    // Scrolling back into view resumes Demo 1 cleanly
    await scrollDemoIntoView("freeform-canvas");
    await page.locator('[data-demo-stage="freeform-canvas"][data-demo-playback="running"]').waitFor();
    await page.locator('[data-demo-kind="freeform-canvas"][data-demo-canvas-state="running"]').waitFor();

    // Hidden tab pauses Freeform Canvas GSAP timeline cleanly and resumes on visible
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator('[data-demo-stage="freeform-canvas"][data-demo-playback="paused"]').waitFor();
    await page.locator('[data-demo-kind="freeform-canvas"][data-demo-canvas-state="paused"]').waitFor();
    const canvasTabFreeze = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="freeform-canvas"]');
      const before = parseFloat(board.getAttribute("data-demo-time") ?? "0");
      await new Promise((resolve) => setTimeout(resolve, 200));
      return Math.abs(parseFloat(board.getAttribute("data-demo-time") ?? "0") - before);
    });
    assert.ok(canvasTabFreeze < 0.001, `Expected hidden tab to freeze Freeform Canvas, drifted ${canvasTabFreeze}s`);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator('[data-demo-stage="freeform-canvas"][data-demo-playback="running"]').waitFor();

    // Keyboard control: Enter pauses all feature animations; Space resumes them
    await motionToggle.scrollIntoViewIfNeeded();
    await scrollDemoIntoView("freeform-canvas");
    await motionToggle.focus();
    const focusStyles = await motionToggle.evaluate((el) => {
      const s = getComputedStyle(el);
      return { boxShadow: s.boxShadow, outlineStyle: s.outlineStyle };
    });
    assert.ok(focusStyles.boxShadow !== "none" || focusStyles.outlineStyle !== "none");

    await motionToggle.press("Enter");
    const resumeToggle = page.getByRole("button", { name: "Resume feature animations" });
    await resumeToggle.waitFor({ state: "visible" });
    assert.equal(await resumeToggle.getAttribute("data-demo-motion-state"), "paused");
    await page.locator('[data-demo-stage="freeform-canvas"][data-demo-playback="paused"]').waitFor();
    await page.locator('[data-demo-kind="freeform-canvas"][data-demo-canvas-state="paused"]').waitFor();
    assert.equal(
      await page.locator('section[aria-labelledby="features-heading"] [role="status"]').textContent(),
      "Feature animations paused."
    );
    const pausedFreeze = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="freeform-canvas"]');
      const before = parseFloat(board.getAttribute("data-demo-time") ?? "0");
      await new Promise((resolve) => setTimeout(resolve, 220));
      return {
        playState: board.getAttribute("data-demo-canvas-state"),
        delta: Math.abs(parseFloat(board.getAttribute("data-demo-time") ?? "0") - before),
      };
    });
    assert.equal(pausedFreeze.playState, "paused");
    assert.ok(pausedFreeze.delta < 0.001);

    // Unstarted demo scrolled into view while user-paused stays coherent static snapshot
    await scrollDemoIntoView("list-view");
    const pausedListSnapshot = await page.evaluate(() => {
      const stage = document.querySelector('[data-demo-stage="list-view"]');
      const board = stage.querySelector('[data-demo-kind="list-view"]');
      const notes = [...board.querySelectorAll("[data-demo-list-note]")];
      const cursor = board.querySelector("[data-demo-list-cursor]");
      return {
        playback: stage.getAttribute("data-demo-playback"),
        listState: board.getAttribute("data-demo-list-state"),
        view: board.getAttribute("data-demo-view"),
        cursorOpacity: getComputedStyle(cursor).opacity,
        notes: notes.map((el) => ({
          opacity: getComputedStyle(el).opacity,
          transform: getComputedStyle(el).transform,
        })),
      };
    });
    assert.equal(pausedListSnapshot.playback, null);
    assert.equal(pausedListSnapshot.listState, "static");
    assert.equal(pausedListSnapshot.view, "list");
    assert.equal(pausedListSnapshot.cursorOpacity, "0");
    assert.equal(pausedListSnapshot.notes.length, 3);
    assert.ok(pausedListSnapshot.notes.every((n) => n.opacity === "1" && n.transform === "none"));

    // Keyboard Space resumes motion and starts currently visible List demo
    await resumeToggle.focus();
    await resumeToggle.press("Space");
    await motionToggle.waitFor({ state: "visible" });
    assert.equal(await motionToggle.getAttribute("data-demo-motion-state"), "playing");
    assert.equal(
      await page.locator('section[aria-labelledby="features-heading"] [role="status"]').textContent(),
      "Feature animations resumed."
    );

    // Demo 2: List view — GSAP ~10.2s Canvas -> FLIP List -> inline edit -> status menu -> FLIP Canvas -> hold -> zero-jump data reset & repeat
    await scrollDemoIntoView("list-view");
    await page.locator('[data-demo-stage="list-view"][data-demo-playback="running"]').waitFor();
    await page.locator('[data-demo-kind="list-view"][data-demo-list-state="running"]').waitFor();
    const listChoreography = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="list-view"]');
      const surface = board.querySelector("[data-demo-list-surface]");
      const canvasTab = board.querySelector('[data-demo-view-tab="canvas"]');
      const listTab = board.querySelector('[data-demo-view-tab="list"]');
      const yellow = board.querySelector('[data-demo-list-note="yellow"]');
      const peach = board.querySelector('[data-demo-list-note="peach"]');
      const sage = board.querySelector('[data-demo-list-note="sage"]');
      const editable = board.querySelector("[data-demo-list-editable]");
      const bodyTextEl = board.querySelector("[data-demo-list-body-text]");
      const caretEl = board.querySelector("[data-demo-list-caret]");
      const statusPill = board.querySelector("[data-demo-status-badge]");
      const cursor = board.querySelector("[data-demo-list-cursor]");
      const pressRing = board.querySelector("[data-demo-list-press-ring]");

      const noteRefs = { yellow, peach, sage };
      const phasesSeen = new Set();
      const cursorModesSeen = new Set();
      const typedLengthsSeen = new Set();
      let sameDomNodesAlways = true;
      let startCanvasRects = null;
      let listRowRects = null;
      let returnCanvasRects = null;
      let sawIntermediateToList = false;
      let sawIntermediateToCanvas = false;
      let listTabCursorInside = false;
      let canvasTabCursorInside = false;
      let sawTodoBadgePress = false;
      let maxRingOpacity = 0;
      let sawFieldFocusRing = false;
      let sawVisibleCaret = false;
      let sawFinalTextAfterBlur = false;
      let sawInProgressInList = false;
      let sawPreservedEditInCanvas = false;
      let sawPreservedStatusInCanvas = false;
      let maxResetGeometryShift = 0;
      let sawResetTextAndStatus = false;
      let sawCycle2Wrap = false;
      let boundsOrOverlapFailure = null;
      const boardCursorValue = getComputedStyle(board).cursor;

      const relRect = (el, base) => {
        const r = el.getBoundingClientRect();
        return {
          left: r.left - base.left,
          top: r.top - base.top,
          width: r.width,
          height: r.height,
          right: r.right - base.left,
          bottom: r.bottom - base.top,
        };
      };
      const overlaps = (a, b) =>
        !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5);

      await new Promise((resolve) => {
        const deadline = performance.now() + 15000;
        const step = () => {
          const phase = board.getAttribute("data-demo-phase") ?? "";
          const time = parseFloat(board.getAttribute("data-demo-time") ?? "0");
          const cycle = parseInt(board.getAttribute("data-demo-cycle") ?? "0", 10);
          const cursorMode = cursor.getAttribute("data-demo-cursor-mode") ?? "";
          const cursorX = parseFloat(cursor.getAttribute("data-demo-cursor-x") ?? "0");
          const cursorY = parseFloat(cursor.getAttribute("data-demo-cursor-y") ?? "0");

          if (phase) phasesSeen.add(phase);
          if (cursorMode) cursorModesSeen.add(cursorMode);

          // Ensure exact same 3 note DOM nodes persist with zero two-board swap
          if (
            board.querySelector('[data-demo-list-note="yellow"]') !== noteRefs.yellow ||
            board.querySelector('[data-demo-list-note="peach"]') !== noteRefs.peach ||
            board.querySelector('[data-demo-list-note="sage"]') !== noteRefs.sage ||
            board.querySelectorAll("[data-demo-list-note]").length !== 3
          ) {
            sameDomNodesAlways = false;
          }

          const bRect = board.getBoundingClientRect();
          const sRect = surface.getBoundingClientRect();
          const yRect = relRect(yellow, sRect);
          const pRect = relRect(peach, sRect);
          const gRect = relRect(sage, sRect);
          const yMat = new DOMMatrixReadOnly(getComputedStyle(yellow).transform);

          maxRingOpacity = Math.max(maxRingOpacity, parseFloat(getComputedStyle(pressRing).opacity));

          if (!startCanvasRects && (phase === "canvas-rest" || phase === "approach-list-tab") && cycle === 0) {
            startCanvasRects = { yellow: yRect, peach: pRect, sage: gRect };
            for (const r of [yRect, pRect, gRect]) {
              if (r.left < -1 || r.top < -1 || r.right > sRect.width + 1 || r.bottom > sRect.height + 1) {
                boundsOrOverlapFailure = { phase, r, sWidth: sRect.width, sHeight: sRect.height };
              }
            }
            if (overlaps(yRect, pRect) || overlaps(yRect, gRect) || overlaps(pRect, gRect)) {
              boundsOrOverlapFailure = { phase, reason: "canvas-overlap" };
            }
          }

          if (phase === "click-list-tab") {
            const tabBox = relRect(listTab, bRect);
            if (cursorX >= tabBox.left - 3 && cursorX <= tabBox.right + 3 && cursorY >= tabBox.top - 3 && cursorY <= tabBox.bottom + 3) {
              listTabCursorInside = true;
            }
          }

          if (phase === "morph-to-list" && startCanvasRects) {
            if (
              Math.abs(yMat.m41 - startCanvasRects.yellow.left) > 5 &&
              yRect.width > startCanvasRects.yellow.width + 20 &&
              yRect.width < sRect.width - 60
            ) {
              sawIntermediateToList = true;
            }
          }

          if ((phase === "approach-field" || phase === "focus-field") && !listRowRects) {
            listRowRects = { yellow: yRect, peach: pRect, sage: gRect };
            if (overlaps(yRect, pRect) || overlaps(yRect, gRect) || overlaps(pRect, gRect)) {
              boundsOrOverlapFailure = { phase, reason: "list-overlap" };
            }
          }

          if (phase === "focus-field" || phase === "type-edit") {
            if (getComputedStyle(editable).boxShadow !== "none") sawFieldFocusRing = true;
            if (parseFloat(getComputedStyle(caretEl).opacity) > 0.5) sawVisibleCaret = true;
            typedLengthsSeen.add((bodyTextEl.textContent ?? "").length);
          }

          if (phase === "approach-status" || phase === "click-status") {
            if (
              bodyTextEl.textContent === "Draft agenda for Friday" &&
              board.getAttribute("data-demo-field-focused") === "false"
            ) {
              sawFinalTextAfterBlur = true;
            }
          }

          if (phase === "click-status") {
            const badgeBox = relRect(statusPill, bRect);
            const badgePressed =
              cursorX >= badgeBox.left - 2 &&
              cursorX <= badgeBox.right + 2 &&
              cursorY >= badgeBox.top - 2 &&
              cursorY <= badgeBox.bottom + 2 &&
              parseFloat(getComputedStyle(pressRing).opacity) > 0.12;

            if (badgePressed && statusPill.textContent?.trim() === "To do") {
              sawTodoBadgePress = true;
            }
            if (sawTodoBadgePress && statusPill.textContent?.trim() === "In progress") {
              sawInProgressInList = true;
            }
          }

          if (phase === "click-canvas-tab") {
            const tabBox = relRect(canvasTab, bRect);
            if (cursorX >= tabBox.left - 3 && cursorX <= tabBox.right + 3 && cursorY >= tabBox.top - 3 && cursorY <= tabBox.bottom + 3) {
              canvasTabCursorInside = true;
            }
          }

          if (phase === "morph-to-canvas" && startCanvasRects && listRowRects) {
            if (
              yRect.width > startCanvasRects.yellow.width + 20 &&
              yRect.width < listRowRects.yellow.width - 20
            ) {
              sawIntermediateToCanvas = true;
            }
          }

          if (phase === "canvas-hold" && startCanvasRects) {
            if (!returnCanvasRects) {
              returnCanvasRects = { yellow: yRect, peach: pRect, sage: gRect };
            }
            if (bodyTextEl.textContent === "Draft agenda for Friday") {
              sawPreservedEditInCanvas = true;
            }
            if (statusPill.textContent?.trim() === "In progress") {
              sawPreservedStatusInCanvas = true;
            }
          }

          if (phase === "reset-data" && startCanvasRects) {
            for (const [key, r] of [
              ["yellow", yRect],
              ["peach", pRect],
              ["sage", gRect],
            ]) {
              const s = startCanvasRects[key];
              maxResetGeometryShift = Math.max(
                maxResetGeometryShift,
                Math.abs(r.left - s.left),
                Math.abs(r.top - s.top),
                Math.abs(r.width - s.width),
                Math.abs(r.height - s.height)
              );
            }
            if (
              bodyTextEl.textContent === "Draft agenda" &&
              statusPill.textContent?.trim() === "To do"
            ) {
              sawResetTextAndStatus = true;
            }
          }

          if (cycle >= 1 && time >= 0.15) {
            sawCycle2Wrap = true;
            resolve();
            return;
          }

          if (performance.now() >= deadline) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      const returnDrift =
        startCanvasRects && returnCanvasRects
          ? Math.max(
              ...["yellow", "peach", "sage"].flatMap((k) => [
                Math.abs(returnCanvasRects[k].left - startCanvasRects[k].left),
                Math.abs(returnCanvasRects[k].top - startCanvasRects[k].top),
                Math.abs(returnCanvasRects[k].width - startCanvasRects[k].width),
                Math.abs(returnCanvasRects[k].height - startCanvasRects[k].height),
              ])
            )
          : 999;

      const listStackedOrdered =
        listRowRects != null &&
        listRowRects.yellow.bottom <= listRowRects.peach.top + 1 &&
        listRowRects.peach.bottom <= listRowRects.sage.top + 1 &&
        listRowRects.yellow.width > (startCanvasRects?.yellow.width ?? 0) + 100;

      return {
        phasesSeen: [...phasesSeen],
        cursorModesSeen: [...cursorModesSeen],
        typedLengthsSeen: [...typedLengthsSeen].sort((a, b) => a - b),
        sameDomNodesAlways,
        boundsOrOverlapFailure,
        listTabCursorInside,
        canvasTabCursorInside,
        sawTodoBadgePress,
        sawIntermediateToList,
        sawIntermediateToCanvas,
        listStackedOrdered,
        maxRingOpacity,
        sawFieldFocusRing,
        sawVisibleCaret,
        sawFinalTextAfterBlur,
        sawInProgressInList,
        sawPreservedEditInCanvas,
        sawPreservedStatusInCanvas,
        returnDrift,
        maxResetGeometryShift,
        sawResetTextAndStatus,
        sawCycle2Wrap,
        boardCursorValue,
      };
    });

    for (const requiredPhase of [
      "approach-list-tab",
      "click-list-tab",
      "morph-to-list",
      "approach-field",
      "focus-field",
      "type-edit",
      "approach-status",
      "click-status",
      "approach-canvas-tab",
      "click-canvas-tab",
      "morph-to-canvas",
      "canvas-hold",
      "reset-data",
    ]) {
      assert.ok(
        listChoreography.phasesSeen.includes(requiredPhase),
        `Expected List choreography to traverse "${requiredPhase}", saw ${JSON.stringify(listChoreography.phasesSeen)}`
      );
    }
    assert.equal(listChoreography.sameDomNodesAlways, true, "Same 3 note DOM nodes must morph continuously without two-board swap");
    assert.equal(listChoreography.boundsOrOverlapFailure, null);
    assert.ok(listChoreography.cursorModesSeen.includes("pointer") && listChoreography.cursorModesSeen.includes("text"));
    assert.equal(listChoreography.listTabCursorInside, true, "Pointer must click inside List tab");
    assert.equal(listChoreography.canvasTabCursorInside, true, "Pointer must click inside Canvas tab");
    assert.equal(listChoreography.sawTodoBadgePress, true, "Pointer must press the To do status badge");
    assert.equal(listChoreography.sawIntermediateToList, true, "Expected visible intermediate FLIP morph frames Canvas -> List");
    assert.equal(listChoreography.sawIntermediateToCanvas, true, "Expected visible intermediate FLIP morph frames List -> Canvas");
    assert.equal(listChoreography.listStackedOrdered, true, "Expected vertical ordered List rows wider than Canvas cards");
    assert.ok(listChoreography.maxRingOpacity > 0.15, "Expected visible press ripple feedback");
    assert.equal(listChoreography.sawFieldFocusRing, true, "Expected visible focus ring on editable field");
    assert.equal(listChoreography.sawVisibleCaret, true, "Expected visible typing caret");
    assert.ok(
      listChoreography.typedLengthsSeen.some((len) => len > 12 && len < 23) &&
        listChoreography.typedLengthsSeen.includes(23),
      `Expected progressive typing from 12 to 23 chars, saw lengths ${JSON.stringify(listChoreography.typedLengthsSeen)}`
    );
    assert.equal(listChoreography.sawFinalTextAfterBlur, true, "Typed edit must remain visible after field blur");
    assert.equal(listChoreography.sawInProgressInList, true, "Status must update to In progress in List view");
    assert.equal(listChoreography.sawPreservedEditInCanvas, true, "Edited text must persist after switching back to Canvas");
    assert.equal(listChoreography.sawPreservedStatusInCanvas, true, "Updated In progress status must persist after switching back to Canvas");
    assert.ok(
      listChoreography.returnDrift < 1.5,
      `Notes must return to exact starting Canvas coordinates, drifted ${listChoreography.returnDrift}px`
    );
    assert.ok(
      listChoreography.maxResetGeometryShift < 0.75,
      `Synthetic data reset must not jump card layout, shifted ${listChoreography.maxResetGeometryShift}px`
    );
    assert.equal(listChoreography.sawResetTextAndStatus, true, "Synthetic data must reset cleanly before looping");
    assert.equal(listChoreography.sawCycle2Wrap, true, "List View GSAP timeline must loop cleanly into cycle 2");
    assert.notEqual(listChoreography.boardCursorValue, "none");

    // Offscreen scroll, hidden tab, and live viewport resize for List View
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('[data-demo-stage="list-view"][data-demo-playback="paused"]').waitFor();
    await page.locator('[data-demo-kind="list-view"][data-demo-list-state="paused"]').waitFor();
    const listOffscreenFreeze = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="list-view"]');
      const before = parseFloat(board.getAttribute("data-demo-time") ?? "0");
      await new Promise((resolve) => setTimeout(resolve, 200));
      return Math.abs(parseFloat(board.getAttribute("data-demo-time") ?? "0") - before);
    });
    assert.ok(listOffscreenFreeze < 0.001, `Expected offscreen List demo to freeze, drifted ${listOffscreenFreeze}s`);

    await scrollDemoIntoView("list-view");
    await page.locator('[data-demo-kind="list-view"][data-demo-list-state="running"]').waitFor();
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator('[data-demo-kind="list-view"][data-demo-list-state="paused"]').waitFor();
    const listTabFreeze = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="list-view"]');
      const before = parseFloat(board.getAttribute("data-demo-time") ?? "0");
      await new Promise((resolve) => setTimeout(resolve, 200));
      return Math.abs(parseFloat(board.getAttribute("data-demo-time") ?? "0") - before);
    });
    assert.ok(listTabFreeze < 0.001, `Expected hidden tab to freeze List demo, drifted ${listTabFreeze}s`);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator('[data-demo-kind="list-view"][data-demo-list-state="running"]').waitFor();

    // Live responsive resize mid-playback preserves running state and in-bounds geometry
    await page.setViewportSize({ width: 768, height: 840 });
    await scrollDemoIntoView("list-view");
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const resizedListCheck = await page.evaluate(() => {
      const board = document.querySelector('[data-demo-kind="list-view"]');
      const surface = board.querySelector("[data-demo-list-surface]");
      const sRect = surface.getBoundingClientRect();
      const notes = [...board.querySelectorAll("[data-demo-list-note]")].map((el) => el.getBoundingClientRect());
      return {
        state: board.getAttribute("data-demo-list-state"),
        boardHeight: board.getBoundingClientRect().height,
        allInBounds: notes.every(
          (r) => r.left >= sRect.left - 2 && r.right <= sRect.right + 2 && r.top >= sRect.top - 2 && r.bottom <= sRect.bottom + 2
        ),
      };
    });
    assert.equal(resizedListCheck.state, "running");
    assert.equal(Math.round(resizedListCheck.boardHeight), 388);
    assert.equal(resizedListCheck.allInBounds, true);
    await page.setViewportSize({ width: 1280, height: 840 });
    await scrollDemoIntoView("list-view");

    // Demo 3: Autosave — Saving… -> Saved repeating cycle, retry static, hidden-tab visibility pause
    await scrollDemoIntoView("save-feedback");
    await page.locator('[data-demo-stage="save-feedback"][data-demo-playback="running"]').waitFor();
    const saveLoop = await page.evaluate(async () => {
      const root = document.querySelector('[data-demo-kind="save-feedback"]');
      const spinner = root.querySelector("[data-demo-save-spinner]");
      const bar = root.querySelector("[data-demo-save-bar]");
      const saved = root.querySelector('[data-demo-save-step="saved"]');
      const check = root.querySelector("[data-demo-save-check]");
      const errorRow = root.querySelector('[data-demo-save-step="error"]');
      const anims = [spinner, bar, saved, check].map((el) => el.getAnimations()[0]);
      if (anims.some((a) => !a)) return { ok: false };

      const duration = Number(anims[0].effect.getComputedTiming().duration);
      const setAll = (timeMs) => {
        for (const a of anims) a.currentTime = timeMs;
      };

      setAll(duration * 0.14);
      const savingPhase = {
        spinnerTransform: getComputedStyle(spinner).transform,
        barOpacity: parseFloat(getComputedStyle(bar).opacity),
        savedOpacity: parseFloat(getComputedStyle(saved).opacity),
      };

      setAll(duration * 0.56);
      const savedHold = {
        barOpacity: parseFloat(getComputedStyle(bar).opacity),
        savedOpacity: parseFloat(getComputedStyle(saved).opacity),
        checkOpacity: parseFloat(getComputedStyle(check).opacity),
      };

      setAll(duration + duration * 0.56);
      const cycle2Hold = {
        savedOpacity: parseFloat(getComputedStyle(saved).opacity),
      };

      setAll(duration + duration * 0.12);
      const c2Before = Number(anims[0].currentTime);
      await new Promise((resolve) => setTimeout(resolve, 180));
      const c2After = Number(anims[0].currentTime);

      return {
        ok: true,
        iterations: anims.map((a) => a.effect.getComputedTiming().iterations),
        savingPhase,
        savedHold,
        cycle2Hold,
        cycle2Advanced: c2After > c2Before + 40 && c2After > duration,
        errorAnimations: errorRow.getAnimations().length,
      };
    });
    assert.equal(saveLoop.ok, true);
    assert.deepEqual(saveLoop.iterations, [Infinity, Infinity, Infinity, Infinity]);
    assert.notEqual(saveLoop.savingPhase.spinnerTransform, "none");
    assert.ok(saveLoop.savingPhase.barOpacity > 0.5);
    assert.ok(saveLoop.savingPhase.savedOpacity < 0.5);
    assert.equal(saveLoop.savedHold.barOpacity, 0);
    assert.ok(saveLoop.savedHold.savedOpacity > 0.99 && saveLoop.savedHold.checkOpacity > 0.99);
    assert.ok(saveLoop.cycle2Hold.savedOpacity > 0.99);
    assert.equal(saveLoop.cycle2Advanced, true);
    assert.equal(saveLoop.errorAnimations, 0);

    // Hidden tab pauses currently visible demo and resumes when tab becomes visible again
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator('[data-demo-stage="save-feedback"][data-demo-playback="paused"]').waitFor();
    assert.equal(
      await page.locator("[data-demo-save-spinner]").evaluate((el) => el.getAnimations()[0]?.playState),
      "paused"
    );
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator('[data-demo-stage="save-feedback"][data-demo-playback="running"]').waitFor();

    // Demo 4: Backup & restore — JSON -> Preview -> sequential 4 counts -> footer -> calm repeat past cycle 1
    await scrollDemoIntoView("backup-restore");
    await page.locator('[data-demo-stage="backup-restore"][data-demo-playback="running"]').waitFor();
    const backupLoop = await page.evaluate(async () => {
      const root = document.querySelector('[data-demo-kind="backup-restore"]');
      const file = root.querySelector("[data-demo-backup-file]");
      const badge = root.querySelector("[data-demo-backup-badge]");
      const inBackup = root.querySelector('[data-demo-backup-stat="in-backup"]');
      const toAdd = root.querySelector('[data-demo-backup-stat="to-add"]');
      const alreadySaved = root.querySelector('[data-demo-backup-stat="already-saved"]');
      const conflicts = root.querySelector('[data-demo-backup-stat="conflicts"]');
      const footer = root.querySelector("[data-demo-backup-footer]");
      const nodes = [file, badge, inBackup, toAdd, alreadySaved, conflicts, footer];
      const anims = nodes.map((n) => n.getAnimations()[0]);
      if (anims.some((a) => !a)) return { ok: false };

      const duration = Number(anims[0].effect.getComputedTiming().duration);
      const setAll = (timeMs) => {
        for (const a of anims) a.currentTime = timeMs;
      };

      setAll(duration * 0.15);
      const earlySequence = {
        fileOpacity: parseFloat(getComputedStyle(file).opacity),
        toAddOpacity: parseFloat(getComputedStyle(toAdd).opacity),
        footerOpacity: parseFloat(getComputedStyle(footer).opacity),
      };

      setAll(duration * 0.27);
      const midSequence = {
        inBackupOpacity: parseFloat(getComputedStyle(inBackup).opacity),
        toAddOpacity: parseFloat(getComputedStyle(toAdd).opacity),
        conflictsOpacity: parseFloat(getComputedStyle(conflicts).opacity),
      };

      setAll(duration * 0.6);
      const holdOpacities = nodes.map((n) => parseFloat(getComputedStyle(n).opacity));

      setAll(duration + duration * 0.6);
      const cycle2HoldOpacities = nodes.map((n) => parseFloat(getComputedStyle(n).opacity));

      setAll(duration + duration * 0.15);
      const c2Before = Number(anims[0].currentTime);
      await new Promise((resolve) => setTimeout(resolve, 180));
      const c2After = Number(anims[0].currentTime);

      return {
        ok: true,
        iterations: anims.map((a) => a.effect.getComputedTiming().iterations),
        earlySequence,
        midSequence,
        holdOpacities,
        cycle2HoldOpacities,
        cycle2Advanced: c2After > c2Before + 40 && c2After > duration,
      };
    });
    assert.equal(backupLoop.ok, true);
    assert.ok(backupLoop.iterations.every((count) => count === Infinity));
    assert.ok(backupLoop.earlySequence.fileOpacity > 0.9 && backupLoop.earlySequence.toAddOpacity < 0.4 && backupLoop.earlySequence.footerOpacity < 0.45);
    assert.ok(backupLoop.midSequence.inBackupOpacity > 0.9 && backupLoop.midSequence.toAddOpacity > 0.9 && backupLoop.midSequence.conflictsOpacity < 0.4);
    assert.ok(backupLoop.holdOpacities.every((o) => o > 0.99));
    assert.ok(backupLoop.cycle2HoldOpacities.every((o) => o > 0.99));
    assert.equal(backupLoop.cycle2Advanced, true);

    // Live OS reduced-motion media toggle stops motion immediately (including GSAP canvas & list teardown) and removes active Pause/Resume control
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => {
      const toggle = document.querySelector("[data-demo-motion-toggle]");
      const stage = document.querySelector('[data-demo-stage="backup-restore"]');
      const footer = document.querySelector("[data-demo-backup-footer]");
      const canvasBoard = document.querySelector('[data-demo-kind="freeform-canvas"]');
      const canvasWorld = document.querySelector("[data-demo-canvas-world]");
      const canvasCursor = document.querySelector("[data-demo-canvas-cursor]");
      const listBoard = document.querySelector('[data-demo-kind="list-view"]');
      const listNotes = [...(listBoard?.querySelectorAll("[data-demo-list-note]") ?? [])];
      const listCursor = listBoard?.querySelector("[data-demo-list-cursor]");
      return (
        !toggle &&
        stage?.getAttribute("data-demo-playback") === null &&
        footer &&
        getComputedStyle(footer).animationName === "none" &&
        getComputedStyle(footer).opacity === "1" &&
        getComputedStyle(footer).transform === "none" &&
        canvasBoard?.getAttribute("data-demo-canvas-state") === "static" &&
        canvasWorld &&
        getComputedStyle(canvasWorld).transform === "none" &&
        canvasCursor?.getAttribute("data-demo-cursor-mode") === "hidden" &&
        canvasBoard.querySelector("[data-demo-hud-x]")?.textContent === "2048" &&
        canvasBoard.querySelector("[data-demo-hud-y]")?.textContent === "2048" &&
        canvasBoard.querySelector("[data-demo-hud-zoom]")?.textContent === "100%" &&
        listBoard?.getAttribute("data-demo-list-state") === "static" &&
        listBoard.getAttribute("data-demo-view") === "list" &&
        listNotes.length === 3 &&
        listNotes.every((el) => getComputedStyle(el).transform === "none" && getComputedStyle(el).opacity === "1") &&
        listCursor?.getAttribute("data-demo-cursor-mode") === "hidden" &&
        listBoard.querySelector("[data-demo-list-body-text]")?.textContent === "Draft agenda" &&
        listBoard.querySelector("[data-demo-status-badge]")?.getAttribute("data-demo-status-badge") === "todo"
      );
    });

    // Live toggle back to no-preference restores the control and resumes the in-view demo (and Freeform Canvas & List View on scroll)
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator('[data-demo-stage="backup-restore"][data-demo-playback="running"]').waitFor();
    await motionToggle.waitFor({ state: "visible" });
    await scrollDemoIntoView("list-view");
    await page.locator('[data-demo-kind="list-view"][data-demo-list-state="running"]').waitFor();
    await scrollDemoIntoView("freeform-canvas");
    await page.locator('[data-demo-kind="freeform-canvas"][data-demo-canvas-state="running"]').waitFor();
  } finally {
    await desktop.close();
  }

  // 2. Responsive breakpoints (320, 390, 640, 768, 1024, 1440) and both themes: bounds, non-overlap, layout parity
  for (const [width, colorScheme] of [
    [320, "dark"],
    [390, "light"],
    [640, "light"],
    [768, "dark"],
    [1024, "light"],
    [1440, "dark"],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height: 840 },
      colorScheme,
      hasTouch: width <= 390,
      isMobile: width <= 390,
    });
    try {
      const page = await context.newPage();
      await page.goto(origin.href);
      await page.locator("[data-demo-motion-toggle]").waitFor({ state: "visible" });

      if (width === 320) {
        // Mobile heading enters view while its visual remains below fold -> demo stays paused
        await page.evaluate(() => {
          const heading = document.querySelector('[data-feature-item="freeform-canvas"] h3');
          const rect = heading.getBoundingClientRect();
          window.scrollTo(0, window.scrollY + rect.top - window.innerHeight + 60);
        });
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const mobileBeforeVisual = await page.evaluate(() => {
          const stage = document.querySelector('[data-demo-stage="freeform-canvas"]');
          const board = stage.querySelector('[data-demo-kind="freeform-canvas"]');
          const rect = stage.getBoundingClientRect();
          return {
            visualBelowFold: rect.top >= window.innerHeight - 20,
            playback: stage.getAttribute("data-demo-playback"),
            inView: stage.getAttribute("data-demo-in-view"),
            canvasState: board.getAttribute("data-demo-canvas-state"),
            time: parseFloat(board.getAttribute("data-demo-time") ?? "-1"),
          };
        });
        assert.equal(mobileBeforeVisual.visualBelowFold, true);
        assert.equal(mobileBeforeVisual.playback, "paused");
        assert.equal(mobileBeforeVisual.inView, "false");
        assert.equal(mobileBeforeVisual.canvasState, "paused");
        assert.equal(mobileBeforeVisual.time, 0);
      }

      // Header + Pause/Resume button stay aligned with zero horizontal overflow and stable height across toggle
      const headingRow = page.locator("#features-heading").locator("..");
      await headingRow.scrollIntoViewIfNeeded();
      const rowHeightPlaying = (await headingRow.boundingBox()).height;
      const toggle = page.locator("[data-demo-motion-toggle]");
      await toggle.click();
      const rowHeightPaused = (await headingRow.boundingBox()).height;
      assert.ok(Math.abs(rowHeightPaused - rowHeightPlaying) <= 1, `Heading row shifted height at ${width}px`);
      await toggle.click();

      // Canvas demo stays within board bounds with zero overlap across rest and live GSAP drag
      const canvasDemo = page.locator('[data-demo-kind="freeform-canvas"]');
      await canvasDemo.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.locator('[data-demo-stage="freeform-canvas"][data-demo-playback="running"]').waitFor();
      await page.locator('[data-demo-kind="freeform-canvas"][data-demo-canvas-state="running"]').waitFor();

      const boundsCheck = await page.evaluate(async () => {
        const item = document.querySelector('[data-feature-item="freeform-canvas"]');
        const copyBox = item.querySelector("[data-feature-copy]").getBoundingClientRect();
        const visualBox = item.querySelector("[data-feature-visual]").getBoundingClientRect();
        const board = item.querySelector('[data-demo-kind="freeform-canvas"]');
        const peach = board.querySelector('[data-demo-canvas-note="peach"]');
        const yellow = board.querySelector('[data-demo-canvas-note="yellow"]');
        const sage = board.querySelector('[data-demo-canvas-note="sage"]');

        const overlaps = (a, b) =>
          !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);

        const samples = [];
        let sawDrag = false;
        await new Promise((resolve) => {
          const deadline = performance.now() + 4500;
          const tick = () => {
            const phase = board.getAttribute("data-demo-phase") ?? "";
            const b = board.getBoundingClientRect();
            const p = peach.getBoundingClientRect();
            const y = yellow.getBoundingClientRect();
            const s = sage.getBoundingClientRect();
            const sageVisible = s.width > 0 && s.height > 0;
            if (phase === "approach-note" || phase === "grab-note" || phase === "drag-note" || phase === "release-note") {
              if (phase === "drag-note") sawDrag = true;
              samples.push({
                phase,
                inBoard: p.left >= b.left - 2 && p.right <= b.right + 2 && p.top >= b.top - 2 && p.bottom <= b.bottom + 2,
                overlapsYellow: overlaps(p, y),
                overlapsSage: sageVisible ? overlaps(p, s) : false,
                yellowOverlapsSage: sageVisible ? overlaps(y, s) : false,
              });
            }
            if ((sawDrag && phase === "release-note") || performance.now() >= deadline) {
              resolve();
              return;
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });

        const totalTracks = copyBox.width + visualBox.width;
        return {
          scrollWidth: document.documentElement.scrollWidth,
          stacked: copyBox.bottom <= visualBox.top + 1,
          sideBySide: copyBox.right <= visualBox.left + 1,
          visualShare: visualBox.width / totalTracks,
          boardHeight: board.getBoundingClientRect().height,
          boardCursor: getComputedStyle(board).cursor,
          sawDrag,
          sampleCount: samples.length,
          failures: samples.filter(
            (s) => !s.inBoard || s.overlapsYellow || s.overlapsSage || s.yellowOverlapsSage
          ),
        };
      });
      assert.equal(boundsCheck.scrollWidth, width, `Horizontal overflow at ${width}px (${colorScheme})`);
      assert.notEqual(boundsCheck.boardCursor, "none");
      if (width < 768) {
        assert.equal(boundsCheck.stacked, true, `Expected stacked layout at ${width}px`);
      } else {
        assert.equal(boundsCheck.sideBySide, true, `Expected side-by-side layout at ${width}px`);
      }
      if (width >= 1024) {
        assert.ok(
          boundsCheck.visualShare >= 0.67 && boundsCheck.visualShare <= 0.73,
          `Expected ~70% visual column at ${width}px, got ${(boundsCheck.visualShare * 100).toFixed(1)}%`
        );
        assert.ok(boundsCheck.boardHeight >= 400, `Expected prominent board height >= 400px at ${width}px`);
      }
      assert.equal(boundsCheck.sawDrag, true, `Expected live GSAP drag phase at ${width}px`);
      assert.ok(boundsCheck.sampleCount > 0);
      assert.deepEqual(boundsCheck.failures, [], `Geometry/overlap failure at ${width}px: ${JSON.stringify(boundsCheck.failures)}`);

      // List view demo matches Canvas width/height, reverses to visual-left on md+, stays stacked copy-above-visual on <768px, and keeps notes & popover strictly bounded
      const listDemo = page.locator('[data-demo-kind="list-view"]');
      await listDemo.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.locator('[data-demo-stage="list-view"][data-demo-playback="running"]').waitFor();
      await page.locator('[data-demo-kind="list-view"][data-demo-list-state="running"]').waitFor();

      const listResponsiveCheck = await page.evaluate(async () => {
        const canvasBoard = document.querySelector('[data-demo-kind="freeform-canvas"]');
        const item = document.querySelector('[data-feature-item="list-view"]');
        const copyBox = item.querySelector("[data-feature-copy]").getBoundingClientRect();
        const visualBox = item.querySelector("[data-feature-visual]").getBoundingClientRect();
        const board = item.querySelector('[data-demo-kind="list-view"]');
        const surface = board.querySelector("[data-demo-list-surface]");
        const notes = ["yellow", "peach", "sage"].map((id) =>
          board.querySelector(`[data-demo-list-note="${id}"]`)
        );
        const overlaps = (a, b) =>
          !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5);

        let sawMorph = false;
        let sawCanvasView = false;
        let sawListView = false;
        const failures = [];
        await new Promise((resolve) => {
          const deadline = performance.now() + 11500;
          const tick = () => {
            const phase = board.getAttribute("data-demo-phase") ?? "";
            const s = surface.getBoundingClientRect();
            const rects = notes.map((el) => el.getBoundingClientRect());
            if (phase === "morph-to-list" || phase === "morph-to-canvas") {
              sawMorph = true;
            }
            if (phase === "canvas-rest" || phase === "approach-list-tab" || phase === "canvas-hold") {
              sawCanvasView = true;
            }
            if (phase === "approach-field" || phase === "focus-field" || phase === "type-edit" || phase === "approach-status") {
              sawListView = true;
            }
            const inSurface = rects.every(
              (r) => r.left >= s.left - 2 && r.right <= s.right + 2 && r.top >= s.top - 2 && r.bottom <= s.bottom + 2
            );
            const hasOverlap =
              phase !== "morph-to-list" &&
              phase !== "morph-to-canvas" &&
              (overlaps(rects[0], rects[1]) || overlaps(rects[0], rects[2]) || overlaps(rects[1], rects[2]));
            if (!inSurface || hasOverlap) {
              failures.push({ phase, inSurface, hasOverlap });
            }
            if ((sawMorph && sawCanvasView && sawListView) || performance.now() >= deadline) {
              resolve();
              return;
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });

        const canvasRect = canvasBoard.getBoundingClientRect();
        const listRect = board.getBoundingClientRect();
        const totalTracks = copyBox.width + visualBox.width;
        return {
          scrollWidth: document.documentElement.scrollWidth,
          stackedCopyAbove: copyBox.bottom <= visualBox.top + 1,
          visualLeftOfCopy: visualBox.right <= copyBox.left + 1,
          visualShare: visualBox.width / totalTracks,
          listWidth: listRect.width,
          listHeight: listRect.height,
          canvasWidth: canvasRect.width,
          canvasHeight: canvasRect.height,
          sawMorph,
          sawCanvasView,
          sawListView,
          failures,
        };
      });

      assert.equal(listResponsiveCheck.scrollWidth, width, `List horizontal overflow at ${width}px (${colorScheme})`);
      assert.ok(
        Math.abs(listResponsiveCheck.listWidth - listResponsiveCheck.canvasWidth) <= 1,
        `List width (${listResponsiveCheck.listWidth}) must match Canvas width (${listResponsiveCheck.canvasWidth}) at ${width}px`
      );
      assert.ok(
        Math.abs(listResponsiveCheck.listHeight - listResponsiveCheck.canvasHeight) <= 1,
        `List height (${listResponsiveCheck.listHeight}) must match Canvas height (${listResponsiveCheck.canvasHeight}) at ${width}px`
      );
      if (width < 768) {
        assert.equal(listResponsiveCheck.stackedCopyAbove, true, `Expected copy above List visual at ${width}px`);
      } else {
        assert.equal(listResponsiveCheck.visualLeftOfCopy, true, `Expected List visual left of copy at ${width}px`);
      }
      if (width === 768) {
        assert.ok(
          listResponsiveCheck.visualShare >= 0.64 && listResponsiveCheck.visualShare <= 0.69,
          `Expected 8/4 tablet visual share at 768px, got ${(listResponsiveCheck.visualShare * 100).toFixed(1)}%`
        );
      }
      if (width >= 1024) {
        assert.ok(
          listResponsiveCheck.visualShare >= 0.67 && listResponsiveCheck.visualShare <= 0.73,
          `Expected ~70% desktop visual share at ${width}px, got ${(listResponsiveCheck.visualShare * 100).toFixed(1)}%`
        );
      }
      assert.equal(listResponsiveCheck.sawMorph, true, `Expected live FLIP morph at ${width}px`);
      assert.equal(listResponsiveCheck.sawCanvasView, true, `Expected Canvas view state at ${width}px`);
      assert.equal(listResponsiveCheck.sawListView, true, `Expected List view state at ${width}px`);
      assert.deepEqual(listResponsiveCheck.failures, [], `List geometry/overlap failure at ${width}px: ${JSON.stringify(listResponsiveCheck.failures)}`);
    } finally {
      await context.close();
    }
  }
});
