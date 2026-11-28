import assert from "node:assert/strict";
import test from "node:test";

import { createHttpNotesApi } from "../lib/notes-client.ts";
import { verifyNotesStorage } from "./notes-storage-contract.mjs";

// Run only against a loopback application backed by a disposable database.
const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const storage = createHttpNotesApi((path, init) => fetch(new URL(path, origin), init));

test("PostgreSQL fulfills the shared notes storage contract", async () => {
  await verifyNotesStorage(storage);
});
