"use client";

import { useEffect } from "react";

import type { NotesBackupService } from "@/lib/contracts/notes-backup";
import type { NotesStorage } from "@/lib/contracts/notes-storage";
import { createNotesBackupService } from "@/lib/notes-backup";
import { createIndexedDbNotesStorage, observeIndexedDbNotes } from "@/lib/notes-indexeddb";
import { NotesStore } from "@/lib/notes-store";

declare global {
  interface Window {
    fixtureNotesStorage: NotesStorage;
    fixtureNotesBackup: NotesBackupService;
    fixtureNotesStore: NotesStore;
    fixtureNoteChanges: number;
  }
}

export default function IndexedDbFixturePage() {
  useEffect(() => {
    window.fixtureNotesStorage = createIndexedDbNotesStorage();
    window.fixtureNotesBackup = createNotesBackupService("indexeddb");
    window.fixtureNotesStore = new NotesStore(window.fixtureNotesStorage);
    window.fixtureNoteChanges = 0;
    return observeIndexedDbNotes(() => { window.fixtureNoteChanges += 1; });
  }, []);

  return <p>IndexedDB storage fixture</p>;
}
