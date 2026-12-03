import assert from "node:assert/strict";
import test, { after, before } from "node:test";

const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const indexeddb = process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000";
const postgres = process.env.NOTES_DELETE_TEST_POSTGRES_ORIGIN;
let browser;

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => { await browser?.close(); });

for (const [provider, origin] of [["IndexedDB", indexeddb], ["PostgreSQL", postgres]]) {
  test(`${provider}: a confirmed workspace delete removes a dirty cross-tab copy and survives reload`, { skip: !origin }, async () => {
    const workspaceUrl = new URL("/workspace", origin);
    assert.equal(workspaceUrl.hostname, "127.0.0.1");
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const first = await context.newPage();
      const second = await context.newPage();
      const notesRequests = [];
      for (const page of [first, second]) {
        page.on("request", (request) => {
          if (/^\/api\/notes(?:\/|$)/.test(new URL(request.url()).pathname)) {
            notesRequests.push(request.method());
          }
        });
      }

      await first.goto(workspaceUrl.href);
      await first.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
      await first.getByRole("button", { name: "New note", exact: true }).first().click();
      const newCard = first.locator("article[data-note-id]");
      await newCard.getByText("Saved", { exact: true }).waitFor();
      const id = await newCard.getAttribute("data-note-id");
      const firstCard = first.locator(`article[data-note-id="${id}"]`);
      const secondCard = second.locator(`article[data-note-id="${id}"]`);
      await second.goto(workspaceUrl.href);
      await secondCard.waitFor();

      if (provider === "IndexedDB") {
        await first.evaluate(() => {
          const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (...args) {
            IDBObjectStore.prototype.put = put;
            const request = put.apply(this, args);
            request.addEventListener("success", () => this.transaction.abort(), { once: true });
            return request;
          };
        });
      } else {
        const rejectPatch = (route) => route.request().method() === "PATCH" ? route.abort() : route.continue();
        await first.route("**/api/notes/" + id, rejectPatch);
      }
      const title = firstCard.getByRole("textbox", { name: "Note title" });
      await title.fill("Unsaved synthetic title");
      await title.blur();
      await firstCard.getByText("Not saved", { exact: true }).waitFor();

      await secondCard.getByRole("button", { name: "More note actions" }).click();
      await second.getByRole("menuitem", { name: "Delete note…" }).click();
      await second.getByTestId("delete-note-dialog").getByRole("button", { name: "Delete permanently" }).click();
      await second.getByTestId("delete-confirmed-status").waitFor();
      await secondCard.waitFor({ state: "detached" });
      await firstCard.waitFor({ state: "detached" });

      await first.reload();
      await first.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
      assert.equal(await firstCard.count(), 0);
      if (provider === "IndexedDB") assert.deepEqual(notesRequests, []);
      else assert.ok(notesRequests.includes("DELETE"));
    } finally {
      await context.close();
    }
  });
}
