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
    await page.locator('[data-demo-kind="autosave-backup"]').scrollIntoViewIfNeeded();
    await page.locator('[data-demo-kind="autosave-backup"][data-demo-autosave-state="running"]').waitFor();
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
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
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

      // Open editorial feature showcase keeps all 3 demonstrations legible with zero motion under reduced motion
      assert.equal(await page.locator("[data-magic-bento], [data-magic-bento-card]").count(), 0);
      const showcase = page.locator("[data-feature-showcase]");
      await showcase.scrollIntoViewIfNeeded();
      const featureItems = showcase.locator("[data-feature-item]");
      assert.equal(await featureItems.count(), 3);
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
          '[data-demo-canvas-world], [data-demo-canvas-note="peach"], [data-demo-canvas-note="yellow"], [data-demo-list-note="yellow"], [data-demo-list-note="peach"], [data-demo-list-note="sage"], [data-demo-autosave-note="yellow"], [data-demo-autosave-note="peach"], [data-demo-autosave-note="sage"], [data-demo-static-backup-pill]'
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
      assert.equal(reducedDemoParts.length, 10);
      assert.ok(
        reducedDemoParts.every(
          (part) =>
            part.animationName === "none" &&
            part.opacity === "1" &&
            part.transform === "none" &&
            part.activeAnimations === 0
        )
      );
      const reducedAutosave = await showcase.locator('[data-demo-kind="autosave-backup"]').evaluate((board) => {
        const cursor = board.querySelector("[data-demo-autosave-cursor]");
        return {
          state: board.getAttribute("data-demo-autosave-state"),
          phase: board.getAttribute("data-demo-phase"),
          saveStatus: board.getAttribute("data-demo-save-status"),
          noteCount: board.getAttribute("data-demo-note-count"),
          dialogView: board.getAttribute("data-demo-dialog-view"),
          cursorMode: cursor?.getAttribute("data-demo-cursor-mode"),
          cursorOpacity: cursor ? getComputedStyle(cursor).opacity : null,
          yellowBody: board.querySelector("[data-demo-autosave-body-text]")?.textContent,
          boardCursor: getComputedStyle(board).cursor,
        };
      });
      assert.equal(reducedAutosave.state, "static");
      assert.equal(reducedAutosave.phase, "static");
      assert.equal(reducedAutosave.saveStatus, "saved");
      assert.equal(reducedAutosave.noteCount, "3");
      assert.equal(reducedAutosave.dialogView, "closed");
      assert.equal(reducedAutosave.cursorMode, "hidden");
      assert.equal(reducedAutosave.cursorOpacity, "0");
      assert.equal(reducedAutosave.yellowBody, "Pack notes");
      assert.notEqual(reducedAutosave.boardCursor, "none");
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
      assert.deepEqual(reducedStagePlaybacks, [null, null, null]);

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
      const [stageBox, stickerBox, headingBox, ctaBox] = await Promise.all([
        page.locator("[data-sticker-stage]").boundingBox(),
        page.locator("[data-sticker-fallback] img").boundingBox(),
        page.locator("#closing-heading").boundingBox(),
        closingCta.boundingBox(),
      ]);
      assert.equal(await page.locator("[data-sticker-fallback]").evaluate((el) => el.offsetWidth), 192);
      assert.ok(stickerBox.x >= stageBox.x && stickerBox.x + stickerBox.width <= stageBox.x + stageBox.width);
      assert.ok(stickerBox.y >= stageBox.y && stickerBox.y + stickerBox.height <= stageBox.y + stageBox.height);
      assert.ok(Math.abs(stickerBox.x + stickerBox.width / 2 - (ctaBox.x + ctaBox.width / 2)) < 1);
      assert.ok(stickerBox.y + stickerBox.height < headingBox.y && headingBox.y + headingBox.height < ctaBox.y);
      if (width === 800) {
        await page.mouse.move(ctaBox.x + ctaBox.width / 2 + 12, ctaBox.y + ctaBox.height / 2 + 6);
        assert.equal(await page.locator("[data-magnet]").getAttribute("data-magnet-active"), null);
        assert.equal(await page.locator("[data-magnet-inner]").evaluate((el) => getComputedStyle(el).transform), "none");
      }

      // Seamless 24px lattice phase alignment & footer divider parity hold at narrow and tablet widths
      // Hand-drawn yellow loop around "can do" fits within narrow/tablet viewports without enclosing "What you"
      const narrowLoopCheck = await page.locator("#features-heading").evaluate((h2, vw) => {
        const spans = [...h2.querySelectorAll(":scope > span")];
        const [whatYouSpan, canDoSpan] = spans;
        const loop = canDoSpan?.querySelector("[data-ink-loop]");
        const whatYouTextNode = whatYouSpan?.firstChild;
        let whatYouInkRight = -Infinity;
        if (whatYouTextNode && whatYouTextNode.nodeType === Node.TEXT_NODE) {
          const trimmed = (whatYouTextNode.textContent ?? "").trimEnd();
          const range = document.createRange();
          range.setStart(whatYouTextNode, 0);
          range.setEnd(whatYouTextNode, trimmed.length);
          whatYouInkRight = range.getBoundingClientRect().right;
        }
        const canDoRect = canDoSpan?.getBoundingClientRect();
        const loopRect = loop?.getBoundingClientRect();
        return {
          text: h2.textContent?.replace(/\s+/g, " ").trim(),
          whatYouHasSvg: Boolean(whatYouSpan?.querySelector("svg")),
          loopPresent: Boolean(loop),
          ariaHidden: loop?.getAttribute("aria-hidden"),
          pointerEvents: loop ? getComputedStyle(loop).pointerEvents : "",
          color: loop ? getComputedStyle(loop).color : "",
          encirclesCanDo: Boolean(
            loopRect &&
              canDoRect &&
              loopRect.left < canDoRect.left &&
              loopRect.right > canDoRect.right &&
              loopRect.top < canDoRect.top &&
              loopRect.bottom > canDoRect.bottom
          ),
          overlapWithYou: loopRect ? whatYouInkRight - loopRect.left : Infinity,
          behindText: loop ? getComputedStyle(loop).zIndex === "-10" : false,
          fitsViewport: Boolean(loopRect && loopRect.left >= 0 && loopRect.right <= vw),
        };
      }, width);
      assert.equal(narrowLoopCheck.text, "What you can do");
      assert.equal(narrowLoopCheck.whatYouHasSvg, false);
      assert.equal(narrowLoopCheck.loopPresent, true);
      assert.equal(narrowLoopCheck.ariaHidden, "true");
      assert.equal(narrowLoopCheck.pointerEvents, "none");
      assert.equal(narrowLoopCheck.encirclesCanDo, true);
      assert.ok(narrowLoopCheck.overlapWithYou <= 20, `Loop extends too far into 'you' at ${width}px`);
      assert.equal(narrowLoopCheck.behindText, true);
      assert.equal(narrowLoopCheck.fitsViewport, true, `Loop must stay inside ${width}px viewport: ${JSON.stringify(narrowLoopCheck)}`);

      const landingLayout = await page.evaluate(() => {
        const site = document.querySelector(".public-site");
        const headerEl = document.querySelector("header");
        const brandFrame = headerEl?.querySelector('[data-slot="brand-mark"]');
        const hero = document.querySelector("[data-landing-hero]");
        const footer = document.querySelector("footer");
        const siteStyle = getComputedStyle(site);
        const heroOffset = hero.getBoundingClientRect().top - site.getBoundingClientRect().top;
        const bgPosY = parseFloat(siteStyle.backgroundPositionY);
        return {
          headerHeight: headerEl.getBoundingClientRect().height,
          brandFit: brandFrame?.getAttribute("data-brand-mark-fit"),
          brandFrameHeight: brandFrame?.getBoundingClientRect().height ?? 0,
          heroFrameHeight: hero.querySelector('[data-hero-wordmark] [data-slot="brand-logo"]')?.getBoundingClientRect().height ?? 0,
          siteBgSize: siteStyle.backgroundSize,
          phaseDeltaY: ((heroOffset - bgPosY) % 24 + 24) % 24,
          footerBorderTop: getComputedStyle(footer).borderTopWidth,
          footerBorderColor: getComputedStyle(footer).borderTopColor,
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      assert.equal(landingLayout.headerHeight, 61);
      assert.equal(landingLayout.brandFit, "tight");
      assert.equal(landingLayout.brandFrameHeight, width === 320 ? 21 : 26);
      assert.equal(landingLayout.heroFrameHeight, width === 320 ? 48 : 78);
      assert.equal(landingLayout.siteBgSize, "24px 24px");
      assert.ok(Math.min(landingLayout.phaseDeltaY, 24 - landingLayout.phaseDeltaY) < 0.5);
      assert.equal(landingLayout.footerBorderTop, "1px");
      assert.equal(landingLayout.overflow, false);

      await header.getByRole("link", { name: "Docs", exact: true }).click();
      await page.waitForURL(new URL("/docs", origin).href);
      await page.getByText("Jump to a section", { exact: true }).click();
      await page.getByRole("link", { name: "Keyboard & mobile controls" }).filter({ visible: true }).click();
      await page.waitForURL(new URL("/docs#controls", origin).href);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.equal(await page.locator(".public-site").evaluate((el) => getComputedStyle(el).backgroundImage), "none");
      assert.equal(await page.locator("footer").evaluate((el) => getComputedStyle(el).borderTopWidth), "1px");
      assert.equal(
        await page.locator("footer").evaluate((el) => getComputedStyle(el).borderTopColor),
        landingLayout.footerBorderColor
      );
      assert.equal(
        await page.locator('header [data-slot="brand-mark"]').getAttribute("data-brand-mark-fit"),
        "tight"
      );

      // Navigating back from /docs to / via client link restores the continuous landing backdrop & preserves compact navbar mark and footer divider
      await page.getByRole("link", { name: "Note It! home" }).first().click();
      await page.waitForURL(origin.href);
      assert.match(await page.locator(".public-site").evaluate((el) => getComputedStyle(el).backgroundImage), /radial-gradient/);
      assert.equal(await page.locator("footer").evaluate((el) => getComputedStyle(el).borderTopWidth), "1px");
      assert.equal(
        await page.locator('header [data-slot="brand-mark"]').getAttribute("data-brand-mark-fit"),
        "tight"
      );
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

      const previewChrome = await page.locator(".public-workspace-preview").evaluate((preview) => {
        const style = (selector) => getComputedStyle(preview.querySelector(selector));
        return {
          navbar: style("[data-preview-toolbar]").backgroundColor,
          logo: style('[data-slot="workspace-brand-logo"] feFlood').floodColor,
          selected: style('[aria-label="Preview layout"] [aria-pressed="true"]').backgroundColor,
          dock: style("[data-preview-creation-toolbar]").backgroundColor,
          coords: style('[aria-label="Preview canvas coordinates"]').backgroundColor,
          zoom: style('[aria-label="Preview zoom controls"]').backgroundColor,
        };
      });
      assert.match(previewChrome.navbar, colorScheme === "light" ? /^rgba\(255, 255, 255,/ : /^rgba\(28, 30, 35,/);
      assert.equal(previewChrome.logo, colorScheme === "light" ? "rgb(24, 24, 27)" : "rgb(244, 244, 246)");
      assert.match(previewChrome.selected, colorScheme === "light" ? /^rgb\(255, 255, 255\)/ : /^rgba\(255, 255, 255,/);
      assert.equal(previewChrome.dock, previewChrome.navbar);
      assert.equal(previewChrome.coords, previewChrome.navbar);
      assert.equal(previewChrome.zoom, previewChrome.navbar);

      // Magic Bento has been completely removed
      assert.equal(await page.locator("[data-magic-bento], [data-magic-bento-card]").count(), 0);

      const showcase = page.locator("[data-feature-showcase]");
      await showcase.scrollIntoViewIfNeeded();
      const items = showcase.locator("[data-feature-item]");
      assert.equal(await items.count(), 3);

      const canvasItem = showcase.locator('[data-feature-item="freeform-canvas"]');
      const listItem = showcase.locator('[data-feature-item="list-view"]');
      const autosaveItem = showcase.locator('[data-feature-item="autosave-backup"]');
      assert.equal(await showcase.locator('[data-feature-item="save-feedback"], [data-feature-item="backup-restore"]').count(), 0);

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

      // Verify Freeform Canvas, List View, and Autosave & Backup all share exact ~30/70 desktop tracks and identical stage chrome/geometry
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
        return {
          canvas: measureRow("freeform-canvas", "freeform-canvas"),
          list: measureRow("list-view", "list-view"),
          autosave: measureRow("autosave-backup", "autosave-backup"),
        };
      });
      for (const [label, metrics] of [
        ["freeform-canvas", prominentRowMetrics.canvas],
        ["list-view", prominentRowMetrics.list],
        ["autosave-backup", prominentRowMetrics.autosave],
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
      for (const [label, metrics] of [
        ["list-view", prominentRowMetrics.list],
        ["autosave-backup", prominentRowMetrics.autosave],
      ]) {
        assert.ok(
          Math.abs(metrics.boardWidth - prominentRowMetrics.canvas.boardWidth) <= 1,
          `${label} width (${metrics.boardWidth}) must match Canvas width (${prominentRowMetrics.canvas.boardWidth})`
        );
        assert.ok(
          Math.abs(metrics.boardHeight - prominentRowMetrics.canvas.boardHeight) <= 1,
          `${label} height (${metrics.boardHeight}) must match Canvas height (${prominentRowMetrics.canvas.boardHeight})`
        );
        assert.equal(metrics.borderRadius, prominentRowMetrics.canvas.borderRadius);
        assert.equal(metrics.borderWidth, prominentRowMetrics.canvas.borderWidth);
        assert.equal(metrics.boxShadow, prominentRowMetrics.canvas.boxShadow);
      }

      await page.evaluate(() => document.fonts.ready);
      const clippedRestoreLabels = await autosaveItem.locator("[data-demo-preview-stat] p:first-child")
        .evaluateAll((labels) => labels
          .filter((label) => label.scrollWidth > label.clientWidth)
          .map((label) => label.textContent.trim())
        );
      assert.deepEqual(clippedRestoreLabels, [], "Restore preview stat labels must fit without truncation");

      // Playback preference lives in the footer and is the only page-wide control for the demos.
      assert.equal(await page.locator('section[aria-labelledby="features-heading"] button').count(), 0);
      assert.equal(await page.locator("[data-demo-motion-toggle]").count(), 1);
      const toggle = page.locator("footer").getByRole("button", { name: "Pause feature animations" });
      assert.equal(await toggle.getAttribute("aria-controls"), "feature-showcase-demos");
      assert.equal((await toggle.textContent()).trim(), "Pause feature animations");
      const toggleBox = await toggle.boundingBox();
      assert.ok(toggleBox.height >= 36 && toggleBox.width >= 36);

      // Colored-dot uppercase eyebrow labels are removed with no replacements
      assert.equal(await showcase.locator("[data-feature-copy] > :not(h3):not([data-feature-description])").count(), 0);
      assert.equal(await showcase.locator("[data-feature-copy] .rounded-full").count(), 0);

      // Semantic plain accessible headings for all 5 refined titles
      assert.equal(await page.getByRole("heading", { level: 2, name: "What you can do", exact: true }).count(), 1);
      assert.equal(await page.getByRole("heading", { level: 3, name: "Freeform canvas", exact: true }).count(), 1);
      assert.equal(await page.getByRole("heading", { level: 3, name: "List view", exact: true }).count(), 1);
      assert.equal(await page.getByRole("heading", { level: 3, name: "Your thoughts. Your data.", exact: true }).count(), 1);
      assert.equal(await page.getByRole("heading", { level: 2, name: "Big ideas. Little notes.", exact: true }).count(), 1);

      // Sparse, distinct, aria-hidden hand-drawn yellow ink decorations: 2 underlines + 1 loop around "can do" + 3-stroke List view mark
      const isVisiblyYellow = (rgbString) => {
        const [r, g, b, a = 1] = (rgbString.match(/[\d.]+/g) ?? []).map(Number);
        return r > 180 && g > 130 && r - b > 60 && g - b > 40 && a >= 0.7;
      };
      const underlines = await page.locator("[data-ink-underline]").evaluateAll((nodes) =>
        nodes.map((el) => ({
          variant: el.getAttribute("data-ink-underline"),
          ariaHidden: el.getAttribute("aria-hidden"),
          color: getComputedStyle(el).color,
          width: el.getBoundingClientRect().width,
          height: el.getBoundingClientRect().height,
        }))
      );
      assert.deepEqual(
        underlines.map((u) => u.variant),
        ["flow", "accent"]
      );
      assert.ok(
        underlines.every((u) => u.ariaHidden === "true" && u.width > 20 && u.height > 4 && isVisiblyYellow(u.color)),
        `Expected visibly yellow ink underlines in ${colorScheme}: ${JSON.stringify(underlines)}`
      );

      // "What you can do" keeps "What you" untreated and encircles only "can do" with an organic hand-drawn yellow SVG loop
      const featuresLoopCheck = await page.locator("#features-heading").evaluate((h2) => {
        const allLoops = document.querySelectorAll("[data-ink-loop]").length;
        const spans = [...h2.querySelectorAll(":scope > span")];
        const [whatYouSpan, canDoSpan] = spans;
        const loop = canDoSpan?.querySelector("[data-ink-loop]");
        const whatYouStyle = whatYouSpan ? getComputedStyle(whatYouSpan) : null;
        const canDoStyle = canDoSpan ? getComputedStyle(canDoSpan) : null;
        const whatYouTextNode = whatYouSpan?.firstChild;
        let whatYouInkRight = -Infinity;
        if (whatYouTextNode && whatYouTextNode.nodeType === Node.TEXT_NODE) {
          const trimmed = (whatYouTextNode.textContent ?? "").trimEnd();
          const range = document.createRange();
          range.setStart(whatYouTextNode, 0);
          range.setEnd(whatYouTextNode, trimmed.length);
          whatYouInkRight = range.getBoundingClientRect().right;
        }
        const canDoRect = canDoSpan?.getBoundingClientRect();
        const loopRect = loop?.getBoundingClientRect();
        const path = loop?.querySelector("path");
        return {
          allLoops,
          hasUnderlineInHeading: Boolean(h2.querySelector("[data-ink-underline]")),
          whatYouHasSvg: Boolean(whatYouSpan?.querySelector("svg")),
          whatYouWeight: whatYouStyle ? parseInt(whatYouStyle.fontWeight, 10) : 0,
          canDoWeight: canDoStyle ? parseInt(canDoStyle.fontWeight, 10) : 0,
          ariaHidden: loop?.getAttribute("aria-hidden"),
          pointerEvents: loop ? getComputedStyle(loop).pointerEvents : "",
          color: loop ? getComputedStyle(loop).color : "",
          hasGeometricPrimitive: Boolean(loop?.querySelector("ellipse, circle, rect")),
          pathData: path?.getAttribute("d") ?? "",
          cap: path?.getAttribute("stroke-linecap"),
          fill: path?.getAttribute("fill"),
          encirclesCanDo: Boolean(
            loopRect &&
              canDoRect &&
              loopRect.left < canDoRect.left &&
              loopRect.right > canDoRect.right &&
              loopRect.top < canDoRect.top &&
              loopRect.bottom > canDoRect.bottom
          ),
          overlapWithYou: loopRect ? whatYouInkRight - loopRect.left : Infinity,
          behindText: loop ? getComputedStyle(loop).zIndex === "-10" : false,
          width: loopRect?.width ?? 0,
          height: loopRect?.height ?? 0,
        };
      });
      assert.equal(featuresLoopCheck.allLoops, 1);
      assert.equal(featuresLoopCheck.hasUnderlineInHeading, false);
      assert.equal(featuresLoopCheck.whatYouHasSvg, false);
      assert.ok(featuresLoopCheck.canDoWeight > featuresLoopCheck.whatYouWeight);
      assert.equal(featuresLoopCheck.ariaHidden, "true");
      assert.equal(featuresLoopCheck.pointerEvents, "none");
      assert.equal(featuresLoopCheck.hasGeometricPrimitive, false);
      assert.equal(featuresLoopCheck.pathData, "M239 11 C301 5 306 35 265 47 C226 57 163 48 164 29 C164 10 225 4 274 8");
      assert.equal(featuresLoopCheck.cap, "round");
      assert.equal(featuresLoopCheck.fill, "none");
      assert.equal(featuresLoopCheck.encirclesCanDo, true);
      assert.ok(featuresLoopCheck.overlapWithYou > 0 && featuresLoopCheck.overlapWithYou <= 20);
      assert.equal(featuresLoopCheck.behindText, true);
      assert.ok(featuresLoopCheck.width > 40 && featuresLoopCheck.height > 24);
      assert.ok(
        isVisiblyYellow(featuresLoopCheck.color),
        `Expected visibly yellow ink loop in ${colorScheme}, got ${featuresLoopCheck.color}`
      );

      // List view uses 3 short stacked horizontal yellow ink strokes instead of a vertical rule
      const listHeadingCheck = await listItem.locator("h3").evaluate((h3) => {
        const mark = h3.querySelector("[data-list-view-mark]");
        const paths = mark ? [...mark.querySelectorAll("path")].map((p) => {
          const r = p.getBoundingClientRect();
          return { top: r.top, width: r.width, height: r.height };
        }) : [];
        const hasLeftBorder = [...h3.querySelectorAll("*")].some(
          (node) => parseFloat(getComputedStyle(node).borderLeftWidth) > 0
        );
        const textSpans = [...h3.querySelectorAll("span")].filter(
          (s) => s.textContent?.trim() === "List" || s.textContent?.trim() === "view"
        );
        const listStyle = textSpans[0] ? getComputedStyle(textSpans[0]) : null;
        const viewStyle = textSpans[1] ? getComputedStyle(textSpans[1]) : null;
        return {
          hasLeftBorder,
          markPresent: Boolean(mark),
          markAriaHidden: mark?.getAttribute("aria-hidden"),
          markColor: mark ? getComputedStyle(mark).color : "",
          paths,
          listWeight: listStyle ? parseInt(listStyle.fontWeight, 10) : 0,
          viewWeight: viewStyle ? parseInt(viewStyle.fontWeight, 10) : 0,
          listColor: listStyle?.color ?? "",
          viewColor: viewStyle?.color ?? "",
        };
      });
      assert.equal(listHeadingCheck.hasLeftBorder, false);
      assert.equal(listHeadingCheck.markPresent, true);
      assert.equal(listHeadingCheck.markAriaHidden, "true");
      assert.ok(isVisiblyYellow(listHeadingCheck.markColor), `Expected yellow List view mark in ${colorScheme}, got ${listHeadingCheck.markColor}`);
      assert.equal(listHeadingCheck.paths.length, 3);
      assert.ok(
        listHeadingCheck.paths[0].top < listHeadingCheck.paths[1].top &&
          listHeadingCheck.paths[1].top < listHeadingCheck.paths[2].top,
        "List view strokes must stack vertically"
      );
      assert.ok(
        new Set(listHeadingCheck.paths.map((p) => Math.round(p.width))).size >= 2,
        `Expected varied stroke lengths in List view mark: ${JSON.stringify(listHeadingCheck.paths)}`
      );
      assert.ok(listHeadingCheck.listWeight > listHeadingCheck.viewWeight);
      assert.notEqual(listHeadingCheck.listColor, listHeadingCheck.viewColor);

      // Public navbar uses compact n! mark without increasing header height; landing hero displays full handwritten wordmark with clear space above h1
      const brandAndHeroCheck = await page.evaluate(async () => {
        const header = document.querySelector("header");
        const navBrand = header.querySelector('[data-slot="brand-mark"]');
        const navImg = navBrand.querySelector("img");
        const footerBrand = document.querySelector('footer [data-slot="brand-logo"]');
        const heroWordmarkWrap = document.querySelector("[data-hero-wordmark]");
        const heroWordmark = heroWordmarkWrap?.querySelector('[data-slot="brand-logo"]');
        const heroWordmarkImg = heroWordmark?.querySelector("img");
        for (const img of [navImg, heroWordmarkImg]) {
          if (img && (!img.complete || img.naturalWidth === 0)) {
            await img.decode().catch(() => {});
          }
        }
        const navRect = navBrand.getBoundingClientRect();
        const navImgRect = navImg.getBoundingClientRect();
        const h1 = document.querySelector("h1");
        const heroRect = heroWordmark?.getBoundingClientRect();
        const heroImgRect = heroWordmarkImg?.getBoundingClientRect();
        const h1Rect = h1.getBoundingClientRect();
        const heroWrapStyle = heroWordmarkWrap ? getComputedStyle(heroWordmarkWrap) : null;
        return {
          headerHeight: header.getBoundingClientRect().height,
          navFit: navBrand.getAttribute("data-brand-mark-fit"),
          navSrc: navImg.getAttribute("src"),
          navComplete: navImg.complete,
          navFrameHeight: navRect.height,
          navFrameWidth: navRect.width,
          navImgRatio: navImgRect.width / navImgRect.height,
          navNaturalRatio: navImg.naturalWidth / navImg.naturalHeight,
          navInk: getComputedStyle(navBrand.querySelector("feFlood")).floodColor,
          footerInk: getComputedStyle(footerBrand.querySelector("feFlood")).floodColor,
          navOpacity: getComputedStyle(navImg).opacity,
          footerFit: footerBrand?.getAttribute("data-brand-logo-fit"),
          heroFit: heroWordmark?.getAttribute("data-brand-logo-fit"),
          heroAriaHidden: heroWordmarkWrap?.getAttribute("aria-hidden"),
          heroComplete: heroWordmarkImg?.complete ?? false,
          heroNaturalWidth: heroWordmarkImg?.naturalWidth ?? 0,
          heroNaturalHeight: heroWordmarkImg?.naturalHeight ?? 0,
          heroFrameWidth: heroRect?.width ?? 0,
          heroFrameHeight: heroRect?.height ?? 0,
          heroImgRatio: heroImgRect ? heroImgRect.width / heroImgRect.height : 0,
          heroNaturalRatio: heroWordmarkImg ? heroWordmarkImg.naturalWidth / heroWordmarkImg.naturalHeight : 0,
          heroGapToH1: heroRect ? h1Rect.top - heroRect.bottom : 0,
          heroInk: getComputedStyle(heroWordmark.querySelector("feFlood")).floodColor,
          heroWrapBg: heroWrapStyle?.backgroundColor ?? "",
          heroWrapShadow: heroWrapStyle?.boxShadow ?? "",
        };
      });
      assert.equal(brandAndHeroCheck.headerHeight, 61);
      assert.equal(brandAndHeroCheck.navFit, "tight");
      assert.equal(brandAndHeroCheck.navSrc, "/note-it-favicon.svg");
      assert.equal(brandAndHeroCheck.navComplete, true);
      assert.equal(brandAndHeroCheck.navFrameHeight, 26);
      assert.ok(
        Math.abs(brandAndHeroCheck.navImgRatio - brandAndHeroCheck.navNaturalRatio) < 0.05,
        `Landing navbar mark proportions distorted: ${brandAndHeroCheck.navImgRatio} vs ${brandAndHeroCheck.navNaturalRatio}`
      );
      assert.equal(brandAndHeroCheck.footerFit, "default");
      assert.equal(brandAndHeroCheck.heroFit, "tight");
      assert.equal(brandAndHeroCheck.heroAriaHidden, "true");
      assert.equal(brandAndHeroCheck.heroComplete, true);
      assert.equal(brandAndHeroCheck.heroNaturalWidth, 2170);
      assert.equal(brandAndHeroCheck.heroNaturalHeight, 725);
      assert.ok(
        Math.abs(brandAndHeroCheck.heroImgRatio - brandAndHeroCheck.heroNaturalRatio) < 0.05,
        `Landing hero wordmark proportions distorted: ${brandAndHeroCheck.heroImgRatio} vs ${brandAndHeroCheck.heroNaturalRatio}`
      );
      assert.ok(
        brandAndHeroCheck.heroFrameHeight === 78 && brandAndHeroCheck.heroFrameWidth >= 215 && brandAndHeroCheck.heroFrameWidth <= 220,
        `Unexpected desktop hero wordmark dimensions, got ${brandAndHeroCheck.heroFrameWidth}x${brandAndHeroCheck.heroFrameHeight}`
      );
      assert.ok(
        brandAndHeroCheck.heroGapToH1 >= 24,
        `Expected clear space between hero wordmark and h1, got ${brandAndHeroCheck.heroGapToH1}px`
      );
      assert.equal(brandAndHeroCheck.heroWrapBg, "rgba(0, 0, 0, 0)");
      assert.equal(brandAndHeroCheck.heroWrapShadow, "none");
      const expectedInk = colorScheme === "light" ? "rgb(24, 24, 27)" : "rgb(244, 244, 246)";
      assert.equal(brandAndHeroCheck.heroInk, expectedInk);
      assert.equal(brandAndHeroCheck.navInk, expectedInk);
      assert.equal(brandAndHeroCheck.footerInk, expectedInk);
      assert.equal(brandAndHeroCheck.navOpacity, "1");

      // Ownership section removes eyebrow and renders 3 uniform compact cards with aligned links and truthful copy
      const ownershipCheck = await page.locator('section[aria-labelledby="ownership-heading"]').evaluate((section) => {
        const pageBg = getComputedStyle(document.querySelector(".public-site")).backgroundColor;
        const cards = [...section.querySelectorAll("[data-ownership-card]")];
        const headingText = section.querySelector("#ownership-heading")?.textContent?.trim() ?? "";
        return {
          hasEyebrow: /Local-first\s*&\s*ownership/i.test(section.textContent ?? ""),
          headingText,
          cardCount: cards.length,
          cards: cards.map((card) => {
            const rect = card.getBoundingClientRect();
            const style = getComputedStyle(card);
            const link = card.querySelector("a");
            const linkRect = link?.getBoundingClientRect();
            return {
              id: card.getAttribute("data-ownership-card"),
              height: rect.height,
              bg: style.backgroundColor,
              pageBg,
              borderTop: style.borderTopWidth,
              boxShadow: style.boxShadow,
              href: link?.getAttribute("href"),
              linkTop: linkRect?.top ?? 0,
              text: card.textContent ?? "",
            };
          }),
          sectionLinksCount: section.querySelectorAll("a").length,
        };
      });
      assert.equal(ownershipCheck.hasEyebrow, false, "Ownership eyebrow must be removed");
      assert.equal(ownershipCheck.headingText, "Your notes stay in your browser by default.");
      assert.equal(ownershipCheck.cardCount, 3);
      assert.equal(ownershipCheck.sectionLinksCount, 3, "No redundant 4th duplicate callout link");
      assert.deepEqual(
        ownershipCheck.cards.map((c) => c.href),
        ["/docs#storage-and-offline", "/docs#backup-and-restore", "/docs#self-hosting"]
      );
      for (const card of ownershipCheck.cards) {
        assert.equal(card.borderTop, "1px");
        assert.notEqual(card.bg, card.pageBg);
        assert.equal(card.boxShadow, "none");
      }
      const maxHeightDelta = Math.max(...ownershipCheck.cards.map((c) => c.height)) - Math.min(...ownershipCheck.cards.map((c) => c.height));
      const maxLinkTopDelta = Math.max(...ownershipCheck.cards.map((c) => c.linkTop)) - Math.min(...ownershipCheck.cards.map((c) => c.linkTop));
      assert.ok(maxHeightDelta <= 1, `Ownership cards must have uniform height: ${JSON.stringify(ownershipCheck.cards.map((c) => c.height))}`);
      assert.ok(maxLinkTopDelta <= 1, `Ownership card links must align horizontally: ${JSON.stringify(ownershipCheck.cards.map((c) => c.linkTop))}`);
      assert.match(ownershipCheck.cards[0].text, /Clearing site data/i);
      assert.match(ownershipCheck.cards[0].text, /evict/i);
      assert.match(ownershipCheck.cards[1].text, /no automatic cloud backup or sync/i);
      assert.match(ownershipCheck.cards[2].text, /access controls/i);

      // Clear scale and weight contrast on "Big ideas. Little notes." with readable muted ink
      const stackHeadingMetrics = await page.locator("#stack-heading").evaluate((h2) => {
        const spans = [...h2.querySelectorAll(":scope > span")];
        const [bigStyle, littleStyle] = spans.map((s) => getComputedStyle(s));
        return {
          bigSize: parseFloat(bigStyle.fontSize),
          littleSize: parseFloat(littleStyle.fontSize),
          bigWeight: parseInt(bigStyle.fontWeight, 10),
          littleWeight: parseInt(littleStyle.fontWeight, 10),
          littleColor: littleStyle.color,
        };
      });
      assert.ok(
        stackHeadingMetrics.bigSize >= stackHeadingMetrics.littleSize * 1.6,
        `Expected strong scale contrast on Big ideas / Little notes: ${JSON.stringify(stackHeadingMetrics)}`
      );
      assert.ok(stackHeadingMetrics.bigWeight > stackHeadingMetrics.littleWeight);

      // Minimized shadows on showcase shells and interactive note stack (no heavy 56px diffuse blur)
      assert.doesNotMatch(prominentRowMetrics.canvas.boxShadow, /56px/);
      const stackCardShadow = await page.locator('.public-note-stack-card[data-depth="0"]').evaluate((el) => getComputedStyle(el).boxShadow);
      assert.doesNotMatch(stackCardShadow, /36px/);

      // Forced opposite theme updates logo ink, yellow ink underlines, loop, and List mark (not stuck to OS theme)
      const oppositeThemeLabel = colorScheme === "dark" ? "Light theme" : "Dark theme";
      await page.getByRole("button", { name: oppositeThemeLabel }).filter({ visible: true }).first().click();
      const forcedCheck = await page.evaluate(() => ({
        heroWordmarkInk: getComputedStyle(document.querySelector("[data-hero-wordmark] feFlood")).floodColor,
        navMarkInk: getComputedStyle(document.querySelector('header [data-slot="brand-mark"] feFlood')).floodColor,
        underlineColors: [...document.querySelectorAll("[data-ink-underline]")].map((el) => getComputedStyle(el).color),
        loopColor: getComputedStyle(document.querySelector("[data-ink-loop]")).color,
        listMarkColor: getComputedStyle(document.querySelector("[data-list-view-mark]")).color,
      }));
      const oppositeInk = colorScheme === "dark" ? "rgb(24, 24, 27)" : "rgb(244, 244, 246)";
      assert.equal(forcedCheck.heroWordmarkInk, oppositeInk);
      assert.equal(forcedCheck.navMarkInk, oppositeInk);
      assert.equal(forcedCheck.underlineColors.length, 2);
      assert.ok(forcedCheck.underlineColors.every((c) => isVisiblyYellow(c)), `Forced theme underlines must stay yellow: ${JSON.stringify(forcedCheck.underlineColors)}`);
      assert.ok(isVisiblyYellow(forcedCheck.loopColor), `Forced theme loop must stay yellow: ${forcedCheck.loopColor}`);
      assert.ok(isVisiblyYellow(forcedCheck.listMarkColor), `Forced theme List mark must stay yellow: ${forcedCheck.listMarkColor}`);
      await page.getByRole("button", { name: "System theme" }).filter({ visible: true }).first().click();

      assert.match(await canvasItem.textContent(), /Freeform canvas/);
      assert.match(await canvasItem.textContent(), /Arrange ideas anywhere on the board\./);
      assert.match(await canvasItem.textContent(), /2048/);
      assert.match(await listItem.textContent(), /List view/);
      assert.match(
        await listItem.textContent(),
        /Switch to a tidy stack whenever you want focus—your canvas layout stays right where you left it\./
      );
      assert.match(await listItem.textContent(), /In progress/);
      const autosaveCopyText = (await autosaveItem.locator("[data-feature-copy]").textContent()) ?? "";
      assert.match(autosaveCopyText, /Your thoughts\.\s*Your data\./);
      assert.match(
        autosaveCopyText,
        /Your notes save as you work\. Export a portable JSON backup and restore it whenever you need it\./
      );
      assert.doesNotMatch(autosaveCopyText, /sync|cloud|automatic backup/i);
      assert.match(await autosaveItem.textContent(), /note-it-backup-2026-12-02\.json/);
      assert.match(await autosaveItem.textContent(), /Backup & restore/);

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

      // Verify no horizontal dividers between landing sections, while navbar and footer dividers match /docs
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
          footerBorderTopColor: getComputedStyle(footer).borderTopColor,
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
      assert.equal(backdropAndDividers.footerBorderTop, "1px");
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
      if (colorScheme === "light") {
        const dotOpacity = (gradient) => Number(gradient.match(/rgba\(24, 24, 27, ([\d.]+)\)/)?.[1]);
        const pageOpacity = dotOpacity(backdropAndDividers.siteBgImage);
        const heroOpacity = dotOpacity(backdropAndDividers.heroDotsBgImage);
        assert.ok(pageOpacity >= 0.07 && pageOpacity <= 0.09, "Light page dots should remain subtly visible");
        assert.ok(heroOpacity >= 0.06 && heroOpacity <= 0.08, "Light hero dots should have a gentle contrast boost");
      }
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

      // Verify /docs visuals keep non-continuous backdrop, footer divider parity, and shared compact navbar mark
      await page.goto(new URL("/docs", origin).href);
      const docsCheck = await page.evaluate(() => ({
        siteBgImage: getComputedStyle(document.querySelector(".public-site")).backgroundImage,
        docsHeaderBgImage: getComputedStyle(document.querySelector(".public-dot-surface")).backgroundImage,
        footerBorderTop: getComputedStyle(document.querySelector("footer")).borderTopWidth,
        footerBorderTopColor: getComputedStyle(document.querySelector("footer")).borderTopColor,
        headerBrandFit: document.querySelector('header [data-slot="brand-mark"]')?.getAttribute("data-brand-mark-fit"),
        headerHeight: document.querySelector("header")?.getBoundingClientRect().height,
      }));
      assert.equal(docsCheck.siteBgImage, "none");
      assert.match(docsCheck.docsHeaderBgImage, /radial-gradient/);
      assert.equal(docsCheck.footerBorderTop, "1px");
      assert.equal(docsCheck.footerBorderTopColor, backdropAndDividers.footerBorderTopColor);
      assert.equal(docsCheck.headerBrandFit, "tight");
      assert.equal(docsCheck.headerHeight, 61);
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
    const heading = page.locator("#features-heading");
    assert.equal(await heading.locator("button").count(), 0);
    assert.equal(await page.locator("[data-demo-motion-toggle]").count(), 0);
    assert.equal(await heading.evaluate(el => el.nextElementSibling.id), "feature-showcase-demos");
    const items = page.locator("[data-feature-showcase] [data-feature-item]");
    assert.equal(await items.count(), 3);
    const styles = await page.locator("[data-feature-showcase] .public-animated-content").evaluateAll((elements) =>
      elements.map((el) => ({
        opacity: getComputedStyle(el).opacity,
        transform: getComputedStyle(el).transform,
      }))
    );
    assert.ok(styles.every((entry) => entry.opacity === "1" && entry.transform === "none"));
    const noJsDemoParts = await page
      .locator(
        '[data-feature-showcase] :is([data-demo-canvas-world], [data-demo-canvas-note="yellow"], [data-demo-canvas-note="peach"], [data-demo-canvas-note="sage"], [data-demo-list-note="yellow"], [data-demo-list-note="peach"], [data-demo-list-note="sage"], [data-demo-autosave-note="yellow"], [data-demo-autosave-note="peach"], [data-demo-autosave-note="sage"], [data-demo-static-backup-pill])'
      )
      .evaluateAll((elements) =>
        elements.map((el) => ({
          opacity: getComputedStyle(el).opacity,
          transform: getComputedStyle(el).transform,
        }))
      );
    assert.equal(noJsDemoParts.length, 11);
    assert.ok(noJsDemoParts.every((entry) => entry.opacity === "1" && entry.transform === "none"));
    const noJsAutosaveStage = await page.locator('[data-demo-kind="autosave-backup"]').evaluate((board) => ({
      cursorOpacity: getComputedStyle(board.querySelector("[data-demo-autosave-cursor]")).opacity,
      saveStatus: board.getAttribute("data-demo-save-status"),
      noteCount: board.getAttribute("data-demo-note-count"),
      dialogView: board.getAttribute("data-demo-dialog-view"),
      yellowBody: board.querySelector("[data-demo-autosave-body-text]")?.textContent,
    }));
    assert.equal(noJsAutosaveStage.cursorOpacity, "0");
    assert.equal(noJsAutosaveStage.saveStatus, "saved");
    assert.equal(noJsAutosaveStage.noteCount, "3");
    assert.equal(noJsAutosaveStage.dialogView, "closed");
    assert.equal(noJsAutosaveStage.yellowBody, "Pack notes");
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
    assert.deepEqual(noJsStagePlaybacks, [null, null, null]);
    const showcaseText = (await page.locator("[data-feature-showcase]").textContent()) ?? "";
    for (const expected of [
      "Shelf layout",
      "Morning priorities",
      "Sprint checklist",
      "Saved",
      "Backup",
      "note-it-backup-2026-12-02.json",
      "In backup",
      "To add",
      "Already saved",
      "Conflicts",
      "Confirm restore",
    ]) {
      assert.ok(showcaseText.includes(expected), `Expected no-JS demo copy to include "${expected}"`);
    }
    assert.match(
      await page.locator(".public-site").evaluate((el) => getComputedStyle(el).backgroundImage),
      /radial-gradient/
    );
    assert.equal(
      await page.locator("footer").evaluate((el) => getComputedStyle(el).borderTopWidth),
      "1px"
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
    await page.getByText(/Clearing site data removes them and browsers can evict local storage/i).waitFor({ state: "visible" });
    await page.getByText(/no automatic cloud backup or sync/i).waitFor({ state: "visible" });
    await page.getByText(/keep it private or add access controls before exposing shared data/i).waitFor({ state: "visible" });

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
    const artwork = await page.locator("[data-sticker-fallback] img").evaluate(async (image) => {
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0, 64, 64);
      const pixels = ctx.getImageData(0, 0, 64, 64).data;
      const counts = { dark: 0, white: 0, transparent: 0, colored: 0 };
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b, a] = pixels.subarray(i, i + 4);
        if (a === 0) counts.transparent++;
        if (a < 250) continue;
        if (Math.max(r, g, b) - Math.min(r, g, b) > 8) counts.colored++;
        if (r === 24 && g === 24 && b === 27) counts.dark++;
        if (r > 247 && g > 247 && b > 247) counts.white++;
      }
      return counts;
    });
    assert.equal(artwork.colored, 0);
    assert.ok(artwork.dark > 0 && artwork.white > 0 && artwork.transparent > 0);

    await stage.evaluate((element) => new Promise((resolve) => {
      const observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(element);
      window.scrollTo({ top: 0, behavior: "instant" });
    }));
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
      return stages.length === 3 && stages.every((el) => el.getAttribute("data-demo-playback") === "paused");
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
        const board = el.querySelector('[data-demo-kind="autosave-backup"]');
        const cursor = el.querySelector("[data-demo-autosave-cursor]");
        return {
          id,
          inView: el.getAttribute("data-demo-in-view"),
          playback: el.getAttribute("data-demo-playback"),
          playState: board?.getAttribute("data-demo-autosave-state") ?? null,
          currentTime: parseFloat(board?.getAttribute("data-demo-time") ?? "-1"),
          cursorMode: cursor?.getAttribute("data-demo-cursor-mode") ?? null,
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
    const initialAutosave = initialStates.find((s) => s.id === "autosave-backup");
    assert.equal(initialAutosave?.cursorMode, "hidden");

    // Demos never introduce faux interactive/focusable controls inside visual stages
    assert.equal(
      await page.locator('[data-feature-visual] :is(button, a[href], input, textarea, select, [tabindex])').count(),
      0
    );

    // One accessible Pause/Resume toggle controls all three feature animations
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

    // Keyboard control: Enter pauses all feature animations (including an in-view demo); Space resumes them
    const focusStyles = await motionToggle.evaluate((el) => {
      // Keep the running Canvas demo in view while focusing the footer preference.
      el.focus({ preventScroll: true });
      const s = getComputedStyle(el);
      return { boxShadow: s.boxShadow, outlineStyle: s.outlineStyle };
    });
    assert.ok(focusStyles.boxShadow !== "none" || focusStyles.outlineStyle !== "none");

    await page.keyboard.press("Enter");
    const resumeToggle = page.getByRole("button", { name: "Resume feature animations" });
    await resumeToggle.waitFor({ state: "visible" });
    assert.equal(await resumeToggle.getAttribute("data-demo-motion-state"), "paused");
    await page.locator('[data-demo-stage="freeform-canvas"][data-demo-playback="paused"]').waitFor();
    await page.locator('[data-demo-kind="freeform-canvas"][data-demo-canvas-state="paused"]').waitFor();
    assert.equal(
      await page.locator('footer [role="status"]').textContent(),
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

    // Keyboard Space resumes motion and starts currently visible demo cleanly
    await resumeToggle.scrollIntoViewIfNeeded();
    await resumeToggle.focus();
    await resumeToggle.press("Space");
    await motionToggle.waitFor({ state: "visible" });
    assert.equal(await motionToggle.getAttribute("data-demo-motion-state"), "playing");
    assert.equal(
      await page.locator('footer [role="status"]').textContent(),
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

    // Demo 3: Combined Autosave & Backup — 14.4s GSAP choreography with typing, Saving…/Saved, simulated browser reload, export (Download started), separate fresh workspace, restore preview (3/3/0/0), Confirm restore to original positions, zero side effects & seamless wrap
    const isolationEvents = { downloads: 0, fileChoosers: 0, navigations: 0 };
    page.on("download", () => { isolationEvents.downloads += 1; });
    page.on("filechooser", () => { isolationEvents.fileChoosers += 1; });
    page.on("framenavigated", () => { isolationEvents.navigations += 1; });
    await page.evaluate(() => {
      window.__autosaveIsolation = {
        idbOpens: 0,
        objectUrls: 0,
        anchorDownloads: 0,
        filePickers: 0,
        historyPushes: 0,
      };
      const origOpen = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...args) {
        window.__autosaveIsolation.idbOpens += 1;
        return origOpen.apply(this, args);
      };
      const origCreateObjectURL = URL.createObjectURL;
      URL.createObjectURL = function (...args) {
        window.__autosaveIsolation.objectUrls += 1;
        return origCreateObjectURL.apply(this, args);
      };
      const origAnchorClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function (...args) {
        if (this.hasAttribute("download")) window.__autosaveIsolation.anchorDownloads += 1;
        return origAnchorClick.apply(this, args);
      };
      if (typeof window.showOpenFilePicker === "function") {
        const origPicker = window.showOpenFilePicker;
        window.showOpenFilePicker = function (...args) {
          window.__autosaveIsolation.filePickers += 1;
          return origPicker.apply(this, args);
        };
      }
      const origPushState = history.pushState;
      history.pushState = function (...args) {
        window.__autosaveIsolation.historyPushes += 1;
        return origPushState.apply(this, args);
      };
    });

    await scrollDemoIntoView("autosave-backup");
    await page.locator('[data-demo-stage="autosave-backup"][data-demo-playback="running"]').waitFor();
    await page.locator('[data-demo-kind="autosave-backup"][data-demo-autosave-state="running"]').waitFor();

    const autosaveChoreography = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="autosave-backup"]');
      const surface = board.querySelector("[data-demo-autosave-surface]");
      const browserBar = board.querySelector("[data-demo-browser-bar]");
      const workspaceHeader = board.querySelector("[data-demo-workspace-header]");
      const reloadBtn = board.querySelector("[data-demo-browser-reload]");
      const reloadProgress = board.querySelector("[data-demo-reload-progress]");
      const backupBtn = board.querySelector("[data-demo-backup-btn]");
      const saveStatusPill = board.querySelector("[data-demo-save-status-pill]");
      const saveSpinner = board.querySelector("[data-demo-save-spinner]");
      const yellow = board.querySelector('[data-demo-autosave-note="yellow"]');
      const peach = board.querySelector('[data-demo-autosave-note="peach"]');
      const sage = board.querySelector('[data-demo-autosave-note="sage"]');
      const editable = board.querySelector("[data-demo-autosave-editable]");
      const bodyTextEl = board.querySelector("[data-demo-autosave-body-text]");
      const caretEl = board.querySelector("[data-demo-autosave-caret]");
      const emptyWorkspace = board.querySelector("[data-demo-empty-workspace]");
      const dialog = board.querySelector("[data-demo-backup-dialog]");
      const downloadBtn = board.querySelector("[data-demo-download-btn]");
      const downloadStartedRow = board.querySelector("[data-demo-download-started]");
      const downloadChip = board.querySelector("[data-demo-download-file]");
      const chooseFileBtn = board.querySelector("[data-demo-choose-file-btn]");
      const filePicker = board.querySelector("[data-demo-file-picker]");
      const filePickerRow = board.querySelector("[data-demo-file-picker-row]");
      const previewFilename = board.querySelector("[data-demo-preview-filename]");
      const confirmRestoreBtn = board.querySelector("[data-demo-confirm-restore-btn]");
      const cursor = board.querySelector("[data-demo-autosave-cursor]");
      const pressRing = board.querySelector("[data-demo-autosave-press-ring]");

      const noteRefs = { yellow, peach, sage };
      const phasesSeen = new Set();
      const cursorModesSeen = new Set();
      const typedLengthsSeen = new Set();
      let sameDomNodesAlways = true;
      let startRects = null;
      let postReloadRects = null;
      let postRestoreRects = null;
      let maxRingOpacity = 0;
      let sawFieldFocusRing = false;
      let sawVisibleCaret = false;
      let sawSavingWithSpinner = false;
      let sawSavedWithCheck = false;
      let sawReloadSweep = false;
      let reloadButtonDistinctFromHeader =
        browserBar.contains(reloadBtn) && !workspaceHeader.contains(reloadBtn);
      let sawReloadPreservedData = false;
      let sawBackupDialogExport = false;
      let sawDownloadStartedNotComplete = false;
      let exportedFilename = null;
      let sawEmergingDownloadChip = false;
      let sawFreshEmptyWorkspace = false;
      let sawNoNewBoardOrDeleteText = true;
      let pickerFilename = null;
      let previewFilenameText = null;
      let previewCounts = null;
      let sawRestoredDialogFeedback = false;
      let sawRestoredNotesWithReminder = false;
      let sawRestoredHeaderFeedback = false;
      let sawResetText = false;
      let maxResetGeometryShift = 0;
      let sawCycle2Wrap = false;
      let containmentFailure = null;
      const hotspotHits = {
        field: false,
        reload: false,
        backupExport: false,
        download: false,
        backupRestore: false,
        chooseFile: false,
        filePickerRow: false,
        confirmRestore: false,
      };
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
      const cursorInside = (cx, cy, box, pad = 4) =>
        cx >= box.left - pad && cx <= box.right + pad && cy >= box.top - pad && cy <= box.bottom + pad;

      await new Promise((resolve) => {
        const deadline = performance.now() + 20000;
        const step = () => {
          const phase = board.getAttribute("data-demo-phase") ?? "";
          const time = parseFloat(board.getAttribute("data-demo-time") ?? "0");
          const cycle = parseInt(board.getAttribute("data-demo-cycle") ?? "0", 10);
          const saveStatus = board.getAttribute("data-demo-save-status") ?? "";
          const dialogView = board.getAttribute("data-demo-dialog-view") ?? "";
          const workspaceContext = board.getAttribute("data-demo-workspace-context") ?? "";
          const noteCount = board.getAttribute("data-demo-note-count") ?? "";
          const cursorMode = cursor.getAttribute("data-demo-cursor-mode") ?? "";
          const cursorX = parseFloat(cursor.getAttribute("data-demo-cursor-x") ?? "0");
          const cursorY = parseFloat(cursor.getAttribute("data-demo-cursor-y") ?? "0");

          if (phase) phasesSeen.add(phase);
          if (cursorMode) cursorModesSeen.add(cursorMode);

          if (
            board.querySelector('[data-demo-autosave-note="yellow"]') !== noteRefs.yellow ||
            board.querySelector('[data-demo-autosave-note="peach"]') !== noteRefs.peach ||
            board.querySelector('[data-demo-autosave-note="sage"]') !== noteRefs.sage
          ) {
            sameDomNodesAlways = false;
          }

          const bRect = board.getBoundingClientRect();
          const sRect = surface.getBoundingClientRect();
          const yRect = relRect(yellow, sRect);
          const pRect = relRect(peach, sRect);
          const gRect = relRect(sage, sRect);
          const ringOp = parseFloat(getComputedStyle(pressRing).opacity);
          maxRingOpacity = Math.max(maxRingOpacity, ringOp);

          // Cursor must always remain inside stage bounds
          if (cursorMode !== "hidden" && (cursorX < 0 || cursorX > bRect.width || cursorY < 0 || cursorY > bRect.height)) {
            containmentFailure = { reason: "cursor-out-of-bounds", phase, cursorX, cursorY };
          }

          if (!startRects && phase === "canvas-rest" && cycle === 0) {
            startRects = { yellow: yRect, peach: pRect, sage: gRect };
          }

          if (phase === "focus-note") {
            if (cursorInside(cursorX, cursorY, relRect(editable, bRect), 6)) {
              hotspotHits.field = true;
            }
          }

          if (phase === "focus-note" || phase === "type-reminder") {
            if (getComputedStyle(editable).boxShadow !== "none") sawFieldFocusRing = true;
            if (parseFloat(getComputedStyle(caretEl).opacity) > 0.5) sawVisibleCaret = true;
            typedLengthsSeen.add((bodyTextEl.textContent ?? "").length);
            if (
              saveStatus === "saving" &&
              saveStatusPill.textContent?.includes("Saving…") &&
              getComputedStyle(saveSpinner).display !== "none"
            ) {
              sawSavingWithSpinner = true;
            }
          }

          if (phase === "autosave-confirm") {
            if (saveStatus === "saved" && saveStatusPill.textContent?.includes("Saved")) {
              sawSavedWithCheck = true;
            }
          }

          if (phase === "click-reload") {
            if (cursorInside(cursorX, cursorY, relRect(reloadBtn, bRect), 5)) {
              hotspotHits.reload = true;
            }
          }

          if (phase === "browser-reload") {
            if (parseFloat(getComputedStyle(reloadProgress).opacity) > 0.2) {
              sawReloadSweep = true;
            }
            if (time >= 4.74) {
              postReloadRects = { yellow: yRect, peach: pRect, sage: gRect };
              if (
                bodyTextEl.textContent === "Pack notes + call Alex" &&
                yellow.getAttribute("data-note-color") === "yellow" &&
                yellow.getAttribute("data-note-status") === "todo" &&
                peach.getAttribute("data-note-color") === "peach" &&
                peach.getAttribute("data-note-status") === "in_progress" &&
                sage.getAttribute("data-note-color") === "sage" &&
                sage.getAttribute("data-note-status") === "done"
              ) {
                sawReloadPreservedData = true;
              }
            }
          }

          if (phase === "click-backup-export") {
            if (cursorInside(cursorX, cursorY, relRect(backupBtn, bRect), 5)) {
              hotspotHits.backupExport = true;
            }
          }

          if (dialogView === "export" || dialogView === "export-started") {
            const dRect = dialog.getBoundingClientRect();
            if (dRect.left < bRect.left - 1 || dRect.right > bRect.right + 1 || dRect.top < bRect.top - 1 || dRect.bottom > bRect.bottom + 1) {
              containmentFailure = { reason: "dialog-out-of-bounds", phase, dialogView };
            }
            if (parseFloat(getComputedStyle(dialog).opacity) > 0.7) {
              sawBackupDialogExport = true;
            }
          }

          if (phase === "click-download") {
            if (cursorInside(cursorX, cursorY, relRect(downloadBtn, bRect), 5)) {
              hotspotHits.download = true;
            }
            if (
              dialogView === "export-started" &&
              parseFloat(getComputedStyle(downloadStartedRow).opacity) > 0.7
            ) {
              const txt = downloadStartedRow.textContent ?? "";
              if (/Download started/i.test(txt) && !/Download complete|Downloaded/i.test(txt)) {
                sawDownloadStartedNotComplete = true;
              }
            }
            if (parseFloat(getComputedStyle(downloadChip).opacity) > 0.7) {
              exportedFilename = downloadChip.getAttribute("data-backup-filename");
              const cRect = downloadChip.getBoundingClientRect();
              if (cRect.left >= bRect.left - 1 && cRect.right <= bRect.right + 1 && cRect.top >= bRect.top - 1 && cRect.bottom <= bRect.bottom + 1) {
                sawEmergingDownloadChip = true;
              }
            }
          }

          if (phase === "switch-fresh-workspace" || phase === "approach-backup-restore") {
            if (
              workspaceContext === "fresh" &&
              noteCount === "0" &&
              parseFloat(getComputedStyle(emptyWorkspace).opacity) > 0.8 &&
              emptyWorkspace.textContent?.includes("Your workspace is clear")
            ) {
              sawFreshEmptyWorkspace = true;
            }
            const headerTxt = workspaceHeader.textContent ?? "";
            if (/New board|Delete/i.test(headerTxt)) {
              sawNoNewBoardOrDeleteText = false;
            }
          }

          if (phase === "click-backup-restore") {
            if (cursorInside(cursorX, cursorY, relRect(backupBtn, bRect), 5)) {
              hotspotHits.backupRestore = true;
            }
          }

          if (phase === "select-backup-file") {
            if (cursorInside(cursorX, cursorY, relRect(chooseFileBtn, bRect), 5)) {
              hotspotHits.chooseFile = true;
            }
            if (parseFloat(getComputedStyle(filePicker).opacity) > 0.7) {
              pickerFilename = filePickerRow.getAttribute("data-backup-filename");
              if (cursorInside(cursorX, cursorY, relRect(filePickerRow, bRect), 5)) {
                hotspotHits.filePickerRow = true;
              }
            }
          }

          if (phase === "approach-confirm-restore" && dialogView === "restore-preview") {
            previewFilenameText = previewFilename.textContent?.trim() ?? null;
            previewCounts = {
              inBackup: board.querySelector('[data-demo-preview-stat="in-backup"]')?.textContent?.trim(),
              toAdd: board.querySelector('[data-demo-preview-stat="to-add"]')?.textContent?.trim(),
              alreadySaved: board.querySelector('[data-demo-preview-stat="already-saved"]')?.textContent?.trim(),
              conflicts: board.querySelector('[data-demo-preview-stat="conflicts"]')?.textContent?.trim(),
            };
          }

          if (phase === "confirm-restore") {
            if (cursorInside(cursorX, cursorY, relRect(confirmRestoreBtn, bRect), 5)) {
              hotspotHits.confirmRestore = true;
            }
            if (dialogView === "restore-done") {
              sawRestoredDialogFeedback = true;
            }
          }

          if (phase === "restored-hold") {
            if (!postRestoreRects) {
              postRestoreRects = { yellow: yRect, peach: pRect, sage: gRect };
            }
            if (
              noteCount === "3" &&
              bodyTextEl.textContent === "Pack notes + call Alex" &&
              yellow.getAttribute("data-note-color") === "yellow" &&
              peach.getAttribute("data-note-color") === "peach" &&
              sage.getAttribute("data-note-color") === "sage" &&
              yellow.getAttribute("data-note-status") === "todo" &&
              peach.getAttribute("data-note-status") === "in_progress" &&
              sage.getAttribute("data-note-status") === "done"
            ) {
              sawRestoredNotesWithReminder = true;
            }
            if (saveStatus === "restored" && saveStatusPill.textContent?.includes("Restored 3 notes")) {
              sawRestoredHeaderFeedback = true;
            }
          }

          if (phase === "reset-loop" && startRects) {
            for (const [k, r] of [["yellow", yRect], ["peach", pRect], ["sage", gRect]]) {
              const s = startRects[k];
              maxResetGeometryShift = Math.max(
                maxResetGeometryShift,
                Math.abs(r.left - s.left),
                Math.abs(r.top - s.top),
                Math.abs(r.width - s.width),
                Math.abs(r.height - s.height)
              );
            }
            if (bodyTextEl.textContent === "Pack notes") {
              sawResetText = true;
            }
          }

          if (cycle >= 1 && time >= 0.12) {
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

      const maxRectDrift = (a, b) =>
        a && b
          ? Math.max(
              ...["yellow", "peach", "sage"].flatMap((k) => [
                Math.abs(a[k].left - b[k].left),
                Math.abs(a[k].top - b[k].top),
                Math.abs(a[k].width - b[k].width),
                Math.abs(a[k].height - b[k].height),
              ])
            )
          : 999;

      return {
        phasesSeen: [...phasesSeen],
        cursorModesSeen: [...cursorModesSeen],
        typedLengthsSeen: [...typedLengthsSeen].sort((a, b) => a - b),
        sameDomNodesAlways,
        maxRingOpacity,
        sawFieldFocusRing,
        sawVisibleCaret,
        sawSavingWithSpinner,
        sawSavedWithCheck,
        sawReloadSweep,
        reloadButtonDistinctFromHeader,
        sawReloadPreservedData,
        reloadDrift: maxRectDrift(startRects, postReloadRects),
        sawBackupDialogExport,
        sawDownloadStartedNotComplete,
        exportedFilename,
        sawEmergingDownloadChip,
        sawFreshEmptyWorkspace,
        sawNoNewBoardOrDeleteText,
        pickerFilename,
        previewFilenameText,
        previewCounts,
        sawRestoredDialogFeedback,
        sawRestoredNotesWithReminder,
        sawRestoredHeaderFeedback,
        restoreDrift: maxRectDrift(startRects, postRestoreRects),
        maxResetGeometryShift,
        sawResetText,
        sawCycle2Wrap,
        containmentFailure,
        hotspotHits,
        boardCursorValue,
        isolation: window.__autosaveIsolation,
      };
    });

    for (const requiredPhase of [
      "approach-note",
      "focus-note",
      "type-reminder",
      "autosave-confirm",
      "approach-reload",
      "click-reload",
      "browser-reload",
      "approach-backup-export",
      "click-backup-export",
      "approach-download",
      "click-download",
      "switch-fresh-workspace",
      "approach-backup-restore",
      "click-backup-restore",
      "approach-choose-file",
      "select-backup-file",
      "approach-confirm-restore",
      "confirm-restore",
      "restored-hold",
      "reset-loop",
    ]) {
      assert.ok(
        autosaveChoreography.phasesSeen.includes(requiredPhase),
        `Expected Autosave & Backup choreography to traverse "${requiredPhase}", saw ${JSON.stringify(autosaveChoreography.phasesSeen)}`
      );
    }
    assert.equal(autosaveChoreography.sameDomNodesAlways, true);
    assert.ok(autosaveChoreography.cursorModesSeen.includes("pointer") && autosaveChoreography.cursorModesSeen.includes("text"));
    assert.ok(autosaveChoreography.maxRingOpacity > 0.15, "Expected visible tactile press ripple");
    assert.deepEqual(autosaveChoreography.hotspotHits, {
      field: true,
      reload: true,
      backupExport: true,
      download: true,
      backupRestore: true,
      chooseFile: true,
      filePickerRow: true,
      confirmRestore: true,
    });
    assert.equal(autosaveChoreography.sawFieldFocusRing, true);
    assert.equal(autosaveChoreography.sawVisibleCaret, true);
    assert.ok(
      autosaveChoreography.typedLengthsSeen.some((len) => len > 10 && len < 22) &&
        autosaveChoreography.typedLengthsSeen.includes(22),
      `Expected progressive typing from 10 to 22 chars, saw ${JSON.stringify(autosaveChoreography.typedLengthsSeen)}`
    );
    assert.equal(autosaveChoreography.sawSavingWithSpinner, true, "Expected Saving… spinner during edit");
    assert.equal(autosaveChoreography.sawSavedWithCheck, true, "Expected confirmed Saved state without manual save");
    assert.equal(autosaveChoreography.reloadButtonDistinctFromHeader, true);
    assert.equal(autosaveChoreography.sawReloadSweep, true, "Expected simulated browser reload sweep");
    assert.equal(autosaveChoreography.sawReloadPreservedData, true, "Expected exact note data/colors/statuses preserved across reload");
    assert.ok(autosaveChoreography.reloadDrift < 1.5, `Expected exact note geometry preserved across reload, drifted ${autosaveChoreography.reloadDrift}px`);
    assert.equal(autosaveChoreography.sawBackupDialogExport, true);
    assert.equal(autosaveChoreography.sawDownloadStartedNotComplete, true, "Export must report Download started, never completion");
    assert.equal(autosaveChoreography.exportedFilename, "note-it-backup-2026-12-02.json");
    assert.equal(autosaveChoreography.sawEmergingDownloadChip, true);
    assert.equal(autosaveChoreography.sawFreshEmptyWorkspace, true, "Expected clearly labeled separate fresh workspace with 0 notes");
    assert.equal(autosaveChoreography.sawNoNewBoardOrDeleteText, true);
    assert.equal(autosaveChoreography.pickerFilename, autosaveChoreography.exportedFilename, "File picker must select exact same exported JSON file");
    assert.equal(autosaveChoreography.previewFilenameText, autosaveChoreography.exportedFilename, "Restore preview must reference exact same JSON file");
    assert.deepEqual(autosaveChoreography.previewCounts, {
      inBackup: "In backup3",
      toAdd: "To add3",
      alreadySaved: "Already saved0",
      conflicts: "Conflicts0",
    });
    assert.equal(autosaveChoreography.sawRestoredDialogFeedback, true);
    assert.equal(autosaveChoreography.sawRestoredNotesWithReminder, true, "Expected 3 notes restored with edited reminder, colors, and statuses intact");
    assert.equal(autosaveChoreography.sawRestoredHeaderFeedback, true);
    assert.ok(autosaveChoreography.restoreDrift < 1.5, `Expected 3 notes restored to exact original coordinates, drifted ${autosaveChoreography.restoreDrift}px`);
    assert.ok(autosaveChoreography.maxResetGeometryShift < 0.75, `Expected zero-jump synthetic reset, shifted ${autosaveChoreography.maxResetGeometryShift}px`);
    assert.equal(autosaveChoreography.sawResetText, true);
    assert.equal(autosaveChoreography.sawCycle2Wrap, true);
    assert.equal(autosaveChoreography.containmentFailure, null);
    assert.notEqual(autosaveChoreography.boardCursorValue, "none");
    assert.deepEqual(isolationEvents, { downloads: 0, fileChoosers: 0, navigations: 0 });
    assert.deepEqual(autosaveChoreography.isolation, {
      idbOpens: 0,
      objectUrls: 0,
      anchorDownloads: 0,
      filePickers: 0,
      historyPushes: 0,
    });

    // Offscreen pause, hidden-tab pause, and live responsive resize for Autosave & Backup
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('[data-demo-stage="autosave-backup"][data-demo-playback="paused"]').waitFor();
    await page.locator('[data-demo-kind="autosave-backup"][data-demo-autosave-state="paused"]').waitFor();
    const autosaveOffscreenFreeze = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="autosave-backup"]');
      const before = parseFloat(board.getAttribute("data-demo-time") ?? "0");
      await new Promise((resolve) => setTimeout(resolve, 200));
      return Math.abs(parseFloat(board.getAttribute("data-demo-time") ?? "0") - before);
    });
    assert.ok(autosaveOffscreenFreeze < 0.001, `Expected offscreen Autosave demo to freeze, drifted ${autosaveOffscreenFreeze}s`);

    await scrollDemoIntoView("autosave-backup");
    await page.locator('[data-demo-kind="autosave-backup"][data-demo-autosave-state="running"]').waitFor();
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator('[data-demo-stage="autosave-backup"][data-demo-playback="paused"]').waitFor();
    await page.locator('[data-demo-kind="autosave-backup"][data-demo-autosave-state="paused"]').waitFor();
    const autosaveTabFreeze = await page.evaluate(async () => {
      const board = document.querySelector('[data-demo-kind="autosave-backup"]');
      const before = parseFloat(board.getAttribute("data-demo-time") ?? "0");
      await new Promise((resolve) => setTimeout(resolve, 200));
      return Math.abs(parseFloat(board.getAttribute("data-demo-time") ?? "0") - before);
    });
    assert.ok(autosaveTabFreeze < 0.001, `Expected hidden tab to freeze Autosave demo, drifted ${autosaveTabFreeze}s`);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator('[data-demo-stage="autosave-backup"][data-demo-playback="running"]').waitFor();

    // Live responsive resize mid-playback preserves running state and exact tablet height
    await page.setViewportSize({ width: 768, height: 840 });
    await scrollDemoIntoView("autosave-backup");
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const resizedAutosaveCheck = await page.evaluate(() => {
      const board = document.querySelector('[data-demo-kind="autosave-backup"]');
      return {
        state: board.getAttribute("data-demo-autosave-state"),
        boardHeight: board.getBoundingClientRect().height,
      };
    });
    assert.equal(resizedAutosaveCheck.state, "running");
    assert.equal(Math.round(resizedAutosaveCheck.boardHeight), 388);
    await page.setViewportSize({ width: 1280, height: 840 });
    await scrollDemoIntoView("autosave-backup");

    // Live OS reduced-motion media toggle stops motion immediately (including GSAP canvas, list, and autosave teardown) and removes active Pause/Resume control
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => {
      const toggle = document.querySelector("[data-demo-motion-toggle]");
      const stage = document.querySelector('[data-demo-stage="autosave-backup"]');
      const autosaveBoard = document.querySelector('[data-demo-kind="autosave-backup"]');
      const autosaveNotes = [...(autosaveBoard?.querySelectorAll("[data-demo-autosave-note]") ?? [])];
      const autosaveCursor = autosaveBoard?.querySelector("[data-demo-autosave-cursor]");
      const canvasBoard = document.querySelector('[data-demo-kind="freeform-canvas"]');
      const canvasWorld = document.querySelector("[data-demo-canvas-world]");
      const canvasCursor = document.querySelector("[data-demo-canvas-cursor]");
      const listBoard = document.querySelector('[data-demo-kind="list-view"]');
      const listNotes = [...(listBoard?.querySelectorAll("[data-demo-list-note]") ?? [])];
      const listCursor = listBoard?.querySelector("[data-demo-list-cursor]");
      return (
        !toggle &&
        stage?.getAttribute("data-demo-playback") === null &&
        autosaveBoard?.getAttribute("data-demo-autosave-state") === "static" &&
        autosaveBoard.getAttribute("data-demo-save-status") === "saved" &&
        autosaveBoard.getAttribute("data-demo-dialog-view") === "closed" &&
        autosaveNotes.length === 3 &&
        autosaveNotes.every((el) => getComputedStyle(el).transform === "none" && getComputedStyle(el).opacity === "1") &&
        autosaveCursor?.getAttribute("data-demo-cursor-mode") === "hidden" &&
        autosaveBoard.querySelector("[data-demo-autosave-body-text]")?.textContent === "Pack notes" &&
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

    // Live toggle back to no-preference restores the control and resumes the in-view demo (and List View & Freeform Canvas on scroll)
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator('[data-demo-stage="autosave-backup"][data-demo-playback="running"]').waitFor();
    await page.locator('[data-demo-kind="autosave-backup"][data-demo-autosave-state="running"]').waitFor();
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

      // The footer preference stays within bounds and keeps the feature heading stable (touch & click).
      const heading = page.locator("#features-heading");
      assert.equal(await page.locator('section[aria-labelledby="features-heading"] button').count(), 0);
      const headingHeightPlaying = (await heading.boundingBox()).height;
      const toggle = page.locator("footer [data-demo-motion-toggle]");
      const toggleBox = await toggle.boundingBox();
      assert.ok(toggleBox && toggleBox.x >= 0 && toggleBox.x + toggleBox.width <= width, `Toggle overflowed at ${width}px`);
      assert.ok(toggleBox.height >= 36, `Touch target height < 36px at ${width}px`);
      if (width <= 390) {
        await toggle.tap();
      } else {
        await toggle.click();
      }
      assert.equal((await heading.boundingBox()).height, headingHeightPlaying, `Feature heading shifted at ${width}px`);
      if (width <= 390) {
        await toggle.tap();
      } else {
        await toggle.click();
      }

      // All 5 refined headings, hero wordmark, sparse ink underlines + loop, List view mark, and ownership cards stay within viewport bounds without clipping
      const headingAndUnderlineBounds = await page.evaluate((vw) => {
        const nodes = [
          document.querySelector('[data-hero-wordmark] [data-slot="brand-logo"]'),
          document.querySelector("#features-heading"),
          ...document.querySelectorAll("[data-feature-item] h3"),
          document.querySelector("#stack-heading"),
          ...document.querySelectorAll("[data-ink-underline]"),
          ...document.querySelectorAll("[data-ink-loop]"),
          document.querySelector("[data-list-view-mark]"),
          ...document.querySelectorAll("[data-ownership-card]"),
        ];
        return nodes.map((el) => {
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName,
            left: r.left,
            right: r.right,
            fits: r.left >= -1 && r.right <= vw + 1 && r.width > 0 && r.height > 0,
          };
        });
      }, width);
      assert.equal(headingAndUnderlineBounds.length, 13);
      assert.ok(
        headingAndUnderlineBounds.every((b) => b.fits),
        `Heading, icon, mark, card, or underline clipped/overflowed at ${width}px: ${JSON.stringify(headingAndUnderlineBounds)}`
      );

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

      // Autosave & Backup demo matches Canvas width/height, places visual right of copy on md+ (4/8 tablet, 3/7 desktop), stacks copy-first on <768px, and contains notes, dialog, file picker, download chip & cursor at every breakpoint
      const autosaveDemo = page.locator('[data-demo-kind="autosave-backup"]');
      await autosaveDemo.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.locator('[data-demo-stage="autosave-backup"][data-demo-playback="running"]').waitFor();
      await page.locator('[data-demo-kind="autosave-backup"][data-demo-autosave-state="running"]').waitFor();

      const autosaveResponsiveCheck = await page.evaluate(async () => {
        const canvasBoard = document.querySelector('[data-demo-kind="freeform-canvas"]');
        const item = document.querySelector('[data-feature-item="autosave-backup"]');
        const copyBox = item.querySelector("[data-feature-copy]").getBoundingClientRect();
        const visualBox = item.querySelector("[data-feature-visual]").getBoundingClientRect();
        const board = item.querySelector('[data-demo-kind="autosave-backup"]');
        const surface = board.querySelector("[data-demo-autosave-surface]");
        const dialog = board.querySelector("[data-demo-backup-dialog]");
        const filePicker = board.querySelector("[data-demo-file-picker]");
        const downloadChip = board.querySelector("[data-demo-download-file]");
        const cursor = board.querySelector("[data-demo-autosave-cursor]");
        const notes = ["yellow", "peach", "sage"].map((id) =>
          board.querySelector(`[data-demo-autosave-note="${id}"]`)
        );
        const overlaps = (a, b) =>
          !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5);

        let sawTypingOrSave = false;
        let sawDialogOpen = false;
        let sawPreviewReadable = false;
        const failures = [];

        await new Promise((resolve) => {
          const deadline = performance.now() + 16000;
          const tick = () => {
            const phase = board.getAttribute("data-demo-phase") ?? "";
            const dialogView = board.getAttribute("data-demo-dialog-view") ?? "";
            const b = board.getBoundingClientRect();
            const s = surface.getBoundingClientRect();

            if (phase === "type-reminder" || phase === "autosave-confirm") {
              sawTypingOrSave = true;
            }
            if (dialogView === "export" || dialogView === "export-started" || dialogView === "restore-preview") {
              sawDialogOpen = true;
              const d = dialog.getBoundingClientRect();
              if (d.left < b.left - 2 || d.right > b.right + 2 || d.top < b.top - 2 || d.bottom > b.bottom + 2) {
                failures.push({ phase, reason: "dialog-overflow", d, b });
              }
              if (dialogView === "restore-preview") {
                const statBoxes = [
                  "in-backup",
                  "to-add",
                  "already-saved",
                  "conflicts",
                ].map((k) => board.querySelector(`[data-demo-preview-stat="${k}"]`).getBoundingClientRect());
                const confirmBox = board.querySelector("[data-demo-confirm-restore-btn]").getBoundingClientRect();
                const allInsideDialog = [...statBoxes, confirmBox].every(
                  (r) => r.width > 0 && r.height > 0 && r.left >= d.left - 1 && r.right <= d.right + 1 && r.top >= d.top - 1 && r.bottom <= d.bottom + 1
                );
                if (!allInsideDialog) {
                  failures.push({ phase, reason: "preview-controls-clipped" });
                } else {
                  sawPreviewReadable = true;
                }
              }
            }
            if (parseFloat(getComputedStyle(filePicker).opacity) > 0.5) {
              const fp = filePicker.getBoundingClientRect();
              if (fp.left < b.left - 2 || fp.right > b.right + 2 || fp.top < b.top - 2 || fp.bottom > b.bottom + 2) {
                failures.push({ phase, reason: "picker-overflow" });
              }
            }
            if (parseFloat(getComputedStyle(downloadChip).opacity) > 0.5) {
              const dc = downloadChip.getBoundingClientRect();
              if (dc.left < b.left - 2 || dc.right > b.right + 2 || dc.top < b.top - 2 || dc.bottom > b.bottom + 2) {
                failures.push({ phase, reason: "chip-overflow" });
              }
            }
            const cx = parseFloat(cursor.getAttribute("data-demo-cursor-x") ?? "0");
            const cy = parseFloat(cursor.getAttribute("data-demo-cursor-y") ?? "0");
            if (cursor.getAttribute("data-demo-cursor-mode") !== "hidden" && (cx < 0 || cx > b.width || cy < 0 || cy > b.height)) {
              failures.push({ phase, reason: "cursor-overflow", cx, cy });
            }
            if (phase === "canvas-rest" || phase === "autosave-confirm" || phase === "restored-hold") {
              const rects = notes.map((el) => el.getBoundingClientRect());
              const inSurface = rects.every(
                (r) => r.left >= s.left - 2 && r.right <= s.right + 2 && r.top >= s.top - 2 && r.bottom <= s.bottom + 2
              );
              const hasOverlap =
                overlaps(rects[0], rects[1]) || overlaps(rects[0], rects[2]) || overlaps(rects[1], rects[2]);
              if (!inSurface || hasOverlap) {
                failures.push({ phase, inSurface, hasOverlap });
              }
            }

            if ((sawTypingOrSave && sawDialogOpen && sawPreviewReadable) || performance.now() >= deadline) {
              resolve();
              return;
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });

        const canvasRect = canvasBoard.getBoundingClientRect();
        const autosaveRect = board.getBoundingClientRect();
        const totalTracks = copyBox.width + visualBox.width;
        return {
          scrollWidth: document.documentElement.scrollWidth,
          stackedCopyAbove: copyBox.bottom <= visualBox.top + 1,
          copyLeftOfVisual: copyBox.right <= visualBox.left + 1,
          visualShare: visualBox.width / totalTracks,
          autosaveWidth: autosaveRect.width,
          autosaveHeight: autosaveRect.height,
          canvasWidth: canvasRect.width,
          canvasHeight: canvasRect.height,
          sawTypingOrSave,
          sawDialogOpen,
          sawPreviewReadable,
          failures,
        };
      });

      assert.equal(autosaveResponsiveCheck.scrollWidth, width, `Autosave horizontal overflow at ${width}px (${colorScheme})`);
      assert.ok(
        Math.abs(autosaveResponsiveCheck.autosaveWidth - autosaveResponsiveCheck.canvasWidth) <= 1,
        `Autosave width (${autosaveResponsiveCheck.autosaveWidth}) must match Canvas width (${autosaveResponsiveCheck.canvasWidth}) at ${width}px`
      );
      assert.ok(
        Math.abs(autosaveResponsiveCheck.autosaveHeight - autosaveResponsiveCheck.canvasHeight) <= 1,
        `Autosave height (${autosaveResponsiveCheck.autosaveHeight}) must match Canvas height (${autosaveResponsiveCheck.canvasHeight}) at ${width}px`
      );
      if (width < 768) {
        assert.equal(autosaveResponsiveCheck.stackedCopyAbove, true, `Expected copy above Autosave visual at ${width}px`);
      } else {
        assert.equal(autosaveResponsiveCheck.copyLeftOfVisual, true, `Expected Autosave visual right of copy at ${width}px`);
      }
      if (width === 768) {
        assert.ok(
          autosaveResponsiveCheck.visualShare >= 0.64 && autosaveResponsiveCheck.visualShare <= 0.69,
          `Expected 4/8 tablet visual share at 768px, got ${(autosaveResponsiveCheck.visualShare * 100).toFixed(1)}%`
        );
      }
      if (width >= 1024) {
        assert.ok(
          autosaveResponsiveCheck.visualShare >= 0.67 && autosaveResponsiveCheck.visualShare <= 0.73,
          `Expected ~70% desktop visual share at ${width}px, got ${(autosaveResponsiveCheck.visualShare * 100).toFixed(1)}%`
        );
      }
      assert.deepEqual(autosaveResponsiveCheck.failures, [], `Autosave containment/overlap failure at ${width}px: ${JSON.stringify(autosaveResponsiveCheck.failures)}`);
      assert.equal(autosaveResponsiveCheck.sawTypingOrSave, true, `Expected live typing/autosave at ${width}px`);
      assert.equal(autosaveResponsiveCheck.sawDialogOpen, true, `Expected contained Backup & restore dialog at ${width}px`);
      assert.equal(autosaveResponsiveCheck.sawPreviewReadable, true, `Expected readable preview stats and Confirm restore button inside dialog at ${width}px`);
    } finally {
      await context.close();
    }
  }
});

test("landing styles the native document scrollbar in both themes and keeps other routes at browser defaults", async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    const documentScroll = () => page.evaluate(() => {
      const root = document.documentElement;
      return {
        native: document.scrollingElement === root,
        width: getComputedStyle(root, "::-webkit-scrollbar").width,
        thumb: getComputedStyle(root, "::-webkit-scrollbar-thumb").backgroundColor,
        radius: getComputedStyle(root, "::-webkit-scrollbar-thumb").borderTopLeftRadius,
        track: getComputedStyle(root, "::-webkit-scrollbar-track").backgroundColor,
        arrows: getComputedStyle(root, "::-webkit-scrollbar-button").display,
      };
    });

    await page.goto(origin.href);
    assert.deepEqual(await documentScroll(), {
      native: true,
      width: "10px",
      thumb: "rgb(121, 125, 135)",
      radius: "9999px",
      track: "rgba(0, 0, 0, 0)",
      arrows: "none",
    });
    await page.getByRole("button", { name: "Light theme" }).first().click();
    await page.waitForFunction(() => {
      const thumb = getComputedStyle(document.documentElement, "::-webkit-scrollbar-thumb");
      return ["rgb(129, 123, 113)", "rgb(101, 95, 86)"].includes(thumb.backgroundColor);
    });

    await page.keyboard.press("PageDown");
    await page.waitForFunction(() => window.scrollY > 100);
    assert.equal((await page.locator("header").boundingBox()).y, 0);

    await page.getByRole("link", { name: "Skip to content" }).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL("**/#main-content");
    assert.equal(await page.locator("main").evaluate(el => document.activeElement === el), true);
    await page.goBack();
    await page.waitForURL(origin.href);
    await page.keyboard.press("End");
    await page.waitForFunction(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1);

    const position = await page.evaluate(() => window.scrollY);
    const docs = page.locator("footer").getByRole("link", { name: "Docs", exact: true });
    await docs.click();
    await page.waitForURL("**/docs");
    assert.notEqual((await documentScroll()).width, "10px");
    assert.equal(await page.locator("[data-demo-motion-toggle]").count(), 0);
    await page.goBack();
    await page.waitForFunction(y => Math.abs(window.scrollY - y) <= 2, position);
    assert.equal((await documentScroll()).width, "10px");

    await page.goto(new URL("/workspace", origin).href);
    assert.notEqual((await documentScroll()).width, "10px");
  } finally {
    await context.close();
  }
});
