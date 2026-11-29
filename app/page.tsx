import { Suspense } from "react";
import { connection } from "next/server";

import { NoteWorkspace } from "@/components/notes/note-workspace";
import { getNotesStorageProvider } from "@/lib/notes-storage-provider";

async function ConfiguredWorkspace() {
  await connection();

  return <NoteWorkspace provider={getNotesStorageProvider()} />;
}

export default function Home() {
  return (
    <Suspense fallback={<main className="p-6 text-muted-foreground">Loading workspace…</main>}>
      <ConfiguredWorkspace />
    </Suspense>
  );
}
