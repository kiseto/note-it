import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";

import { getDatabase } from "@/lib/db";
import { notes } from "@/lib/notes-schema";

import { nextZIndex, stackTransaction, toDTO } from "./persistence";
import { createNote, databaseError, json, readNote } from "./request";

export async function GET() {
  await connection();

  try {
    const rows = await getDatabase().select().from(notes).orderBy(asc(notes.zIndex), asc(notes.id));
    return json({ data: rows.map(toDTO) });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(request: Request) {
  const parsed = await readNote(request, createNote);
  if (parsed.response) return parsed.response;

  try {
    return await stackTransaction(async (tx) => {
      const [existing] = await tx.select().from(notes).where(eq(notes.id, parsed.data.id));
      if (existing) return json({ data: toDTO(existing) });

      const [created] = await tx.insert(notes).values({ ...parsed.data, zIndex: nextZIndex }).returning();
      return json({ data: toDTO(created) }, 201);
    });
  } catch (error) {
    return databaseError(error);
  }
}
