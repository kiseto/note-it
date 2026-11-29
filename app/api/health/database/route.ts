import { sql } from "drizzle-orm";
import { connection } from "next/server";

import { withDatabaseTransaction } from "@/lib/db";

import { postgresRouteError } from "../../notes/request";

export async function GET() {
  await connection();
  const disabled = postgresRouteError();
  if (disabled) return disabled;

  const headers = { "Cache-Control": "no-store" };

  try {
    await withDatabaseTransaction((tx) => tx.execute(sql`select 1`));
    return Response.json({ status: "ok" }, { headers });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
