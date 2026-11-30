import assert from "node:assert/strict";
import test from "node:test";

const origin = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
assert.equal(origin.hostname, "127.0.0.1");

const mode = process.env.NOTES_TEST_PROVIDER ?? "indexeddb";
assert.ok(["indexeddb", "invalid", "postgres-unavailable"].includes(mode));

test("database endpoints honor the configured provider", async () => {
  const unavailable = mode === "postgres-unavailable";
  const status = { indexeddb: 404, invalid: 500, "postgres-unavailable": 503 }[mode];
  const code = { indexeddb: "NOT_FOUND", invalid: "INTERNAL_ERROR", "postgres-unavailable": "DATABASE_UNAVAILABLE" }[mode];
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const requests = [
    ["/api/notes", { method: "GET" }],
    ["/api/notes", { method: "POST", body: JSON.stringify({ id }) }],
    [`/api/notes/${id}`, { method: "PATCH", body: JSON.stringify({ title: "Synthetic" }) }],
    [`/api/notes/${id}`, { method: "DELETE" }],
    ["/api/health/database", { method: "GET" }],
  ];

  for (const [path, init] of requests) {
    const response = await fetch(new URL(path, origin), init);
    assert.equal(response.status, status, `${init.method} ${path}`);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    if (unavailable && path === "/api/health/database") {
      assert.equal(body.status, "unavailable");
    } else {
      assert.equal(body.error.code, code);
    }
  }
});

test("the backup endpoint checks the provider before decoding a body or connecting", async () => {
  const status = { indexeddb: 404, invalid: 500, "postgres-unavailable": 503 }[mode];
  const code = { indexeddb: "STORAGE_UNAVAILABLE", invalid: "INTERNAL_ERROR", "postgres-unavailable": "STORAGE_UNAVAILABLE" }[mode];
  const body = mode === "postgres-unavailable" ? '{"format":"note-it-backup","version":1,"notes":[]}' : "{";
  for (const [path, init] of [
    ["/api/notes/backup", { method: "GET" }],
    ["/api/notes/backup?mode=preview", { method: "POST", body }],
    ["/api/notes/backup?mode=restore", { method: "POST", body }],
  ]) {
    const response = await fetch(new URL(path, origin), init);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json()).error.code, code);
  }
});
