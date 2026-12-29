import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { backupBytes, backupFile, backupFileV2, backupFileV3, backupNote, legacyBackupFile, verifyNotesBackup } from "./notes-backup-contract.mjs";
import { verifyNoteCardSize, verifyNoteChecklist, verifyNoteMetadata, verifyNotesDeletion, verifyNotesStorage } from "./notes-storage-contract.mjs";

// Point to the Playwright package and a disposable Next app with the fixture page.
const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const workspaceUrl = new URL("/workspace", origin).href;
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
        return { error: { message: error.message, code: error.code, fieldErrors: error.fieldErrors } };
      }
    }, { operation, args });
    if (response.error) throw Object.assign(new Error(response.error.message), response.error);
    return response.data;
  }

  return {
    listNotes: () => invoke("listNotes"),
    createNote: (payload) => invoke("createNote", payload),
    updateNote: (id, patch) => invoke("updateNote", id, patch),
    deleteNote: (id) => invoke("deleteNote", id),
  };
}

async function waitForStoredNotes(storage, predicate, description) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const notes = await storage.listNotes();
    if (predicate(notes)) return notes;
    await delay(25);
  }
  assert.fail(`Timed out waiting for IndexedDB to confirm ${description}.`);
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

test("IndexedDB applies metadata, checklist, and card-size changes and validation across tabs", async () => {
  const context = await browser.newContext({ timezoneId: "Asia/Manila" });
  try {
    const first = storageFor(await openFixture(context));
    const second = storageFor(await openFixture(context));
    await verifyNoteMetadata(first, second);
    await verifyNoteChecklist(first, second);
    await verifyNoteCardSize(first, second);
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
        const request = indexedDB.open("note-it", 70);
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
    assert.equal(data.version, 70);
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
        const request = indexedDB.open("note-it", 60);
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
    assert.deepEqual(result, { status: "unavailable", version: 60, stores: ["other"] });
  } finally {
    await context.close();
  }
});

for (const [version, makeFile] of [[2, legacyBackupFile], [3, backupFileV2], [4, backupFileV3], [5, backupFile]]) {
  test(`the v${version} to v6 upgrade preserves saved fields and retired IDs`, async () => {
    const context = await browser.newContext();
    try {
      const page = await openFixture(context);
      const notes = ["todo", "in_progress", "done"].map((status, index) => backupNote(index + 1, {
        status, x: 11 + index, y: 21 + index,
        ...(version >= 3 ? { priority: "high", date: "2024-02-29" } : {}),
        ...(version >= 4 ? { checklist: [{ id: randomUUID(), text: `Saved item ${index}`, checked: index === 0 }] } : {}),
        ...(version === 5 ? { width: 330, height: 240, isMinimized: true } : {}),
      }));
      if (version >= 3) notes.push(backupNote(4, { status: null }));
      const saved = makeFile(notes).notes;
      const retired = randomUUID();
      await page.evaluate(async ({ notes, retired, version }) => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open("note-it", version * 10);
          request.onupgradeneeded = () => {
            const store = request.result.createObjectStore("notes", { keyPath: "id" });
            store.createIndex("zIndex", "zIndex", { unique: true });
            for (const note of notes) store.add(note);
            request.result.createObjectStore("noteTombstones", { keyPath: "id" }).add({ id: retired });
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        db.close();
      }, { notes: saved, retired, version });

      const storage = storageFor(page);
      assert.deepEqual(await storage.listNotes(), notes);
      assert.deepEqual(await backupFor(page).exportBackup(), backupFile(notes));
      await assert.rejects(() => storage.createNote({ id: retired }), { code: "NOTE_DELETED" });
      const created = await storage.createNote({ id: randomUUID() });
      assert.deepEqual([created.status, created.priority, created.date, created.checklist], [null, null, null, []]);
      assert.equal(await page.evaluate(async () => (await indexedDB.databases()).find(({ name }) => name === "note-it").version), 60);
    } finally {
      await context.close();
    }
  });
}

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
        const request = indexedDB.open("note-it", 10);
        request.onupgradeneeded = () => {
          const notes = request.result.createObjectStore("notes", { keyPath: "id" });
          notes.createIndex("zIndex", "zIndex", { unique: true });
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
      const request = indexedDB.open("note-it", 60);
      request.onsuccess = () => { request.result.close(); resolve(); };
      request.onerror = () => reject(request.error);
    }));
    assert.deepEqual(await storageFor(second).listNotes(), [{
      ...note, priority: null, date: null, checklist: [], width: null, height: null, isMinimized: false,
    }]);
  } finally {
    await context.close();
  }
});

