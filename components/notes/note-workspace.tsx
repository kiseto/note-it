"use client";

import * as React from "react";
import type { NoteColor, UpdateNoteRequest } from "@/lib/contracts/notes";
import type { NotesBackupService } from "@/lib/contracts/notes-backup";
import type {
  NotesStorage,
  NotesStorageProvider,
} from "@/lib/contracts/notes-storage";
import { createNotesBackupService } from "@/lib/notes-backup";
import { httpNotesApi } from "@/lib/notes-client";
import {
  createBrowserDeleteChannel,
  type ConfirmedDeleteChannel,
} from "@/lib/notes-cross-tab";
import {
  createIndexedDbNotesStorage,
  observeIndexedDbNotes,
} from "@/lib/notes-indexeddb";
import { NotesStore } from "@/lib/notes-store";
import {
  applyThemePreferenceToDocument,
  getExplicitThemePreferenceServerSnapshot,
  getExplicitThemePreferenceSnapshot,
  subscribeThemePreference,
} from "@/lib/theme-preference";
import { ToastProvider } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NoteCanvas } from "./note-canvas";
import type { BackupRestoreRefreshResult } from "./notes-backup-dialog";
import { WorkspaceLoader } from "./workspace-loader";

export interface NoteWorkspaceProps {
  provider?: NotesStorageProvider;
  storage?: NotesStorage;
  backupService?: NotesBackupService;
  deleteChannel?: ConfirmedDeleteChannel;
}

export function NoteWorkspace({
  provider = "indexeddb",
  storage,
  backupService,
  deleteChannel,
}: NoteWorkspaceProps) {
  const [resolvedDeleteChannel] = React.useState(
    () => deleteChannel ?? createBrowserDeleteChannel(provider)
  );
  const [store] = React.useState(
    () =>
      new NotesStore(
        storage ?? (provider === "postgres" ? httpNotesApi : createIndexedDbNotesStorage()),
        {
          onConfirmedDelete: (id) => resolvedDeleteChannel.publishDelete(id),
        }
      )
  );
  const [resolvedBackupService] = React.useState(
    () => backupService ?? createNotesBackupService(provider)
  );
  const observeIndexedDb = !storage && provider === "indexeddb";

  const explicitThemePreference = React.useSyncExternalStore(
    subscribeThemePreference,
    getExplicitThemePreferenceSnapshot,
    getExplicitThemePreferenceServerSnapshot
  );

  React.useLayoutEffect(() => {
    applyThemePreferenceToDocument(getExplicitThemePreferenceSnapshot());
  }, [explicitThemePreference]);

  const snapshot = React.useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot
  );

  // Separate initial workspace mount loading from subsequent manual/background refreshes
  // so the branded full-viewport loader appears only until the first load settles.
  const [hasSettledInitialLoad, setHasSettledInitialLoad] = React.useState(
    () => snapshot.boardStatus !== "loading"
  );
  const [lastSettledBoardStatus, setLastSettledBoardStatus] = React.useState<
    "ready" | "unavailable"
  >(() => (snapshot.boardStatus === "unavailable" ? "unavailable" : "ready"));

  if (snapshot.boardStatus !== "loading") {
    if (!hasSettledInitialLoad) {
      setHasSettledInitialLoad(true);
    }
    if (lastSettledBoardStatus !== snapshot.boardStatus) {
      setLastSettledBoardStatus(snapshot.boardStatus);
    }
  }

  const isInitialLoading =
    !hasSettledInitialLoad &&
    snapshot.boardStatus === "loading" &&
    snapshot.notes.length === 0;

  React.useEffect(() => {
    const unsubscribeIndexedDb = observeIndexedDb
      ? observeIndexedDbNotes(() => { void store.loadNotes({ background: true }); })
      : undefined;
    const unsubscribeDeletes = resolvedDeleteChannel.subscribeDelete((deletedId) => {
      store.reconcileConfirmedDelete(deletedId);
    });
    void store.loadNotes();
    return () => {
      unsubscribeIndexedDb?.();
      unsubscribeDeletes();
    };
  }, [observeIndexedDb, resolvedDeleteChannel, store]);

  const handleRefresh = React.useCallback(() => {
    void store.loadNotes();
  }, [store]);

  const handleAfterRestore = React.useCallback(async (): Promise<BackupRestoreRefreshResult> => {
    await store.loadNotes({ background: true });
    const latest = store.getSnapshot();
    if (latest.boardStatus === "unavailable") {
      return {
        ok: false,
        errorMessage: latest.boardError ?? "Could not refresh the workspace after restore.",
      };
    }
    return { ok: true, errorMessage: null };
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

  const handleDeleteNote = React.useCallback(
    (id: string) => {
      return store.deleteNote(id);
    },
    [store]
  );

  const handleRetryDeleteNote = React.useCallback(
    (id: string) => {
      return store.retryDeleteNote(id);
    },
    [store]
  );

  const handleDismissDeleteError = React.useCallback(
    (id: string) => {
      store.dismissDeleteError(id);
    },
    [store]
  );

  if (isInitialLoading) {
    return <WorkspaceLoader />;
  }

  return (
    <ToastProvider timeout={5000} limit={3}>
      <TooltipProvider>
        <NoteCanvas
          snapshot={snapshot}
          lastSettledBoardStatus={lastSettledBoardStatus}
          provider={provider}
          backupService={resolvedBackupService}
          onAfterRestore={handleAfterRestore}
          onRefresh={handleRefresh}
          onCreateNote={handleCreateNote}
          onFocusNote={handleFocusNote}
          onUpdateNote={handleUpdateNote}
          onMoveEnd={handleMoveEnd}
          onBringToFront={handleBringToFront}
          onRetryNote={handleRetryNote}
          onDeleteNote={handleDeleteNote}
          onRetryDeleteNote={handleRetryDeleteNote}
          onDismissDeleteError={handleDismissDeleteError}
        />
      </TooltipProvider>
    </ToastProvider>
  );
}
