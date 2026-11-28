"use client";

import { useEffect } from "react";

import type { NotesStorage } from "@/lib/contracts/notes-storage";
import { createIndexedDbNotesStorage, observeIndexedDbNotes } from "@/lib/notes-indexeddb";
import { NotesStore } from "@/lib/notes-store";

declare global {
  interface Window {
    fixtureNotesStorage: NotesStorage;
    fixtureNotesStore: NotesStore;
    fixtureNoteChanges: number;
  }
}

export default function IndexedDbFixturePage() {
  useEffect(() => {
    window.fixtureNotesStorage = createIndexedDbNotesStorage();
    window.fixtureNotesStore = new NotesStore(window.fixtureNotesStorage);
    window.fixtureNoteChanges = 0;
    return observeIndexedDbNotes(() => { window.fixtureNoteChanges += 1; });
  }, []);

  return <p>IndexedDB storage fixture</p>;
}
