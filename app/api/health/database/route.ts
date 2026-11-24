import { sql } from "drizzle-orm";
import { connection } from "next/server";

import { getDatabase } from "@/lib/db";

export async function GET() {
  await connection();

  const headers = { "Cache-Control": "no-store" };

  try {
    await getDatabase().execute(sql`select 1`);
    return Response.json({ status: "ok" }, { headers });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
