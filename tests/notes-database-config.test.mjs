import assert from "node:assert/strict";
import test from "node:test";

import { DatabaseConfigurationError, getDatabase } from "../lib/db.ts";

for (const value of ["synthetic-malformed-connection-value", "https://127.0.0.1:1/test"]) {
  test(`invalid PostgreSQL URL is rejected with a sanitized configuration error: ${value}`, () => {
    const original = process.env.DATABASE_URL;
    process.env.DATABASE_URL = value;
    try {
      assert.throws(getDatabase, (error) => {
        assert.ok(error instanceof DatabaseConfigurationError);
        assert.equal(error.message, "DATABASE_URL must be a valid PostgreSQL connection URL.");
        assert.equal(error.cause, undefined);
        assert.equal("input" in error, false);
        return true;
      });
    } finally {
      if (original === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = original;
    }
  });
}
