"use client";

import * as React from "react";
import type { NoteColor, UpdateNoteRequest } from "@/lib/contracts/notes";
import type { NotesStorage } from "@/lib/contracts/notes-storage";
import { httpNotesApi } from "@/lib/notes-client";
import { NotesStore } from "@/lib/notes-store";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NoteCanvas } from "./note-canvas";

export interface NoteWorkspaceProps {
  storage?: NotesStorage;
}

export function NoteWorkspace({ storage = httpNotesApi }: NoteWorkspaceProps) {
  const [store] = React.useState(() => new NotesStore(storage));

  const snapshot = React.useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot
  );

  React.useEffect(() => {
    void store.loadNotes();
  }, [store]);

  const handleRefresh = React.useCallback(() => {
    void store.loadNotes();
  }, [store]);

  const handleCreateNote = React.useCallback(
    (options: { color: NoteColor; x: number; y: number }) => {
      store.createNote({
        color: options.color,
        x: options.x,
        y: options.y,
      });
    },
    [store]
  );

  const handleFocusNote = React.useCallback(
    (id: string) => {
      store.setActiveNote(id);
    },
    [store]
  );

  const handleUpdateNote = React.useCallback(
    (id: string, patch: UpdateNoteRequest) => {
      store.updateNote(id, patch);
    },
    [store]
  );

  const handleMoveEnd = React.useCallback(
    (id: string, x: number, y: number) => {
      store.moveNote(id, x, y, { bringToFront: true });
    },
    [store]
  );

  const handleBringToFront = React.useCallback(
    (id: string) => {
      store.bringToFront(id);
    },
    [store]
  );

  const handleRetryNote = React.useCallback(
    (id: string) => {
      store.retryNote(id);
    },
    [store]
  );

  return (
    <TooltipProvider>
      <NoteCanvas
        snapshot={snapshot}
        onRefresh={handleRefresh}
        onCreateNote={handleCreateNote}
        onFocusNote={handleFocusNote}
        onUpdateNote={handleUpdateNote}
        onMoveEnd={handleMoveEnd}
        onBringToFront={handleBringToFront}
        onRetryNote={handleRetryNote}
      />
    </TooltipProvider>
  );
}
