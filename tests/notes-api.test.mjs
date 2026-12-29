import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { NOTE_LIMITS } from "../lib/contracts/notes.ts";
import { PRIORITY_REQUIRES_STATUS_MESSAGE } from "../lib/contracts/notes-validation.ts";
import { invalidCardSizes } from "./notes-storage-contract.mjs";

// Run against a local Next.js server backed by a disposable database.
const base = process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000";
assert.equal(new URL(base).hostname, "127.0.0.1");
const [first, second, third, missing] = process.env.NOTES_TEST_IDS?.split(",") ??
  Array.from({ length: 4 }, () => randomUUID());

async function request(method, path, status, value) {
  const response = await fetch(new URL("/api/notes" + path, base), {
    method,
    headers: { "Content-Type": "application/json" },
    body: typeof value === "string" ? value : JSON.stringify(value),
  });
  assert.equal(response.status, status, method + " " + path);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return response.json();
}

test("strict validation and missing notes", async () => {
  const malformed = await request("POST", "", 400, "{");
  assert.equal(malformed.error.code, "BAD_REQUEST");
  await request("POST", "", 400, { id: "bad-uuid" });
  await request("PATCH", "/bad-uuid", 400, {});
  for (const fields of [
    { x: 1 }, { x: 0.5, y: 2 }, { x: 4097, y: 2 }, { x: -1, y: 0 },
    { title: "a".repeat(121) }, { content: "a".repeat(10001) },
    { title: "\0" }, { title: "\ud800" }, { color: "red" }, { status: "unknown" },
    { zIndex: 1 }, { createdAt: "2026-01-01" }, { title: null },
  ]) {
    const result = await request("POST", "", 422, { id: missing, ...fields });
    assert.equal(result.error.code, "VALIDATION_ERROR");
  }
  await request("PATCH", "/" + missing, 422, {});
  await request("PATCH", "/" + missing, 422, { bringToFront: false });
  await request("PATCH", "/" + missing, 422, { id: first });
  const absent = await request("PATCH", "/" + missing, 404, { title: "Synthetic" });
  assert.equal(absent.error.code, "NOT_FOUND");
});

test("concurrent create, replay, partial edit, move and fresh list", async () => {
  const initial = await Promise.all([
    fetch(base + "/api/notes", { method: "POST", body: JSON.stringify({ id: first }) }),
    fetch(base + "/api/notes", { method: "POST", body: JSON.stringify({ id: first }) }),
  ]);
  assert.deepEqual(initial.map((response) => response.status).sort(), [200, 201]);
  const [a, replay] = await Promise.all(initial.map(async (response) => (await response.json()).data));
  assert.deepEqual(a, replay);
  assert.equal(a.id, first);
  assert.deepEqual([a.width, a.height, a.isMinimized], [null, null, false]);
  assert.deepEqual(
    [a.title, a.content, a.color, a.status, a.priority, a.date, a.x, a.y],
    ["", "", "yellow", null, null, null, 0, 0],
  );
  assert.equal(new Date(a.createdAt).toISOString(), a.createdAt);

  const [{ data: b }, { data: c }] = await Promise.all([
    request("POST", "", 201, { id: second, title: "Synthetic B" }),
    request("POST", "", 201, { id: third, title: "Synthetic C" }),
  ]);
  assert.equal(new Set([a.zIndex, b.zIndex, c.zIndex]).size, 3);

  const [{ data: moved }, { data: broughtForward }] = await Promise.all([
    request("PATCH", "/" + first, 200, { x: 4096, y: 17, bringToFront: true }),
    request("PATCH", "/" + second, 200, { bringToFront: true }),
    request("PATCH", "/" + first, 200, { title: "Synthetic edit", status: "done" }),
  ]);
  assert.ok(moved.zIndex > Math.max(b.zIndex, c.zIndex));
  assert.ok(broughtForward.zIndex > Math.max(b.zIndex, c.zIndex));
  assert.notEqual(moved.zIndex, broughtForward.zIndex);

  const { data: positionOnly } = await request("PATCH", "/" + third, 200, { x: 12, y: 4096 });
  assert.deepEqual([positionOnly.x, positionOnly.y, positionOnly.zIndex], [12, 4096, c.zIndex]);
  const { data: edited } = await request("PATCH", "/" + first, 200, {
    content: "Synthetic content",
    color: "sage",
  });

  const { data: current } = await request("POST", "", 200, { id: first, x: 1, y: 1 });
  assert.deepEqual(current, edited);
  assert.deepEqual([current.content, current.color], ["Synthetic content", "sage"]);
  assert.deepEqual([current.title, current.status, current.x, current.y], ["Synthetic edit", "done", 4096, 17]);
  assert.equal(current.createdAt, a.createdAt);
  assert.ok(current.updatedAt >= a.updatedAt);
  const { data: listed } = await request("GET", "", 200);
  const fixtures = listed.filter(({ id }) => [first, second, third].includes(id));
  assert.deepEqual(fixtures, [current, broughtForward, positionOnly].sort((left, right) => left.zIndex - right.zIndex));
});

