import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";

import { verifyNotesStorage } from "./notes-storage-contract.mjs";

// Point to the Playwright package and a disposable Next app with the fixture page.
const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const fixture = new URL("/notes-indexeddb-fixture", origin).href;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => { await browser?.close(); });

async function openFixture(context) {
  const page = await context.newPage();
  await page.goto(fixture);
  await page.waitForFunction(() => Boolean(window.fixtureNotesStorage));
  return page;
}

function storageFor(page) {
  async function invoke(operation, ...args) {
    const response = await page.evaluate(async ({ operation, args }) => {
      try {
        return { data: await window.fixtureNotesStorage[operation](...args) };
      } catch (error) {
        return { error: { message: error.message, code: error.code } };
      }
    }, { operation, args });
    if (response.error) throw Object.assign(new Error(response.error.message), response.error);
    return response.data;
  }

  return {
    listNotes: () => invoke("listNotes"),
    createNote: (payload) => invoke("createNote", payload),
    updateNote: (id, patch) => invoke("updateNote", id, patch),
  };
}

test("IndexedDB fulfills the storage contract across tabs and persists offline writes", async () => {
  const context = await browser.newContext();
  try {
    const first = await openFixture(context);
    const second = await openFixture(context);
    const storage = storageFor(first);
    const other = storageFor(second);
    const latest = await verifyNotesStorage(storage, other);

    const before = await second.evaluate(() => window.fixtureNoteChanges);
    const confirmed = await storage.updateNote(latest.id, { content: "Observed across tabs" });
    await second.waitForFunction((before) => window.fixtureNoteChanges > before, before);
    assert.ok((await other.listNotes()).some((note) => note.content === confirmed.content));

    await context.setOffline(true);
    const offline = await other.updateNote(latest.id, { x: 31, y: 23, content: "Saved offline" });
    assert.ok((await storage.listNotes()).some((note) => note.content === offline.content));
    await context.setOffline(false);

    await first.reload();
    await first.waitForFunction(() => Boolean(window.fixtureNotesStorage));
    assert.deepEqual((await storage.listNotes()).find((note) => note.id === latest.id), offline);
  } finally {
    await context.close();
  }
});

test("an aborted transaction leaves the last confirmed note and can be retried", async () => {
  const context = await browser.newContext();
  try {
    const page = await openFixture(context);
    const adapter = storageFor(page);
    const id = randomUUID();
    const current = await adapter.createNote({ id, title: "Confirmed title" });
    const failed = await page.evaluate(async (id) => {
      const store = window.fixtureNotesStore;
      await store.loadNotes();
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        request.addEventListener("success", () => this.transaction.abort(), { once: true });
        return request;
      };
      try {
        store.updateNote(id, { title: "Pending new title" });
        await store.waitForAll();
        return store.getSnapshot().notes.find(({ note }) => note.id === id);
      } finally {
        IDBObjectStore.prototype.put = put;
      }
    }, id);
    assert.equal(failed.syncStatus, "error");
    assert.equal(failed.hasUnsavedChanges, true);
    assert.equal(failed.note.title, "Pending new title");
    assert.deepEqual(failed.confirmed, current);
    assert.deepEqual((await adapter.listNotes())[0], current);

    const recovered = await page.evaluate(async (id) => {
      const store = window.fixtureNotesStore;
      store.retryNote(id);
      await store.waitForAll();
      return store.getSnapshot().notes.find(({ note }) => note.id === id);
    }, id);
    assert.equal(recovered.syncStatus, "saved");
    assert.equal(recovered.confirmed.title, "Pending new title");
  } finally {
    await context.close();
  }
});

