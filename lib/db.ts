import "server-only";

import { attachDatabasePool } from "@vercel/functions";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

export class DatabaseConfigurationError extends Error {}

let database: ReturnType<typeof drizzle> | undefined;

export function getDatabase() {
  if (database) return database;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new DatabaseConfigurationError("DATABASE_URL is required to connect to Postgres.");
  }

  const url = new URL(connectionString);
  if (url.searchParams.get("sslmode") === "require") {
    url.searchParams.set("sslmode", "verify-full");
  }

  const pool = new Pool({
    connectionString: url.toString(),
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
  });
  pool.on("error", () => {
    console.error("An idle Postgres connection failed.");
  });
  attachDatabasePool(pool);

  database = drizzle(pool);
  return database;
}
