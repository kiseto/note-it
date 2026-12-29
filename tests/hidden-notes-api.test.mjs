import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { computeNoteVersionToken, HIDDEN_NOTES_LIMITS } from "../lib/contracts/hidden-notes.ts";

import { base64, envelope, hiddenHttp, makeVaultUpdate, vaultInput } from "./hidden-notes-storage-contract.mjs";

const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");
const request = hiddenHttp(origin);
const badRequest = { status: 400, code: "BAD_REQUEST" };
const invalid = { status: 422, code: "VALIDATION_ERROR" };
const conflict = { status: 409, code: "VAULT_CONFLICT" };
const id = "abcdef00-0000-4000-8000-000000000000";
const sampleVaultId = "12345678-1234-4123-8123-1234567890ab";
const sampleVersion = "0".repeat(64);

const methods = [
  ["GET", "/vault"],
  ["POST", "/vault", vaultInput],
  ["PATCH", "/vault", makeVaultUpdate(sampleVaultId, 1)],
  ["DELETE", "/vault"],
  ["GET", ""],
  ["POST", "", { id, envelope, expectedVaultId: sampleVaultId }],
  ["PATCH", "/" + id, { expectedVaultId: sampleVaultId, expectedRevision: 1, envelope }],
  ["DELETE", "/" + id],
  ["POST", "/move-from-main", {
    id,
    envelope,
    expectedVaultId: sampleVaultId,
    expectedKeyVersion: 1,
    expectedSourceVersion: sampleVersion,
  }],
  ["POST", "/move-to-main", {
    id,
    note: {},
    expectedVaultId: sampleVaultId,
    expectedSourceRevision: 1,
  }],
];

for (const [env, status, code] of [
  ["NOTES_TEST_INDEXEDDB_ORIGIN", 404, "NOT_FOUND"],
  ["NOTES_TEST_EXPLICIT_INDEXEDDB_ORIGIN", 404, "NOT_FOUND"],
  ["NOTES_TEST_UNAVAILABLE_ORIGIN", 503, "DATABASE_UNAVAILABLE"],
]) {
  test(`hidden routes return ${code} for ${env}`, { skip: !process.env[env] }, async () => {
    const target = new URL(process.env[env]);
    assert.equal(target.hostname, "127.0.0.1");
    const send = hiddenHttp(target);
    for (const [method, path, payload] of methods) {
      await send(method, path, status === 404 && payload ? "{" : payload, { status, code });
    }
  });
}

test("hidden HTTP validation is strict and checks raw UTF-8 byte caps", async () => {
  const uniqueId = randomUUID();
  const notePath = "/" + uniqueId;
  for (const [method, path, payload] of methods.filter((entry) => entry[2])) {
    await request(method, path, "{", badRequest);
    await request(method, path, Uint8Array.of(0xc3, 0x28), badRequest);
    await request(method, path, { ...payload, unexpected: "sentinel" }, invalid);
    const cap = path === "/vault" ? HIDDEN_NOTES_LIMITS.maxVaultPayloadBytes : HIDDEN_NOTES_LIMITS.maxEnvelopeBytes + 16 * 1024;
    const oversized = JSON.stringify({ ...payload, padding: "🚀".repeat(Math.ceil(cap / 4)) });
    const result = await request(method, path, oversized, invalid);
    assert.match(result.error.message, /too large/i);
  }
  await request("DELETE", "/invalid", undefined, badRequest);
  await request("DELETE", "/vault?expectedVaultId=not-a-uuid", undefined, badRequest);
  await request("PATCH", "/invalid", { expectedVaultId: sampleVaultId, expectedRevision: 1, envelope }, badRequest);
  await request("POST", "", { id: "invalid", expectedVaultId: sampleVaultId, envelope }, badRequest);
  const badEnvelope = await request("POST", "", {
    id: uniqueId,
    expectedVaultId: sampleVaultId,
    envelope: { ...envelope, mode: "sealed" },
  }, invalid);
  assert.ok(badEnvelope.error.fieldErrors.envelope);
  await request("PATCH", notePath, {}, invalid);
  await request("PATCH", notePath, { expectedVaultId: sampleVaultId, envelope }, invalid);
  await request("PATCH", notePath, { expectedVaultId: sampleVaultId, bringToFront: false }, invalid);
  await request("POST", "/move-to-main", {
    id: uniqueId,
    note: { title: "a\0" },
    expectedVaultId: sampleVaultId,
    expectedSourceRevision: 1,
  }, invalid);
  await request("POST", "/move-to-main", {
    id: uniqueId,
    note: { x: 1 },
    expectedVaultId: sampleVaultId,
    expectedSourceRevision: 1,
  }, invalid);
  await request("POST", "/move-to-main", {
    id: uniqueId,
    note: { priority: "high" },
    expectedVaultId: sampleVaultId,
    expectedSourceRevision: 1,
  }, invalid);
  await request("POST", "/vault", { ...vaultInput, sealPublicKeyJwk: { ...vaultInput.sealPublicKeyJwk, d: "private" } }, invalid);
});

