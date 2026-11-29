"use client";

import { useState } from "react";

import { NoteWorkspace } from "@/components/notes/note-workspace";
import { createIndexedDbNotesStorage } from "@/lib/notes-indexeddb";

export default function IndexedDbWorkspaceFixture() {
  const [storage] = useState(createIndexedDbNotesStorage);
  return <NoteWorkspace storage={storage} />;
}
