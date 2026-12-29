import assert from "node:assert/strict";
import test from "node:test";

import { createHttpNotesApi } from "../lib/notes-client.ts";
import { createHttpNotesBackup } from "../lib/notes-backup.ts";
import { verifyNoteCardSize, verifyNoteChecklist, verifyNoteMetadata, verifyNotesDeletion, verifyNotesStorage } from "./notes-storage-contract.mjs";

// Run only against a loopback application backed by a disposable database.
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const fetchNotes = (path, init) => fetch(new URL(path, origin), init);
const storage = createHttpNotesApi(fetchNotes);

test("PostgreSQL fulfills the shared notes storage contract", async () => {
  await verifyNotesStorage(storage);
  await verifyNoteMetadata(storage);
  await verifyNoteChecklist(storage);
  await verifyNoteCardSize(storage);
});

test("PostgreSQL confirms only canonical IDs and atomically retires UUIDs", async () => {
  async function write(path, method, payload, statuses) {
    const response = await fetchNotes(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await response.json();
    assert.equal(response.headers.get("cache-control"), "no-store");
    if (body.error) {
      assert.equal(response.status, { BAD_REQUEST: 400, NOT_FOUND: 404, NOTE_DELETED: 410 }[body.error.code]);
      throw Object.assign(new Error(body.error.message), { code: body.error.code });
    }
    assert.ok(statuses.includes(response.status));
    return body.data;
  }
  const provider = {
    listNotes: storage.listNotes,
    createNote: (payload) => write("/api/notes", "POST", payload, [200, 201]),
    updateNote: (id, patch) => write(`/api/notes/${id}`, "PATCH", patch, [200]),
    async deleteNote(id) {
      const result = await write(`/api/notes/${id}`, "DELETE", undefined, [200]);
      assert.deepEqual(result, { id: id.toLowerCase() });
    },
  };
  await verifyNotesDeletion(provider, createHttpNotesBackup(fetchNotes));
});
