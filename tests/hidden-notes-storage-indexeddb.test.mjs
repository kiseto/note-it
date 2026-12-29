import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import test, { after, before } from "node:test";

import { computeNoteVersionToken } from "../lib/contracts/hidden-notes.ts";
import { envelope, vaultInput, verifyHiddenNotesStorage } from "./hidden-notes-storage-contract.mjs";

const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
// Drizzle Kit already ships esbuild. Use it to load the same browser storage modules
// in an isolated Chromium context without adding a fixture route or dependency.
const { build } = createRequire(import.meta.resolve("drizzle-kit"))("esbuild");
const url = "http://127.0.0.1/hidden-notes-storage-fixture";
let browser;
let bundle;

before(async () => {
  const result = await build({
    stdin: {
      contents: `
        import {
          createIndexedDbHiddenNotesStorage, createIndexedDbNotesStorage, createIndexedDbNotesBackup,
          observeIndexedDbHiddenNotes, observeIndexedDbNotes,
        } from "../lib/notes-indexeddb";
        window.fixture = {
          hidden: createIndexedDbHiddenNotesStorage(),
          main: createIndexedDbNotesStorage(),
          backup: createIndexedDbNotesBackup(),
          changes: { hidden: 0, main: 0 },
        };
        observeIndexedDbHiddenNotes(() => window.fixture.changes.hidden++);
        observeIndexedDbNotes(() => window.fixture.changes.main++);
      `,
      resolveDir: new URL(".", import.meta.url).pathname,
    },
    bundle: true,
    platform: "browser",
    write: false,
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => { await browser?.close(); });

async function openFixture(context) {
  const page = await context.newPage();
  await page.route(url, (route) => route.fulfill({ contentType: "text/html", body: "<!DOCTYPE html>" }));
  await page.goto(url);
  await page.addScriptTag({ content: bundle });
  return page;
}

function browserStorage(page, name, methods) {
  return Object.fromEntries(methods.map((method) => [method, async (...args) => {
    const outcome = await page.evaluate(async ({ name, method, args }) => {
      try {
        const values = args.map((value) => value?.bytes ? Uint8Array.from(value.bytes).buffer : value);
        return { data: await window.fixture[name][method](...values) };
      } catch (error) {
        return { error: { message: error.message, code: error.code } };
      }
    }, { name, method, args: args.map((value) => value instanceof ArrayBuffer ? { bytes: [...new Uint8Array(value)] } : value) });
    if (outcome.error) throw Object.assign(new Error(outcome.error.message), outcome.error);
    return outcome.data;
  }]));
}

const hiddenFor = (page) => browserStorage(page, "hidden", [
  "getVaultStatus", "setupVault", "updateVault", "resetVault", "listHiddenNotes", "createHiddenNote",
  "updateHiddenNote", "deleteHiddenNote", "moveMainNoteToHidden", "moveHiddenNoteToMain",
]);
const mainFor = (page) => browserStorage(page, "main", ["listNotes", "createNote", "updateNote", "deleteNote"]);
const backupFor = (page) => browserStorage(page, "backup", ["exportBackup", "previewBackup", "restoreBackup"]);

test("IndexedDB fulfills the shared hidden storage contract", async () => {
  const context = await browser.newContext();
  try {
    const page = await openFixture(context);
    await verifyHiddenNotesStorage(hiddenFor(page), mainFor(page), backupFor(page));
  } finally {
    await context.close();
  }
});

test("IndexedDB isolates Main and Hidden observers and shares committed moves across tabs", async () => {
  const context = await browser.newContext();
  try {
    const first = await openFixture(context);
    const second = await openFixture(context);
    const main = mainFor(first);
    const hidden = hiddenFor(first);
    const other = hiddenFor(second);
    await other.getVaultStatus();
    const changes = () => second.evaluate(() => ({ ...window.fixture.changes }));
    const initial = await changes();
    const note = await main.createNote({ id: randomUUID() });
    await second.waitForFunction((previous) => window.fixture.changes.main > previous, initial.main);
    const afterMain = await changes();
    assert.equal(afterMain.hidden, initial.hidden);

    const vault = await hidden.setupVault(vaultInput);
    await second.waitForFunction((previous) => window.fixture.changes.hidden > previous, afterMain.hidden);
    const afterVault = await changes();
    assert.equal(afterVault.main, afterMain.main);

    const record = await hidden.createHiddenNote({ id: randomUUID(), expectedVaultId: vault.vaultId, envelope });
    await second.waitForFunction((previous) => window.fixture.changes.hidden > previous, afterVault.hidden);
    const afterHidden = await changes();
    assert.equal(afterHidden.main, afterVault.main);
    assert.deepEqual(await other.listHiddenNotes(), [record]);

    const moved = await hidden.moveMainNoteToHidden({
      id: note.id,
      envelope,
      expectedVaultId: vault.vaultId,
      expectedKeyVersion: 1,
      expectedSourceVersion: computeNoteVersionToken(note),
    });
    await second.waitForFunction(({ main, hidden }) => (
      window.fixture.changes.main > main && window.fixture.changes.hidden > hidden
    ), afterHidden);
    assert.deepEqual(await other.listHiddenNotes(), [record, moved]);
    assert.deepEqual(await mainFor(second).listNotes(), []);
  } finally {
    await context.close();
  }
});

test("IndexedDB rolls back writes after failed destination inserts and vault reset", async () => {
  const context = await browser.newContext();
  try {
    const page = await openFixture(context);
    const hidden = hiddenFor(page);
    const main = mainFor(page);
    const note = await main.createNote({ id: randomUUID() });
    const vault = await hidden.setupVault(vaultInput);
    const hide = {
      id: note.id,
      envelope,
      expectedVaultId: vault.vaultId,
      expectedKeyVersion: 1,
      expectedSourceVersion: computeNoteVersionToken(note),
    };

    async function abortAfter(method, store) {
      await page.evaluate(({ method, store }) => {
        const original = IDBObjectStore.prototype[method];
        IDBObjectStore.prototype[method] = function (...args) {
          const request = original.apply(this, args);
          if (this.name === store) {
            IDBObjectStore.prototype[method] = original;
            request.addEventListener("success", () => this.transaction.abort(), { once: true });
          }
          return request;
        };
      }, { method, store });
    }

    await abortAfter("add", "hiddenNotes");
    await assert.rejects(hidden.moveMainNoteToHidden(hide), { code: "STORAGE_UNAVAILABLE" });
    assert.deepEqual(await hidden.listHiddenNotes(), []);
    assert.deepEqual(await main.listNotes(), [note]);

    const moved = await hidden.moveMainNoteToHidden(hide);
    await abortAfter("add", "notes");
    await assert.rejects(
      hidden.moveHiddenNoteToMain({
        id: note.id,
        note: {},
        expectedVaultId: vault.vaultId,
        expectedSourceRevision: moved.revision,
      }),
      { code: "STORAGE_UNAVAILABLE" },
    );
    assert.deepEqual(await hidden.listHiddenNotes(), [moved]);
    assert.deepEqual(await main.listNotes(), []);

    await abortAfter("delete", "hiddenVault");
    await assert.rejects(hidden.resetVault(), { code: "STORAGE_UNAVAILABLE" });
    assert.equal((await hidden.getVaultStatus()).configured, true);
    assert.deepEqual(await hidden.listHiddenNotes(), [moved]);
    const restored = await hidden.moveHiddenNoteToMain({
      id: note.id,
      note: { title: "Sensitive IndexedDB title" },
      expectedVaultId: vault.vaultId,
      expectedSourceRevision: moved.revision,
      operationId: randomUUID(),
    });
    assert.equal(restored.createdAt, note.createdAt);
    assert.deepEqual(await hidden.listHiddenNotes(), []);

    // P1 (Pass 4): Moving back to Hidden supersedes prior receipts AND clears plaintext payload in IndexedDB
    await hidden.moveMainNoteToHidden({
      id: note.id,
      envelope,
      expectedVaultId: vault.vaultId,
      expectedKeyVersion: 1,
      expectedSourceVersion: computeNoteVersionToken(restored),
      operationId: randomUUID(),
    });
    const storedReceipts = await page.evaluate(async (noteId) => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("note-it", 60);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        const tx = db.transaction("hiddenMoveReceipts", "readonly");
        const all = await new Promise((resolve, reject) => {
          const req = tx.objectStore("hiddenMoveReceipts").getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        return all.filter((r) => r.noteId === noteId);
      } finally {
        db.close();
      }
    }, note.id);
    const supersededToMain = storedReceipts.find((r) => r.direction === "to-main");
    assert.ok(supersededToMain);
    assert.equal(supersededToMain.superseded, true);
    assert.equal(supersededToMain.resultRecord, null);
    assert.equal(JSON.stringify(storedReceipts).includes("Sensitive IndexedDB title"), false);
  } finally {
    await context.close();
  }
});