test("the default workspace uses IndexedDB to create, edit, drag, restack, and retry", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const reader = await openFixture(context);
    const readerStorage = storageFor(reader);
    const page = await context.newPage();
    const remoteRequests = [];
    page.on("request", (request) => {
      if (/^\/api\/notes(?:\/|$)/.test(new URL(request.url()).pathname)) remoteRequests.push(request.url());
    });
    await page.goto(workspaceUrl);
    await page.getByRole("heading", { name: "Every idea starts somewhere.", exact: true }).waitFor();
    const newNote = page.getByRole("button", { name: "New note", exact: true }).first();
    const cards = page.locator("article[data-note-id]");
    await newNote.click();

    const first = cards.first();
    await first.waitFor();
    const firstId = await first.getAttribute("data-note-id");
    const card = page.locator(`article[data-note-id="${firstId}"]`);
    await card.getByRole("textbox", { name: "Note title" }).fill("IndexedDB note");
    await card.getByRole("textbox", { name: "Note content" }).fill("First edit");
    await waitForStoredNotes(readerStorage, (notes) =>
      notes.some((note) => note.id === firstId && note.title === "IndexedDB note" && note.content === "First edit"),
    "the first edit");

    await newNote.click();
    await cards.nth(1).waitFor();
    const initial = await waitForStoredNotes(readerStorage, (notes) => notes.length === 2, "the second note");
    const firstNote = initial.find((note) => note.id === firstId);

    const header = await card.locator("[data-drag-handle]").boundingBox();
    assert.ok(header);
    const start = { x: header.x + header.width / 2, y: header.y + header.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 100, start.y + 75, { steps: 12 });
    await page.mouse.up();
    const previousTop = Math.max(...initial.map((note) => note.zIndex));
    await waitForStoredNotes(readerStorage, (notes) => notes.some((note) =>
      note.id === firstId && (note.x !== firstNote.x || note.y !== firstNote.y) && note.zIndex > previousTop
    ), "the drag and restack");

    const secondWorkspace = await context.newPage();
    await secondWorkspace.goto(workspaceUrl);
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
    const confirmed = (await readerStorage.listNotes()).find((note) => note.id === firstId);
    assert.equal(confirmed.content, "First edit");

    await card.getByRole("button", { name: "Retry" }).click();
    await card.getByText("Saved", { exact: true }).waitFor();
    await secondWorkspace.waitForFunction((id) =>
      document.querySelector(`article[data-note-id="${id}"] textarea[aria-label="Note content"]`)?.value === "Retry this edit",
      firstId,
    );
    await context.setOffline(false);
    await page.reload();
    await card.getByRole("textbox", { name: "Note content" }).waitFor();
    assert.equal(await card.getByRole("textbox", { name: "Note content" }).inputValue(), "Retry this edit");
    assert.equal((await readerStorage.listNotes()).find((note) => note.id === firstId).x, confirmed.x);
    assert.deepEqual(remoteRequests, []);
  } finally {
    await context.close();
  }
});

function backupFor(page) {
  async function invoke(operation, bytes) {
    const response = await page.evaluate(async ({ operation, bytes }) => {
      try {
        const args = bytes ? [Uint8Array.from(bytes).buffer] : [];
        return { data: await window.fixtureNotesBackup[operation](...args) };
      } catch (error) {
        return { error: { message: error.message, code: error.code } };
      }
    }, { operation, bytes: bytes ? Array.from(new Uint8Array(bytes)) : undefined });
    if (response.error) throw Object.assign(new Error(response.error.message), response.error);
    return response.data;
  }

  return {
    exportBackup: () => invoke("exportBackup"),
    previewBackup: (bytes) => invoke("previewBackup", bytes),
    restoreBackup: (bytes) => invoke("restoreBackup", bytes),
  };
}

