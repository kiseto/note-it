"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import type { CanvasCamera } from "@/lib/canvas-viewport";
import {
  computeNoteVersionToken,
  HIDDEN_NOTES_LIMITS,
  HiddenNotesStorageError,
  type HiddenNotesStorage,
  type HiddenVaultMetadata,
} from "@/lib/contracts/hidden-notes";
import type {
  NoteColor,
  NoteDTO,
  UpdateNoteRequest,
} from "@/lib/contracts/notes";
import type { NotesBackupService } from "@/lib/contracts/notes-backup";
import type {
  NotesStorage,
  NotesStorageProvider,
} from "@/lib/contracts/notes-storage";
import {
  createEncryptedHiddenNotesAdapter,
  type EncryptedHiddenNotesAdapter,
} from "@/lib/hidden-notes-adapter";
import { createHiddenNotesStorage } from "@/lib/hidden-notes-client";
import {
  encryptHiddenNotePayload,
  extractHiddenNotePlaintext,
  HiddenVaultCryptoError,
  isWebCryptoAvailable,
  sealHiddenNotePayload,
  type HiddenVaultSessionKeys,
} from "@/lib/hidden-notes-crypto";
import { createNotesBackupService } from "@/lib/notes-backup";
import { httpNotesApi } from "@/lib/notes-client";
import {
  createBrowserDeleteChannel,
  createBrowserHiddenVaultChannel,
  type ConfirmedDeleteChannel,
  type HiddenVaultChannel,
} from "@/lib/notes-cross-tab";
import {
  createIndexedDbNotesStorage,
  observeIndexedDbHiddenNotes,
  observeIndexedDbNotes,
} from "@/lib/notes-indexeddb";
import {
  NotesStore,
  type NoteRecord,
  type NotesWorkspaceSnapshot,
} from "@/lib/notes-store";
import {
  applyThemePreferenceToDocument,
  getExplicitThemePreferenceServerSnapshot,
  getExplicitThemePreferenceSnapshot,
  subscribeThemePreference,
} from "@/lib/theme-preference";
import { ToastProvider, useToastManager } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  HiddenNotesUnlockDialog,
  type HiddenNotesDialogMode,
} from "./hidden-notes-unlock-dialog";
import {
  NoteCanvas,
  type MoveRecoveryItem,
  type MoveRecoveryQueueController,
  type NoteCanvasMoveResult,
} from "./note-canvas";
import type { BackupRestoreRefreshResult } from "./notes-backup-dialog";
import { WorkspaceLoader } from "./workspace-loader";

export interface NoteWorkspaceProps {
  provider?: NotesStorageProvider;
  storage?: NotesStorage;
  hiddenStorage?: HiddenNotesStorage;
  backupService?: NotesBackupService;
  deleteChannel?: ConfirmedDeleteChannel;
  hiddenVaultChannel?: HiddenVaultChannel;
  /** Override idle auto-lock timeout (ms) for deterministic testing. */
  hiddenIdleAutoLockMs?: number;
}

const EMPTY_HIDDEN_SNAPSHOT: NotesWorkspaceSnapshot = {
  boardStatus: "loading",
  boardError: null,
  notes: [],
  activeNoteId: null,
};

const NOOP_SUBSCRIBE = () => () => {};
const GET_EMPTY_HIDDEN_SNAPSHOT = () => EMPTY_HIDDEN_SNAPSHOT;

function makeUndoToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function NoteWorkspaceInner({
  provider = "indexeddb",
  storage,
  hiddenStorage,
  backupService,
  deleteChannel,
  hiddenVaultChannel,
  hiddenIdleAutoLockMs = HIDDEN_NOTES_LIMITS.idleAutoLockMs,
}: NoteWorkspaceProps) {
  const toastManager = useToastManager();
  const toastManagerRef = React.useRef(toastManager);
  React.useLayoutEffect(() => {
    toastManagerRef.current = toastManager;
  }, [toastManager]);

  const [resolvedDeleteChannel] = React.useState(
    () => deleteChannel ?? createBrowserDeleteChannel(provider),
  );
  const [resolvedHiddenVaultChannel] = React.useState(
    () => hiddenVaultChannel ?? createBrowserHiddenVaultChannel(provider),
  );
  const [mainStore] = React.useState(
    () =>
      new NotesStore(
        storage ??
          (provider === "postgres"
            ? httpNotesApi
            : createIndexedDbNotesStorage()),
        {
          onConfirmedDelete: (id) => resolvedDeleteChannel.publishDelete(id),
        },
      ),
  );
  const [malformedHiddenCount, setMalformedHiddenCount] = React.useState(0);
  const [undecryptableHiddenCount, setUndecryptableHiddenCount] = React.useState(0);
  const [vaultInvalidationSeq, setVaultInvalidationSeq] = React.useState(0);

  const [resolvedHiddenStorage] = React.useState(
    () =>
      hiddenStorage ??
      createHiddenNotesStorage(provider, {
        onMalformedRecords: (count) => {
          setMalformedHiddenCount(count);
        },
      }),
  );
  const [resolvedBackupService] = React.useState(
    () => backupService ?? createNotesBackupService(provider),
  );
  const observeIndexedDb = !storage && provider === "indexeddb";
  const observeIndexedDbHidden = !hiddenStorage && provider === "indexeddb";

  // In-memory only: never persisted to localStorage or sessionStorage.
  const sessionKeysRef = React.useRef<HiddenVaultSessionKeys | null>(null);
  const vaultMetadataRef = React.useRef<HiddenVaultMetadata | null>(null);
  const hiddenAdapterRef = React.useRef<EncryptedHiddenNotesAdapter | null>(null);

  const [canvasMode, setCanvasMode] = React.useState<"main" | "hidden">("main");
  const [hiddenSessionSeq, setHiddenSessionSeq] = React.useState(0);
  const [hiddenStore, setHiddenStore] = React.useState<NotesStore | null>(null);
  const hiddenStoreRef = React.useRef<NotesStore | null>(null);
  const canvasModeRef = React.useRef<"main" | "hidden">("main");
  const hiddenDialogOpenRef = React.useRef(false);
  const focusHiddenTriggerOnMainRef = React.useRef(false);
  const lockInFlightRef = React.useRef<Promise<void> | null>(null);

  const [hiddenDialogOpen, setHiddenDialogOpen] = React.useState(false);
  const [hiddenDialogMode, setHiddenDialogMode] =
    React.useState<HiddenNotesDialogMode>("unlock");
  const [hiddenDialogVault, setHiddenDialogVault] =
    React.useState<HiddenVaultMetadata | null>(null);
  const [hiddenDialogLoadError, setHiddenDialogLoadError] = React.useState<
    string | null
  >(null);
  const [pendingMoveAfterSetup, setPendingMoveAfterSetup] = React.useState<{
    noteId: string;
    operationId: string;
    sourceNote: NoteDTO;
    fallbackRecord: NoteRecord;
  } | null>(null);
  const [isOpeningHiddenNotes, setIsOpeningHiddenNotes] = React.useState(false);

  const mainCameraRef = React.useRef<CanvasCamera | null>(null);
  const mainSearchQueryRef = React.useRef<string>("");
  const mainViewOverrideRef = React.useRef<"canvas" | "stack" | null>(null);
  const [mainRestoredState, setMainRestoredState] = React.useState<{
    camera: CanvasCamera | null;
    searchQuery: string;
    viewOverride: "canvas" | "stack" | null;
  }>({
    camera: null,
    searchQuery: "",
    viewOverride: null,
  });
  const activeCanvasFlushDraftsRef = React.useRef<(() => void) | null>(null);
  const reopenMoveErrorRef = React.useRef<
    ((details: MoveRecoveryItem) => void) | null
  >(null);
  const moveRecoveryQueueRef = React.useRef<MoveRecoveryItem[]>([]);
  const moveRecoveryQueueEpochRef = React.useRef(0);
  const activeCanvasMountIdRef = React.useRef(0);
  const moveRecoveryQueue = React.useMemo<MoveRecoveryQueueController>(
    () => ({
      enqueue: (item) => {
        const queue = moveRecoveryQueueRef.current;
        const existingIndex = queue.findIndex(
          (entry) => entry.operationId === item.operationId,
        );
        if (existingIndex >= 0) {
          queue[existingIndex] = item;
        } else {
          queue.push(item);
        }
      },
      shift: () => moveRecoveryQueueRef.current.shift(),
      unshiftIfSameEpoch: (item, mountEpoch) => {
        if (moveRecoveryQueueEpochRef.current !== mountEpoch) return;
        const queue = moveRecoveryQueueRef.current;
        if (!queue.some((entry) => entry.operationId === item.operationId)) {
          queue.unshift(item);
        }
      },
      getEpoch: () => moveRecoveryQueueEpochRef.current,
      registerCanvasMount: () => {
        activeCanvasMountIdRef.current += 1;
        return activeCanvasMountIdRef.current;
      },
    }),
    [],
  );
  const pendingMoveSnapshotsRef = React.useRef<
    Map<
      string,
      | {
          direction: "to-hidden";
          noteId: string;
          sourceNote: NoteDTO;
          sourceVersion: string;
          fallbackRecord: NoteRecord;
        }
      | {
          direction: "to-main";
          noteId: string;
          sourceNote: NoteDTO;
          sourceRevision: number;
          vaultId: string;
          fallbackRecord: NoteRecord;
        }
    >
  >(new Map());
  const hiddenTriggerRef = React.useRef<HTMLButtonElement | null>(null);

  // Transient in-RAM Undo registry wiped as soon as toast closes or vault locks/resets.
  const undoMoveCallbacksRef = React.useRef<
    Map<string, { toastId: string; mode: "main" | "hidden"; run: () => Promise<void> }>
  >(new Map());
  const isMountedRef = React.useRef(true);

  React.useLayoutEffect(() => {
    hiddenStoreRef.current = hiddenStore;
    canvasModeRef.current = canvasMode;
    hiddenDialogOpenRef.current = hiddenDialogOpen;
  }, [canvasMode, hiddenDialogOpen, hiddenStore]);

  // Restore keyboard focus to "Open hidden notes" after manual "Lock and return"
  React.useEffect(() => {
    if (canvasMode !== "main" || !focusHiddenTriggerOnMainRef.current) return;
    focusHiddenTriggerOnMainRef.current = false;
    const rafId = requestAnimationFrame(() => {
      if (canvasModeRef.current === "main" && hiddenTriggerRef.current?.isConnected) {
        hiddenTriggerRef.current.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [canvasMode]);

  const explicitThemePreference = React.useSyncExternalStore(
    subscribeThemePreference,
    getExplicitThemePreferenceSnapshot,
    getExplicitThemePreferenceServerSnapshot,
  );

  React.useLayoutEffect(() => {
    applyThemePreferenceToDocument(getExplicitThemePreferenceSnapshot());
  }, [explicitThemePreference]);

  const mainSnapshot = React.useSyncExternalStore(
    mainStore.subscribe,
    mainStore.getSnapshot,
    mainStore.getSnapshot,
  );

  const hiddenSubscribe = React.useMemo(
    () => (hiddenStore ? hiddenStore.subscribe : NOOP_SUBSCRIBE),
    [hiddenStore],
  );
  const hiddenGetSnapshot = React.useMemo(
    () => (hiddenStore ? hiddenStore.getSnapshot : GET_EMPTY_HIDDEN_SNAPSHOT),
    [hiddenStore],
  );
  const hiddenSnapshot = React.useSyncExternalStore(
    hiddenSubscribe,
    hiddenGetSnapshot,
    hiddenGetSnapshot,
  );

  // Separate initial workspace mount loading from subsequent manual/background refreshes
  // so the branded full-viewport loader appears only until the first Main load settles.
  const [hasSettledInitialLoad, setHasSettledInitialLoad] = React.useState(
    () => mainSnapshot.boardStatus !== "loading",
  );
  const [lastSettledMainStatus, setLastSettledMainStatus] = React.useState<
    "ready" | "unavailable"
  >(() => (mainSnapshot.boardStatus === "unavailable" ? "unavailable" : "ready"));

  if (mainSnapshot.boardStatus !== "loading") {
    if (!hasSettledInitialLoad) {
      setHasSettledInitialLoad(true);
    }
    if (lastSettledMainStatus !== mainSnapshot.boardStatus) {
      setLastSettledMainStatus(mainSnapshot.boardStatus);
    }
  }

  const isInitialLoading =
    !hasSettledInitialLoad &&
    mainSnapshot.boardStatus === "loading" &&
    mainSnapshot.notes.length === 0;

  const showHiddenToast = React.useCallback(
    (
      kind: "hidden-info" | "hidden-error",
      title: string,
      description?: string,
    ) => {
      toastManagerRef.current.add({
        type: kind === "hidden-error" ? "error" : "info",
        title,
        description,
        timeout: 5500,
        priority: kind === "hidden-error" ? "high" : "low",
        data: { kind },
      });
    },
    [],
  );

  const clearUndoCallbacks = React.useCallback(
    (filterMode?: "main" | "hidden") => {
      for (const [token, entry] of Array.from(
        undoMoveCallbacksRef.current.entries(),
      )) {
        if (!filterMode || entry.mode === filterMode) {
          undoMoveCallbacksRef.current.delete(token);
          toastManagerRef.current.close(entry.toastId);
        }
      }
    },
    [],
  );

  const lockHiddenCanvas = React.useCallback(
    async (options: {
      reason: "manual" | "idle" | "vault-changed" | "vault-reset";
    }) => {
      const wasUnlocked =
        canvasModeRef.current === "hidden" || sessionKeysRef.current !== null;

      // Immediately close sensitive dialogs and invalidate any in-flight dialog submissions
      // on EVERY lock path (manual, idle, cross-tab password change, or reset).
      if (isMountedRef.current) {
        setVaultInvalidationSeq((prev) => prev + 1);
        setHiddenDialogOpen(false);
        setPendingMoveAfterSetup(null);
      }

      const runLock = async () => {
        if (
          (options.reason === "manual" || options.reason === "idle") &&
          canvasModeRef.current === "hidden"
        ) {
          activeCanvasFlushDraftsRef.current?.();
          const activeHiddenStore = hiddenStoreRef.current;
          if (activeHiddenStore) {
            await Promise.race([
              activeHiddenStore.waitForAll(),
              new Promise<void>((resolve) => {
                window.setTimeout(resolve, 2000);
              }),
            ]);
          }
        }

        sessionKeysRef.current = null;
        hiddenAdapterRef.current = null;
        if (options.reason === "vault-reset") {
          vaultMetadataRef.current = null;
          clearUndoCallbacks();
          pendingMoveSnapshotsRef.current.clear();
          moveRecoveryQueueEpochRef.current += 1;
          moveRecoveryQueueRef.current.length = 0;
        } else {
          clearUndoCallbacks("hidden");
          for (const [opId, entry] of pendingMoveSnapshotsRef.current.entries()) {
            if (entry.direction === "to-main") {
              pendingMoveSnapshotsRef.current.delete(opId);
            }
          }
          // Strip decrypted Hidden -> Main recoveries on lock while retaining
          // Main -> Hidden recoveries so they surface on Main after canvas remount.
          moveRecoveryQueueRef.current = moveRecoveryQueueRef.current.filter(
            (item) => item.direction === "to-hidden",
          );
        }

        hiddenStoreRef.current = null;
        canvasModeRef.current = "main";
        if (options.reason === "manual") {
          focusHiddenTriggerOnMainRef.current = true;
        }

        if (!isMountedRef.current) return;

        setMainRestoredState({
          camera: mainCameraRef.current,
          searchQuery: mainSearchQueryRef.current,
          viewOverride: mainViewOverrideRef.current,
        });
        setMalformedHiddenCount(0);
        setUndecryptableHiddenCount(0);
        setHiddenStore(null);
        setCanvasMode("main");
        setHiddenDialogOpen(false);
        setPendingMoveAfterSetup(null);

        void mainStore.loadNotes({ background: true });

        if (options.reason === "idle" && wasUnlocked) {
          showHiddenToast("hidden-info", "Hidden notes locked due to inactivity.");
        } else if (options.reason === "vault-changed" && wasUnlocked) {
          showHiddenToast(
            "hidden-info",
            "Hidden notes locked",
            "The hidden notes password was changed in another tab.",
          );
        } else if (options.reason === "vault-reset" && wasUnlocked) {
          showHiddenToast(
            "hidden-info",
            "Hidden notes were reset in another tab.",
          );
        }
      };

      // Avoid overlapping flush waits when manual & idle/cross-tab lock collide
      if (lockInFlightRef.current && (options.reason === "manual" || options.reason === "idle")) {
        return lockInFlightRef.current;
      }
      const pending = runLock().finally(() => {
        if (lockInFlightRef.current === pending) {
          lockInFlightRef.current = null;
        }
      });
      lockInFlightRef.current = pending;
      return pending;
    },
    [clearUndoCallbacks, mainStore, showHiddenToast],
  );

  // Main store observation & initial load
  React.useEffect(() => {
    const unsubscribeIndexedDb = observeIndexedDb
      ? observeIndexedDbNotes(() => {
          void mainStore.loadNotes({ background: true });
        })
      : undefined;
    const unsubscribeDeletes = resolvedDeleteChannel.subscribeDelete(
      (deletedId) => {
        mainStore.reconcileConfirmedDelete(deletedId);
      },
    );
    void mainStore.loadNotes();
    return () => {
      unsubscribeIndexedDb?.();
      unsubscribeDeletes();
    };
  }, [mainStore, observeIndexedDb, resolvedDeleteChannel]);

  // Hidden store observation & initial load while unlocked
  React.useEffect(() => {
    if (!hiddenStore) return;
    const unsubscribeIndexedDb = observeIndexedDbHidden
      ? observeIndexedDbHiddenNotes(() => {
          if (sessionKeysRef.current) {
            void hiddenStore.loadNotes({ background: true });
          }
        })
      : undefined;
    const unsubscribeDeletes = resolvedDeleteChannel.subscribeDelete(
      (deletedId) => {
        hiddenStore.reconcileConfirmedDelete(deletedId);
      },
    );
    void hiddenStore.loadNotes();
    return () => {
      unsubscribeIndexedDb?.();
      unsubscribeDeletes();
    };
  }, [hiddenStore, observeIndexedDbHidden, resolvedDeleteChannel]);

  // Cross-tab hidden vault synchronization
  React.useEffect(() => {
    return resolvedHiddenVaultChannel.subscribe((event) => {
      if (event.type === "vault-changed") {
        const currentKeys = sessionKeysRef.current;
        const hadOpenDialog = hiddenDialogOpenRef.current;
        const vaultDiffers =
          currentKeys !== null &&
          ((event.vaultId !== undefined && event.vaultId !== currentKeys.vaultId) ||
            event.keyVersion > currentKeys.keyVersion);

        if (vaultDiffers) {
          void lockHiddenCanvas({ reason: "vault-changed" });
          return;
        }
        if (hadOpenDialog) {
          setVaultInvalidationSeq((prev) => prev + 1);
          setHiddenDialogOpen(false);
          setPendingMoveAfterSetup(null);
          vaultMetadataRef.current = null;
          setHiddenDialogVault(null);
          showHiddenToast(
            "hidden-info",
            "Hidden notes password changed",
            "The password was updated in another tab. Re-open Hidden notes to enter the new password.",
          );
        }
        return;
      }

      if (event.type === "vault-reset") {
        const hadOpenDialog = hiddenDialogOpenRef.current;
        const wasMain = canvasModeRef.current === "main";
        void lockHiddenCanvas({ reason: "vault-reset" });
        if (hadOpenDialog && wasMain) {
          showHiddenToast(
            "hidden-info",
            "Hidden notes were reset in another tab.",
          );
        }
        return;
      }

      if (event.type === "note-moved" || event.type === "notes-reconcile") {
        // Always reconcile from authoritative storage rather than blindly removing a card
        // from an unordered peer broadcast (prevents a late response from removing a note
        // that another tab already moved back).
        void mainStore.loadNotes({ background: true });
        if (hiddenStoreRef.current && sessionKeysRef.current) {
          void hiddenStoreRef.current.loadNotes({ background: true });
        }
      }
    });
  }, [
    lockHiddenCanvas,
    mainStore,
    resolvedHiddenVaultChannel,
    showHiddenToast,
  ]);

  // 15-minute idle auto-lock while Hidden canvas is unlocked
  React.useEffect(() => {
    if (canvasMode !== "hidden") return;

    let timerId: number | null = null;
    const resetTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      timerId = window.setTimeout(() => {
        timerId = null;
        void lockHiddenCanvas({ reason: "idle" });
      }, hiddenIdleAutoLockMs);
    };

    resetTimer();
    const activityEvents = [
      "pointerdown",
      "keydown",
      "input",
      "compositionstart",
      "compositionupdate",
      "compositionend",
      "wheel",
      "touchstart",
    ] as const;
    for (const eventName of activityEvents) {
      window.addEventListener(eventName, resetTimer, {
        capture: true,
        passive: true,
      });
    }

    return () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, resetTimer, { capture: true });
      }
    };
  }, [canvasMode, hiddenIdleAutoLockMs, lockHiddenCanvas]);

  // Wipe in-memory keys, decrypted store, and rendered Hidden DOM synchronously on pagehide
  // and guard BFCache restores on pageshow so Browser Back can never expose decrypted Hidden notes.
  React.useEffect(() => {
    isMountedRef.current = true;
    const lockSynchronouslyForNavigation = () => {
      const shouldFlushUi =
        canvasModeRef.current === "hidden" ||
        hiddenStoreRef.current !== null ||
        hiddenDialogOpenRef.current;

      sessionKeysRef.current = null;
      vaultMetadataRef.current = null;
      hiddenAdapterRef.current = null;
      hiddenStoreRef.current = null;
      canvasModeRef.current = "main";
      clearUndoCallbacks();
      pendingMoveSnapshotsRef.current.clear();
      moveRecoveryQueueEpochRef.current += 1;
      moveRecoveryQueueRef.current.length = 0;

      if (shouldFlushUi && isMountedRef.current) {
        try {
          flushSync(() => {
            setMainRestoredState({
              camera: mainCameraRef.current,
              searchQuery: mainSearchQueryRef.current,
              viewOverride: mainViewOverrideRef.current,
            });
            setVaultInvalidationSeq((prev) => prev + 1);
            setMalformedHiddenCount(0);
            setUndecryptableHiddenCount(0);
            setHiddenStore(null);
            setCanvasMode("main");
            setHiddenDialogOpen(false);
            setPendingMoveAfterSetup(null);
          });
        } catch {
          // If called during an existing React commit, fall back to standard state updates
          setVaultInvalidationSeq((prev) => prev + 1);
          setMalformedHiddenCount(0);
          setUndecryptableHiddenCount(0);
          setHiddenStore(null);
          setCanvasMode("main");
          setHiddenDialogOpen(false);
          setPendingMoveAfterSetup(null);
        }
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (
        event.persisted ||
        (canvasModeRef.current === "hidden" && sessionKeysRef.current === null)
      ) {
        lockSynchronouslyForNavigation();
        void mainStore.loadNotes({ background: true });
      }
    };

    const undoCallbacks = undoMoveCallbacksRef.current;
    const pendingSnapshots = pendingMoveSnapshotsRef.current;
    const recoveryQueue = moveRecoveryQueueRef.current;
    window.addEventListener("pagehide", lockSynchronouslyForNavigation);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener("pagehide", lockSynchronouslyForNavigation);
      window.removeEventListener("pageshow", handlePageShow);
      sessionKeysRef.current = null;
      vaultMetadataRef.current = null;
      hiddenAdapterRef.current = null;
      undoCallbacks.clear();
      pendingSnapshots.clear();
      recoveryQueue.length = 0;
    };
  }, [clearUndoCallbacks, mainStore]);

  const enterHiddenCanvas = React.useCallback(
    (vault: HiddenVaultMetadata, sessionKeys: HiddenVaultSessionKeys) => {
      // Flush any clean pending drafts on Main before unmounting Main canvas
      activeCanvasFlushDraftsRef.current?.();
      clearUndoCallbacks("main");
      setMalformedHiddenCount(0);
      setUndecryptableHiddenCount(0);
      sessionKeysRef.current = sessionKeys;
      vaultMetadataRef.current = vault;

      const adapter = createEncryptedHiddenNotesAdapter(
        resolvedHiddenStorage,
        () => sessionKeysRef.current,
        {
          onCorruptedNotesChange: (count) => {
            if (isMountedRef.current) {
              setUndecryptableHiddenCount(count);
            }
          },
        },
      );
      hiddenAdapterRef.current = adapter;
      const nextHiddenStore = new NotesStore(adapter, {
        onConfirmedDelete: (id) => resolvedDeleteChannel.publishDelete(id),
      });

      hiddenStoreRef.current = nextHiddenStore;
      canvasModeRef.current = "hidden";
      setHiddenStore(nextHiddenStore);
      setHiddenSessionSeq((prev) => prev + 1);
      setCanvasMode("hidden");
      setHiddenDialogOpen(false);
      setPendingMoveAfterSetup(null);
    },
    [clearUndoCallbacks, resolvedDeleteChannel, resolvedHiddenStorage],
  );

  const handleOpenHiddenNotes = React.useCallback(async () => {
    if (isOpeningHiddenNotes) return;
    setPendingMoveAfterSetup(null);
    setHiddenDialogLoadError(null);

    if (!isWebCryptoAvailable()) {
      setHiddenDialogVault(null);
      setHiddenDialogMode("unavailable");
      setHiddenDialogOpen(true);
      return;
    }

    setIsOpeningHiddenNotes(true);
    try {
      const status = await resolvedHiddenStorage.getVaultStatus();
      if (!isMountedRef.current) return;
      if (status.configured) {
        vaultMetadataRef.current = status.vault;
        setHiddenDialogVault(status.vault);
        setHiddenDialogMode("unlock");
      } else {
        vaultMetadataRef.current = null;
        setHiddenDialogVault(null);
        setHiddenDialogMode("setup");
      }
      setHiddenDialogOpen(true);
    } catch (error) {
      if (!isMountedRef.current) return;
      setHiddenDialogLoadError(
        error instanceof Error && error.message
          ? error.message
          : "Could not reach hidden notes storage. Try again.",
      );
      setHiddenDialogMode("error");
      setHiddenDialogOpen(true);
    } finally {
      if (isMountedRef.current) {
        setIsOpeningHiddenNotes(false);
      }
    }
  }, [isOpeningHiddenNotes, resolvedHiddenStorage]);

  const registerMoveUndoToast = React.useCallback(
    (options: {
      kind: "note-moved-to-hidden" | "note-moved-to-main";
      title: string;
      mode: "main" | "hidden";
      runUndo: () => Promise<void>;
    }) => {
      const moveUndoId = makeUndoToken();
      const toastId = toastManagerRef.current.add({
        type: "success",
        title: options.title,
        timeout: 6000,
        priority: "low",
        data: { kind: options.kind, moveUndoId },
        onRemove: () => {
          undoMoveCallbacksRef.current.delete(moveUndoId);
        },
      });
      undoMoveCallbacksRef.current.set(moveUndoId, {
        toastId,
        mode: options.mode,
        run: options.runUndo,
      });
    },
    [],
  );

  const handleUndoMoveToast = React.useCallback(
    (moveUndoId: string) => {
      const entry = undoMoveCallbacksRef.current.get(moveUndoId);
      if (!entry) return;
      undoMoveCallbacksRef.current.delete(moveUndoId);
      void entry.run().catch((error) => {
        if (!isMountedRef.current) return;
        showHiddenToast(
          "hidden-error",
          "Could not undo move",
          error instanceof Error && error.message
            ? error.message
            : "Try moving the note manually.",
        );
      });
    },
    [showHiddenToast],
  );

  const executeMainToHiddenMove = React.useCallback(
    async (
      noteId: string,
      vault: HiddenVaultMetadata,
      options?: {
        directVaultKey?: CryptoKey;
        operationId?: string;
        fallbackSourceNote?: NoteDTO;
        fallbackRecord?: NoteRecord;
      },
    ): Promise<NoteCanvasMoveResult> => {
      const operationId = options?.operationId ?? makeUndoToken();
      const savedSnapshot = pendingMoveSnapshotsRef.current.get(operationId);
      const cachedMainSnapshot =
        savedSnapshot?.direction === "to-hidden" && savedSnapshot.noteId === noteId
          ? savedSnapshot
          : null;

      let sourceNote: NoteDTO;
      let sourceVersion: string;
      let fallbackRecord: NoteRecord | undefined =
        options?.fallbackRecord ?? cachedMainSnapshot?.fallbackRecord;

      const currentRecord = mainStore
        .getSnapshot()
        .notes.find((r) => r.note.id === noteId);

      if (currentRecord) {
        if (
          !currentRecord.isPersisted ||
          currentRecord.syncStatus === "saving" ||
          currentRecord.hasUnsavedChanges
        ) {
          if (
            currentRecord.syncStatus === "error" &&
            currentRecord.error?.code !== "VALIDATION_ERROR"
          ) {
            mainStore.retryNote(noteId);
          }
          await mainStore.waitForNote(noteId);
        }

        const settledRecord = mainStore
          .getSnapshot()
          .notes.find((r) => r.note.id === noteId);
        if (settledRecord) {
          if (
            !settledRecord.isPersisted ||
            settledRecord.syncStatus === "error" ||
            settledRecord.hasUnsavedChanges
          ) {
            return {
              ok: false,
              error:
                settledRecord.error?.message ??
                "Save this note before moving it to Hidden notes.",
            };
          }
          sourceNote = settledRecord.confirmed ?? settledRecord.note;
          sourceVersion = computeNoteVersionToken(sourceNote);
          fallbackRecord = settledRecord;
        } else if (cachedMainSnapshot) {
          sourceNote = cachedMainSnapshot.sourceNote;
          sourceVersion = cachedMainSnapshot.sourceVersion;
        } else if (options?.fallbackSourceNote) {
          sourceNote = options.fallbackSourceNote;
          sourceVersion = computeNoteVersionToken(sourceNote);
        } else {
          return { ok: true };
        }
      } else if (cachedMainSnapshot) {
        // Source card already left mainStore (e.g. peer refresh after move committed);
        // replay the exact operationId against storage to recover Undo and receipt state!
        sourceNote = cachedMainSnapshot.sourceNote;
        sourceVersion = cachedMainSnapshot.sourceVersion;
      } else if (options?.fallbackSourceNote) {
        sourceNote = options.fallbackSourceNote;
        sourceVersion = computeNoteVersionToken(sourceNote);
      } else {
        return { ok: true };
      }

      if (fallbackRecord) {
        pendingMoveSnapshotsRef.current.set(operationId, {
          direction: "to-hidden",
          noteId,
          sourceNote,
          sourceVersion,
          fallbackRecord,
        });
      }

      const plaintext = extractHiddenNotePlaintext(sourceNote);

      const attemptMove = async (
        targetVault: HiddenVaultMetadata,
        directVaultKey?: CryptoKey,
      ) => {
        const envelope = directVaultKey
          ? await encryptHiddenNotePayload(noteId, plaintext, directVaultKey)
          : await sealHiddenNotePayload(
              noteId,
              plaintext,
              targetVault.sealPublicKeyJwk,
            );
        return resolvedHiddenStorage.moveMainNoteToHidden({
          id: noteId,
          envelope,
          expectedVaultId: targetVault.vaultId,
          expectedKeyVersion: targetVault.keyVersion,
          expectedSourceVersion: sourceVersion,
          operationId,
        });
      };

      const startEpoch = moveRecoveryQueueEpochRef.current;
      let targetVault = vault;
      let movedRecord;
      try {
        try {
          movedRecord = await attemptMove(vault, options?.directVaultKey);
        } catch (error) {
          if (
            error instanceof HiddenNotesStorageError &&
            error.code === "VAULT_CONFLICT"
          ) {
            const refreshed = await resolvedHiddenStorage.getVaultStatus();
            if (!refreshed.configured) {
              return {
                ok: false,
                error:
                  "Hidden notes were reset in another tab. Set up hidden notes again to move this note.",
              };
            }
            if (refreshed.vault.vaultId !== vault.vaultId) {
              vaultMetadataRef.current = refreshed.vault;
              return {
                ok: false,
                error:
                  "Hidden notes were reset in another tab. Try moving this note again.",
              };
            }
            if (refreshed.vault.keyVersion !== vault.keyVersion) {
              // Same vault with rotated password wrap: safe to retry sealed move once.
              vaultMetadataRef.current = refreshed.vault;
              targetVault = refreshed.vault;
              movedRecord = await attemptMove(refreshed.vault);
            } else {
              // Source note was edited, already moved, or receipt superseded: refresh & report conflict.
              void mainStore.loadNotes({ background: true });
              if (hiddenStoreRef.current && sessionKeysRef.current) {
                void hiddenStoreRef.current.loadNotes({ background: true });
              }
              resolvedHiddenVaultChannel.publishReconcile();
              throw error;
            }
          } else {
            throw error;
          }
        }
      } catch (error) {
        // Keep the Move dialog open on ambiguous STORAGE_UNAVAILABLE so Retry can
        // replay the exact operationId (recovering Undo + peer-tab broadcast).
        // Canceling the dialog reconciles both canvases via handleReconcileAfterMoveError.
        if (
          error instanceof HiddenNotesStorageError ||
          error instanceof HiddenVaultCryptoError
        ) {
          return { ok: false, error: error.message };
        }
        return {
          ok: false,
          error: "Could not move this note to Hidden notes. Try again.",
        };
      }

      pendingMoveSnapshotsRef.current.delete(operationId);
      if (moveRecoveryQueueEpochRef.current !== startEpoch) {
        // Vault was reset (or pagehide ran) while this move response was in flight:
        // reconcile without publishing a stale move or registering Undo for a deleted vault.
        resolvedHiddenVaultChannel.publishReconcile();
        void mainStore.loadNotes({ background: true });
        return { ok: true };
      }

      // Notify peers immediately and reconcile Main from authoritative storage before
      // registering Undo (prevents a late response from removing a card or offering Undo
      // if a peer tab already moved the note back to Main).
      resolvedHiddenVaultChannel.publishReconcile();
      if (hiddenStoreRef.current && sessionKeysRef.current) {
        void hiddenStoreRef.current.loadNotes({ background: true });
      }
      await mainStore.loadNotes({ background: true });
      if (moveRecoveryQueueEpochRef.current !== startEpoch) {
        return { ok: true };
      }
      const mainAfterMove = mainStore.getSnapshot();
      if (
        mainAfterMove.boardStatus === "ready" &&
        mainAfterMove.notes.some((r) => r.note.id === noteId)
      ) {
        return { ok: true };
      }
      if (mainAfterMove.boardStatus !== "ready") {
        mainStore.removeMovedNote(noteId);
      }

      const undoOperationId = makeUndoToken();
      const movedVaultId = targetVault.vaultId;
      const movedRevision = movedRecord.revision;

      registerMoveUndoToast({
        kind: "note-moved-to-hidden",
        title: "Moved to Hidden notes",
        mode: canvasModeRef.current,
        runUndo: async () => {
          try {
            await resolvedHiddenStorage.moveHiddenNoteToMain({
              id: noteId,
              note: plaintext,
              expectedVaultId: movedVaultId,
              expectedSourceRevision: movedRevision,
              operationId: undoOperationId,
            });
          } finally {
            resolvedHiddenVaultChannel.publishReconcile();
            void mainStore.loadNotes({ background: true });
            if (hiddenStoreRef.current && sessionKeysRef.current) {
              void hiddenStoreRef.current.loadNotes({ background: true });
            }
          }
        },
      });

      return { ok: true };
    },
    [
      mainStore,
      registerMoveUndoToast,
      resolvedHiddenStorage,
      resolvedHiddenVaultChannel,
    ],
  );

  const handleMoveMainNoteToHidden = React.useCallback(
    async (noteId: string, operationId: string): Promise<NoteCanvasMoveResult> => {
      if (!isWebCryptoAvailable()) {
        setHiddenDialogVault(null);
        setHiddenDialogMode("unavailable");
        setHiddenDialogOpen(true);
        return { ok: false, deferred: true };
      }

      const savedSnapshot = pendingMoveSnapshotsRef.current.get(operationId);
      const hasSavedMainSnapshot =
        savedSnapshot?.direction === "to-hidden" && savedSnapshot.noteId === noteId;

      let settledRecord = mainStore
        .getSnapshot()
        .notes.find((r) => r.note.id === noteId);

      if (settledRecord) {
        if (
          !settledRecord.isPersisted ||
          settledRecord.syncStatus === "saving" ||
          settledRecord.hasUnsavedChanges
        ) {
          if (
            settledRecord.syncStatus === "error" &&
            settledRecord.error?.code !== "VALIDATION_ERROR"
          ) {
            mainStore.retryNote(noteId);
          }
          await mainStore.waitForNote(noteId);
        }

        settledRecord = mainStore
          .getSnapshot()
          .notes.find((r) => r.note.id === noteId);
        if (settledRecord) {
          if (
            !settledRecord.isPersisted ||
            settledRecord.syncStatus === "error" ||
            settledRecord.hasUnsavedChanges
          ) {
            return {
              ok: false,
              error:
                settledRecord.error?.message ??
                "Save this note before moving it to Hidden notes.",
            };
          }
        } else if (!hasSavedMainSnapshot) {
          return { ok: true };
        }
      } else if (!hasSavedMainSnapshot) {
        return { ok: true };
      }

      let status;
      try {
        status = await resolvedHiddenStorage.getVaultStatus();
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error && error.message
              ? error.message
              : "Could not check hidden notes storage. Try again.",
        };
      }

      if (!status.configured) {
        vaultMetadataRef.current = null;
        const setupRecord =
          settledRecord ?? (hasSavedMainSnapshot ? savedSnapshot.fallbackRecord : undefined);
        if (!setupRecord) return { ok: true };
        setPendingMoveAfterSetup({
          noteId,
          operationId,
          sourceNote: setupRecord.confirmed ?? setupRecord.note,
          fallbackRecord: setupRecord,
        });
        setHiddenDialogVault(null);
        setHiddenDialogMode("setup");
        setHiddenDialogOpen(true);
        return { ok: false, deferred: true };
      }

      vaultMetadataRef.current = status.vault;
      return executeMainToHiddenMove(noteId, status.vault, { operationId });
    },
    [executeMainToHiddenMove, mainStore, resolvedHiddenStorage],
  );

  const handleMoveHiddenNoteToMain = React.useCallback(
    async (noteId: string, operationId: string): Promise<NoteCanvasMoveResult> => {
      const activeHiddenStore = hiddenStoreRef.current;
      const activeKeys = sessionKeysRef.current;
      const activeAdapter = hiddenAdapterRef.current;
      if (!activeHiddenStore || !activeKeys || !activeAdapter) {
        return { ok: false, error: "Hidden notes are locked." };
      }

      const savedSnapshot = pendingMoveSnapshotsRef.current.get(operationId);
      const cachedHiddenSnapshot =
        savedSnapshot?.direction === "to-main" &&
        savedSnapshot.noteId === noteId &&
        savedSnapshot.vaultId === activeKeys.vaultId
          ? savedSnapshot
          : null;

      let sourceNote: NoteDTO;
      let sourceRevision: number;
      let fallbackRecord: NoteRecord | undefined = cachedHiddenSnapshot?.fallbackRecord;

      const currentRecord = activeHiddenStore
        .getSnapshot()
        .notes.find((r) => r.note.id === noteId);

      if (currentRecord) {
        if (
          !currentRecord.isPersisted ||
          currentRecord.syncStatus === "saving" ||
          currentRecord.hasUnsavedChanges
        ) {
          if (
            currentRecord.syncStatus === "error" &&
            currentRecord.error?.code !== "VALIDATION_ERROR"
          ) {
            activeHiddenStore.retryNote(noteId);
          }
          await activeHiddenStore.waitForNote(noteId);
        }

        const settledRecord = activeHiddenStore
          .getSnapshot()
          .notes.find((r) => r.note.id === noteId);
        if (settledRecord) {
          if (
            !settledRecord.isPersisted ||
            settledRecord.syncStatus === "error" ||
            settledRecord.hasUnsavedChanges
          ) {
            return {
              ok: false,
              error:
                settledRecord.error?.message ??
                "Save this note before moving it to Main canvas.",
            };
          }
          sourceNote = settledRecord.confirmed ?? settledRecord.note;
          const confirmedRevision = activeAdapter.getConfirmedRevision(
            noteId,
            sourceNote,
          );
          if (confirmedRevision === undefined) {
            void activeHiddenStore.loadNotes({ background: true });
            return {
              ok: false,
              error:
                "This hidden note is refreshing with newer changes. Try moving it again.",
            };
          }
          sourceRevision = confirmedRevision;
          fallbackRecord = settledRecord;
        } else if (cachedHiddenSnapshot) {
          sourceNote = cachedHiddenSnapshot.sourceNote;
          sourceRevision = cachedHiddenSnapshot.sourceRevision;
        } else {
          return { ok: true };
        }
      } else if (cachedHiddenSnapshot) {
        sourceNote = cachedHiddenSnapshot.sourceNote;
        sourceRevision = cachedHiddenSnapshot.sourceRevision;
      } else {
        return { ok: true };
      }

      if (fallbackRecord) {
        pendingMoveSnapshotsRef.current.set(operationId, {
          direction: "to-main",
          noteId,
          sourceNote,
          sourceRevision,
          vaultId: activeKeys.vaultId,
          fallbackRecord,
        });
      }

      const plaintext = extractHiddenNotePlaintext(sourceNote);
      const startEpoch = moveRecoveryQueueEpochRef.current;

      let restoredMainNote;
      try {
        restoredMainNote = await resolvedHiddenStorage.moveHiddenNoteToMain({
          id: noteId,
          note: plaintext,
          expectedVaultId: activeKeys.vaultId,
          expectedSourceRevision: sourceRevision,
          operationId,
        });
      } catch (error) {
        const sessionChangedWhileInFlight =
          canvasModeRef.current !== "hidden" ||
          hiddenStoreRef.current !== activeHiddenStore;
        if (
          sessionChangedWhileInFlight ||
          (error instanceof HiddenNotesStorageError &&
            error.code === "VAULT_CONFLICT")
        ) {
          if (sessionChangedWhileInFlight) {
            pendingMoveSnapshotsRef.current.delete(operationId);
          }
          void mainStore.loadNotes({ background: true });
          if (hiddenStoreRef.current && sessionKeysRef.current) {
            void hiddenStoreRef.current.loadNotes({ background: true });
          }
          resolvedHiddenVaultChannel.publishReconcile();
        }
        return {
          ok: false,
          error:
            error instanceof Error && error.message
              ? error.message
              : "Could not move this note to Main canvas. Try again.",
        };
      }

      pendingMoveSnapshotsRef.current.delete(operationId);
      resolvedHiddenVaultChannel.publishReconcile();
      void mainStore.loadNotes({ background: true });

      if (
        moveRecoveryQueueEpochRef.current !== startEpoch ||
        canvasModeRef.current !== "hidden" ||
        hiddenStoreRef.current !== activeHiddenStore
      ) {
        // Vault reset or Hidden session changed (locked or locked & re-unlocked) while
        // this move response was in flight: reconcile active Hidden session without
        // registering a stale Undo toast.
        if (hiddenStoreRef.current && sessionKeysRef.current) {
          void hiddenStoreRef.current.loadNotes({ background: true });
        }
        return { ok: true };
      }

      // Reconcile the originating Hidden store from authoritative storage before
      // registering Undo (prevents a late response from removing an updated Hidden card
      // or showing a stale Undo toast if a peer tab already moved the note back to Hidden).
      await activeHiddenStore.loadNotes({ background: true });
      if (
        moveRecoveryQueueEpochRef.current !== startEpoch ||
        canvasModeRef.current !== "hidden" ||
        hiddenStoreRef.current !== activeHiddenStore
      ) {
        return { ok: true };
      }
      const hiddenAfterMove = activeHiddenStore.getSnapshot();
      if (
        hiddenAfterMove.boardStatus === "ready" &&
        hiddenAfterMove.notes.some((r) => r.note.id === noteId)
      ) {
        return { ok: true };
      }
      if (hiddenAfterMove.boardStatus !== "ready") {
        activeHiddenStore.removeMovedNote(noteId);
      }

      const undoOperationId = makeUndoToken();
      const restoredMainVersion = computeNoteVersionToken(restoredMainNote);

      registerMoveUndoToast({
        kind: "note-moved-to-main",
        title: "Moved to Main canvas",
        mode: "hidden",
        runUndo: async () => {
          const keys = sessionKeysRef.current;
          const storeNow = hiddenStoreRef.current;
          if (!keys || !storeNow) {
            throw new Error(
              "Unlock hidden notes to move this note back to Hidden notes.",
            );
          }
          const envelope = await encryptHiddenNotePayload(
            noteId,
            plaintext,
            keys.vaultKey,
          );
          try {
            await resolvedHiddenStorage.moveMainNoteToHidden({
              id: noteId,
              envelope,
              expectedVaultId: keys.vaultId,
              expectedKeyVersion: keys.keyVersion,
              expectedSourceVersion: restoredMainVersion,
              operationId: undoOperationId,
            });
          } finally {
            resolvedHiddenVaultChannel.publishReconcile();
            void mainStore.loadNotes({ background: true });
            if (hiddenStoreRef.current && sessionKeysRef.current) {
              void hiddenStoreRef.current.loadNotes({ background: true });
            }
          }
        },
      });

      return { ok: true };
    },
    [
      mainStore,
      registerMoveUndoToast,
      resolvedHiddenStorage,
      resolvedHiddenVaultChannel,
    ],
  );

  const presentOrQueueMoveRecovery = React.useCallback(
    (item: MoveRecoveryItem, startEpoch: number) => {
      if (!isMountedRef.current) return;
      // Never revive recovery for a vault that was reset or navigated away while the move was in flight.
      if (moveRecoveryQueueEpochRef.current !== startEpoch) return;
      if (reopenMoveErrorRef.current) {
        reopenMoveErrorRef.current(item);
      } else {
        moveRecoveryQueue.enqueue(item);
      }
    },
    [moveRecoveryQueue],
  );

  const handleSetupComplete = React.useCallback(
    async (vault: HiddenVaultMetadata, sessionKeys: HiddenVaultSessionKeys) => {
      vaultMetadataRef.current = vault;
      setHiddenDialogVault(vault);
      setHiddenDialogOpen(false);

      if (pendingMoveAfterSetup) {
        const pending = pendingMoveAfterSetup;
        const startEpoch = moveRecoveryQueueEpochRef.current;
        setPendingMoveAfterSetup(null);
        // Complete the pending move while staying on Main canvas (do not retain unlocked keys on Main),
        // preserving operationId and source snapshot so a dropped response can be retried cleanly even
        // if a peer refresh removes the source card from mainStore before the request fails.
        const result = await executeMainToHiddenMove(pending.noteId, vault, {
          directVaultKey: sessionKeys.vaultKey,
          operationId: pending.operationId,
          fallbackSourceNote: pending.sourceNote,
          fallbackRecord: pending.fallbackRecord,
        });
        if (!result.ok && !result.deferred) {
          const errorMessage =
            result.error ?? "Could not finish moving this note. Try again.";
          presentOrQueueMoveRecovery(
            {
              noteId: pending.noteId,
              operationId: pending.operationId,
              direction: "to-hidden",
              errorMessage,
              fallbackRecord: pending.fallbackRecord,
            },
            startEpoch,
          );
        }
        return;
      }

      enterHiddenCanvas(vault, sessionKeys);
    },
    [
      enterHiddenCanvas,
      executeMainToHiddenMove,
      pendingMoveAfterSetup,
      presentOrQueueMoveRecovery,
    ],
  );

  const handleUnlockComplete = React.useCallback(
    (vault: HiddenVaultMetadata, sessionKeys: HiddenVaultSessionKeys) => {
      enterHiddenCanvas(vault, sessionKeys);
    },
    [enterHiddenCanvas],
  );

  const handleMoveNoteAcrossCanvas = React.useCallback(
    async (
      noteId: string,
      operationId: string,
      direction: "to-hidden" | "to-main",
    ): Promise<NoteCanvasMoveResult> => {
      const startEpoch = moveRecoveryQueueEpochRef.current;
      const startCanvasMountId = activeCanvasMountIdRef.current;

      if (direction === "to-hidden") {
        const result = await handleMoveMainNoteToHidden(noteId, operationId);
        // If the initiating canvas unmounted while a Main -> Hidden retry was in flight
        // (e.g. Hidden idle-locked and remounted Main), hand recovery directly to the new canvas.
        if (
          !result.ok &&
          !result.deferred &&
          activeCanvasMountIdRef.current !== startCanvasMountId
        ) {
          const snapshot = pendingMoveSnapshotsRef.current.get(operationId);
          presentOrQueueMoveRecovery(
            {
              noteId,
              operationId,
              direction: "to-hidden",
              errorMessage:
                result.error ?? "Could not move this note to Hidden notes. Try again.",
              fallbackRecord:
                snapshot?.direction === "to-hidden" && snapshot.noteId === noteId
                  ? snapshot.fallbackRecord
                  : undefined,
            },
            startEpoch,
          );
        }
        return result;
      }

      return handleMoveHiddenNoteToMain(noteId, operationId);
    },
    [
      handleMoveHiddenNoteToMain,
      handleMoveMainNoteToHidden,
      presentOrQueueMoveRecovery,
    ],
  );

  const handleReconcileAfterMoveError = React.useCallback(
    (operationId?: string) => {
      if (operationId) {
        pendingMoveSnapshotsRef.current.delete(operationId);
      }
      void mainStore.loadNotes({ background: true });
      if (hiddenStoreRef.current && sessionKeysRef.current) {
        void hiddenStoreRef.current.loadNotes({ background: true });
      }
      resolvedHiddenVaultChannel.publishReconcile();
    },
    [mainStore, resolvedHiddenVaultChannel],
  );

  const handleVaultPasswordCommitted = React.useCallback(
    (vault: HiddenVaultMetadata) => {
      resolvedHiddenVaultChannel.publishVaultChanged(vault.keyVersion, vault.vaultId);
    },
    [resolvedHiddenVaultChannel],
  );

  const handleVaultResetCommitted = React.useCallback(() => {
    resolvedHiddenVaultChannel.publishVaultReset();
  }, [resolvedHiddenVaultChannel]);

  const handleChangePasswordComplete = React.useCallback(
    (vault: HiddenVaultMetadata, sessionKeys: HiddenVaultSessionKeys) => {
      const current = sessionKeysRef.current;
      if (canvasModeRef.current !== "hidden" || !current) {
        return;
      }
      sessionKeysRef.current =
        current.vaultId === vault.vaultId
          ? { ...current, keyVersion: vault.keyVersion }
          : sessionKeys;
      vaultMetadataRef.current = vault;
      setHiddenDialogVault(vault);
      setHiddenDialogOpen(false);
      showHiddenToast("hidden-info", "Hidden notes password updated.");
    },
    [showHiddenToast],
  );

  const handleResetComplete = React.useCallback(() => {
    void lockHiddenCanvas({ reason: "vault-reset" });
    setHiddenDialogVault(null);
    setHiddenDialogOpen(false);
    showHiddenToast("hidden-info", "Hidden notes were reset.");
  }, [lockHiddenCanvas, showHiddenToast]);

  const handleOpenChangePassword = React.useCallback(() => {
    setPendingMoveAfterSetup(null);
    setHiddenDialogVault(vaultMetadataRef.current);
    setHiddenDialogMode("change-password");
    setHiddenDialogOpen(true);
  }, []);

  const handleOpenResetHidden = React.useCallback(() => {
    setPendingMoveAfterSetup(null);
    setHiddenDialogVault(vaultMetadataRef.current);
    setHiddenDialogMode("reset");
    setHiddenDialogOpen(true);
  }, []);

  // Active store bindings (Main or Hidden)
  const activeStore =
    canvasMode === "hidden" && hiddenStore ? hiddenStore : mainStore;
  const activeSnapshot =
    canvasMode === "hidden" && hiddenStore ? hiddenSnapshot : mainSnapshot;

  const handleRefresh = React.useCallback(() => {
    void activeStore.loadNotes();
  }, [activeStore]);

  const handleAfterRestore = React.useCallback(async (): Promise<BackupRestoreRefreshResult> => {
    await mainStore.loadNotes({ background: true });
    const latest = mainStore.getSnapshot();
    if (latest.boardStatus === "unavailable") {
      return {
        ok: false,
        errorMessage:
          latest.boardError ?? "Could not refresh the workspace after restore.",
      };
    }
    return { ok: true, errorMessage: null };
  }, [mainStore]);

  const handleCreateNote = React.useCallback(
    (options: { color: NoteColor; x: number; y: number }) => {
      activeStore.createNote({
        color: options.color,
        x: options.x,
        y: options.y,
      });
    },
    [activeStore],
  );

  const handleFocusNote = React.useCallback(
    (id: string) => {
      activeStore.setActiveNote(id);
    },
    [activeStore],
  );

  const handleUpdateNote = React.useCallback(
    (id: string, patch: UpdateNoteRequest) => {
      activeStore.updateNote(id, patch);
    },
    [activeStore],
  );

  const handleMoveEnd = React.useCallback(
    (id: string, x: number, y: number) => {
      activeStore.moveNote(id, x, y, { bringToFront: true });
    },
    [activeStore],
  );

  const handleBringToFront = React.useCallback(
    (id: string) => {
      activeStore.bringToFront(id);
    },
    [activeStore],
  );

  const handleRetryNote = React.useCallback(
    (id: string) => {
      activeStore.retryNote(id);
    },
    [activeStore],
  );

  const handleDeleteNote = React.useCallback(
    (id: string) => {
      return activeStore.deleteNote(id);
    },
    [activeStore],
  );

  const handleRetryDeleteNote = React.useCallback(
    (id: string) => {
      return activeStore.retryDeleteNote(id);
    },
    [activeStore],
  );

  const handleDismissDeleteError = React.useCallback(
    (id: string) => {
      activeStore.dismissDeleteError(id);
    },
    [activeStore],
  );

  const handleMainCameraChange = React.useCallback((next: CanvasCamera) => {
    mainCameraRef.current = next;
  }, []);

  const handleMainSearchQueryPersist = React.useCallback((next: string) => {
    mainSearchQueryRef.current = next;
  }, []);

  const handleMainViewOverrideChange = React.useCallback(
    (next: "canvas" | "stack" | null) => {
      mainViewOverrideRef.current = next;
    },
    [],
  );

  if (isInitialLoading) {
    return <WorkspaceLoader />;
  }

  const isHiddenMode = canvasMode === "hidden" && hiddenStore !== null;

  return (
    <>
      <NoteCanvas
        key={isHiddenMode ? `hidden-${hiddenSessionSeq}` : "main"}
        snapshot={activeSnapshot}
        canvasMode={isHiddenMode ? "hidden" : "main"}
        lastSettledBoardStatus={isHiddenMode ? "ready" : lastSettledMainStatus}
        provider={provider}
        backupService={isHiddenMode ? undefined : resolvedBackupService}
        initialCamera={isHiddenMode ? null : mainRestoredState.camera}
        onCameraChange={isHiddenMode ? undefined : handleMainCameraChange}
        initialSearchQuery={isHiddenMode ? "" : mainRestoredState.searchQuery}
        onSearchQueryPersist={
          isHiddenMode ? undefined : handleMainSearchQueryPersist
        }
        initialUserViewOverride={
          isHiddenMode ? null : mainRestoredState.viewOverride
        }
        onUserViewOverrideChange={
          isHiddenMode ? undefined : handleMainViewOverrideChange
        }
        flushAllDraftsRef={activeCanvasFlushDraftsRef}
        onOpenHiddenNotes={isHiddenMode ? undefined : () => {
          void handleOpenHiddenNotes();
        }}
        isOpeningHiddenNotes={isOpeningHiddenNotes}
        hiddenTriggerRef={hiddenTriggerRef}
        onLockAndReturn={
          isHiddenMode
            ? () => {
                void lockHiddenCanvas({ reason: "manual" });
              }
            : undefined
        }
        onChangeHiddenPassword={
          isHiddenMode ? handleOpenChangePassword : undefined
        }
        onResetHiddenNotes={isHiddenMode ? handleOpenResetHidden : undefined}
        corruptedHiddenCount={
          isHiddenMode ? malformedHiddenCount + undecryptableHiddenCount : 0
        }
        onMoveNoteAcrossCanvas={handleMoveNoteAcrossCanvas}
        onReconcileAfterMoveError={handleReconcileAfterMoveError}
        reopenMoveErrorRef={reopenMoveErrorRef}
        moveRecoveryQueue={moveRecoveryQueue}
        onUndoMoveToast={handleUndoMoveToast}
        onAfterRestore={isHiddenMode ? undefined : handleAfterRestore}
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

      <HiddenNotesUnlockDialog
        open={hiddenDialogOpen}
        mode={hiddenDialogMode}
        invalidationToken={vaultInvalidationSeq}
        onModeChange={setHiddenDialogMode}
        onOpenChange={(nextOpen) => {
          setHiddenDialogOpen(nextOpen);
          if (!nextOpen) {
            setPendingMoveAfterSetup(null);
          }
        }}
        vaultMetadata={hiddenDialogVault}
        hiddenStorage={resolvedHiddenStorage}
        setupSubtitle={
          pendingMoveAfterSetup
            ? "Set a password for Hidden notes to finish moving this note."
            : null
        }
        loadError={hiddenDialogLoadError}
        onRetryLoad={() => {
          setHiddenDialogOpen(false);
          void handleOpenHiddenNotes();
        }}
        onSetupComplete={handleSetupComplete}
        onUnlockComplete={handleUnlockComplete}
        onChangePasswordComplete={handleChangePasswordComplete}
        onVaultPasswordCommitted={handleVaultPasswordCommitted}
        onVaultResetCommitted={handleVaultResetCommitted}
        onResetComplete={handleResetComplete}
        finalFocus={() =>
          canvasModeRef.current === "main" &&
          hiddenTriggerRef.current?.isConnected
            ? hiddenTriggerRef.current
            : false
        }
      />
    </>
  );
}

export function NoteWorkspace(props: NoteWorkspaceProps) {
  return (
    <ToastProvider timeout={5000} limit={3}>
      <TooltipProvider>
        <NoteWorkspaceInner {...props} />
      </TooltipProvider>
    </ToastProvider>
  );
}