test("an incompatible version remains unavailable and its data is preserved", async () => {
  const context = await browser.newContext();
  try {
    const page = await openFixture(context);
    const data = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("note-it", 20);
        request.onupgradeneeded = () => {
          const notes = request.result.createObjectStore("notes", { keyPath: "id" });
          notes.put({ id: "retained", content: "Existing data" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        await window.fixtureNotesStore.loadNotes();
        const transaction = db.transaction("notes");
        const row = await new Promise((resolve, reject) => {
          const request = transaction.objectStore("notes").get("retained");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        return { version: db.version, row, snapshot: window.fixtureNotesStore.getSnapshot() };
      } finally {
        db.close();
      }
    });
    assert.equal(data.version, 20);
    assert.deepEqual(data.row, { id: "retained", content: "Existing data" });
    assert.equal(data.snapshot.boardStatus, "unavailable");
    assert.match(data.snapshot.boardError, /open your stored notes/i);
  } finally {
    await context.close();
  }
});

test("a different schema at the same version is left intact", async () => {
  const context = await browser.newContext();
  try {
    const page = await openFixture(context);
    const result = await page.evaluate(async () => {
      const open = () => new Promise((resolve, reject) => {
        const request = indexedDB.open("note-it", 10);
        request.onupgradeneeded = () => request.result.createObjectStore("other", { keyPath: "id" });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const original = await open();
      original.close();

      await window.fixtureNotesStore.loadNotes();
      const untouched = await open();
      try {
        return {
          status: window.fixtureNotesStore.getSnapshot().boardStatus,
          version: untouched.version,
          stores: [...untouched.objectStoreNames],
        };
      } finally {
        untouched.close();
      }
    });
    assert.deepEqual(result, { status: "unavailable", version: 10, stores: ["other"] });
  } finally {
    await context.close();
  }
});

test("a blocked schema upgrade reports unavailable and recovers without discarding notes", async () => {
  const context = await browser.newContext();
  try {
    const first = await openFixture(context);
    const second = await openFixture(context);
    const note = {
      id: randomUUID(), title: "Existing note", content: "", color: "yellow",
      status: "todo", x: 4096, y: 4096, zIndex: 1,
      createdAt: "2026-11-28T12:00:00.000Z", updatedAt: "2026-11-28T12:00:00.000Z",
    };
    await first.evaluate(async (fixture) => {
      window.oldConnection = await new Promise((resolve, reject) => {
        const request = indexedDB.open("note-it", 1);
        request.onupgradeneeded = () => {
          const notes = request.result.createObjectStore("notes", { keyPath: "id" });
          notes.put(fixture);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }, note);

    await assert.rejects(() => storageFor(second).listNotes(), {
      code: "STORAGE_UNAVAILABLE",
      message: /close other note it! tabs/i,
    });
    await first.evaluate(() => window.oldConnection.close());
    // A native open queued after the upgrade resolves when the schema is ready.
    await second.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open("note-it", 10);
      request.onsuccess = () => { request.result.close(); resolve(); };
      request.onerror = () => reject(request.error);
    }));
    assert.deepEqual(await storageFor(second).listNotes(), [note]);
  } finally {
    await context.close();
  }
});

test("the default workspace uses IndexedDB to create, edit, drag, restack, and retry", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const reader = await openFixture(context);
    const page = await context.newPage();
    const remoteRequests = [];
    page.on("request", (request) => {
      if (/^\/api\/notes(?:\/|$)/.test(new URL(request.url()).pathname)) remoteRequests.push(request.url());
    });
    await page.goto(origin.href);
    await page.getByText("Your workspace is clear").waitFor();
    const newNote = page.getByRole("button", { name: "New note", exact: true }).first();
    const cards = page.locator("article[data-note-id]");
    await newNote.click();

    const first = cards.first();
    await first.waitFor();
    const firstId = await first.getAttribute("data-note-id");
    const card = page.locator(`article[data-note-id="${firstId}"]`);
    await card.getByRole("textbox", { name: "Note title" }).fill("IndexedDB note");
    await card.getByRole("textbox", { name: "Note content" }).fill("First edit");
    await reader.waitForFunction(async (id) =>
      (await window.fixtureNotesStorage.listNotes()).some((note) =>
        note.id === id && note.title === "IndexedDB note" && note.content === "First edit"
      ), firstId);

    await newNote.click();
    await cards.nth(1).waitFor();
    await reader.waitForFunction(async () => (await window.fixtureNotesStorage.listNotes()).length === 2);
    const initial = await storageFor(reader).listNotes();
    const firstNote = initial.find((note) => note.id === firstId);

    const header = await card.locator("[data-drag-handle]").boundingBox();
    assert.ok(header);
    const start = { x: header.x + header.width / 2, y: header.y + header.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 100, start.y + 75, { steps: 12 });
    await page.mouse.up();
    await reader.waitForFunction(async ({ id, x, y, zIndex }) =>
      (await window.fixtureNotesStorage.listNotes()).some((note) =>
        note.id === id && (note.x !== x || note.y !== y) && note.zIndex > zIndex
      ), { ...firstNote, zIndex: Math.max(...initial.map((note) => note.zIndex)) });

    const secondWorkspace = await context.newPage();
    await secondWorkspace.goto(origin.href);
    const secondCard = secondWorkspace.locator(`article[data-note-id="${firstId}"]`);
    await secondCard.getByRole("textbox", { name: "Note content" }).waitFor();

    await context.setOffline(true);
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        IDBObjectStore.prototype.put = put;
        const request = put.apply(this, args);
        request.addEventListener("success", () => this.transaction.abort(), { once: true });
        return request;
      };
    });
    await card.getByRole("textbox", { name: "Note content" }).fill("Retry this edit");
    await card.getByText("Not saved", { exact: true }).waitFor();
    const confirmed = (await storageFor(reader).listNotes()).find((note) => note.id === firstId);
    assert.equal(confirmed.content, "First edit");

    await card.getByRole("button", { name: "Try again" }).click();
    await card.getByText("Saved", { exact: true }).waitFor();
    await secondWorkspace.waitForFunction((id) =>
      document.querySelector(`article[data-note-id="${id}"] textarea[aria-label="Note content"]`)?.value === "Retry this edit",
      firstId,
    );
    await context.setOffline(false);
    await page.reload();
    await card.getByRole("textbox", { name: "Note content" }).waitFor();
    assert.equal(await card.getByRole("textbox", { name: "Note content" }).inputValue(), "Retry this edit");
    assert.equal((await storageFor(reader).listNotes()).find((note) => note.id === firstId).x, confirmed.x);
    assert.deepEqual(remoteRequests, []);
  } finally {
    await context.close();
  }
});