test("IndexedDB backup round-trips across tabs offline and persists after reload", async () => {
  const context = await browser.newContext();
  try {
    const first = await openFixture(context);
    const second = await openFixture(context);
    const service = backupFor(first);
    await context.setOffline(true);
    const confirmed = await verifyNotesBackup(service, backupFor(second));
    assert.deepEqual((await storageFor(second).listNotes())[0], confirmed);
    await context.setOffline(false);
    await first.reload();
    await first.waitForFunction(() => Boolean(window.fixtureNotesBackup));
    assert.deepEqual((await service.exportBackup()).notes[0], confirmed);

  } finally {
    await context.close();
  }
});

const postgresOrigin = process.env.NOTES_BACKUP_TEST_POSTGRES_ORIGIN;

test("complete backups transfer between IndexedDB and PostgreSQL in both directions", { skip: !postgresOrigin }, async () => {
  const url = new URL("/api/notes/backup", postgresOrigin);
  assert.equal(url.hostname, "127.0.0.1");
  const get = async () => {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  const restore = async (backup) => {
    const response = await fetch(new URL("?mode=restore", url), { method: "POST", body: backupBytes(backup) });
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  const context = await browser.newContext();
  try {
    const service = backupFor(await openFixture(context));
    const postgresNote = backupNote(1800001, {
      content: "From local PostgreSQL", date: "0001-01-01",
      checklist: [{ id: randomUUID(), text: "Transfer to IndexedDB", checked: false }],
      width: 680, height: 160, isMinimized: true,
    });
    const browserNote = backupNote(1800000, {
      content: "From local IndexedDB", status: "todo", priority: "high", date: "9999-12-31",
      checklist: [{ id: randomUUID(), text: "Transfer to PostgreSQL", checked: true }],
      width: 220, height: 720, isMinimized: false,
    });
    assert.deepEqual(await get(), backupFile([]));
    assert.deepEqual(await restore(backupFile([postgresNote])), { status: "restored", added: 1, unchanged: 0 });
    await service.restoreBackup(backupBytes(backupFile([browserNote])));
    assert.deepEqual(await restore(await service.exportBackup()), { status: "restored", added: 1, unchanged: 0 });

    const remote = await get();
    assert.deepEqual(remote, backupFile([browserNote, postgresNote]));
    assert.deepEqual(await service.restoreBackup(backupBytes(remote)), { status: "restored", added: 1, unchanged: 1 });
    assert.deepEqual(await service.exportBackup(), remote);
  } finally {
    await context.close();
  }
});

test("IndexedDB backup rolls back a partial insert and reports quota failures", async () => {
  const context = await browser.newContext();
  try {
    const page = await openFixture(context);
    const service = backupFor(page);
    const before = await storageFor(page).createNote({ id: randomUUID(), title: "Retained note" });
    const notes = [backupNote(10), backupNote(11)];
    const result = await page.evaluate(async (backup) => {
      const { notes } = backup;
      const add = IDBObjectStore.prototype.add;
      let firstWrote = false;
      IDBObjectStore.prototype.add = function (note, ...rest) {
        const request = add.call(this, note, ...rest);
        if (note.id === notes[0].id) {
          request.addEventListener("success", () => { firstWrote = true; }, { once: true });
        }
        if (note.id === notes[1].id) {
          request.addEventListener("success", () => this.transaction.abort(), { once: true });
        }
        return request;
      };
      try {
        await window.fixtureNotesBackup.restoreBackup(new TextEncoder().encode(JSON.stringify(backup)).buffer);
        return { firstWrote };
      } catch (error) {
        return { code: error.code, firstWrote };
      } finally {
        IDBObjectStore.prototype.add = add;
      }
    }, backupFile(notes));
    assert.deepEqual(result, { code: "STORAGE_UNAVAILABLE", firstWrote: true });
    assert.deepEqual(await service.exportBackup(), backupFile([before]));

    await page.evaluate(() => {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function () {
        IDBObjectStore.prototype.add = add;
        throw new DOMException("Synthetic quota exhaustion", "QuotaExceededError");
      };
    });
    const bytes = backupBytes(backupFile(notes));
    await assert.rejects(service.restoreBackup(bytes), { code: "STORAGE_UNAVAILABLE", message: /storage is full/i });
    assert.deepEqual(await service.exportBackup(), backupFile([before]));
    assert.deepEqual(await service.restoreBackup(bytes), { status: "restored", added: 2, unchanged: 0 });
    assert.deepEqual(await service.exportBackup(), backupFile([before, ...notes]));
  } finally {
    await context.close();
  }
});

test("IndexedDB keeps the restored safe stacking limit and rejects overflowing writes", async () => {
  const context = await browser.newContext();
  try {
    const page = await openFixture(context);
    const backup = backupFor(page);
    const storage = storageFor(page);
    const last = backupNote(Number.MAX_SAFE_INTEGER);
    assert.deepEqual(await backup.restoreBackup(backupBytes(backupFile([last]))), {
      status: "restored", added: 1, unchanged: 0,
    });
    await assert.rejects(storage.createNote({ id: randomUUID() }), {
      code: "INTERNAL_ERROR",
      message: /no available stacking position/i,
    });
    await assert.rejects(storage.updateNote(last.id, { bringToFront: true }), { code: "INTERNAL_ERROR" });
    assert.deepEqual(await backup.exportBackup(), backupFile([last]));
    const updated = await storage.updateNote(last.id, { title: "Can still edit" });
    assert.deepEqual(await storage.createNote({ id: last.id }), updated);
    assert.equal(updated.zIndex, Number.MAX_SAFE_INTEGER);
  } finally {
    await context.close();
  }
});

test("IndexedDB atomically retires UUIDs across tabs and persists only the key", async () => {
  const context = await browser.newContext();
  try {
    const first = await openFixture(context);
    const second = await openFixture(context);
    const note = await verifyNotesDeletion(storageFor(first), backupFor(first), storageFor(second), backupFor(second));
    await second.reload();
    await second.waitForFunction(() => Boolean(window.fixtureNotesStorage));
    await assert.rejects(() => storageFor(second).createNote({ id: note.id }), { code: "NOTE_DELETED" });

    const state = await second.evaluate(async (id) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("note-it");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const tx = db.transaction(["notes", "noteTombstones"]);
        const get = (store) => new Promise((resolve, reject) => {
          const request = tx.objectStore(store).get(id);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        return await Promise.all([get("notes"), get("noteTombstones")]);
      } finally {
        db.close();
      }
    }, note.id);
    assert.deepEqual(state, [undefined, { id: note.id }]);

    const fresh = await browser.newContext();
    try {
      const freshService = backupFor(await openFixture(fresh));
      assert.deepEqual(await freshService.restoreBackup(backupBytes(backupFile([note]))),
        { status: "restored", added: 1, unchanged: 0 });
    } finally {
      await fresh.close();
    }
  } finally {
    await context.close();
  }
});

test("IndexedDB rolls back UUID retirement and hard removal when delete aborts", async () => {
  const context = await browser.newContext();
  try {
    const page = await openFixture(context);
    const storage = storageFor(page);
    const note = await storage.createNote({ id: randomUUID(), content: "Synthetic rollback check" });
    const before = await page.evaluate(() => window.fixtureNoteChanges);
    const result = await page.evaluate(async (id) => {
      const remove = IDBObjectStore.prototype.delete;
      IDBObjectStore.prototype.delete = function (...args) {
        const request = remove.apply(this, args);
        request.addEventListener("success", () => this.transaction.abort(), { once: true });
        return request;
      };
      try {
        await window.fixtureNotesStorage.deleteNote(id);
      } catch (error) {
        return error.code;
      } finally {
        IDBObjectStore.prototype.delete = remove;
      }
    }, note.id);
    assert.equal(result, "STORAGE_UNAVAILABLE");
    assert.deepEqual(await storage.listNotes(), [note]);
    assert.deepEqual(await storage.createNote({ id: note.id }), note);
    await storage.deleteNote(note.id);
    await page.waitForFunction((previous) => window.fixtureNoteChanges > previous, before);
    assert.deepEqual(await storage.listNotes(), []);
  } finally {
    await context.close();
  }
});