test("metadata validation has field errors and calendar dates round-trip exactly", async () => {
  const id = randomUUID();
  const path = "/" + id;
  const priorityFields = { priority: [PRIORITY_REQUIRES_STATUS_MESSAGE] };
  const dateFields = { date: ["Enter a valid calendar date in YYYY-MM-DD format."] };
  for (const [payload, fieldErrors] of [
    [{ id, priority: "high" }, priorityFields],
    [{ id, status: null, priority: "high" }, priorityFields],
    [{ id, date: "2026-02-29" }, dateFields],
  ]) {
    const { error } = await request("POST", "", 422, payload);
    assert.equal(error.code, "VALIDATION_ERROR");
    assert.deepEqual(error.fieldErrors, fieldErrors);
  }

  const { data: task } = await request("POST", "", 201, {
    id, status: "todo", priority: "high", date: "0001-01-01",
  });
  assert.deepEqual([task.status, task.priority, task.date], ["todo", "high", "0001-01-01"]);
  for (const date of ["2024-02-29", "9999-12-31"]) {
    const { data } = await request("PATCH", path, 200, { date });
    assert.deepEqual([data.status, data.priority, data.date], ["todo", "high", date]);
    const { data: listed } = await request("GET", "", 200);
    assert.deepEqual(listed.find((row) => row.id === id), data);
  }

  const { data: plain } = await request("PATCH", path, 200, { status: null, date: null });
  assert.deepEqual([plain.status, plain.priority, plain.date], [null, null, null]);
  for (const [payload, fieldErrors] of [
    [{ priority: "high", title: "Rejected edit", bringToFront: true }, priorityFields],
    [{ status: null, priority: "low" }, priorityFields],
    [{ date: "2026-02-29" }, dateFields],
  ]) {
    const { error } = await request("PATCH", path, 422, payload);
    assert.equal(error.code, "VALIDATION_ERROR");
    assert.deepEqual(error.fieldErrors, fieldErrors);
  }
  assert.deepEqual((await request("POST", "", 200, { id })).data, plain);
});

test("card-size validation returns 422 and identifies the invalid field on create and patch", async () => {
  const id = randomUUID();
  const { data: note } = await request("POST", "", 201, { id, width: 360, height: 240, isMinimized: true });
  assert.deepEqual([note.width, note.height, note.isMinimized], [360, 240, true]);
  const unusedId = randomUUID();
  for (const [field, values] of Object.entries(invalidCardSizes)) {
    for (const value of values) {
      const fields = { [field]: value };
      const created = await request("POST", "", 422, { id: unusedId, ...fields });
      const patched = await request("PATCH", "/" + id, 422, fields);
      for (const { error } of [created, patched]) {
        assert.equal(error.code, "VALIDATION_ERROR");
        assert.deepEqual(Object.keys(error.fieldErrors), [field]);
        assert.equal(error.fieldErrors[field].length, 1);
        assert.match(error.fieldErrors[field][0], /\S/);
      }
    }
  }
  const { data: listed } = await request("GET", "", 200);
  assert.deepEqual(listed.find((row) => row.id === id), note);
  assert.ok(listed.every((row) => row.id !== unusedId));
});

test("a fully JSON-escaped maximum-sized astral-Unicode note and checklist fit the 256 KiB request limit", async () => {
  const id = randomUUID();
  const title = "🚀".repeat(NOTE_LIMITS.titleLength);
  const content = "🚀".repeat(NOTE_LIMITS.contentLength);
  const checklist = Array.from({ length: NOTE_LIMITS.checklistMaxItems }, (_, index) => ({
    id: randomUUID(),
    text: "🚀".repeat(NOTE_LIMITS.checklistItemLength),
    checked: index % 2 === 0,
  }));
  const rawPayload = JSON.stringify({ id, title, content, checklist });
  // Encode every non-ASCII UTF-16 code unit as \uXXXX (12 bytes per astral code point).
  const escapedPayload = rawPayload.replace(
    /[\u0080-\uffff]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  const limit = 256 * 1024;
  assert.ok(Buffer.byteLength(escapedPayload) > 128 * 1024);
  assert.ok(Buffer.byteLength(escapedPayload) < limit);
  const { data } = await request("POST", "", 201, escapedPayload.padEnd(limit));
  assert.deepEqual([data.title, data.content, data.checklist], [title, content, checklist]);
  const { error } = await request("PATCH", "/" + id, 422, JSON.stringify({ checklist: [] }).padEnd(limit + 1));
  assert.deepEqual(error, { code: "VALIDATION_ERROR", message: "Note request is too large." });
  assert.deepEqual((await request("POST", "", 200, { id })).data, data);
});
