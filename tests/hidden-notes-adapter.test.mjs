import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import {
  HIDDEN_NOTES_LIMITS,
  HiddenNotesStorageError,
} from "../lib/contracts/hidden-notes.ts";
import { NotesStorageError } from "../lib/contracts/notes-storage.ts";
import { createEncryptedHiddenNotesAdapter } from "../lib/hidden-notes-adapter.ts";
import {
  createHttpHiddenNotesStorage,
  HiddenNotesApiError,
} from "../lib/hidden-notes-client.ts";
import {
  extractHiddenNotePlaintext,
  sealHiddenNotePayload,
  setupVaultCrypto,
} from "../lib/hidden-notes-crypto.ts";
import { NotesStore } from "../lib/notes-store.ts";

const FAST_ITERATIONS = HIDDEN_NOTES_LIMITS.kdfIterationsMin;

const NOTE_ID_1 = "11111111-1111-4111-8111-111111111111";
const NOTE_ID_2 = "22222222-2222-4222-8222-222222222222";
const CHECKLIST_ITEM_ID = "33333333-3333-4333-8333-333333333333";
const VAULT_ID_1 = "44444444-4444-4444-8444-444444444444";

function makeInMemoryHiddenStorage() {
  let vault = null;
  let zCounter = 1;
  let nextRevision = 1;
  const hiddenNotes = new Map();
  const mainNotes = new Map();
  const tombstones = new Set();

  return {
    hiddenNotes,
    mainNotes,
    tombstones,
    getVault() {
      return vault;
    },
    async getVaultStatus() {
      return vault ? { configured: true, vault } : { configured: false, vault: null };
    },
    async setupVault(payload) {
      if (vault) {
        throw new HiddenNotesStorageError("Vault already exists.", "VAULT_ALREADY_EXISTS");
      }
      const now = new Date().toISOString();
      nextRevision = 1;
      vault = {
        ...payload,
        vaultId: randomUUID().toLowerCase(),
        keyVersion: 1,
        createdAt: now,
        updatedAt: now,
      };
      return vault;
    },
    async updateVault(payload) {
      if (!vault) {
        throw new HiddenNotesStorageError("Vault not configured.", "VAULT_NOT_CONFIGURED");
      }
      if (
        payload.expectedVaultId.toLowerCase() !== vault.vaultId ||
        payload.expectedKeyVersion !== vault.keyVersion
      ) {
        throw new HiddenNotesStorageError("Vault version conflict.", "VAULT_CONFLICT");
      }
      vault = {
        ...vault,
        keyVersion: vault.keyVersion + 1,
        kdf: payload.kdf,
        wrappedVaultKey: payload.wrappedVaultKey,
        wrappedVaultKeyIv: payload.wrappedVaultKeyIv,
        updatedAt: new Date().toISOString(),
      };
      return vault;
    },
    async resetVault(options) {
      if (options?.expectedVaultId && vault && vault.vaultId !== options.expectedVaultId.toLowerCase()) {
        throw new HiddenNotesStorageError("Vault replaced.", "VAULT_CONFLICT");
      }
      for (const id of hiddenNotes.keys()) {
        tombstones.add(id);
      }
      hiddenNotes.clear();
      vault = null;
      nextRevision = 1;
    },
    async listHiddenNotes() {
      if (!vault) return [];
      return Array.from(hiddenNotes.values()).sort(
        (a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id),
      );
    },
    async createHiddenNote(payload) {
      if (!vault) {
        throw new HiddenNotesStorageError("Vault not configured.", "VAULT_NOT_CONFIGURED");
      }
      if (payload.expectedVaultId.toLowerCase() !== vault.vaultId) {
        throw new HiddenNotesStorageError("Vault replaced.", "VAULT_CONFLICT");
      }
      const id = payload.id.toLowerCase();
      if (tombstones.has(id)) {
        throw new HiddenNotesStorageError("Note was permanently deleted.", "NOTE_DELETED");
      }
      if (hiddenNotes.has(id)) {
        return hiddenNotes.get(id);
      }
      const now = new Date().toISOString();
      const record = {
        id,
        zIndex: zCounter++,
        revision: nextRevision++,
        envelope: payload.envelope,
        createdAt: now,
        updatedAt: now,
      };
      hiddenNotes.set(id, record);
      return record;
    },
    async updateHiddenNote(id, payload) {
      if (!vault) {
        throw new HiddenNotesStorageError("Vault not configured.", "VAULT_NOT_CONFIGURED");
      }
      if (payload.expectedVaultId.toLowerCase() !== vault.vaultId) {
        throw new HiddenNotesStorageError("Vault replaced.", "VAULT_CONFLICT");
      }
      const key = id.toLowerCase();
      if (tombstones.has(key)) {
        throw new HiddenNotesStorageError("Note was permanently deleted.", "NOTE_DELETED");
      }
      const existing = hiddenNotes.get(key);
      if (!existing) {
        throw new HiddenNotesStorageError("Note was not found.", "NOT_FOUND");
      }
      if (payload.expectedRevision !== undefined && existing.revision !== payload.expectedRevision) {
        throw new HiddenNotesStorageError("Revision conflict.", "VAULT_CONFLICT");
      }
      const nextMs = Math.max(Date.now(), Date.parse(existing.updatedAt) + 1);
      const updated = {
        ...existing,
        envelope: payload.envelope ?? existing.envelope,
        revision: payload.envelope !== undefined ? nextRevision++ : existing.revision,
        zIndex: payload.bringToFront ? zCounter++ : existing.zIndex,
        updatedAt: new Date(nextMs).toISOString(),
      };
      hiddenNotes.set(key, updated);
      return updated;
    },
    async deleteHiddenNote(id) {
      const key = id.toLowerCase();
      tombstones.add(key);
      hiddenNotes.delete(key);
    },
    async moveMainNoteToHidden(payload) {
      if (!vault) {
        throw new HiddenNotesStorageError("Vault not configured.", "VAULT_NOT_CONFIGURED");
      }
      if (
        payload.expectedVaultId.toLowerCase() !== vault.vaultId ||
        payload.expectedKeyVersion !== vault.keyVersion
      ) {
        throw new HiddenNotesStorageError("Vault version conflict.", "VAULT_CONFLICT");
      }
      const id = payload.id.toLowerCase();
      mainNotes.delete(id);
      const now = new Date().toISOString();
      const record = {
        id,
        zIndex: zCounter++,
        revision: nextRevision++,
        envelope: payload.envelope,
        createdAt: now,
        updatedAt: now,
      };
      hiddenNotes.set(id, record);
      return record;
    },
    async moveHiddenNoteToMain(payload) {
      if (!vault) {
        throw new HiddenNotesStorageError("Vault not configured.", "VAULT_NOT_CONFIGURED");
      }
      if (payload.expectedVaultId.toLowerCase() !== vault.vaultId) {
        throw new HiddenNotesStorageError("Vault replaced.", "VAULT_CONFLICT");
      }
      const id = payload.id.toLowerCase();
      const existing = hiddenNotes.get(id);
      if (!existing) {
        throw new HiddenNotesStorageError("Hidden note was not found.", "NOT_FOUND");
      }
      if (existing.revision !== payload.expectedSourceRevision) {
        throw new HiddenNotesStorageError("Revision conflict.", "VAULT_CONFLICT");
      }
      hiddenNotes.delete(id);
      const now = new Date().toISOString();
      const dto = {
        id,
        title: payload.note.title ?? "",
        content: payload.note.content ?? "",
        color: payload.note.color ?? "yellow",
        status: payload.note.status ?? null,
        priority: payload.note.priority ?? null,
        date: payload.note.date ?? null,
        checklist: payload.note.checklist ?? [],
        width: payload.note.width ?? null,
        height: payload.note.height ?? null,
        isMinimized: payload.note.isMinimized ?? false,
        x: payload.note.x ?? 0,
        y: payload.note.y ?? 0,
        zIndex: zCounter++,
        createdAt: now,
        updatedAt: now,
      };
      mainNotes.set(id, dto);
      return dto;
    },
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("createEncryptedHiddenNotesAdapter encrypts/decrypts vault & sealed records, supports partial updates, bringToFront, validation, and locking", async () => {
  const storage = makeInMemoryHiddenStorage();
  const { request, sessionKeys } = await setupVaultCrypto("strong-pass-2026", {
    iterations: FAST_ITERATIONS,
  });
  const vault = await storage.setupVault(request);

  let activeKeys = { ...sessionKeys, vaultId: vault.vaultId };
  const adapter = createEncryptedHiddenNotesAdapter(storage, () => activeKeys);

  // 1. Create note via adapter -> stored record contains ciphertext only (no plaintext leakage)
  const created = await adapter.createNote({
    id: NOTE_ID_1.toUpperCase(),
    title: "Gift ideas",
    content: "Ceramics workshop #ideas",
    color: "peach",
    status: "in_progress",
    priority: "high",
    date: "2026-12-06",
    checklist: [{ id: CHECKLIST_ITEM_ID.toUpperCase(), text: "Book studio", checked: false }],
    width: 340,
    height: 280,
    isMinimized: false,
    x: 1900,
    y: 1800,
  });

  assert.equal(created.id, NOTE_ID_1);
  assert.equal(created.title, "Gift ideas");
  assert.equal(created.checklist[0].id, CHECKLIST_ITEM_ID);
  assert.equal(adapter.getRevision(NOTE_ID_1), 1);
  const rawStored = storage.hiddenNotes.get(NOTE_ID_1);
  assert.equal(rawStored.envelope.mode, "vault");
  assert.equal(JSON.stringify(rawStored).includes("Gift ideas"), false);
  assert.equal(JSON.stringify(rawStored).includes("Ceramics"), false);

  // 2. Seed a "sealed" note (moved from Main while locked) and verify listNotes decrypts both
  const sealedPlaintext = extractHiddenNotePlaintext({
    title: "Local dev commands",
    content: "pnpm dev\npnpm lint\n#dev",
    color: "lavender",
    status: null,
    priority: null,
    date: null,
    checklist: [],
    width: null,
    height: null,
    isMinimized: false,
    x: 2048,
    y: 2048,
  });
  const sealedEnvelope = await sealHiddenNotePayload(
    NOTE_ID_2,
    sealedPlaintext,
    vault.sealPublicKeyJwk,
  );
  await storage.moveMainNoteToHidden({
    id: NOTE_ID_2,
    envelope: sealedEnvelope,
    expectedVaultId: vault.vaultId,
    expectedKeyVersion: vault.keyVersion,
    expectedSourceVersion: "0".repeat(64),
  });

  const listed = await adapter.listNotes();
  assert.equal(listed.length, 2);
  assert.equal(listed[0].title, "Gift ideas");
  assert.equal(listed[1].title, "Local dev commands");
  assert.equal(listed[1].color, "lavender");

  // 3. Partial update merges onto cached plaintext and enforces status/priority rules
  const updated1 = await adapter.updateNote(NOTE_ID_1, {
    title: "Gift ideas v2",
    status: null,
  });
  assert.equal(updated1.title, "Gift ideas v2");
  assert.equal(updated1.content, "Ceramics workshop #ideas");
  assert.equal(updated1.status, null);
  assert.equal(updated1.priority, null);
  assert.equal(adapter.getRevision(NOTE_ID_1), 3);

  // Setting priority without status fails locally with VALIDATION_ERROR
  await assert.rejects(
    () => adapter.updateNote(NOTE_ID_1, { priority: "high" }),
    (err) => err instanceof NotesStorageError && err.code === "VALIDATION_ERROR",
  );

  // 4. bringToFront-only update updates zIndex without re-encrypting the envelope
  const envelopeBeforeFront = storage.hiddenNotes.get(NOTE_ID_1).envelope;
  const brought = await adapter.updateNote(NOTE_ID_1, { bringToFront: true });
  assert.ok(brought.zIndex > created.zIndex);
  assert.deepEqual(storage.hiddenNotes.get(NOTE_ID_1).envelope, envelopeBeforeFront);

  // 5. Partial update on a fresh uncached adapter fetches & decrypts record first
  const coldAdapter = createEncryptedHiddenNotesAdapter(storage, () => activeKeys);
  const coldUpdated = await coldAdapter.updateNote(NOTE_ID_2, {
    content: "pnpm dev\npnpm build",
  });
  assert.equal(coldUpdated.title, "Local dev commands");
  assert.equal(coldUpdated.content, "pnpm dev\npnpm build");
  assert.equal(storage.hiddenNotes.get(NOTE_ID_2).envelope.mode, "vault");

  // 6. Delete note & verify subsequent update maps NOTE_DELETED
  await adapter.deleteNote(NOTE_ID_1);
  assert.equal((await adapter.listNotes()).length, 1);
  await assert.rejects(
    () => adapter.updateNote(NOTE_ID_1, { bringToFront: true }),
    (err) => err instanceof NotesStorageError && err.code === "NOTE_DELETED",
  );

  // 7. Locking (sessionKeys -> null) rejects all operations cleanly
  activeKeys = null;
  await assert.rejects(
    () => adapter.listNotes(),
    (err) => err instanceof NotesStorageError && err.code === "STORAGE_UNAVAILABLE",
  );
  await assert.rejects(
    () => adapter.createNote({ id: NOTE_ID_1, title: "Blocked" }),
    (err) => err instanceof NotesStorageError && err.code === "STORAGE_UNAVAILABLE",
  );
  await assert.rejects(
    () => adapter.deleteNote(NOTE_ID_2),
    (err) => err instanceof NotesStorageError && err.code === "STORAGE_UNAVAILABLE",
  );
});

test("regression (P1-5): independent edits from two sessions merge without overwriting each other", async () => {
  const storage = makeInMemoryHiddenStorage();
  const { request, sessionKeys } = await setupVaultCrypto("merge-test-pass-1", {
    iterations: FAST_ITERATIONS,
  });
  const vault = await storage.setupVault(request);
  const keys = { ...sessionKeys, vaultId: vault.vaultId };

  const adapterA = createEncryptedHiddenNotesAdapter(storage, () => keys);
  const adapterB = createEncryptedHiddenNotesAdapter(storage, () => keys);

  await adapterA.createNote({
    id: NOTE_ID_1,
    title: "Original title",
    content: "Original body",
    color: "yellow",
  });

  // Both sessions load the same initial revision (1)
  await adapterA.listNotes();
  await adapterB.listNotes();

  // Session A edits title -> revision becomes 2
  const afterA = await adapterA.updateNote(NOTE_ID_1, { title: "Title from A" });
  assert.equal(afterA.title, "Title from A");
  assert.equal(afterA.content, "Original body");

  // Session B edits content from stale revision 1 -> detects VAULT_CONFLICT, reloads rev 2, merges content!
  const afterB = await adapterB.updateNote(NOTE_ID_1, { content: "Body from B" });
  assert.equal(afterB.title, "Title from A");
  assert.equal(afterB.content, "Body from B");
  assert.equal(adapterB.getRevision(NOTE_ID_1), 3);
});

test("regression (P2-3): one corrupted envelope is isolated while healthy Hidden notes remain readable", async () => {
  const storage = makeInMemoryHiddenStorage();
  const { request, sessionKeys } = await setupVaultCrypto("corrupt-test-pass-1", {
    iterations: FAST_ITERATIONS,
  });
  const vault = await storage.setupVault(request);
  const keys = { ...sessionKeys, vaultId: vault.vaultId };

  let reportedCorrupted = 0;
  const adapter = createEncryptedHiddenNotesAdapter(storage, () => keys, {
    onCorruptedNotesChange: (count) => {
      reportedCorrupted = count;
    },
  });

  await adapter.createNote({ id: NOTE_ID_1, title: "Healthy note", content: "Still works" });
  await adapter.createNote({ id: NOTE_ID_2, title: "Will be corrupted", content: "Tampered" });

  // Tamper with NOTE_ID_2 ciphertext so AES-GCM authentication fails
  const corruptedRow = storage.hiddenNotes.get(NOTE_ID_2);
  storage.hiddenNotes.set(NOTE_ID_2, {
    ...corruptedRow,
    envelope: {
      ...corruptedRow.envelope,
      ciphertext: Buffer.alloc(32, 0xff).toString("base64"),
    },
  });

  const listed = await adapter.listNotes();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, NOTE_ID_1);
  assert.equal(listed[0].title, "Healthy note");
  assert.equal(reportedCorrupted, 1);
  // Corrupted record is preserved untouched in storage
  assert.equal(storage.hiddenNotes.has(NOTE_ID_2), true);
});

test("regression (P1-C & P1-2): listNotes commits cache atomically and getConfirmedRevision never pairs stale plaintext with a newer revision even at identical max timestamps", async () => {
  const storage = makeInMemoryHiddenStorage();
  const { request, sessionKeys } = await setupVaultCrypto("atomic-snap-pass-1", {
    iterations: FAST_ITERATIONS,
  });
  const vault = await storage.setupVault(request);
  const keys = { ...sessionKeys, vaultId: vault.vaultId };

  const adapterA = createEncryptedHiddenNotesAdapter(storage, () => keys);
  const adapterB = createEncryptedHiddenNotesAdapter(storage, () => keys);

  const note1 = await adapterA.createNote({ id: NOTE_ID_1, title: "v1 title" });
  await adapterA.createNote({ id: NOTE_ID_2, title: "second note" });

  // Clamp NOTE_ID_1 timestamp to max ISO date to verify equal-timestamp edits are still distinguished!
  const maxIso = "9999-12-31T23:59:59.999Z";
  const rawNote1 = storage.hiddenNotes.get(NOTE_ID_1);
  storage.hiddenNotes.set(NOTE_ID_1, { ...rawNote1, createdAt: maxIso, updatedAt: maxIso });

  const [loadedNote1] = await adapterB.listNotes();
  assert.equal(loadedNote1.updatedAt, maxIso);
  assert.equal(adapterB.getConfirmedRevision(NOTE_ID_1, loadedNote1), rawNote1.revision);

  // Remote session edits NOTE_ID_1 and clamps updatedAt to the EXACT SAME maxIso!
  await adapterA.listNotes();
  await adapterA.updateNote(NOTE_ID_1, { title: "v2 title" });
  const rawNote1v2 = storage.hiddenNotes.get(NOTE_ID_1);
  storage.hiddenNotes.set(NOTE_ID_1, { ...rawNote1v2, updatedAt: maxIso });
  const v2Revision = rawNote1v2.revision;
  assert.ok(v2Revision > rawNote1.revision);

  // Pause the second crypto.subtle.decrypt call during adapterB.listNotes()
  const originalDecrypt = crypto.subtle.decrypt.bind(crypto.subtle);
  let decryptCount = 0;
  let releaseSecond;
  let reachedSecond;
  const secondGate = new Promise((resolve) => {
    releaseSecond = resolve;
  });
  const secondStarted = new Promise((resolve) => {
    reachedSecond = resolve;
  });
  crypto.subtle.decrypt = async (...args) => {
    decryptCount += 1;
    if (decryptCount === 2) {
      reachedSecond();
      await secondGate;
    }
    return originalDecrypt(...args);
  };

  try {
    const refreshPromise = adapterB.listNotes();
    await secondStarted;

    // Mid-refresh: NOTE_ID_1 has already been decrypted at v2Revision, yet cache MUST NOT have mutated yet!
    assert.equal(adapterB.getRevision(NOTE_ID_1), rawNote1.revision);
    assert.equal(adapterB.getConfirmedRevision(NOTE_ID_1, loadedNote1), rawNote1.revision);

    releaseSecond();
    const [reloadedNote1] = await refreshPromise;
    assert.equal(reloadedNote1.title, "v2 title");
    assert.equal(reloadedNote1.updatedAt, maxIso);

    // Even though loadedNote1.updatedAt === reloadedNote1.updatedAt === maxIso,
    // getConfirmedRevision MUST reject stale plaintext loadedNote1 and approve only reloadedNote1!
    assert.equal(adapterB.getConfirmedRevision(NOTE_ID_1, loadedNote1), undefined);
    assert.equal(adapterB.getConfirmedRevision(NOTE_ID_1, reloadedNote1), v2Revision);
    void note1;
  } finally {
    crypto.subtle.decrypt = originalDecrypt;
  }
});

test("NotesStore runs cleanly on top of createEncryptedHiddenNotesAdapter", async () => {
  const storage = makeInMemoryHiddenStorage();
  const { request, sessionKeys } = await setupVaultCrypto("store-adapter-pass", {
    iterations: FAST_ITERATIONS,
  });
  const vault = await storage.setupVault(request);
  const keys = { ...sessionKeys, vaultId: vault.vaultId };

  const adapter = createEncryptedHiddenNotesAdapter(storage, () => keys);
  const store = new NotesStore(adapter, { generateId: () => NOTE_ID_1 });

  await store.loadNotes();
  assert.equal(store.getSnapshot().boardStatus, "ready");
  assert.equal(store.getSnapshot().notes.length, 0);

  const id = store.createNote({ title: "Private note", content: "Secret #vault", color: "sage" });
  await store.waitForAll();
  assert.equal(store.getSnapshot().notes.length, 1);
  assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
  assert.equal(store.getSnapshot().notes[0].note.title, "Private note");

  store.updateNote(id, { title: "Private note edited", isMinimized: true });
  await store.waitForAll();
  assert.equal(store.getSnapshot().notes[0].note.title, "Private note edited");
  assert.equal(store.getSnapshot().notes[0].note.isMinimized, true);

  // Fresh store decrypts saved note back intact
  const secondStore = new NotesStore(
    createEncryptedHiddenNotesAdapter(storage, () => keys),
  );
  await secondStore.loadNotes();
  assert.equal(secondStore.getSnapshot().notes.length, 1);
  assert.equal(secondStore.getSnapshot().notes[0].note.title, "Private note edited");
  assert.equal(secondStore.getSnapshot().notes[0].note.isMinimized, true);
});

test("createHttpHiddenNotesStorage talks to all /api/hidden-notes endpoints, isolates malformed list rows, and maps wire errors", async () => {
  const { request, sessionKeys } = await setupVaultCrypto("http-client-pass", {
    iterations: FAST_ITERATIONS,
  });
  const now = new Date().toISOString();
  const vaultMetadata = {
    ...request,
    vaultId: VAULT_ID_1,
    keyVersion: 1,
    createdAt: now,
    updatedAt: now,
  };
  const envelope = await sealHiddenNotePayload(
    NOTE_ID_1,
    extractHiddenNotePlaintext({
      title: "Moved note",
      content: "Body",
      color: "yellow",
      status: null,
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 100,
      y: 200,
    }),
    vaultMetadata.sealPublicKeyJwk,
  );
  const storedRecord = {
    id: NOTE_ID_1,
    zIndex: 1,
    revision: 1,
    envelope,
    createdAt: now,
    updatedAt: now,
  };

  let malformedListCount = 0;
  const calls = [];
  const client = createHttpHiddenNotesStorage(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });

    if (method === "GET" && url === "/api/hidden-notes/vault") {
      return jsonResponse({ data: { configured: true, vault: vaultMetadata } });
    }
    if (method === "POST" && url === "/api/hidden-notes/vault") {
      return jsonResponse({ data: vaultMetadata }, 201);
    }
    if (method === "PATCH" && url === "/api/hidden-notes/vault") {
      return jsonResponse({ data: { ...vaultMetadata, keyVersion: 2 } });
    }
    if (method === "DELETE" && url.startsWith("/api/hidden-notes/vault")) {
      return jsonResponse({ data: { reset: true } });
    }
    if (method === "GET" && url === "/api/hidden-notes") {
      // Include 1 valid record + 1 malformed record to verify P2-3 list isolation
      return jsonResponse({ data: [storedRecord, { id: NOTE_ID_2, malformed: true }] });
    }
    if (method === "POST" && url === "/api/hidden-notes") {
      return jsonResponse({ data: storedRecord }, 201);
    }
    if (method === "PATCH" && url === `/api/hidden-notes/${NOTE_ID_1}`) {
      return jsonResponse({ data: { ...storedRecord, zIndex: 2 } });
    }
    if (method === "DELETE" && url === `/api/hidden-notes/${NOTE_ID_1}`) {
      return jsonResponse({ data: { id: NOTE_ID_1 } });
    }
    if (method === "POST" && url === "/api/hidden-notes/move-from-main") {
      return jsonResponse({ data: storedRecord }, 200);
    }
    if (method === "POST" && url === "/api/hidden-notes/move-to-main") {
      return jsonResponse({
        data: {
          id: NOTE_ID_1,
          title: "Moved note",
          content: "Body",
          color: "yellow",
          status: null,
          priority: null,
          date: null,
          checklist: [],
          width: null,
          height: null,
          isMinimized: false,
          x: 100,
          y: 200,
          zIndex: 3,
          createdAt: now,
          updatedAt: now,
        },
      });
    }
    return jsonResponse({ error: { code: "NOT_FOUND", message: "Unknown route" } }, 404);
  }, {
    onMalformedRecords: (count) => {
      malformedListCount = count;
    },
  });

  const status = await client.getVaultStatus();
  assert.equal(status.configured, true);
  assert.equal(status.vault.vaultId, VAULT_ID_1);
  assert.equal(status.vault.keyVersion, 1);

  const createdVault = await client.setupVault(request);
  assert.equal(createdVault.keyVersion, 1);

  const updatedVault = await client.updateVault({
    expectedVaultId: VAULT_ID_1,
    expectedKeyVersion: 1,
    kdf: request.kdf,
    wrappedVaultKey: request.wrappedVaultKey,
    wrappedVaultKeyIv: request.wrappedVaultKeyIv,
  });
  assert.equal(updatedVault.keyVersion, 2);

  await client.resetVault({ expectedVaultId: VAULT_ID_1 });
  assert.equal(
    calls[calls.length - 1].url,
    `/api/hidden-notes/vault?expectedVaultId=${VAULT_ID_1}`,
  );
  assert.equal((await client.listHiddenNotes()).length, 1);
  assert.equal(malformedListCount, 1);
  assert.equal(
    (await client.createHiddenNote({ id: NOTE_ID_1, expectedVaultId: VAULT_ID_1, envelope })).id,
    NOTE_ID_1,
  );
  assert.equal(
    (await client.updateHiddenNote(NOTE_ID_1, { expectedVaultId: VAULT_ID_1, bringToFront: true })).zIndex,
    2,
  );
  await client.deleteHiddenNote(NOTE_ID_1);
  assert.equal(
    (
      await client.moveMainNoteToHidden({
        id: NOTE_ID_1,
        envelope,
        expectedVaultId: VAULT_ID_1,
        expectedKeyVersion: 1,
        expectedSourceVersion: "0".repeat(64),
      })
    ).id,
    NOTE_ID_1,
  );
  assert.equal(
    (
      await client.moveHiddenNoteToMain({
        id: NOTE_ID_1,
        note: { title: "Moved note", content: "Body", color: "yellow", x: 100, y: 200 },
        expectedVaultId: VAULT_ID_1,
        expectedSourceRevision: 1,
      })
    ).zIndex,
    3,
  );

  assert.equal(calls.length, 10);
  void sessionKeys;

  // Rejects invalid envelope client-side without invoking fetch
  let fetchCalled = false;
  const strictClient = createHttpHiddenNotesStorage(async () => {
    fetchCalled = true;
    return jsonResponse({});
  });
  await assert.rejects(
    () =>
      strictClient.createHiddenNote({
        id: NOTE_ID_1,
        expectedVaultId: VAULT_ID_1,
        envelope: { v: 1, mode: "vault", iv: "bad", ciphertext: "bad" },
      }),
    (err) => err instanceof HiddenNotesStorageError && err.code === "VALIDATION_ERROR",
  );
  assert.equal(fetchCalled, false);

  // Maps wire error codes (409 VAULT_CONFLICT, 410 NOTE_DELETED, 503 DATABASE_UNAVAILABLE -> STORAGE_UNAVAILABLE, network error)
  const conflictClient = createHttpHiddenNotesStorage(async () =>
    jsonResponse(
      { error: { code: "VAULT_CONFLICT", message: "Key version mismatch." } },
      409,
    ),
  );
  await assert.rejects(
    () =>
      conflictClient.moveMainNoteToHidden({
        id: NOTE_ID_1,
        envelope,
        expectedVaultId: VAULT_ID_1,
        expectedKeyVersion: 1,
        expectedSourceVersion: "0".repeat(64),
      }),
    (err) =>
      err instanceof HiddenNotesApiError &&
      err.status === 409 &&
      err.code === "VAULT_CONFLICT",
  );

  const deletedClient = createHttpHiddenNotesStorage(async () =>
    jsonResponse(
      { error: { code: "NOTE_DELETED", message: "Retired." } },
      410,
    ),
  );
  await assert.rejects(
    () => deletedClient.updateHiddenNote(NOTE_ID_1, { expectedVaultId: VAULT_ID_1, bringToFront: true }),
    (err) => err instanceof HiddenNotesApiError && err.code === "NOTE_DELETED",
  );

  const unavailableClient = createHttpHiddenNotesStorage(async () =>
    jsonResponse(
      { error: { code: "DATABASE_UNAVAILABLE", message: "DB down" } },
      503,
    ),
  );
  await assert.rejects(
    () => unavailableClient.getVaultStatus(),
    (err) => err instanceof HiddenNotesApiError && err.code === "STORAGE_UNAVAILABLE",
  );

  const networkFailClient = createHttpHiddenNotesStorage(async () => {
    throw new TypeError("Failed to fetch");
  });
  await assert.rejects(
    () => networkFailClient.getVaultStatus(),
    (err) =>
      err instanceof HiddenNotesApiError &&
      err.code === "STORAGE_UNAVAILABLE" &&
      err.isNetworkError === true,
  );

  // Rejects mismatched ID or invalid response shape
  const mismatchClient = createHttpHiddenNotesStorage(async () =>
    jsonResponse({ data: { ...storedRecord, id: NOTE_ID_2 } }),
  );
  await assert.rejects(
    () => mismatchClient.createHiddenNote({ id: NOTE_ID_1, expectedVaultId: VAULT_ID_1, envelope }),
    (err) => err instanceof HiddenNotesApiError && err.code === "INTERNAL_ERROR",
  );
});
