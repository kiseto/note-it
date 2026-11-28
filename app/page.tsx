import { Suspense } from "react";
import { connection } from "next/server";

import { NoteWorkspace } from "@/components/notes/note-workspace";
import { getNotesStorageProvider } from "@/lib/notes-storage-provider";

async function ConfiguredWorkspace() {
  await connection();

  if (getNotesStorageProvider() === "postgres") return <NoteWorkspace />;

  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="text-lg font-semibold">Note It!</h1>
      <p className="text-muted-foreground">IndexedDB storage is unavailable in this version.</p>
    </main>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<main className="p-6 text-muted-foreground">Loading workspace…</main>}>
      <ConfiguredWorkspace />
    </Suspense>
  );
}
