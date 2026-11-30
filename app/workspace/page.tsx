import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";

import { NoteWorkspace } from "@/components/notes/note-workspace";
import { getNotesStorageProvider } from "@/lib/notes-storage-provider";

export const metadata: Metadata = {
  title: "Workspace",
  description:
    "Create, edit, drag, and organize sticky notes in your Note It! workspace.",
};

async function ConfiguredWorkspace() {
  await connection();

  return <NoteWorkspace provider={getNotesStorageProvider()} />;
}

export default function WorkspacePage() {
  return (
    <Suspense
      fallback={
        <main className="p-6 text-muted-foreground">Loading workspace…</main>
      }
    >
      <ConfiguredWorkspace />
    </Suspense>
  );
}
