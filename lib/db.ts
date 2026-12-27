import "server-only";

import { attachDatabasePool } from "@vercel/functions";
import { sql } from "drizzle-orm";
import type { PgTransactionConfig } from "drizzle-orm/pg-core";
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

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new DatabaseConfigurationError("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new DatabaseConfigurationError("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }
  if (url.searchParams.get("sslmode") === "require") {
    url.searchParams.set("sslmode", "verify-full");
  }

  const pool = new Pool({
    connectionString: url.toString(),
    connectionTimeoutMillis: 5_000,
  });
  pool.on("error", () => {
    console.error("An idle Postgres connection failed.");
  });
  attachDatabasePool(pool);

  database = drizzle(pool);
  return database;
}

export type DatabaseOperations = Pick<ReturnType<typeof getDatabase>, "delete" | "execute" | "insert" | "select" | "update">;

export function withDatabaseTransaction<T>(
  operation: (tx: DatabaseOperations) => Promise<T>,
  config?: PgTransactionConfig,
): Promise<T> {
  return getDatabase().transaction(async (tx) => {
    // Transaction poolers can reject this as a startup parameter.
    await tx.execute(sql`set local statement_timeout = '5s'`);
    // Calendar dates are read as text and must use the ISO format.
    await tx.execute(sql`set local datestyle = 'ISO, YMD'`);
    return operation(tx);
  }, config);
}