test("concurrent replays and moves serialize across canvases", async () => {
  const noteId = randomUUID();
  const fromMain = randomUUID();
  const mainPath = new URL("/api/notes", origin);
  await request("DELETE", "/vault");
  try {
    const setup = await Promise.all([vaultInput, { ...vaultInput, wrappedVaultKey: base64(48, 1) }].map((payload) =>
      fetch(new URL("/api/hidden-notes/vault", origin), { method: "POST", body: JSON.stringify(payload) })));
    assert.deepEqual(setup.map(({ status }) => status).sort(), [201, 409]);
    for (const response of setup) {
      assert.equal(response.headers.get("cache-control"), "no-store");
      const result = await response.json();
      if (response.status === 201) assert.equal(result.data.keyVersion, 1);
      else assert.equal(result.error.code, "VAULT_ALREADY_EXISTS");
    }
    const status = (await request("GET", "/vault")).data;
    assert.equal(status.configured, true);
    assert.equal(status.vault.keyVersion, 1);
    const activeVaultId = status.vault.vaultId;
    await request("POST", "/vault", vaultInput, { status: 409, code: "VAULT_ALREADY_EXISTS" });

    const writes = await Promise.all([
      fetch(new URL("/api/hidden-notes", origin), {
        method: "POST",
        body: JSON.stringify({ id: noteId, expectedVaultId: activeVaultId, envelope }),
      }),
      fetch(new URL("/api/hidden-notes", origin), {
        method: "POST",
        body: JSON.stringify({ id: noteId.toUpperCase(), expectedVaultId: activeVaultId, envelope }),
      }),
    ]);
    assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 201]);
    const [created, replay] = await Promise.all(writes.map((response) => response.json()));
    assert.deepEqual(created, replay);

    const collision = await fetch(mainPath, { method: "POST", body: JSON.stringify({ id: noteId.toUpperCase() }) });
    assert.equal(collision.status, 422);
    assert.deepEqual((await collision.json()).error, { code: "VALIDATION_ERROR", message: "A hidden note already uses this ID." });

    const mainCreate = await fetch(mainPath, { method: "POST", body: JSON.stringify({ id: fromMain }) });
    assert.equal(mainCreate.status, 201);
    const mainCreated = (await mainCreate.json()).data;

    // Two concurrent moves with DIFFERENT operationIds serialize so one succeeds and one gets 409
    const moves = await Promise.all([randomUUID(), randomUUID()].map((operationId) =>
      fetch(new URL("/api/hidden-notes/move-from-main", origin), {
        method: "POST",
        body: JSON.stringify({
          id: fromMain.toUpperCase(),
          envelope,
          expectedVaultId: activeVaultId,
          expectedKeyVersion: 1,
          expectedSourceVersion: computeNoteVersionToken(mainCreated),
          operationId,
        }),
      })));
    assert.deepEqual(moves.map(({ status }) => status).sort(), [200, 409]);
    let movedRevision;
    for (const response of moves) {
      assert.equal(response.headers.get("cache-control"), "no-store");
      const result = await response.json();
      if (response.status === 200) {
        assert.equal(result.data.id, fromMain);
        movedRevision = result.data.revision;
      } else {
        assert.equal(result.error.code, "VAULT_CONFLICT");
      }
    }
    assert.equal(typeof movedRevision, "number");
    assert.equal((await request("GET", "")).data.filter((note) => note.id === fromMain).length, 1);
    assert.equal((await (await fetch(mainPath)).json()).data.some((note) => note.id === fromMain), false);

    await request("POST", "/move-to-main", {
      id: fromMain,
      note: {},
      expectedVaultId: activeVaultId,
      expectedSourceRevision: movedRevision,
    });
    await request("DELETE", "/" + fromMain, undefined, conflict);
    await request("POST", "/move-to-main", {
      id: fromMain,
      note: {},
      expectedVaultId: activeVaultId,
      expectedSourceRevision: movedRevision,
    }, conflict);
    assert.equal((await (await fetch(mainPath)).json()).data.filter((note) => note.id === fromMain).length, 1);
  } finally {
    await request("DELETE", "/vault");
  }
});
