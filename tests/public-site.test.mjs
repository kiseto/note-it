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
    assert.deepEqual(await externalLinks(), [github, github + "#local-setup", github + "#optional-postgresql"]);
    await page.keyboard.press("Tab");
    assert.equal(await page.locator(":focus").textContent(), "Skip to content");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator(":focus").evaluate((element) => element.tagName), "MAIN");

    const preview = page.getByRole("region", { name: "Interactive sticky-note workspace preview" });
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
      const sectionReveal = page.locator(".public-animated-content");
      await page.getByRole("heading", { name: "What you can do" }).scrollIntoViewIfNeeded();
      await page.locator(".public-animated-content[data-revealed]").waitFor();
      assert.equal(await sectionReveal.evaluate((section) => getComputedStyle(section).animationName), "none");

      const stack = page.locator(".public-note-stack");
      const next = stack.getByRole("button", { name: "Next example note" });
      if (width === 320) await next.tap();
      else await next.press("Enter");
      const activeNote = stack.locator('[data-depth="0"]');
      assert.match(await activeNote.textContent(), /Kitchen shelf project/);
      assert.equal(await activeNote.evaluate((card) => getComputedStyle(card).transitionProperty), "all");
      await activeNote.getByText("Kitchen shelf project").waitFor({ state: "visible" });
      await stack.getByText("Weekend errands").waitFor({ state: "hidden" });
      const card = page.locator(".public-spotlight").filter({ has: page.getByRole("heading", { name: "Freeform canvas & list views" }) });
      const light = card.locator(".public-spotlight-light");
      await card.evaluate((element) => element.scrollIntoView({ block: "center" }));
      if (width === 800) {
        await card.hover({ position: { x: 125, y: 53 } });
        await card.and(page.locator("[data-spotlight-tracking]")).waitFor();
        await light.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
        assert.equal(await light.evaluate((element) => getComputedStyle(element).opacity), "1");
        const stationary = await light.evaluate((element) => getComputedStyle(element).backgroundImage);
        await card.hover({ position: { x: 200, y: 75 } });
        assert.equal(await light.evaluate((element) => getComputedStyle(element).backgroundImage), stationary);
      } else {
        const cdp = await context.newCDPSession(page);
        const { x, y, width, height } = await card.boundingBox();
        const touchPoint = { x: x + width / 2, y: y + height / 2 };
        const pressed = card.and(page.locator("[data-spotlight-pressed]"));
        for (const release of ["touchEnd", "touchCancel"]) {
          await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchPoint] });
          await pressed.waitFor();
          await light.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
          assert.equal(await light.evaluate((element) => getComputedStyle(element).opacity), "1");
          await cdp.send("Input.dispatchTouchEvent", { type: release, touchPoints: [] });
          await pressed.waitFor({ state: "detached" });
        }
        await cdp.detach();
      }

      await header.getByRole("link", { name: "Docs", exact: true }).click();
      await page.waitForURL(new URL("/docs", origin).href);
      await page.getByText("Jump to a section", { exact: true }).click();
      await page.getByRole("link", { name: "Keyboard & mobile controls" }).filter({ visible: true }).click();
      await page.waitForURL(new URL("/docs#controls", origin).href);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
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
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => {
      const canvas = document.querySelector(".public-dot-grid");
      return !canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean);
    });
    assert.equal(await hasActiveDots(), false);
    await page.emulateMedia({ reducedMotion: "no-preference" });

    const reveal = page.locator(".public-animated-content");
    assert.equal(await reveal.getAttribute("data-revealed"), null);
    await page.getByRole("heading", { name: "What you can do" }).scrollIntoViewIfNeeded();
    await page.locator(".public-animated-content[data-revealed]").waitFor();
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
  } finally {
    await context.close();
  }
});

async function cardPixel(card, position) {
  const screenshot = await card.screenshot();
  return card.evaluate(async (_, { image, x, y }) => {
    const bitmap = await createImageBitmap(await (await fetch(image)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
  }, { image: `data:image/png;base64,${screenshot.toString("base64")}`, ...position });
}

for (const colorScheme of ["dark", "light"]) {
  test(`the feature Spotlight paints a distinct tint and edge in ${colorScheme} theme`, async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 840 }, colorScheme });
    try {
      const page = await context.newPage();
      await page.goto(origin.href);
      const cards = page.locator(".public-spotlight");
      const card = cards.filter({ has: page.getByRole("heading", { name: "Freeform canvas & list views" }) });
      const light = card.locator(".public-spotlight-light");
      await card.scrollIntoViewIfNeeded();
      await page.waitForFunction(() => {
        const content = document.querySelector(".public-animated-content[data-revealed]");
        return content && content.getAnimations().length === 0;
      });

      const position = { x: 140, y: 48 };
      const before = await cardPixel(card, position);
      const edgeBefore = await cardPixel(card, { ...position, y: 0 });
      await card.hover({ position });
      await light.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
      const after = await cardPixel(card, position);
      const edgeAfter = await cardPixel(card, { ...position, y: 0 });
      assert.ok(Math.max(...before.map((value, channel) => Math.abs(after[channel] - value))) > 50, `${before} → ${after}`);
      assert.ok(Math.max(...edgeBefore.map((value, channel) => Math.abs(edgeAfter[channel] - value))) > 30, `${edgeBefore} → ${edgeAfter}`);

      const contrast = await cards.evaluateAll((elements) => {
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

        return elements.map((element) => {
          const surface = channels(getComputedStyle(element).backgroundColor);
          const gradient = getComputedStyle(element.querySelector(".public-spotlight-light")).backgroundImage;
          const [red, green, blue, opacity] = channels(gradient.match(/rgba\([^)]*\)/)[0]);
          const peak = [red, green, blue].map((value, index) => value * opacity + surface[index] * (1 - opacity));
          const body = channels(getComputedStyle(element.querySelector("p")).color);
          const [dark, bright] = [luminance(body), luminance(peak)].sort((a, b) => a - b);
          return (bright + 0.05) / (dark + 0.05);
        });
      });
      assert.ok(contrast.every((ratio) => ratio >= 4.5), `Peak text contrast ${contrast.join(", ")}`);

      const centerBefore = await light.evaluate((element) => getComputedStyle(element).backgroundImage);
      await card.hover({ position: { x: 300, y: 75 } });
      assert.notEqual(await light.evaluate((element) => getComputedStyle(element).backgroundImage), centerBefore);
      await page.mouse.move(8, 100);
      await light.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
      assert.equal(await light.evaluate((element) => getComputedStyle(element).opacity), "0");
    } finally {
      await context.close();
    }
  });
}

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
