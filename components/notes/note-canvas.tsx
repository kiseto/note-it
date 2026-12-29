"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  CircleOff,
  Compass,
  DatabaseBackup,
  Flag,
  Home,
  Info,
  KeyRound,
  Layers,
  LayoutGrid,
  List,
  ListTodo,
  Loader2,
  LocateFixed,
  Lock,
  LockOpen,
  Minus,
  Moon,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SearchX,
  Settings,
  Square,
  Sun,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import {
  NOTE_COLORS,
  NOTE_STATUSES,
  type NoteColor,
  type NotePriority,
  type NoteStatus,
  type UpdateNoteRequest,
} from "@/lib/contracts/notes";
import type { NotesBackupService } from "@/lib/contracts/notes-backup";
import type { NotesStorageProvider } from "@/lib/contracts/notes-storage";
import {
  DEFAULT_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  WORLD_CENTER_X,
  WORLD_CENTER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZOOM_STEP,
  applyPinchGesture,
  clampNoteToWorldBounds,
  clampWorldPoint,
  computeReachablePositionForCamera,
  createCenteredCamera,
  getContextCreatePosition,
  getEffectiveNoteSize,
  getExpandNotePatch,
  getOffscreenNoteIdsForCamera,
  getViewportWorldCenter,
  getVisibleSpawnPosition,
  panCameraBy,
  preserveCameraOnResize,
  revealNoteInCamera,
  screenToWorldPoint,
  zoomCameraAtPoint,
  type CanvasCamera,
  type Point2D,
} from "@/lib/canvas-viewport";
import {
  NOTE_CARD_ESTIMATED_HEIGHT,
  NOTE_CARD_WIDTH,
  type NoteRecord,
  type NotesWorkspaceSnapshot,
  type ViewportSize,
} from "@/lib/notes-store";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ToastAction,
  ToastClose,
  ToastContent,
  ToastDescription,
  ToastPortal,
  ToastRoot,
  ToastTitle,
  ToastViewport,
  useToastManager,
} from "@/components/ui/toast";
import {
  getExplicitThemePreferenceServerSnapshot,
  getExplicitThemePreferenceSnapshot,
  resolveWorkspaceTheme,
  subscribeThemePreference,
  writeExplicitThemePreference,
} from "@/lib/theme-preference";
import {
  getOffscreenAlertsEnabledServerSnapshot,
  getOffscreenAlertsEnabledSnapshot,
  subscribeOffscreenAlertsEnabled,
  writeOffscreenAlertsEnabled,
} from "@/lib/workspace-preferences";
import {
  clearAllFilters,
  collectWorkspaceTags,
  filterNotes,
  hasActiveSearchOrFilters,
  parseNoteSearchQuery,
  toggleFilterToken,
} from "@/lib/note-search";
import { getTodayManilaDate } from "@/lib/notes-client";
import {
  formatAggregateSaveErrorMessage,
  SAFE_VALIDATION_MESSAGES,
} from "@/lib/note-error-messages";
import { SaveStatus } from "@/components/shared/save-status";
import { StickyNote, type InlineDraftStatus } from "./sticky-note";
import { EmptyWorkspace } from "./empty-workspace";
import { HiddenNotesMoveDialog } from "./hidden-notes-move-dialog";
import { NoteCreationToolbar } from "./note-creation-toolbar";
import { shouldSuppressChromeContextMenu } from "./note-creation-toolbar-state";
import { NoteDeleteDialog } from "./note-delete-dialog";
import { NoteEditorDialog } from "./note-editor-dialog";
import { TextEditContextMenu } from "./text-edit-context-menu";
import { WorkspaceBrandLogo } from "./workspace-brand-logo";
import { WorkspaceFilterPanel } from "./workspace-filter-panel";
import { WorkspaceSearchBar } from "./workspace-search-bar";
import {
  NotesBackupDialog,
  type BackupRestoreRefreshResult,
} from "./notes-backup-dialog";
import { NotePriorityIcon } from "./note-priority-icon";
import { NoteStatusIcon } from "./note-status-icon";
import {
  NOTE_COLOR_THEMES,
  NOTE_PRIORITY_DISPLAY_ORDER,
  NOTE_PRIORITY_META,
  NOTE_STATUS_META,
} from "./note-theme";
import { cn } from "@/lib/utils";

export type NoteCanvasMoveResult =
  | { ok: true }
  | { ok: false; error?: string; deferred?: true };

export interface MoveRecoveryItem {
  noteId: string;
  operationId: string;
  direction: "to-hidden" | "to-main";
  errorMessage: string;
  fallbackRecord?: NoteRecord;
}

export interface MoveRecoveryQueueController {
  enqueue: (item: MoveRecoveryItem) => void;
  shift: () => MoveRecoveryItem | undefined;
  unshiftIfSameEpoch: (item: MoveRecoveryItem, mountEpoch: number) => void;
  getEpoch: () => number;
  registerCanvasMount: () => number;
}

export interface NoteCanvasProps {
  snapshot: NotesWorkspaceSnapshot;
  canvasMode?: "main" | "hidden";
  lastSettledBoardStatus?: "ready" | "unavailable";
  provider?: NotesStorageProvider;
  backupService?: NotesBackupService;
  initialCamera?: CanvasCamera | null;
  onCameraChange?: (camera: CanvasCamera) => void;
  initialSearchQuery?: string;
  onSearchQueryPersist?: (query: string) => void;
  initialUserViewOverride?: "canvas" | "stack" | null;
  onUserViewOverrideChange?: (view: "canvas" | "stack" | null) => void;
  flushAllDraftsRef?: React.MutableRefObject<(() => void) | null>;
  onOpenHiddenNotes?: () => void;
  isOpeningHiddenNotes?: boolean;
  hiddenTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  onLockAndReturn?: () => void;
  onChangeHiddenPassword?: () => void;
  onResetHiddenNotes?: () => void;
  corruptedHiddenCount?: number;
  onMoveNoteAcrossCanvas?: (
    id: string,
    operationId: string,
    direction: "to-hidden" | "to-main",
  ) => Promise<NoteCanvasMoveResult>;
  onReconcileAfterMoveError?: (operationId?: string) => void;
  reopenMoveErrorRef?: React.MutableRefObject<
    ((details: MoveRecoveryItem) => void) | null
  >;
  moveRecoveryQueue?: MoveRecoveryQueueController;
  onUndoMoveToast?: (undoId: string) => void;
  onAfterRestore?: () => Promise<BackupRestoreRefreshResult>;
  onRefresh: () => void;
  onCreateNote: (options: { color: NoteColor; x: number; y: number }) => void;
  onFocusNote: (id: string) => void;
  onUpdateNote: (id: string, patch: UpdateNoteRequest) => void;
  onMoveEnd: (id: string, x: number, y: number) => void;
  onBringToFront: (id: string) => void;
  onRetryNote: (id: string) => void;
  onDeleteNote?: (id: string) => Promise<boolean> | void;
  onRetryDeleteNote?: (id: string) => Promise<boolean> | void;
  onDismissDeleteError?: (id: string) => void;
}

type WorkspaceContextMenuState =
  | {
      kind: "canvas";
      clientX: number;
      clientY: number;
      spawnPoint: Point2D;
    }
  | {
      kind: "list";
      clientX: number;
      clientY: number;
    }
  | {
      kind: "note";
      noteId: string;
      clientX: number;
      clientY: number;
    };

const NARROW_MEDIA_QUERY = "(max-width: 767px)";
const DEFAULT_VIEWPORT: ViewportSize = { width: 1200, height: 720 };

function subscribeNarrowViewport(callback: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {};
  }
  const mq = window.matchMedia(NARROW_MEDIA_QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getNarrowViewportSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) {
    return false;
  }
  return window.matchMedia(NARROW_MEDIA_QUERY).matches;
}

function getNarrowViewportServerSnapshot(): boolean {
  return false;
}

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

function isInteractiveGestureTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      '[data-note-id], [data-canvas-hud="true"], button, input, textarea, select, a, [role="dialog"], [role="menu"], [data-clickable="true"]'
    )
  );
}

function shouldDeferWheelToNoteScrollable(
  event: WheelEvent,
  boundary: HTMLElement
): boolean {
  if (event.ctrlKey || event.metaKey) return false;
  let current: Element | null =
    event.target instanceof Element ? event.target : null;
  while (current && current !== boundary) {
    if (
      current instanceof HTMLTextAreaElement ||
      (current instanceof HTMLElement &&
        current.classList.contains("note-scrollbar"))
    ) {
      if (
        current.scrollHeight > current.clientHeight + 1 ||
        current.scrollWidth > current.clientWidth + 1
      ) {
        return true;
      }
    }
    if (current.hasAttribute("data-note-id")) break;
    current = current.parentElement;
  }
  return false;
}

function isEditableContextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
  );
}

export function NoteCanvas({
  snapshot,
  canvasMode = "main",
  lastSettledBoardStatus = "ready",
  provider = "indexeddb",
  backupService,
  initialCamera = null,
  onCameraChange,
  initialSearchQuery = "",
  onSearchQueryPersist,
  initialUserViewOverride = null,
  onUserViewOverrideChange,
  flushAllDraftsRef,
  onOpenHiddenNotes,
  isOpeningHiddenNotes = false,
  hiddenTriggerRef,
  onLockAndReturn,
  onChangeHiddenPassword,
  onResetHiddenNotes,
  corruptedHiddenCount = 0,
  onMoveNoteAcrossCanvas,
  onReconcileAfterMoveError,
  reopenMoveErrorRef,
  moveRecoveryQueue,
  onUndoMoveToast,
  onAfterRestore,
  onRefresh,
  onCreateNote,
  onFocusNote,
  onUpdateNote,
  onMoveEnd,
  onBringToFront,
  onRetryNote,
  onDeleteNote,
  onRetryDeleteNote,
  onDismissDeleteError,
}: NoteCanvasProps) {
  const isHiddenMode = canvasMode === "hidden";
  const viewportRef = React.useRef<HTMLDivElement | null>(null);
  const coordIndicatorRef = React.useRef<HTMLDivElement | null>(null);
  const coordXRef = React.useRef<HTMLSpanElement | null>(null);
  const coordYRef = React.useRef<HTMLSpanElement | null>(null);
  const coordModeRef = React.useRef<"pointer" | "center">("center");
  const lastDesktopPointerLocalRef = React.useRef<Point2D | null>(null);

  const [viewport, setViewport] = React.useState<ViewportSize>(DEFAULT_VIEWPORT);
  const [camera, setCamera] = React.useState<CanvasCamera>(
    () =>
      initialCamera ??
      createCenteredCamera(
        DEFAULT_VIEWPORT,
        { x: WORLD_CENTER_X, y: WORLD_CENTER_Y },
        DEFAULT_ZOOM
      )
  );
  const cameraRef = React.useRef<CanvasCamera>(camera);
  const hasInitialCameraRef = React.useRef(initialCamera !== null);
  const hasMeasuredViewportRef = React.useRef(false);
  const prevViewportRef = React.useRef<ViewportSize>(DEFAULT_VIEWPORT);
  const viewportSizeRef = React.useRef<ViewportSize>(DEFAULT_VIEWPORT);

  const [isPanning, setIsPanning] = React.useState(false);
  const gestureOwnerRef = React.useRef<
    { kind: "idle" } | { kind: "background" } | { kind: "note"; noteId: string }
  >({ kind: "idle" });
  const activePointersRef = React.useRef<Map<number, Point2D>>(new Map());
  const pinchStateRef = React.useRef<{ midpoint: Point2D; distance: number } | null>(null);
  const singlePanPointRef = React.useRef<Point2D | null>(null);
  const isPointerDownRef = React.useRef(false);
  const draftFlushMapRef = React.useRef<Map<string, () => void>>(new Map());

  const [contextMenu, setContextMenu] = React.useState<WorkspaceContextMenuState | null>(null);
  const closeTextEditMenuRef = React.useRef<(() => void) | null>(null);
  const contextMenuReturnFocusRef = React.useRef<HTMLElement | null>(null);
  const suppressContextMenuReturnFocusRef = React.useRef(false);
  const settingsTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const suppressSettingsReturnFocusRef = React.useRef(false);
  const backupReturnFocusRef = React.useRef<HTMLElement | null>(null);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const focusOffscreenPrefOnOpenRef = React.useRef(false);
  const openedSettingsFromToastRef = React.useRef(false);
  const [highlightOffscreenPref, setHighlightOffscreenPref] = React.useState(false);
  const highlightOffscreenPrefTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const offscreenAlertsItemRef = React.useRef<HTMLDivElement | null>(null);
  const appearanceLabelId = React.useId();

  const explicitThemePreference = React.useSyncExternalStore(
    subscribeThemePreference,
    getExplicitThemePreferenceSnapshot,
    getExplicitThemePreferenceServerSnapshot
  );
  const workspaceTheme = resolveWorkspaceTheme(explicitThemePreference);

  const offscreenAlertsEnabled = React.useSyncExternalStore(
    subscribeOffscreenAlertsEnabled,
    getOffscreenAlertsEnabledSnapshot,
    getOffscreenAlertsEnabledServerSnapshot
  );
  const [offscreenAlertDismissed, setOffscreenAlertDismissed] = React.useState(false);
  const [previousAlertsEnabled, setPreviousAlertsEnabled] = React.useState(offscreenAlertsEnabled);
  if (previousAlertsEnabled !== offscreenAlertsEnabled) {
    setPreviousAlertsEnabled(offscreenAlertsEnabled);
    if (offscreenAlertsEnabled) setOffscreenAlertDismissed(false);
  }
  const hasShownOffscreenDismissToastRef = React.useRef(false);
  const offscreenDismissToastIdRef = React.useRef<string | null>(null);
  const createdUnderFilterToastIdRef = React.useRef<string | null>(null);
  const lastHandledCreatedIdRef = React.useRef<string | null>(null);
  const toastManager = useToastManager();

  const [deleteConfirmNoteId, setDeleteConfirmNoteId] = React.useState<string | null>(null);
  const [moveConfirmNoteId, setMoveConfirmNoteId] = React.useState<string | null>(null);
  const [moveConfirmDirection, setMoveConfirmDirection] = React.useState<
    "to-hidden" | "to-main"
  >(() => (isHiddenMode ? "to-main" : "to-hidden"));
  const [moveConfirmFallbackRecord, setMoveConfirmFallbackRecord] =
    React.useState<NoteRecord | null>(null);
  const [isMovingNote, setIsMovingNote] = React.useState(false);
  const [moveErrorMessage, setMoveErrorMessage] = React.useState<string | null>(null);
  const [deleteConfirmedNotice, setDeleteConfirmedNotice] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState(initialSearchQuery);
  const [hasSettledFirstBoardLoad, setHasSettledFirstBoardLoad] = React.useState(
    () => snapshot.boardStatus !== "loading"
  );
  if (snapshot.boardStatus !== "loading" && !hasSettledFirstBoardLoad) {
    setHasSettledFirstBoardLoad(true);
  }
  const [mobileSearchOpen, setMobileSearchOpen] = React.useState(false);
  const desktopSearchInputRef = React.useRef<HTMLInputElement | null>(null);
  const mobileSearchInputRef = React.useRef<HTMLInputElement | null>(null);
  const mobileSearchToggleRef = React.useRef<HTMLButtonElement | null>(null);
  const [editingNoteIds, setEditingNoteIds] = React.useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [pinnedCreatedNoteIds, setPinnedCreatedNoteIds] = React.useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [pendingCreateUnderFilter, setPendingCreateUnderFilter] = React.useState<{
    baselineIds: ReadonlySet<string>;
  } | null>(null);
  const [lastCreatedUnderFilterId, setLastCreatedUnderFilterId] = React.useState<string | null>(
    null
  );
  const [inlineDraftStates, setInlineDraftStates] = React.useState<
    Record<string, Exclude<InlineDraftStatus, "idle">>
  >({});
  const deleteNoticeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = React.useRef(true);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (deleteNoticeTimerRef.current) {
        clearTimeout(deleteNoticeTimerRef.current);
        deleteNoticeTimerRef.current = null;
      }
      if (highlightOffscreenPrefTimerRef.current) {
        clearTimeout(highlightOffscreenPrefTimerRef.current);
        highlightOffscreenPrefTimerRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    if (!settingsOpen || !focusOffscreenPrefOnOpenRef.current) return;
    focusOffscreenPrefOnOpenRef.current = false;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        offscreenAlertsItemRef.current?.focus({ preventScroll: true });
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [settingsOpen]);

  const handleOpenSettingsToOffscreenPref = React.useCallback(() => {
    if (offscreenDismissToastIdRef.current) {
      toastManager.close(offscreenDismissToastIdRef.current);
      offscreenDismissToastIdRef.current = null;
    }
    focusOffscreenPrefOnOpenRef.current = true;
    openedSettingsFromToastRef.current = true;
    setHighlightOffscreenPref(true);
    if (highlightOffscreenPrefTimerRef.current) {
      clearTimeout(highlightOffscreenPrefTimerRef.current);
    }
    highlightOffscreenPrefTimerRef.current = setTimeout(() => {
      highlightOffscreenPrefTimerRef.current = null;
      if (isMountedRef.current) {
        setHighlightOffscreenPref(false);
      }
    }, 2200);
    setSettingsOpen(true);
  }, [toastManager]);

  const handleDismissOffscreenAlert = React.useCallback(() => {
    setOffscreenAlertDismissed(true);
    if (!hasShownOffscreenDismissToastRef.current) {
      hasShownOffscreenDismissToastRef.current = true;
      offscreenDismissToastIdRef.current = toastManager.add({
        type: "info",
        title: "Alert dismissed",
        description: "You can turn off these alerts in Settings.",
        timeout: 5000,
        priority: "low",
        data: { kind: "offscreen-dismiss" as const },
        onRemove: () => {
          offscreenDismissToastIdRef.current = null;
        },
      });
    }
  }, [toastManager]);

  const handleToggleOffscreenAlerts = React.useCallback(
    (nextEnabled: boolean) => {
      writeOffscreenAlertsEnabled(nextEnabled);
      if (!nextEnabled && offscreenDismissToastIdRef.current) {
        toastManager.close(offscreenDismissToastIdRef.current);
        offscreenDismissToastIdRef.current = null;
      }
    },
    [toastManager]
  );

  const registerDraftFlush = React.useCallback(
    (id: string, flush: (() => void) | null) => {
      if (flush) {
        draftFlushMapRef.current.set(id, flush);
      } else {
        draftFlushMapRef.current.delete(id);
      }
    },
    []
  );

  React.useEffect(() => {
    if (!flushAllDraftsRef) return;
    flushAllDraftsRef.current = () => {
      for (const flush of draftFlushMapRef.current.values()) {
        flush();
      }
    };
    return () => {
      flushAllDraftsRef.current = null;
    };
  }, [flushAllDraftsRef]);

  const moveOperationIdRef = React.useRef<string | null>(null);
  const moveConfirmNoteIdRef = React.useRef<string | null>(null);
  const isMovingNoteRef = React.useRef(false);
  const activeRecoveryItemRef = React.useRef<MoveRecoveryItem | null>(null);
  const localMoveRecoveryQueueRef = React.useRef<MoveRecoveryItem[]>([]);

  const generateMoveOperationId = () => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
      const rand = Math.floor(Math.random() * 16);
      const value = char === "x" ? rand : (rand & 0x3) | 0x8;
      return value.toString(16);
    });
  };

  const presentRecoveryItem = React.useCallback((item: MoveRecoveryItem) => {
    moveOperationIdRef.current = item.operationId;
    moveConfirmNoteIdRef.current = item.noteId;
    activeRecoveryItemRef.current = item;
    setMoveConfirmNoteId(item.noteId);
    setMoveConfirmDirection(item.direction);
    setMoveConfirmFallbackRecord(item.fallbackRecord ?? null);
    setMoveErrorMessage(item.errorMessage);
  }, []);

  const openQueuedMoveRecoveryOrClose = React.useCallback(() => {
    const next = moveRecoveryQueue
      ? moveRecoveryQueue.shift()
      : localMoveRecoveryQueueRef.current.shift();
    if (next) {
      presentRecoveryItem(next);
      return;
    }
    moveOperationIdRef.current = null;
    moveConfirmNoteIdRef.current = null;
    activeRecoveryItemRef.current = null;
    setMoveConfirmNoteId(null);
    setMoveConfirmFallbackRecord(null);
    setMoveErrorMessage(null);
  }, [moveRecoveryQueue, presentRecoveryItem]);

  React.useLayoutEffect(() => {
    const mountEpoch = moveRecoveryQueue ? moveRecoveryQueue.getEpoch() : 0;
    moveRecoveryQueue?.registerCanvasMount();

    if (reopenMoveErrorRef) {
      reopenMoveErrorRef.current = (details) => {
        if (!isMountedRef.current) return;
        // Never clobber an active move dialog or an in-flight move; queue this recovery
        // in the workspace-owned queue and present it as soon as the active move settles
        // or the canvas remounts after lock.
        if (moveConfirmNoteIdRef.current !== null || isMovingNoteRef.current) {
          if (moveRecoveryQueue) {
            moveRecoveryQueue.enqueue(details);
          } else {
            const queue = localMoveRecoveryQueueRef.current;
            const existingIndex = queue.findIndex(
              (item) => item.operationId === details.operationId,
            );
            if (existingIndex >= 0) {
              queue[existingIndex] = details;
            } else {
              queue.push(details);
            }
          }
          return;
        }
        presentRecoveryItem(details);
      };
    }

    let cancelled = false;
    // Drain any workspace-retained recovery queued prior to a canvas remount (e.g. idle lock).
    if (moveRecoveryQueue) {
      queueMicrotask(() => {
        if (
          cancelled ||
          !isMountedRef.current ||
          moveConfirmNoteIdRef.current !== null ||
          isMovingNoteRef.current
        ) {
          return;
        }
        const next = moveRecoveryQueue.shift();
        if (next) {
          presentRecoveryItem(next);
        }
      });
    }

    return () => {
      cancelled = true;
      if (reopenMoveErrorRef) {
        reopenMoveErrorRef.current = null;
      }
      // Preserve an unresolved Main -> Hidden recovery dialog across canvas remounts
      // (e.g. Hidden auto-lock), unless vault reset / pagehide invalidated the queue epoch.
      const unresolved = activeRecoveryItemRef.current;
      if (
        unresolved &&
        unresolved.direction === "to-hidden" &&
        !isMovingNoteRef.current &&
        moveRecoveryQueue
      ) {
        moveRecoveryQueue.unshiftIfSameEpoch(unresolved, mountEpoch);
      }
    };
  }, [moveRecoveryQueue, presentRecoveryItem, reopenMoveErrorRef]);

  const handleRequestMoveNote = React.useCallback(
    (id: string) => {
      draftFlushMapRef.current.get(id)?.();
      moveOperationIdRef.current = generateMoveOperationId();
      moveConfirmNoteIdRef.current = id;
      activeRecoveryItemRef.current = null;
      setMoveErrorMessage(null);
      setMoveConfirmNoteId(id);
      setMoveConfirmDirection(isHiddenMode ? "to-main" : "to-hidden");
      setMoveConfirmFallbackRecord(
        snapshot.notes.find((r) => r.note.id === id) ?? null,
      );
    },
    [isHiddenMode, snapshot.notes],
  );

  const handleConfirmMoveNote = React.useCallback(
    async (id: string) => {
      if (!onMoveNoteAcrossCanvas || isMovingNoteRef.current) return;
      draftFlushMapRef.current.get(id)?.();
      const opId = moveOperationIdRef.current ?? generateMoveOperationId();
      const startEpoch = moveRecoveryQueue ? moveRecoveryQueue.getEpoch() : 0;
      moveOperationIdRef.current = opId;
      isMovingNoteRef.current = true;
      setIsMovingNote(true);
      setMoveErrorMessage(null);
      try {
        const result = await onMoveNoteAcrossCanvas(id, opId, moveConfirmDirection);
        if (!isMountedRef.current || moveOperationIdRef.current !== opId) return;
        const currentEpoch = moveRecoveryQueue ? moveRecoveryQueue.getEpoch() : 0;
        if (currentEpoch !== startEpoch) {
          openQueuedMoveRecoveryOrClose();
          return;
        }
        if (result.ok || result.deferred) {
          openQueuedMoveRecoveryOrClose();
        } else {
          const errorText = result.error ?? "Could not move this note. Try again.";
          activeRecoveryItemRef.current = {
            noteId: id,
            operationId: opId,
            direction: moveConfirmDirection,
            errorMessage: errorText,
            fallbackRecord:
              snapshot.notes.find((r) => r.note.id === id) ??
              (moveConfirmFallbackRecord?.note.id === id
                ? moveConfirmFallbackRecord
                : undefined),
          };
          setMoveErrorMessage(errorText);
        }
      } catch (error) {
        if (!isMountedRef.current || moveOperationIdRef.current !== opId) return;
        const currentEpoch = moveRecoveryQueue ? moveRecoveryQueue.getEpoch() : 0;
        if (currentEpoch !== startEpoch) {
          openQueuedMoveRecoveryOrClose();
          return;
        }
        const errorText =
          error instanceof Error && error.message
            ? error.message
            : "Could not move this note. Try again.";
        activeRecoveryItemRef.current = {
          noteId: id,
          operationId: opId,
          direction: moveConfirmDirection,
          errorMessage: errorText,
          fallbackRecord:
            snapshot.notes.find((r) => r.note.id === id) ??
            (moveConfirmFallbackRecord?.note.id === id
              ? moveConfirmFallbackRecord
              : undefined),
        };
        setMoveErrorMessage(errorText);
      } finally {
        isMovingNoteRef.current = false;
        if (isMountedRef.current) {
          setIsMovingNote(false);
        }
      }
    },
    [
      moveConfirmDirection,
      moveConfirmFallbackRecord,
      moveRecoveryQueue,
      onMoveNoteAcrossCanvas,
      openQueuedMoveRecoveryOrClose,
      snapshot.notes,
    ]
  );

  const handleDraftPendingChange = React.useCallback(
    (id: string, status: InlineDraftStatus) => {
      setInlineDraftStates((prev) => {
        const current = prev[id];
        if (status === "idle") {
          if (current === undefined) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        }
        if (current === status) return prev;
        return { ...prev, [id]: status };
      });
    },
    []
  );

  const announceConfirmedDeletion = React.useCallback(() => {
    if (!isMountedRef.current) return;
    setDeleteConfirmedNotice("Note deleted.");
    if (deleteNoticeTimerRef.current) {
      clearTimeout(deleteNoticeTimerRef.current);
    }
    deleteNoticeTimerRef.current = setTimeout(() => {
      deleteNoticeTimerRef.current = null;
      if (isMountedRef.current) {
        setDeleteConfirmedNotice(null);
      }
    }, 4500);
  }, []);

  const handleConfirmDeleteNote = React.useCallback(
    (id: string) => {
      setDeleteConfirmedNotice(null);
      const result = onDeleteNote?.(id);
      if (result && typeof (result as Promise<boolean>).then === "function") {
        void (result as Promise<boolean>).then((confirmed) => {
          if (confirmed) {
            announceConfirmedDeletion();
          }
        });
      }
    },
    [announceConfirmedDeletion, onDeleteNote]
  );

  const handleRetryDelete = React.useCallback(
    (id: string) => {
      setDeleteConfirmedNotice(null);
      const result = onRetryDeleteNote?.(id);
      if (result && typeof (result as Promise<boolean>).then === "function") {
        void (result as Promise<boolean>).then((confirmed) => {
          if (confirmed) {
            announceConfirmedDeletion();
          }
        });
      }
    },
    [announceConfirmedDeletion, onRetryDeleteNote]
  );

  const writeCoordIndicator = React.useCallback(
    (worldPoint: Point2D, source: "pointer" | "center") => {
      const clamped = clampWorldPoint(worldPoint);
      const xText = String(clamped.x);
      const yText = String(clamped.y);
      if (coordXRef.current && coordXRef.current.textContent !== xText) {
        coordXRef.current.textContent = xText;
      }
      if (coordYRef.current && coordYRef.current.textContent !== yText) {
        coordYRef.current.textContent = yText;
      }
      const container = coordIndicatorRef.current;
      if (container) {
        if (container.dataset.coordX !== xText) container.dataset.coordX = xText;
        if (container.dataset.coordY !== yText) container.dataset.coordY = yText;
        if (container.dataset.coordSource !== source) container.dataset.coordSource = source;
      }
    },
    []
  );

  const claimNoteGesture = React.useCallback((noteId: string): boolean => {
    const owner = gestureOwnerRef.current;
    if (owner.kind === "background") return false;
    if (owner.kind === "note" && owner.noteId !== noteId) return false;
    gestureOwnerRef.current = { kind: "note", noteId };
    return true;
  }, []);

  const releaseNoteGesture = React.useCallback((noteId: string): void => {
    const owner = gestureOwnerRef.current;
    if (owner.kind === "note" && owner.noteId === noteId) {
      gestureOwnerRef.current = { kind: "idle" };
    }
  }, []);

  const isBackgroundGestureActive = React.useCallback((): boolean => {
    return gestureOwnerRef.current.kind === "background";
  }, []);

  const getCanvasZoom = React.useCallback((): number => {
    return cameraRef.current.zoom;
  }, []);

  const [userViewOverride, setUserViewOverride] = React.useState<"canvas" | "stack" | null>(
    initialUserViewOverride
  );
  const reducedMotion = React.useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );
  const [nextColorIndex, setNextColorIndex] = React.useState(0);
  const [editingSession, setEditingSession] = React.useState<{
    id: string;
    focusField?: "title" | "date" | "priority" | "checklist";
  } | null>(null);
  const [backupOpen, setBackupOpen] = React.useState(false);

  const isNarrow = React.useSyncExternalStore(
    subscribeNarrowViewport,
    getNarrowViewportSnapshot,
    getNarrowViewportServerSnapshot
  );
  const viewMode: "canvas" | "stack" = userViewOverride ?? (isNarrow ? "stack" : "canvas");
  const hasNotes = snapshot.notes.length > 0;
  const canNavigateCanvas = viewMode === "canvas" && hasNotes;

  if (!canNavigateCanvas && isPanning) setIsPanning(false);

  // Measure visible workspace viewport and preserve world center & zoom across resizes
  React.useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateSize = () => {
      const next: ViewportSize = {
        width: Math.max(1, el.clientWidth),
        height: Math.max(1, el.clientHeight),
      };
      const prev = prevViewportRef.current;
      prevViewportRef.current = next;
      viewportSizeRef.current = next;
      setViewport(next);

      if (!hasMeasuredViewportRef.current) {
        hasMeasuredViewportRef.current = true;
        if (!hasInitialCameraRef.current) {
          setCamera(
            createCenteredCamera(next, { x: WORLD_CENTER_X, y: WORLD_CENTER_Y }, DEFAULT_ZOOM)
          );
        }
      } else if (prev.width !== next.width || prev.height !== next.height) {
        setCamera((prevCamera) => preserveCameraOnResize(prevCamera, prev, next));
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Track active pointer presses so keyboard/programmatic focus reveals notes
  // without shifting the canvas underneath a live pointer click.
  React.useEffect(() => {
    const handlePointerDown = () => {
      isPointerDownRef.current = true;
    };
    const handlePointerUp = () => {
      isPointerDownRef.current = false;
    };
    window.addEventListener("pointerdown", handlePointerDown, { capture: true, passive: true });
    window.addEventListener("pointerup", handlePointerUp, { capture: true, passive: true });
    window.addEventListener("pointercancel", handlePointerUp, { capture: true, passive: true });
    window.addEventListener("blur", handlePointerUp);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, { capture: true });
      window.removeEventListener("pointerup", handlePointerUp, { capture: true });
      window.removeEventListener("pointercancel", handlePointerUp, { capture: true });
      window.removeEventListener("blur", handlePointerUp);
    };
  }, []);

  // Wheel pan & Ctrl/Meta-wheel cursor-anchored zoom in Canvas mode
  React.useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || !canNavigateCanvas) return;

    const handleWheel = (event: WheelEvent) => {
      if (shouldDeferWheelToNoteScrollable(event, el)) return;
      event.preventDefault();
      if (gestureOwnerRef.current.kind === "note") return;

      const currentViewport = viewportSizeRef.current;
      if (event.ctrlKey || event.metaKey) {
        const rect = el.getBoundingClientRect();
        const anchorX = event.clientX - rect.left;
        const anchorY = event.clientY - rect.top;
        const factor = Math.exp(-event.deltaY * 0.0025);
        setCamera((prev) =>
          zoomCameraAtPoint(prev, prev.zoom * factor, anchorX, anchorY, currentViewport)
        );
      } else {
        setCamera((prev) =>
          panCameraBy(prev, -event.deltaX, -event.deltaY, currentViewport)
        );
      }
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [canNavigateCanvas]);

  // Keep camera ref and bottom-left coordinate indicator synced without pointer rerenders
  React.useLayoutEffect(() => {
    cameraRef.current = camera;
    onCameraChange?.(camera);
    if (!canNavigateCanvas) {
      lastDesktopPointerLocalRef.current = null;
      coordModeRef.current = "center";
      return;
    }
    if (coordModeRef.current === "pointer" && lastDesktopPointerLocalRef.current) {
      writeCoordIndicator(
        screenToWorldPoint(lastDesktopPointerLocalRef.current, camera),
        "pointer"
      );
    } else {
      writeCoordIndicator(getViewportWorldCenter(camera, viewport), "center");
    }
  }, [camera, canNavigateCanvas, onCameraChange, viewport, writeCoordIndicator]);

  // End any captured gesture before leaving a navigable canvas.
  React.useLayoutEffect(() => {
    if (canNavigateCanvas) return;

    const el = viewportRef.current;
    for (const pointerId of activePointersRef.current.keys()) {
      if (el?.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    }
    activePointersRef.current.clear();
    pinchStateRef.current = null;
    singlePanPointRef.current = null;
    gestureOwnerRef.current = { kind: "idle" };
  }, [canNavigateCanvas]);

  const switchViewMode = React.useCallback(
    (nextMode: "canvas" | "stack") => {
      setContextMenu(null);
      setUserViewOverride(nextMode);
      onUserViewOverrideChange?.(nextMode);
    },
    [onUserViewOverrideChange]
  );

  const isCanvasPanning = canNavigateCanvas && isPanning;

  const toViewportLocal = (clientX: number, clientY: number): Point2D => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const getPinchMetrics = (points: Point2D[]): { midpoint: Point2D; distance: number } => {
    const [a, b] = points;
    return {
      midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.hypot(b.x - a.x, b.y - a.y),
    };
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canNavigateCanvas) return;
    if (e.pointerType === "touch") {
      lastDesktopPointerLocalRef.current = null;
      coordModeRef.current = "center";
      writeCoordIndicator(
        getViewportWorldCenter(cameraRef.current, viewportSizeRef.current),
        "center"
      );
    } else {
      const hoverLocal = toViewportLocal(e.clientX, e.clientY);
      lastDesktopPointerLocalRef.current = hoverLocal;
      coordModeRef.current = "pointer";
      writeCoordIndicator(screenToWorldPoint(hoverLocal, cameraRef.current), "pointer");
    }
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;
    if (gestureOwnerRef.current.kind === "note") return;
    if (isInteractiveGestureTarget(e.target)) return;

    gestureOwnerRef.current = { kind: "background" };
    const localPt = toViewportLocal(e.clientX, e.clientY);
    activePointersRef.current.set(e.pointerId, localPt);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic/emulated events may not support pointer capture
    }

    const pointers = Array.from(activePointersRef.current.values());
    if (pointers.length === 1) {
      singlePanPointRef.current = localPt;
      pinchStateRef.current = null;
      setIsPanning(true);
    } else if (pointers.length >= 2) {
      pinchStateRef.current = getPinchMetrics(pointers);
      singlePanPointRef.current = null;
      setIsPanning(true);
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canNavigateCanvas) return;

    if (e.pointerType === "touch") {
      if (coordModeRef.current !== "center") {
        lastDesktopPointerLocalRef.current = null;
        coordModeRef.current = "center";
        writeCoordIndicator(
          getViewportWorldCenter(cameraRef.current, viewportSizeRef.current),
          "center"
        );
      }
    } else {
      const hoverLocal = toViewportLocal(e.clientX, e.clientY);
      lastDesktopPointerLocalRef.current = hoverLocal;
      coordModeRef.current = "pointer";
      writeCoordIndicator(screenToWorldPoint(hoverLocal, cameraRef.current), "pointer");
    }

    if (gestureOwnerRef.current.kind !== "background") return;
    if (!activePointersRef.current.has(e.pointerId)) return;

    const localPt = toViewportLocal(e.clientX, e.clientY);
    activePointersRef.current.set(e.pointerId, localPt);

    const pointers = Array.from(activePointersRef.current.values());
    const currentViewport = viewportSizeRef.current;

    if (pointers.length >= 2) {
      const nextMetrics = getPinchMetrics(pointers);
      const prevMetrics = pinchStateRef.current;
      pinchStateRef.current = nextMetrics;
      if (prevMetrics && prevMetrics.distance > 1 && nextMetrics.distance > 1) {
        const scaleRatio = nextMetrics.distance / prevMetrics.distance;
        setCamera((prev) =>
          applyPinchGesture(
            prev,
            prevMetrics.midpoint,
            nextMetrics.midpoint,
            scaleRatio,
            currentViewport
          )
        );
      }
      return;
    }

    if (pointers.length === 1 && singlePanPointRef.current) {
      const prevPt = singlePanPointRef.current;
      const dx = localPt.x - prevPt.x;
      const dy = localPt.y - prevPt.y;
      singlePanPointRef.current = localPt;
      if (dx !== 0 || dy !== 0) {
        setCamera((prev) => panCameraBy(prev, dx, dy, currentViewport));
      }
    }
  };

  const handleViewportPointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canNavigateCanvas || e.pointerType === "touch") return;
    lastDesktopPointerLocalRef.current = null;
    coordModeRef.current = "center";
    writeCoordIndicator(
      getViewportWorldCenter(cameraRef.current, viewportSizeRef.current),
      "center"
    );
  };

  const handleViewportPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.delete(e.pointerId);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors on synthetic events
    }

    const remaining = Array.from(activePointersRef.current.values());
    if (remaining.length >= 2) {
      pinchStateRef.current = getPinchMetrics(remaining);
      singlePanPointRef.current = null;
    } else if (remaining.length === 1) {
      pinchStateRef.current = null;
      singlePanPointRef.current = remaining[0];
    } else {
      pinchStateRef.current = null;
      singlePanPointRef.current = null;
      if (gestureOwnerRef.current.kind === "background") {
        gestureOwnerRef.current = { kind: "idle" };
      }
      setIsPanning(false);
    }
  };

  const handleZoomBy = (delta: number) => {
    const currentViewport = viewportSizeRef.current;
    setCamera((prev) =>
      zoomCameraAtPoint(
        prev,
        Math.round((prev.zoom + delta) * 100) / 100,
        currentViewport.width / 2,
        currentViewport.height / 2,
        currentViewport
      )
    );
  };

  const handleResetZoom = () => {
    const currentViewport = viewportSizeRef.current;
    setCamera((prev) =>
      zoomCameraAtPoint(
        prev,
        DEFAULT_ZOOM,
        currentViewport.width / 2,
        currentViewport.height / 2,
        currentViewport
      )
    );
  };

  const handleRecenter = () => {
    const currentViewport = viewportSizeRef.current;
    setCamera(
      createCenteredCamera(
        currentViewport,
        { x: WORLD_CENTER_X, y: WORLD_CENTER_Y },
        DEFAULT_ZOOM
      )
    );
  };

  const handleViewportContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isEditableContextTarget(e.target)) return;
    if (
      e.target instanceof Element &&
      e.target.closest('[data-canvas-hud="true"], [role="dialog"], [role="menu"]')
    ) {
      return;
    }

    const noteEl =
      e.target instanceof Element
        ? e.target.closest<HTMLElement>("[data-note-id]")
        : null;
    if (noteEl?.dataset.noteId) {
      e.preventDefault();
      closeTextEditMenuRef.current?.();
      const noteId = noteEl.dataset.noteId;
      onFocusNote(noteId);
      contextMenuReturnFocusRef.current =
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body
          ? document.activeElement
          : noteEl;
      suppressContextMenuReturnFocusRef.current = false;
      setContextMenu({
        kind: "note",
        noteId,
        clientX: e.clientX,
        clientY: e.clientY,
      });
      return;
    }

    if (
      e.target instanceof Element &&
      e.target.closest('button, a, [role="alert"]')
    ) {
      return;
    }

    e.preventDefault();
    closeTextEditMenuRef.current?.();
    contextMenuReturnFocusRef.current =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : viewportRef.current;
    suppressContextMenuReturnFocusRef.current = false;

    if (viewMode === "stack") {
      setContextMenu({
        kind: "list",
        clientX: e.clientX,
        clientY: e.clientY,
      });
      return;
    }

    const localPt = toViewportLocal(e.clientX, e.clientY);
    const currentCam = cameraRef.current;
    const spawnPoint = getContextCreatePosition(localPt, currentCam);
    setContextMenu({
      kind: "canvas",
      clientX: e.clientX,
      clientY: e.clientY,
      spawnPoint,
    });
  };

  const handleViewportKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const isContextMenuKey =
      e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey);
    if (isContextMenuKey) {
      if (isEditableContextTarget(e.target)) return;
      if (
        e.target instanceof Element &&
        e.target.closest('[data-canvas-hud="true"], [role="dialog"], [role="menu"]')
      ) {
        return;
      }

      const noteEl =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>("[data-note-id]")
          : null;
      if (noteEl?.dataset.noteId) {
        e.preventDefault();
        e.stopPropagation();
        closeTextEditMenuRef.current?.();
        const focusEl = e.target instanceof HTMLElement ? e.target : noteEl;
        const rect = focusEl.getBoundingClientRect();
        const noteId = noteEl.dataset.noteId;
        onFocusNote(noteId);
        contextMenuReturnFocusRef.current = focusEl;
        suppressContextMenuReturnFocusRef.current = false;
        setContextMenu({
          kind: "note",
          noteId,
          clientX: Math.round(rect.left + Math.min(24, rect.width / 2)),
          clientY: Math.round(rect.bottom),
        });
        return;
      }

      if (e.target === e.currentTarget) {
        e.preventDefault();
        closeTextEditMenuRef.current?.();
        const rect = e.currentTarget.getBoundingClientRect();
        const centerLocal = { x: rect.width / 2, y: rect.height / 2 };
        contextMenuReturnFocusRef.current = e.currentTarget;
        suppressContextMenuReturnFocusRef.current = false;

        if (viewMode === "stack") {
          setContextMenu({
            kind: "list",
            clientX: Math.round(rect.left + centerLocal.x),
            clientY: Math.round(rect.top + centerLocal.y),
          });
          return;
        }

        const currentCam = cameraRef.current;
        const spawnPoint = getContextCreatePosition(centerLocal, currentCam);
        setContextMenu({
          kind: "canvas",
          clientX: Math.round(rect.left + centerLocal.x),
          clientY: Math.round(rect.top + centerLocal.y),
          spawnPoint,
        });
        return;
      }
    }

    if (!canNavigateCanvas) return;
    if (e.target !== e.currentTarget) return;

    const currentViewport = viewportSizeRef.current;
    const panStep = e.shiftKey ? 160 : 64;

    switch (e.key) {
      case "ArrowLeft":
        e.preventDefault();
        setCamera((prev) => panCameraBy(prev, panStep, 0, currentViewport));
        break;
      case "ArrowRight":
        e.preventDefault();
        setCamera((prev) => panCameraBy(prev, -panStep, 0, currentViewport));
        break;
      case "ArrowUp":
        e.preventDefault();
        setCamera((prev) => panCameraBy(prev, 0, panStep, currentViewport));
        break;
      case "ArrowDown":
        e.preventDefault();
        setCamera((prev) => panCameraBy(prev, 0, -panStep, currentViewport));
        break;
      case "+":
      case "=":
        e.preventDefault();
        handleZoomBy(ZOOM_STEP);
        break;
      case "-":
      case "_":
        e.preventDefault();
        handleZoomBy(-ZOOM_STEP);
        break;
      case "0":
        e.preventDefault();
        handleResetZoom();
        break;
      case "Home":
        e.preventDefault();
        handleRecenter();
        break;
    }
  };

  const handleNoteEditingChange = React.useCallback((id: string, editing: boolean) => {
    setEditingNoteIds((prev) => {
      if (editing) {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      }
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  React.useEffect(() => {
    if (editingNoteIds.size === 0) return;
    const syncActiveEditingFromDom = () => {
      const active = document.activeElement;
      if (
        active instanceof Element &&
        active.closest(
          '[data-slot="context-menu-content"], [data-slot="context-menu-sub-content"], [data-slot="dropdown-menu-content"], [data-slot="popover-content"], [data-testid="body-tag-suggestions"]'
        )
      ) {
        return;
      }
      const activeArticleId =
        active instanceof Element
          ? active.closest<HTMLElement>("[data-note-id]")?.dataset.noteId ?? null
          : null;
      setEditingNoteIds((prev) => {
        if (prev.size === 0) return prev;
        if (activeArticleId && prev.size === 1 && prev.has(activeArticleId)) {
          return prev;
        }
        const next = new Set<string>();
        if (activeArticleId && prev.has(activeArticleId)) {
          next.add(activeArticleId);
        }
        return next;
      });
    };
    document.addEventListener("focusin", syncActiveEditingFromDom, { capture: true });
    return () => {
      document.removeEventListener("focusin", syncActiveEditingFromDom, { capture: true });
    };
  }, [editingNoteIds.size]);

  const notesList = React.useMemo(
    () => snapshot.notes.map((r) => r.note),
    [snapshot.notes]
  );

  const parsedSearch = React.useMemo(
    () => parseNoteSearchQuery(searchQuery),
    [searchQuery]
  );
  const hasActiveSearch = hasActiveSearchOrFilters(parsedSearch);
  const workspaceTags = React.useMemo(
    () => collectWorkspaceTags(notesList),
    [notesList]
  );

  // Detect notes created while a search/filter is active and pin them synchronously
  // during render so the card mounts immediately without flashing hidden.
  if (pendingCreateUnderFilter !== null) {
    const newlyCreated = snapshot.notes.filter(
      (record) => !pendingCreateUnderFilter.baselineIds.has(record.note.id)
    );
    if (newlyCreated.length > 0) {
      setPendingCreateUnderFilter(null);
      const createdId = newlyCreated[newlyCreated.length - 1].note.id;
      setPinnedCreatedNoteIds((prev) => {
        const next = new Set(prev);
        for (const rec of newlyCreated) {
          next.add(rec.note.id);
        }
        return next;
      });
      setLastCreatedUnderFilterId(createdId);
    }
  }

  const matchingNoteIds = React.useMemo(() => {
    if (!hasActiveSearch) {
      return new Set(notesList.map((note) => note.id));
    }
    return new Set(filterNotes(notesList, parsedSearch).map((note) => note.id));
  }, [hasActiveSearch, notesList, parsedSearch]);

  const matchingNotesCount = matchingNoteIds.size;

  const filteredRecords = React.useMemo(() => {
    if (!hasActiveSearch) return snapshot.notes;
    return snapshot.notes.filter((record) => {
      const id = record.note.id;
      return (
        matchingNoteIds.has(id) ||
        editingNoteIds.has(id) ||
        pinnedCreatedNoteIds.has(id) ||
        editingSession?.id === id
      );
    });
  }, [
    editingNoteIds,
    editingSession?.id,
    hasActiveSearch,
    matchingNoteIds,
    pinnedCreatedNoteIds,
    snapshot.notes,
  ]);

  const filteredNotesList = React.useMemo(
    () => filteredRecords.map((r) => r.note),
    [filteredRecords]
  );
  const hasNoSearchMatches =
    hasNotes && hasActiveSearch && filteredRecords.length === 0;

  React.useEffect(() => {
    if (
      !lastCreatedUnderFilterId ||
      lastHandledCreatedIdRef.current === lastCreatedUnderFilterId
    ) {
      return;
    }
    lastHandledCreatedIdRef.current = lastCreatedUnderFilterId;
    const targetId = lastCreatedUnderFilterId;
    const titleInput = viewportRef.current?.querySelector<HTMLInputElement>(
      `article[data-note-id="${targetId}"] input[aria-label="Note title"]`
    );
    titleInput?.focus({ preventScroll: true });

    if (hasActiveSearch && !matchingNoteIds.has(targetId)) {
      const previousToastId = createdUnderFilterToastIdRef.current;
      if (previousToastId) {
        createdUnderFilterToastIdRef.current = null;
        toastManager.close(previousToastId);
      }
      let currentToastId: string | null = null;
      currentToastId = toastManager.add({
        type: "info",
        title: "New note created",
        description: "Shown temporarily while filters are active.",
        timeout: 6000,
        priority: "low",
        data: { kind: "created-under-filter" as const },
        onRemove: () => {
          // Only clear refs and temporary creation pins if this is still the active toast
          // (so closing an older toast on rapid creation never clears the newer toast).
          if (currentToastId && createdUnderFilterToastIdRef.current === currentToastId) {
            createdUnderFilterToastIdRef.current = null;
            setPinnedCreatedNoteIds((prev) => (prev.size === 0 ? prev : new Set()));
          }
        },
      });
      createdUnderFilterToastIdRef.current = currentToastId;
    }
  }, [hasActiveSearch, lastCreatedUnderFilterId, matchingNoteIds, toastManager]);

  const clearPinnedCreatedNotes = React.useCallback(() => {
    setPinnedCreatedNoteIds((prev) => (prev.size === 0 ? prev : new Set()));
    setPendingCreateUnderFilter(null);
    setLastCreatedUnderFilterId(null);
    if (createdUnderFilterToastIdRef.current) {
      toastManager.close(createdUnderFilterToastIdRef.current);
      createdUnderFilterToastIdRef.current = null;
    }
  }, [toastManager]);

  const handleSearchQueryChange = React.useCallback(
    (nextQuery: string) => {
      setSearchQuery(nextQuery);
      onSearchQueryPersist?.(nextQuery);
      clearPinnedCreatedNotes();
    },
    [clearPinnedCreatedNotes, onSearchQueryPersist]
  );

  const handleClearAllSearch = React.useCallback(() => {
    const cleared = clearAllFilters();
    setSearchQuery(cleared);
    onSearchQueryPersist?.(cleared);
    clearPinnedCreatedNotes();
  }, [clearPinnedCreatedNotes, onSearchQueryPersist]);

  const handleTagClick = React.useCallback(
    (tag: string) => {
      setSearchQuery((prev) => {
        const next = toggleFilterToken(prev, { category: "tag", value: tag });
        onSearchQueryPersist?.(next);
        return next;
      });
      clearPinnedCreatedNotes();
    },
    [clearPinnedCreatedNotes, onSearchQueryPersist]
  );

  const closeMobileSearch = React.useCallback((restoreFocus = false) => {
    if (restoreFocus) {
      mobileSearchToggleRef.current?.focus({ preventScroll: true });
    }
    setMobileSearchOpen(false);
  }, []);

  React.useEffect(() => {
    const handleGlobalSearchShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const isSlash =
        event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
      const isModK =
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k";
      if (!isSlash && !isModK) return;

      const target = event.target;
      if (isEditableContextTarget(target)) return;
      if (
        target instanceof Element &&
        target.closest('[role="dialog"], [role="menu"]')
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;

      event.preventDefault();
      const desktopInput = desktopSearchInputRef.current;
      if (desktopInput && desktopInput.offsetParent !== null) {
        desktopInput.focus();
        desktopInput.select();
        return;
      }

      setMobileSearchOpen(true);
      requestAnimationFrame(() => {
        const mobileInput = mobileSearchInputRef.current;
        if (mobileInput) {
          mobileInput.focus();
          mobileInput.select();
        }
      });
    };

    window.addEventListener("keydown", handleGlobalSearchShortcut);
    return () => {
      window.removeEventListener("keydown", handleGlobalSearchShortcut);
    };
  }, []);

  // Reveal off-screen notes via camera when keyboard/programmatic focus enters a note,
  // without allowing native scroll or mutating note coordinates.
  const handleSurfaceFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!canNavigateCanvas) return;
    if (gestureOwnerRef.current.kind === "note") return;
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    // Ignore focus inside portals (menus, popovers, dialogs)
    if (!e.currentTarget.contains(target)) return;
    if (target.closest('[role="dialog"], [role="menu"]')) return;

    const noteArticle = target.closest<HTMLElement>("[data-note-id]");
    const noteId = noteArticle?.dataset.noteId;
    if (!noteId || !noteArticle) return;

    const note = notesList.find((n) => n.id === noteId);
    if (!note) return;

    // During a live pointer click, avoid shifting a partially-visible note under the pointer
    // unless the focused control itself is completely outside the viewport.
    if (isPointerDownRef.current && viewportRef.current) {
      const vpRect = viewportRef.current.getBoundingClientRect();
      const elRect = target.getBoundingClientRect();
      const intersectsViewport =
        elRect.right > vpRect.left &&
        elRect.left < vpRect.right &&
        elRect.bottom > vpRect.top &&
        elRect.top < vpRect.bottom;
      if (intersectsViewport) return;
    }

    const effectiveSize = getEffectiveNoteSize(note);
    const width = noteArticle.offsetWidth || effectiveSize.width;
    const height = noteArticle.offsetHeight || effectiveSize.height;
    const currentViewport = viewportSizeRef.current;

    setCamera((prev) =>
      revealNoteInCamera(prev, currentViewport, {
        x: note.x,
        y: note.y,
        width,
        height,
      })
    );
  };

  const offscreenNoteIds = React.useMemo(() => {
    if (viewMode !== "canvas") return [];
    return getOffscreenNoteIdsForCamera(filteredNotesList, camera, viewport);
  }, [camera, filteredNotesList, viewMode, viewport]);

  const handleCreate = (explicitColor?: NoteColor, explicitPosition?: Point2D) => {
    if (deleteNoticeTimerRef.current) {
      clearTimeout(deleteNoticeTimerRef.current);
      deleteNoticeTimerRef.current = null;
    }
    setDeleteConfirmedNotice(null);
    const color = explicitColor ?? NOTE_COLORS[nextColorIndex % NOTE_COLORS.length];
    if (!explicitColor) {
      setNextColorIndex((prev) => (prev + 1) % NOTE_COLORS.length);
    }
    if (hasActiveSearch) {
      setPendingCreateUnderFilter({
        baselineIds: new Set(snapshot.notes.map((r) => r.note.id)),
      });
    }
    const pos = explicitPosition ?? getVisibleSpawnPosition(filteredNotesList, camera, viewport);
    onCreateNote({ color, x: pos.x, y: pos.y });
  };

  const handleMoveNoteToWorldCenter = (noteId: string) => {
    const noteEl = viewportRef.current?.querySelector<HTMLElement>(
      `article[data-note-id="${noteId}"]`
    );
    const noteRecord = snapshot.notes.find((r) => r.note.id === noteId);
    const fallbackSize = noteRecord
      ? getEffectiveNoteSize(noteRecord.note)
      : { width: NOTE_CARD_WIDTH, height: NOTE_CARD_ESTIMATED_HEIGHT };
    const width = noteEl?.offsetWidth || fallbackSize.width;
    const height = noteEl?.offsetHeight || fallbackSize.height;
    const centered = clampNoteToWorldBounds(
      WORLD_CENTER_X - width / 2,
      WORLD_CENTER_Y - height / 2,
      width,
      height
    );
    onMoveEnd(noteId, centered.x, centered.y);
  };

  const handleOpenEditorForNote = React.useCallback(
    (
      noteId: string,
      focusField?: "title" | "date" | "priority" | "checklist"
    ) => {
      draftFlushMapRef.current.get(noteId)?.();
      setEditingSession({ id: noteId, focusField });
    },
    []
  );

  const handleBringOffscreenIntoView = () => {
    const targetIds = new Set(offscreenNoteIds);
    let offset = 0;
    for (const record of snapshot.notes) {
      if (!targetIds.has(record.note.id)) continue;
      const reachable = computeReachablePositionForCamera(
        record.note,
        camera,
        viewport,
        offset
      );
      onMoveEnd(record.note.id, reachable.x, reachable.y);
      offset += 1;
    }
  };

  const editingRecord =
    editingSession !== null
      ? snapshot.notes.find((r) => r.note.id === editingSession.id) ?? null
      : null;

  const deleteConfirmRecord =
    deleteConfirmNoteId !== null
      ? snapshot.notes.find((r) => r.note.id === deleteConfirmNoteId) ?? null
      : null;

  const moveConfirmRecord =
    moveConfirmNoteId !== null
      ? snapshot.notes.find((r) => r.note.id === moveConfirmNoteId) ??
        (moveConfirmFallbackRecord?.note.id === moveConfirmNoteId
          ? moveConfirmFallbackRecord
          : null)
      : null;

  const contextMenuNoteRecord =
    contextMenu?.kind === "note"
      ? snapshot.notes.find((r) => r.note.id === contextMenu.noteId) ?? null
      : null;

  const isContextMenuOpen =
    contextMenu !== null &&
    ((contextMenu.kind === "canvas" && viewMode === "canvas") ||
      (contextMenu.kind === "list" && viewMode === "stack") ||
      (contextMenu.kind === "note" && contextMenuNoteRecord !== null));

  // Base UI ContextMenu applies a 500ms outside-press grace period when opened via
  // the controlled `open` prop; dismiss immediately on any pointerdown outside the popup.
  React.useEffect(() => {
    if (!isContextMenuOpen) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('[data-slot="context-menu-content"], [data-slot="context-menu-sub-content"]')
      ) {
        return;
      }
      setContextMenu(null);
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown, { capture: true });
    };
  }, [isContextMenuOpen]);

  const contextMenuAnchor = React.useMemo(() => {
    if (!contextMenu) return undefined;
    const { clientX, clientY } = contextMenu;
    return {
      getBoundingClientRect: () =>
        DOMRect.fromRect({ x: clientX, y: clientY, width: 0, height: 0 }),
    };
  }, [contextMenu]);

  const savingCount = snapshot.notes.filter(
    (r) =>
      r.deleteStatus !== "deleting" &&
      (r.syncStatus === "saving" || inlineDraftStates[r.note.id] === "saving")
  ).length;
  const deletingCount = snapshot.notes.filter((r) => r.deleteStatus === "deleting").length;
  const errorRecords = snapshot.notes.filter(
    (r) =>
      r.deleteStatus !== "deleting" &&
      ((r.syncStatus === "error" && inlineDraftStates[r.note.id] !== "saving") ||
        inlineDraftStates[r.note.id] === "invalid")
  );
  const errorCount = errorRecords.length;
  const savedCount = snapshot.notes.filter(
    (r) =>
      r.deleteStatus !== "deleting" &&
      r.syncStatus === "saved" &&
      !inlineDraftStates[r.note.id]
  ).length;

  const workspaceSaveStatus =
    savingCount > 0
      ? "saving"
      : errorCount > 0
        ? "error"
        : savedCount > 0
          ? "saved"
          : "idle";

  const hasRetryableErrors = errorRecords.some(
    (record) => inlineDraftStates[record.note.id] !== "invalid"
  );

  const navbarErrorMessage = React.useMemo(() => {
    if (errorRecords.length === 0) return null;
    const normalized = errorRecords.map((record) =>
      inlineDraftStates[record.note.id] === "invalid" && !record.error
        ? {
            ...record,
            error: {
              code: "VALIDATION_ERROR",
              message: SAFE_VALIDATION_MESSAGES.generic,
            },
          }
        : record
    );
    return formatAggregateSaveErrorMessage(normalized, provider);
  }, [errorRecords, inlineDraftStates, provider]);

  const handleRetryFailedNotes = () => {
    for (const record of errorRecords) {
      draftFlushMapRef.current.get(record.note.id)?.();
      onRetryNote(record.note.id);
    }
  };

  const showOffscreenAlert =
    viewMode === "canvas" &&
    offscreenNoteIds.length > 0 &&
    offscreenAlertsEnabled &&
    !offscreenAlertDismissed;
  const effectiveEmptyBoardStatus =
    snapshot.boardStatus === "loading" ? lastSettledBoardStatus : snapshot.boardStatus;
  const isRefreshingBoard = snapshot.boardStatus === "loading";
  const isInitialHiddenDecrypting =
    isHiddenMode &&
    !hasSettledFirstBoardLoad &&
    snapshot.boardStatus === "loading" &&
    snapshot.notes.length === 0;

  const worldCenter = getViewportWorldCenter(camera, viewport);
  const zoomPercent = Math.round(camera.zoom * 100);

  return (
    <div
      data-workspace-theme={workspaceTheme}
      data-canvas-mode={canvasMode}
      className="relative flex h-dvh flex-col overflow-clip bg-[var(--workspace-bg)] text-foreground"
    >
      {/* Top workspace bar */}
      <header
        data-testid="workspace-navbar"
        onContextMenu={(e) => {
          if (shouldSuppressChromeContextMenu(e.target)) {
            e.preventDefault();
          }
        }}
        className="sticky top-0 z-30 flex items-center justify-between gap-1.5 border-b px-2.5 py-2.5 backdrop-blur-md sm:grid sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center sm:gap-3 sm:px-4"
        style={{
          backgroundColor: "var(--workspace-chrome)",
          borderColor: "var(--workspace-chrome-border)",
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-4">
          <h1 className="flex min-h-7 shrink-0 items-center sm:min-h-8">
            <WorkspaceBrandLogo
              className="h-[21px] sm:h-[23px]"
              imageClassName="pointer-events-none"
            />
          </h1>

          <span
            aria-hidden="true"
            data-testid="workspace-navbar-divider"
            className={cn(
              "h-5 sm:h-[22px] w-px shrink-0 bg-border",
              !isHiddenMode &&
                deletingCount === 0 &&
                !isRefreshingBoard &&
                workspaceSaveStatus === "idle" &&
                !deleteConfirmedNotice &&
                "hidden sm:block"
            )}
          />

          {isHiddenMode && (
            <span
              data-testid="hidden-canvas-heading"
              className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold tracking-tight text-foreground sm:text-sm"
            >
              <Lock
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="truncate">Hidden notes</span>
            </span>
          )}

          <div
            className={cn(
              "flex min-w-0 flex-nowrap items-center gap-x-1.5 sm:gap-x-3 gap-y-0.5 overflow-hidden text-xs text-muted-foreground",
              isHiddenMode && "max-lg:gap-x-1.5",
              isHiddenMode &&
                deletingCount === 0 &&
                !isRefreshingBoard &&
                !deleteConfirmedNotice &&
                (workspaceSaveStatus === "idle" || workspaceSaveStatus === "saved") &&
                "max-sm:hidden"
            )}
            data-testid="navbar-save-status"
          >
            <span
              data-testid="navbar-note-count"
              className={cn(
                "shrink-0",
                isHiddenMode ? "sr-only lg:not-sr-only" : "sr-only sm:not-sr-only"
              )}
            >
              {hasActiveSearch
                ? `${matchingNotesCount} of ${snapshot.notes.length} ${
                    snapshot.notes.length === 1 ? "note" : "notes"
                  }`
                : `${snapshot.notes.length} ${
                    snapshot.notes.length === 1 ? "note" : "notes"
                  }`}
            </span>
            {deletingCount > 0 ? (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground"
              >
                <Loader2
                  className="size-3 shrink-0 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                <span>Deleting…</span>
              </span>
            ) : isRefreshingBoard ? (
              <span
                role="status"
                aria-live="polite"
                data-testid="navbar-refreshing-status"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground"
              >
                <Loader2
                  className="size-3 shrink-0 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                <span>Refreshing…</span>
              </span>
            ) : (
              workspaceSaveStatus !== "idle" && (
                <SaveStatus
                  status={workspaceSaveStatus}
                  errorMessage={navbarErrorMessage}
                  errorInfoLabel={
                    errorCount === 1 ? "Why saving failed" : "Why notes failed to save"
                  }
                  onRetry={
                    errorCount > 0 && hasRetryableErrors
                      ? handleRetryFailedNotes
                      : undefined
                  }
                  tone="surface"
                  className="max-sm:flex-wrap max-sm:gap-1"
                />
              )
            )}
            {savingCount > 0 && errorCount > 0 && deletingCount === 0 && !isRefreshingBoard && (
              <SaveStatus
                status="error"
                errorMessage={navbarErrorMessage}
                errorInfoLabel={
                  errorCount === 1 ? "Why saving failed" : "Why notes failed to save"
                }
                onRetry={hasRetryableErrors ? handleRetryFailedNotes : undefined}
                tone="surface"
                className="max-sm:flex-wrap max-sm:gap-1"
              />
            )}
            {deleteConfirmedNotice && deletingCount === 0 && (
              <span
                role="status"
                aria-live="polite"
                data-testid="delete-confirmed-status"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
              >
                <Check className="size-3 shrink-0" aria-hidden="true" />
                <span>{deleteConfirmedNotice}</span>
              </span>
            )}
          </div>
        </div>

        {/* Centered desktop search bar + filter trigger */}
        <div
          data-testid="workspace-navbar-search-center"
          className="hidden sm:flex sm:items-center sm:justify-center sm:gap-1.5"
        >
          <WorkspaceSearchBar
            value={searchQuery}
            onChange={handleSearchQueryChange}
            notes={notesList}
            inputRef={desktopSearchInputRef}
            placeholder={isHiddenMode ? "Search hidden notes" : "Search notes…"}
            className={
              isHiddenMode
                ? "w-44 md:w-56 lg:w-72 xl:w-96"
                : "w-48 md:w-72 lg:w-96"
            }
          />
          <WorkspaceFilterPanel
            searchQuery={searchQuery}
            parsedQuery={parsedSearch}
            notes={notesList}
            onChangeQuery={handleSearchQueryChange}
            onClearAll={handleClearAllSearch}
            align="center"
          />
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2">
          {/* Compact mobile search & filter triggers (< 640px, zero overflow at 320px) */}
          <div className="flex items-center gap-1 sm:hidden">
            <Button
              ref={mobileSearchToggleRef}
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={mobileSearchOpen ? "Close search" : "Search notes"}
              aria-expanded={mobileSearchOpen}
              title="Search notes"
              data-testid="workspace-mobile-search-toggle"
              onClick={() => {
                setMobileSearchOpen((prev) => !prev);
              }}
              className={cn(
                "relative size-7",
                (mobileSearchOpen || hasActiveSearch) &&
                  "border-foreground/30 bg-accent text-foreground dark:border-white/28 dark:bg-white/12"
              )}
            >
              <Search className="size-3.5" aria-hidden="true" />
              {hasActiveSearch && !mobileSearchOpen && (
                <span
                  aria-hidden="true"
                  className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary"
                />
              )}
            </Button>
            <WorkspaceFilterPanel
              searchQuery={searchQuery}
              parsedQuery={parsedSearch}
              notes={notesList}
              onChangeQuery={handleSearchQueryChange}
              onClearAll={handleClearAllSearch}
              align="end"
            />
          </div>

          {/* View switcher: Canvas vs Stack */}
          <div
            className="inline-flex items-center rounded-lg border border-black/10 bg-black/[0.04] p-0.5 dark:border-white/10 dark:bg-black/25"
            role="group"
            aria-label="Workspace layout"
          >
            <button
              type="button"
              onClick={() => switchViewMode("canvas")}
              aria-pressed={viewMode === "canvas"}
              title="Freeform canvas"
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "canvas"
                  ? "bg-white text-foreground shadow-xs dark:bg-white/14 dark:shadow-none"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              <span className={isHiddenMode ? "sr-only lg:not-sr-only" : "sr-only sm:not-sr-only"}>
                Canvas
              </span>
            </button>
            <button
              type="button"
              onClick={() => switchViewMode("stack")}
              aria-pressed={viewMode === "stack"}
              title="Stacked list (touch & narrow-screen friendly)"
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "stack"
                  ? "bg-white text-foreground shadow-xs dark:bg-white/14 dark:shadow-none"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <List className="size-3.5" aria-hidden="true" />
              <span className={isHiddenMode ? "sr-only lg:not-sr-only" : "sr-only sm:not-sr-only"}>
                List
              </span>
            </button>
          </div>

          {/* Hidden notes lock trigger (Main navbar, between Canvas|List and Settings) */}
          {!isHiddenMode && onOpenHiddenNotes && (
            <Button
              ref={hiddenTriggerRef}
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={isOpeningHiddenNotes}
              aria-label="Open hidden notes"
              title="Hidden notes"
              data-testid="workspace-hidden-notes-trigger"
              onClick={onOpenHiddenNotes}
            >
              {isOpeningHiddenNotes ? (
                <Loader2
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Lock className="size-4" aria-hidden="true" />
              )}
            </Button>
          )}

          {/* Workspace settings dropdown */}
          <DropdownMenu
            open={settingsOpen}
            onOpenChange={(nextOpen) => {
              setSettingsOpen(nextOpen);
              if (!nextOpen) {
                focusOffscreenPrefOnOpenRef.current = false;
                setHighlightOffscreenPref(false);
                if (highlightOffscreenPrefTimerRef.current) {
                  clearTimeout(highlightOffscreenPrefTimerRef.current);
                  highlightOffscreenPrefTimerRef.current = null;
                }
              }
            }}
          >
            <DropdownMenuTrigger
              render={
                <Button
                  ref={settingsTriggerRef}
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="Settings"
                  title="Settings"
                  data-testid="workspace-settings-trigger"
                />
              }
            >
              <Settings className="size-4" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="bottom"
              sideOffset={6}
              collisionPadding={8}
              className="w-60"
              data-testid="workspace-settings-menu"
              finalFocus={() => {
                if (suppressSettingsReturnFocusRef.current) {
                  suppressSettingsReturnFocusRef.current = false;
                  openedSettingsFromToastRef.current = false;
                  return false;
                }
                const active = document.activeElement;
                if (
                  active &&
                  active !== document.body &&
                  !active.closest('[data-testid="workspace-settings-menu"]')
                ) {
                  openedSettingsFromToastRef.current = false;
                  return false;
                }
                if (openedSettingsFromToastRef.current) {
                  openedSettingsFromToastRef.current = false;
                  return settingsTriggerRef.current ?? true;
                }
                return true;
              }}
            >
              <DropdownMenuGroup>
                <DropdownMenuItem
                  onClick={onRefresh}
                  disabled={snapshot.boardStatus === "loading"}
                >
                  <RefreshCw
                    className={cn(
                      "size-3.5",
                      snapshot.boardStatus === "loading" &&
                        "animate-spin motion-reduce:animate-none"
                    )}
                  />
                  Refresh notes
                </DropdownMenuItem>
                {!isHiddenMode && backupService && (
                  <DropdownMenuItem
                    onClick={() => {
                      suppressSettingsReturnFocusRef.current = true;
                      backupReturnFocusRef.current = settingsTriggerRef.current;
                      setBackupOpen(true);
                    }}
                  >
                    <DatabaseBackup className="size-3.5" />
                    Backup &amp; restore
                  </DropdownMenuItem>
                )}
                {isHiddenMode && onChangeHiddenPassword && (
                  <DropdownMenuItem
                    data-testid="hidden-settings-change-password"
                    onClick={() => {
                      suppressSettingsReturnFocusRef.current = true;
                      onChangeHiddenPassword();
                    }}
                  >
                    <KeyRound className="size-3.5" />
                    Change password…
                  </DropdownMenuItem>
                )}
                {isHiddenMode && onResetHiddenNotes && (
                  <DropdownMenuItem
                    variant="destructive"
                    data-testid="hidden-settings-reset"
                    onClick={() => {
                      suppressSettingsReturnFocusRef.current = true;
                      onResetHiddenNotes();
                    }}
                  >
                    <Trash2 className="size-3.5" />
                    Reset hidden notes…
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup data-testid="workspace-settings-preferences-group">
                <div
                  data-testid="settings-appearance-control"
                  className="flex items-center justify-between gap-2 px-1.5 py-1.5"
                >
                  <span
                    id={appearanceLabelId}
                    className="text-xs font-medium text-muted-foreground select-none"
                  >
                    Appearance
                  </span>
                  <DropdownMenuRadioGroup
                    aria-labelledby={appearanceLabelId}
                    value={workspaceTheme}
                    onValueChange={(value) => {
                      if (value === "light" || value === "dark") {
                        writeExplicitThemePreference(value);
                      }
                    }}
                    className="inline-flex items-center rounded-md border border-border bg-muted/70 p-0.5 dark:border-white/10 dark:bg-black/25"
                  >
                    {([
                      { value: "light", label: "Light", Icon: Sun },
                      { value: "dark", label: "Dark", Icon: Moon },
                    ] as const).map(({ value, label, Icon }) => (
                      <DropdownMenuRadioItem
                        key={value}
                        value={value}
                        closeOnClick={false}
                        data-testid={`settings-theme-${value}`}
                        className={cn(
                          "gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring [&>[data-slot=dropdown-menu-radio-item-indicator]]:hidden",
                          workspaceTheme === value
                            ? "bg-background text-foreground shadow-xs dark:bg-white/14"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Icon className="size-3 shrink-0" aria-hidden="true" />
                        <span>{label}</span>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </div>
                <DropdownMenuSwitchItem
                  ref={offscreenAlertsItemRef}
                  data-testid="settings-offscreen-alerts-toggle"
                  data-highlighted-discovery={highlightOffscreenPref ? "true" : undefined}
                  checked={offscreenAlertsEnabled}
                  onCheckedChange={handleToggleOffscreenAlerts}
                  closeOnClick={false}
                  className={cn(
                    "text-xs font-medium",
                    highlightOffscreenPref && "bg-accent text-accent-foreground ring-1 ring-ring/70"
                  )}
                >
                  Off-screen note alerts
                </DropdownMenuSwitchItem>
              </DropdownMenuGroup>
              {!isHiddenMode && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLinkItem render={<Link href="/docs" />}>
                      <BookOpen className="size-3.5" />
                      Help &amp; guide
                    </DropdownMenuLinkItem>
                    <DropdownMenuLinkItem render={<Link href="/" />}>
                      <Home className="size-3.5" />
                      Back to home
                    </DropdownMenuLinkItem>
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {isHiddenMode && onLockAndReturn && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="hidden-lock-and-return"
              aria-label="Lock and return"
              title="Lock and return to main canvas"
              onClick={onLockAndReturn}
              className="h-7 max-md:w-7 max-md:px-0 md:px-2.5"
            >
              <Lock className="size-3.5" aria-hidden="true" />
              <span className="sr-only md:not-sr-only">Lock and return</span>
            </Button>
          )}
        </div>

        {/* Mobile collapsible search bar overlay (anchored below navbar so header height stays 49px) */}
        {mobileSearchOpen && (
          <div
            data-testid="workspace-mobile-search-bar"
            className="absolute inset-x-0 top-full z-30 flex items-center gap-2 border-b px-3 py-2 shadow-md backdrop-blur-md sm:hidden"
            style={{
              backgroundColor: "var(--workspace-chrome)",
              borderColor: "var(--workspace-chrome-border)",
            }}
          >
            <WorkspaceSearchBar
              value={searchQuery}
              onChange={handleSearchQueryChange}
              notes={notesList}
              inputRef={mobileSearchInputRef}
              placeholder={isHiddenMode ? "Search hidden notes" : "Search notes…"}
              autoFocus
              onEscapeEmpty={() => closeMobileSearch(true)}
              className="min-w-0 flex-1"
            />
            {hasActiveSearch && (
              <span
                data-testid="mobile-navbar-note-count"
                className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground"
              >
                {matchingNotesCount}/{snapshot.notes.length}
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close search bar"
              onClick={() => closeMobileSearch(true)}
              className="size-7 shrink-0"
            >
              <X className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}
      </header>

      {/* Main workspace viewport */}
      <main
        ref={viewportRef}
        data-testid="note-canvas-viewport"
        data-view-mode={viewMode}
        data-zoom={camera.zoom.toFixed(3)}
        data-pan-x={Math.round(camera.panX)}
        data-pan-y={Math.round(camera.panY)}
        data-world-center-x={Math.round(worldCenter.x)}
        data-world-center-y={Math.round(worldCenter.y)}
        tabIndex={0}
        aria-label={
          canNavigateCanvas
            ? "Sticky notes canvas. Use arrow keys to pan, plus or minus to zoom, 0 to reset zoom, Home to recenter."
            : viewMode === "canvas" ? "Sticky notes canvas" : "Sticky notes list"
        }
        onKeyDown={handleViewportKeyDown}
        onContextMenu={handleViewportContextMenu}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerLeave={handleViewportPointerLeave}
        onPointerUp={handleViewportPointerEnd}
        onPointerCancel={handleViewportPointerEnd}
        onLostPointerCapture={handleViewportPointerEnd}
        className={cn(
          "relative isolate min-h-0 min-w-0 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60",
          !hasNotes && "note-canvas-surface overflow-clip",
          canNavigateCanvas && cn(
            "overflow-clip touch-none select-none bg-[var(--workspace-bg)]",
            isCanvasPanning ? "cursor-grabbing" : "cursor-grab"
          ),
          viewMode === "stack" && hasNotes &&
            "note-canvas-surface workspace-scrollbar overflow-y-auto overflow-x-hidden overscroll-contain"
        )}
      >
        {/* Floating status & recovery banners (never shift canvas layout or block notes underneath) */}
        {((snapshot.boardStatus === "unavailable" && snapshot.notes.length > 0) ||
          (isHiddenMode && corruptedHiddenCount > 0) ||
          showOffscreenAlert) && (
          <div
            data-canvas-hud="true"
            className={cn(
              "z-20 flex flex-col gap-2",
              viewMode === "canvas"
                ? "pointer-events-none absolute top-3 left-1/2 w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2"
                : "mx-auto w-full max-w-2xl px-4 pt-4 sm:px-6 sm:pt-6"
            )}
          >
            {isHiddenMode && corruptedHiddenCount > 0 && (
              <div
                role="alert"
                data-canvas-hud="true"
                data-testid="hidden-corrupted-notes-alert"
                className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-600/25 bg-amber-50/95 px-3 py-2 text-xs text-amber-950 shadow-sm backdrop-blur-md dark:border-amber-300/25 dark:bg-[#2a2114]/94 dark:text-amber-100"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <AlertTriangle
                    className="size-3.5 shrink-0 text-amber-600 dark:text-amber-300"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 break-words">
                    {corruptedHiddenCount === 1
                      ? "1 hidden note could not be decrypted and was left untouched in storage."
                      : `${corruptedHiddenCount} hidden notes could not be decrypted and were left untouched in storage.`}
                  </span>
                </span>
              </div>
            )}
            {snapshot.boardStatus === "unavailable" && snapshot.notes.length > 0 && (
              <div
                role="alert"
                data-canvas-hud="true"
                className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-600/25 bg-red-50/95 px-3 py-2 text-xs text-red-950 shadow-sm backdrop-blur-md dark:border-red-400/25 dark:bg-[#261517]/94 dark:text-red-100"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <AlertTriangle
                    className="size-3.5 shrink-0 text-red-600 dark:text-red-300"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 break-words">
                    {snapshot.boardError ??
                      "Could not refresh your notes. Showing your current workspace."}
                  </span>
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={onRefresh}
                >
                  <RefreshCw className="size-3" aria-hidden="true" />
                  Try again
                </Button>
              </div>
            )}

            {showOffscreenAlert && (
              <div
                role="status"
                data-canvas-hud="true"
                data-testid="offscreen-notes-alert"
                className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/10 px-3 py-1.5 text-xs text-foreground shadow-sm backdrop-blur-md dark:border-white/12"
                style={{ backgroundColor: "var(--workspace-chrome)" }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Compass
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {offscreenNoteIds.length === 1
                    ? "1 note is outside the current view."
                    : `${offscreenNoteIds.length} notes are outside the current view.`}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={handleBringOffscreenIntoView}
                  >
                    Bring into view
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => switchViewMode("stack")}
                  >
                    Switch to list
                  </Button>
                  <button
                    type="button"
                    onClick={handleDismissOffscreenAlert}
                    aria-label="Dismiss off-screen note alert"
                    title="Dismiss alert"
                    data-testid="offscreen-alert-dismiss"
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-black/6 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {/* Canvas mode: finite 4096x4096 world layer */}
        {canNavigateCanvas && (
          <div
            data-testid="note-canvas-surface"
            onFocusCapture={handleSurfaceFocusCapture}
            className="note-canvas-surface absolute top-0 left-0 border border-black/10 dark:border-white/10"
            style={{
              width: `${WORLD_WIDTH}px`,
              height: `${WORLD_HEIGHT}px`,
              transformOrigin: "0 0",
              transform: `translate3d(${camera.panX}px, ${camera.panY}px, 0) scale(${camera.zoom})`,
              willChange: isCanvasPanning ? "transform" : undefined,
            }}
          >
            {filteredRecords.map((record) => (
              <StickyNote
                key={record.note.id}
                record={record}
                provider={provider}
                mode="canvas"
                isActive={snapshot.activeNoteId === record.note.id}
                reducedMotion={reducedMotion}
                onFocusNote={onFocusNote}
                onUpdate={onUpdateNote}
                onMoveEnd={onMoveEnd}
                onBringToFront={onBringToFront}
                onRetry={onRetryNote}
                onOpenEditor={handleOpenEditorForNote}
                moveActionDirection={isHiddenMode ? "to-main" : "to-hidden"}
                moveActionLabel={
                  isHiddenMode ? "Move to Main canvas…" : "Move to Hidden notes…"
                }
                onRequestMove={
                  onMoveNoteAcrossCanvas ? handleRequestMoveNote : undefined
                }
                onRequestDelete={onDeleteNote ? setDeleteConfirmNoteId : undefined}
                onRetryDelete={onRetryDeleteNote ? handleRetryDelete : undefined}
                onDismissDeleteError={onDismissDeleteError}
                onRegisterDraftFlush={registerDraftFlush}
                onDraftPendingChange={handleDraftPendingChange}
                onEditingChange={handleNoteEditingChange}
                onClaimNoteGesture={claimNoteGesture}
                onReleaseNoteGesture={releaseNoteGesture}
                isBackgroundGestureActive={isBackgroundGestureActive}
                getCanvasZoom={getCanvasZoom}
                workspaceTags={workspaceTags}
                activeFilterTags={parsedSearch.tags}
                onTagClick={handleTagClick}
              />
            ))}
          </div>
        )}

        {/* Unavailable / backend error state (empty board only; populated boards use the non-blocking alert banner above) */}
        {effectiveEmptyBoardStatus === "unavailable" && snapshot.notes.length === 0 && (
          <div
            className={cn(
              "mx-auto flex max-w-md flex-col items-center justify-center gap-4 p-6 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] text-center",
              viewMode === "canvas"
                ? "absolute inset-0 z-10 m-auto max-md:[@media(max-height:420px)]:pb-[calc(7rem+env(safe-area-inset-bottom,0px))]"
                : "min-h-full pt-8"
            )}
          >
            <div className="inline-flex size-12 items-center justify-center rounded-2xl border border-red-600/25 bg-red-500/10 text-red-600 dark:border-red-400/25 dark:text-red-300 [@media(max-height:420px)]:hidden">
              <AlertTriangle className="size-6" aria-hidden="true" />
            </div>
            <div className="grid gap-1.5">
              <h2 className="text-base font-semibold text-foreground">
                Could not load your notes
              </h2>
              <p className="text-sm text-muted-foreground">
                {snapshot.boardError ??
                  "The notes service is currently unreachable. Your workspace cannot confirm saved notes until the connection returns."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshingBoard}
              >
                <RefreshCw
                  className={cn(
                    "size-3.5",
                    isRefreshingBoard && "animate-spin motion-reduce:animate-none"
                  )}
                  aria-hidden="true"
                />
                Try again
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleCreate()}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Start a local draft
              </Button>
            </div>
          </div>
        )}

        {isInitialHiddenDecrypting && (
          <div
            data-testid="hidden-canvas-loading"
            className="absolute inset-0 grid place-items-center px-4"
          >
            <div className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
              <Loader2
                className="size-5 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              <span>Loading hidden notes…</span>
            </div>
          </div>
        )}

        {!isInitialHiddenDecrypting && effectiveEmptyBoardStatus === "ready" && !hasNotes && (
          isHiddenMode ? (
            <div className="absolute inset-0 grid place-items-center px-4">
              <div
                data-testid="workspace-empty-state"
                className="flex flex-col items-center gap-5 text-center [@media(max-height:420px)]:gap-3"
              >
                <div
                  aria-hidden="true"
                  className="grid size-16 place-items-center rounded-2xl border border-border bg-muted/60 text-muted-foreground dark:border-white/12 dark:bg-white/[0.05] [@media(max-height:420px)]:size-11"
                >
                  <Lock className="size-6" strokeWidth={1.6} />
                </div>
                <div className="grid gap-1.5">
                  <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                    No hidden notes yet.
                  </h2>
                  <p className="max-w-xs text-sm text-muted-foreground">
                    Create a hidden note or move one from your main canvas.
                  </p>
                </div>
                <Button type="button" size="lg" onClick={() => handleCreate()}>
                  <Plus className="size-4" aria-hidden="true" />
                  New note
                </Button>
              </div>
            </div>
          ) : (
            <EmptyWorkspace
              onCreate={() => handleCreate()}
              onRestore={backupService ? (e) => {
                backupReturnFocusRef.current = e.currentTarget;
                setBackupOpen(true);
              } : undefined}
            />
          )
        )}

        {/* Dedicated No matching notes state (both Canvas and List views) */}
        {hasNoSearchMatches && (
          <div
            data-testid="workspace-no-results"
            data-canvas-hud="true"
            className={cn(
              "pointer-events-none flex flex-col items-center justify-center px-4 text-center",
              viewMode === "canvas"
                ? "absolute inset-0 z-10 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))]"
                : "min-h-full py-16 pb-[calc(6rem+env(safe-area-inset-bottom,0px))]"
            )}
          >
            <div className="pointer-events-auto flex max-w-sm flex-col items-center gap-3">
              <SearchX
                className="size-8 text-muted-foreground/80"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <div className="grid gap-1">
                <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                  No matching notes
                </h2>
                <p className="text-sm text-muted-foreground">
                  Try a different keyword or clear your filters.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="default"
                data-testid="no-results-clear-all"
                onClick={handleClearAllSearch}
                className="mt-1"
              >
                <X className="size-3.5" aria-hidden="true" />
                Clear all
              </Button>
            </div>
          </div>
        )}

        {/* Populated workspace: Stack / narrow-screen list mode */}
        {filteredRecords.length > 0 && viewMode === "stack" && (
          <div
            data-testid="note-stack-surface"
            className="mx-auto grid max-w-2xl grid-cols-1 gap-4 p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:grid-cols-2 sm:p-6 sm:pb-[calc(6rem+env(safe-area-inset-bottom,0px))]"
          >
            {filteredRecords.map((record) => (
              <StickyNote
                key={record.note.id}
                record={record}
                provider={provider}
                mode="stack"
                isActive={snapshot.activeNoteId === record.note.id}
                reducedMotion={reducedMotion}
                onFocusNote={onFocusNote}
                onUpdate={onUpdateNote}
                onMoveEnd={onMoveEnd}
                onBringToFront={onBringToFront}
                onRetry={onRetryNote}
                onOpenEditor={handleOpenEditorForNote}
                moveActionDirection={isHiddenMode ? "to-main" : "to-hidden"}
                moveActionLabel={
                  isHiddenMode ? "Move to Main canvas…" : "Move to Hidden notes…"
                }
                onRequestMove={
                  onMoveNoteAcrossCanvas ? handleRequestMoveNote : undefined
                }
                onRequestDelete={onDeleteNote ? setDeleteConfirmNoteId : undefined}
                onRetryDelete={onRetryDeleteNote ? handleRetryDelete : undefined}
                onDismissDeleteError={onDismissDeleteError}
                onRegisterDraftFlush={registerDraftFlush}
                onDraftPendingChange={handleDraftPendingChange}
                onEditingChange={handleNoteEditingChange}
                workspaceTags={workspaceTags}
                activeFilterTags={parsedSearch.tags}
                onTagClick={handleTagClick}
              />
            ))}
          </div>
        )}

        {/* Bottom-left world coordinate indicator in Canvas mode (direct DOM updates, zero pointer rerenders) */}
        {canNavigateCanvas && (
          <div
            ref={coordIndicatorRef}
            data-canvas-hud="true"
            data-testid="canvas-coords-indicator"
            aria-label="Canvas coordinates"
            className="pointer-events-none absolute left-3 bottom-[calc(3.75rem+env(safe-area-inset-bottom,0px))] sm:left-4 md:bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-20 inline-flex items-center gap-1.5 rounded-xl border border-black/10 px-2.5 py-1.5 font-mono text-[11px] font-medium tabular-nums text-foreground/90 shadow-sm backdrop-blur-md select-none dark:border-white/12"
            style={{ backgroundColor: "var(--workspace-chrome)" }}
          >
            <span className="text-muted-foreground">X</span>
            <span ref={coordXRef} suppressHydrationWarning />
            <span className="text-black/25 dark:text-white/25" aria-hidden="true">
              ·
            </span>
            <span className="text-muted-foreground">Y</span>
            <span ref={coordYRef} suppressHydrationWarning />
          </div>
        )}

        {/* Floating zoom & recenter controls in Canvas mode */}
        {canNavigateCanvas && (
          <div
            data-canvas-hud="true"
            role="toolbar"
            aria-label="Canvas zoom and navigation controls"
            className="absolute right-3 bottom-[calc(3.75rem+env(safe-area-inset-bottom,0px))] sm:right-4 md:bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-20 inline-flex items-center gap-1 rounded-xl border border-black/10 px-1.5 py-1 shadow-sm backdrop-blur-md dark:border-white/12"
            style={{ backgroundColor: "var(--workspace-chrome)" }}
          >
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={() => handleZoomBy(-ZOOM_STEP)}
              disabled={camera.zoom <= MIN_ZOOM + 0.001}
              aria-label="Zoom out"
              title="Zoom out (-)"
            >
              <Minus className="size-3.5" aria-hidden="true" />
            </Button>
            <button
              type="button"
              onClick={handleResetZoom}
              aria-label={`Reset zoom to 100% (currently ${zoomPercent}%)`}
              title="Reset zoom to 100% (0)"
              className="min-w-[3rem] rounded-md px-1.5 py-1 text-center text-xs font-medium tabular-nums text-foreground hover:bg-black/6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10"
            >
              {zoomPercent}%
            </button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={() => handleZoomBy(ZOOM_STEP)}
              disabled={camera.zoom >= MAX_ZOOM - 0.001}
              aria-label="Zoom in"
              title="Zoom in (+)"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </Button>
            <span
              className="mx-0.5 -my-1 w-px self-stretch bg-black/10 dark:bg-white/12"
              aria-hidden="true"
            />
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={handleRecenter}
              aria-label="Recenter canvas"
              title="Recenter canvas (Home)"
            >
              <LocateFixed className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}
      </main>

      <NoteCreationToolbar
        onCreateNote={handleCreate}
        reducedMotion={reducedMotion}
      />

      {/* Contextual menu for Canvas background, Empty List, and Note actions */}
      <ContextMenu
        open={isContextMenuOpen}
        onOpenChange={(open) => {
          if (!open) {
            setContextMenu(null);
          }
        }}
      >
        <ContextMenuContent
          anchor={contextMenuAnchor}
          collisionPadding={8}
          className="w-52"
          data-workspace-context-menu=""
          data-testid={
            !isContextMenuOpen
              ? undefined
              : contextMenu?.kind === "note"
                ? "note-context-menu"
                : contextMenu?.kind === "list"
                  ? "list-context-menu"
                  : "canvas-context-menu"
          }
          finalFocus={() => {
            if (suppressContextMenuReturnFocusRef.current) {
              suppressContextMenuReturnFocusRef.current = false;
              return false;
            }
            // The exit animation can finish after focus has moved to another control.
            const active = document.activeElement;
            if (active && active !== document.body && !active.closest("[data-workspace-context-menu]")) {
              return false;
            }
            const el = contextMenuReturnFocusRef.current;
            return el && el.isConnected ? el : false;
          }}
        >
          {contextMenu?.kind === "canvas" && (
            <>
              <ContextMenuGroup>
                <ContextMenuItem
                  onClick={() => handleCreate(undefined, contextMenu.spawnPoint)}
                >
                  <Plus className="size-3.5" />
                  New note here
                </ContextMenuItem>
              </ContextMenuGroup>
              <ContextMenuSeparator />
              <ContextMenuGroup>
                <ContextMenuItem
                  onClick={onRefresh}
                  disabled={snapshot.boardStatus === "loading"}
                >
                  <RefreshCw
                    className={cn(
                      "size-3.5",
                      snapshot.boardStatus === "loading" &&
                        "animate-spin motion-reduce:animate-none"
                    )}
                  />
                  Refresh notes
                </ContextMenuItem>
                {canNavigateCanvas && (
                  <>
                    <ContextMenuItem onClick={handleResetZoom}>
                      <RotateCcw className="size-3.5" />
                      Reset zoom (100%)
                    </ContextMenuItem>
                    <ContextMenuItem onClick={handleRecenter}>
                      <LocateFixed className="size-3.5" />
                      Recenter canvas
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuGroup>
              <ContextMenuSeparator />
              <ContextMenuGroup>
                <ContextMenuItem onClick={() => switchViewMode("stack")}>
                  <List className="size-3.5" />
                  Switch to List view
                </ContextMenuItem>
              </ContextMenuGroup>
            </>
          )}

          {contextMenu?.kind === "list" && (
            <>
              <ContextMenuGroup>
                <ContextMenuItem onClick={() => handleCreate()}>
                  <Plus className="size-3.5" />
                  New note
                </ContextMenuItem>
              </ContextMenuGroup>
              <ContextMenuSeparator />
              <ContextMenuGroup>
                <ContextMenuItem
                  onClick={onRefresh}
                  disabled={snapshot.boardStatus === "loading"}
                >
                  <RefreshCw
                    className={cn(
                      "size-3.5",
                      snapshot.boardStatus === "loading" &&
                        "animate-spin motion-reduce:animate-none"
                    )}
                  />
                  Refresh notes
                </ContextMenuItem>
              </ContextMenuGroup>
              <ContextMenuSeparator />
              <ContextMenuGroup>
                <ContextMenuItem onClick={() => switchViewMode("canvas")}>
                  <LayoutGrid className="size-3.5" />
                  Switch to Canvas view
                </ContextMenuItem>
              </ContextMenuGroup>
            </>
          )}

          {contextMenu?.kind === "note" && contextMenuNoteRecord && (
            <>
              <ContextMenuGroup>
                <ContextMenuLabel className="truncate">
                  {contextMenuNoteRecord.note.title.trim() || "Untitled note"}
                </ContextMenuLabel>
                <ContextMenuItem
                  disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                  onClick={() => {
                    suppressContextMenuReturnFocusRef.current = true;
                    handleOpenEditorForNote(contextMenuNoteRecord.note.id);
                  }}
                >
                  <Pencil className="size-3.5" />
                  Edit note
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                  onClick={() => {
                    suppressContextMenuReturnFocusRef.current = true;
                    handleOpenEditorForNote(
                      contextMenuNoteRecord.note.id,
                      "checklist"
                    );
                  }}
                >
                  <ListTodo className="size-3.5" />
                  {contextMenuNoteRecord.note.checklist.length > 0
                    ? "Edit checklist…"
                    : "Add checklist…"}
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                  onClick={() => {
                    const targetNote = contextMenuNoteRecord.note;
                    if (!targetNote.isMinimized) {
                      draftFlushMapRef.current.get(targetNote.id)?.();
                      onUpdateNote(targetNote.id, { isMinimized: true });
                    } else {
                      onUpdateNote(
                        targetNote.id,
                        getExpandNotePatch(targetNote)
                      );
                    }
                  }}
                >
                  {contextMenuNoteRecord.note.isMinimized ? (
                    <>
                      <Square className="size-3" />
                      Expand note
                    </>
                  ) : (
                    <>
                      <Minus className="size-3.5" />
                      Minimize note
                    </>
                  )}
                </ContextMenuItem>
                {(contextMenuNoteRecord.note.width !== null ||
                  contextMenuNoteRecord.note.height !== null) && (
                  <ContextMenuItem
                    disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                    onClick={() =>
                      onUpdateNote(contextMenuNoteRecord.note.id, {
                        width: null,
                        height: null,
                      })
                    }
                  >
                    <RotateCcw className="size-3.5" />
                    Reset size
                  </ContextMenuItem>
                )}
                <ContextMenuItem
                  disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                  onClick={() => onBringToFront(contextMenuNoteRecord.note.id)}
                >
                  <Layers className="size-3.5" />
                  Bring to front
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                  onClick={() =>
                    handleMoveNoteToWorldCenter(contextMenuNoteRecord.note.id)
                  }
                >
                  <RotateCcw className="size-3.5" />
                  Move to center
                </ContextMenuItem>
              </ContextMenuGroup>
              <ContextMenuSeparator />
              <ContextMenuGroup>
                <ContextMenuSub>
                  <ContextMenuSubTrigger
                    disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                  >
                    <Tag className="size-3.5" />
                    Status
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent className="w-44" data-workspace-context-menu="">
                    <ContextMenuRadioGroup
                      value={contextMenuNoteRecord.note.status ?? "__none__"}
                      onValueChange={(value) => {
                        const nextStatus: NoteStatus | null =
                          value === "__none__" ? null : (value as NoteStatus);
                        if (nextStatus !== contextMenuNoteRecord.note.status) {
                          onUpdateNote(contextMenuNoteRecord.note.id, {
                            status: nextStatus,
                          });
                        }
                      }}
                    >
                      <ContextMenuRadioItem
                        value="__none__"
                        closeOnClick
                        disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                      >
                        <CircleOff className="size-3.5" />
                        <span>None (plain note)</span>
                      </ContextMenuRadioItem>
                      {NOTE_STATUSES.map((statusId) => (
                        <ContextMenuRadioItem
                          key={statusId}
                          value={statusId}
                          closeOnClick
                          disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                        >
                          <NoteStatusIcon
                            status={statusId}
                            className="size-3.5"
                            checkColor="var(--popover)"
                          />
                          <span>{NOTE_STATUS_META[statusId].label}</span>
                        </ContextMenuRadioItem>
                      ))}
                    </ContextMenuRadioGroup>
                  </ContextMenuSubContent>
                </ContextMenuSub>
                <ContextMenuSub>
                  <ContextMenuSubTrigger
                    disabled={
                      contextMenuNoteRecord.deleteStatus === "deleting" ||
                      contextMenuNoteRecord.note.status === null
                    }
                  >
                    <Flag className="size-3.5" />
                    Priority
                  </ContextMenuSubTrigger>
                  {contextMenuNoteRecord.note.status !== null && (
                    <ContextMenuSubContent className="w-40" data-workspace-context-menu="">
                      <ContextMenuRadioGroup
                        value={contextMenuNoteRecord.note.priority ?? "__none__"}
                        onValueChange={(value) => {
                          const nextPriority: NotePriority | null =
                            value === "__none__" ? null : (value as NotePriority);
                          if (nextPriority !== contextMenuNoteRecord.note.priority) {
                            onUpdateNote(contextMenuNoteRecord.note.id, {
                              priority: nextPriority,
                            });
                          }
                        }}
                      >
                        {NOTE_PRIORITY_DISPLAY_ORDER.map((priorityId) => (
                          <ContextMenuRadioItem
                            key={priorityId}
                            value={priorityId}
                            closeOnClick
                            disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                          >
                            <NotePriorityIcon
                              priority={priorityId}
                              className="size-3.5"
                            />
                            <span>{NOTE_PRIORITY_META[priorityId].label}</span>
                          </ContextMenuRadioItem>
                        ))}
                        <ContextMenuRadioItem
                          value="__none__"
                          closeOnClick
                          disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                        >
                          <X className="size-3.5" />
                          <span>None</span>
                        </ContextMenuRadioItem>
                      </ContextMenuRadioGroup>
                    </ContextMenuSubContent>
                  )}
                </ContextMenuSub>
                <ContextMenuSub>
                  <ContextMenuSubTrigger
                    disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                  >
                    <Calendar className="size-3.5" />
                    Date
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent className="w-40" data-workspace-context-menu="">
                    <ContextMenuItem
                      disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                      onClick={() => {
                        suppressContextMenuReturnFocusRef.current = true;
                        handleOpenEditorForNote(contextMenuNoteRecord.note.id, "date");
                      }}
                    >
                      <Calendar className="size-3.5" />
                      {contextMenuNoteRecord.note.date ? "Edit date…" : "Set date…"}
                    </ContextMenuItem>
                    {contextMenuNoteRecord.note.date !== getTodayManilaDate() && (
                      <ContextMenuItem
                        disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                        onClick={() =>
                          onUpdateNote(contextMenuNoteRecord.note.id, {
                            date: getTodayManilaDate(),
                          })
                        }
                      >
                        <Calendar className="size-3.5" />
                        Set to today
                      </ContextMenuItem>
                    )}
                    {contextMenuNoteRecord.note.date !== null && (
                      <ContextMenuItem
                        disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                        onClick={() =>
                          onUpdateNote(contextMenuNoteRecord.note.id, {
                            date: null,
                          })
                        }
                      >
                        <X className="size-3.5" />
                        Clear date
                      </ContextMenuItem>
                    )}
                  </ContextMenuSubContent>
                </ContextMenuSub>
                <ContextMenuSub>
                  <ContextMenuSubTrigger
                    disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                  >
                    <Palette className="size-3.5" />
                    Color
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent className="w-40" data-workspace-context-menu="">
                    <ContextMenuRadioGroup
                      value={contextMenuNoteRecord.note.color}
                      onValueChange={(value) => {
                        const nextColor = value as NoteColor;
                        if (nextColor !== contextMenuNoteRecord.note.color) {
                          onUpdateNote(contextMenuNoteRecord.note.id, {
                            color: nextColor,
                          });
                        }
                      }}
                    >
                      {NOTE_COLORS.map((colorId) => (
                        <ContextMenuRadioItem
                          key={colorId}
                          value={colorId}
                          closeOnClick
                          disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                        >
                          <span
                            className="size-3 rounded-full border border-black/20 dark:border-white/20"
                            style={{
                              backgroundColor: NOTE_COLOR_THEMES[colorId].swatch,
                            }}
                            aria-hidden="true"
                          />
                          <span>{NOTE_COLOR_THEMES[colorId].label}</span>
                        </ContextMenuRadioItem>
                      ))}
                    </ContextMenuRadioGroup>
                  </ContextMenuSubContent>
                </ContextMenuSub>
              </ContextMenuGroup>
              {onMoveNoteAcrossCanvas && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuGroup>
                    <ContextMenuItem
                      disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                      data-testid={
                        isHiddenMode
                          ? "note-context-move-to-main"
                          : "note-context-move-to-hidden"
                      }
                      onClick={() => {
                        suppressContextMenuReturnFocusRef.current = true;
                        handleRequestMoveNote(contextMenuNoteRecord.note.id);
                      }}
                    >
                      {isHiddenMode ? (
                        <LockOpen className="size-3.5" />
                      ) : (
                        <Lock className="size-3.5" />
                      )}
                      {isHiddenMode
                        ? "Move to Main canvas…"
                        : "Move to Hidden notes…"}
                    </ContextMenuItem>
                  </ContextMenuGroup>
                </>
              )}
              {onDeleteNote && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuGroup>
                    <ContextMenuItem
                      variant="destructive"
                      disabled={contextMenuNoteRecord.deleteStatus === "deleting"}
                      onClick={() => {
                        suppressContextMenuReturnFocusRef.current = true;
                        setDeleteConfirmNoteId(contextMenuNoteRecord.note.id);
                      }}
                    >
                      <Trash2 className="size-3.5" />
                      Delete note…
                    </ContextMenuItem>
                  </ContextMenuGroup>
                </>
              )}
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>

      {/* Dedicated desktop text editing context menu for inline note fields */}
      <TextEditContextMenu
        containerRef={viewportRef}
        closeRef={closeTextEditMenuRef}
        onBeforeOpen={() => setContextMenu(null)}
        noticePlacement="workspace"
      />

      {/* Move across Main <-> Hidden canvas confirmation dialog */}
      <HiddenNotesMoveDialog
        record={moveConfirmRecord}
        direction={moveConfirmDirection}
        open={Boolean(moveConfirmRecord)}
        hasInlineValidationError={
          moveConfirmRecord
            ? inlineDraftStates[moveConfirmRecord.note.id] === "invalid"
            : false
        }
        isMoving={isMovingNote}
        errorMessage={moveErrorMessage}
        onOpenChange={(open) => {
          if (!open && !isMovingNoteRef.current) {
            const hadError = moveErrorMessage !== null;
            const canceledOpId = moveOperationIdRef.current ?? undefined;
            openQueuedMoveRecoveryOrClose();
            if (hadError) {
              onReconcileAfterMoveError?.(canceledOpId);
            }
          }
        }}
        onConfirmMove={(id) => {
          void handleConfirmMoveNote(id);
        }}
      />

      {/* Permanent deletion confirmation dialog */}
      <NoteDeleteDialog
        record={
          deleteConfirmRecord
            ? {
                ...deleteConfirmRecord,
                hasUnsavedChanges:
                  deleteConfirmRecord.hasUnsavedChanges ||
                  Boolean(inlineDraftStates[deleteConfirmRecord.note.id]),
              }
            : null
        }
        open={Boolean(deleteConfirmRecord)}
        onOpenChange={(open) => {
          if (!open) setDeleteConfirmNoteId(null);
        }}
        onConfirmDelete={handleConfirmDeleteNote}
      />

      {/* Full accessible editor & non-drag position dialog */}
      <NoteEditorDialog
        record={editingRecord}
        provider={provider}
        open={Boolean(editingRecord)}
        initialFocusField={editingSession?.focusField}
        workspaceTags={workspaceTags}
        onOpenChange={(open) => {
          if (!open) setEditingSession(null);
        }}
        onUpdate={onUpdateNote}
        onRetry={onRetryNote}
        onBringToFront={onBringToFront}
      />

      {/* Bottom-left workspace info toasts (portal-rendered via @base-ui/react/toast) */}
      <ToastPortal>
        <ToastViewport
          data-canvas-hud="true"
          data-testid="workspace-toast-viewport"
          className={cn(
            "pointer-events-none left-3 sm:left-4 w-[min(20.5rem,calc(100vw-1.5rem))] sm:w-[min(21rem,calc(100vw-2rem))] max-h-[calc(100dvh-6rem)]",
            viewMode === "canvas"
              ? "bottom-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))]"
              : "bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] md:bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))]"
          )}
        >
          {toastManager.toasts.map((toast) => {
            const toastData = toast.data as
              | { kind?: string; moveUndoId?: string }
              | undefined;
            const kind = toastData?.kind;
            const isMoveToast =
              kind === "note-moved-to-hidden" || kind === "note-moved-to-main";
            const isHiddenInfo = kind === "hidden-info";
            const isHiddenError = kind === "hidden-error";

            if (isMoveToast) {
              return (
                <ToastRoot
                  key={toast.id}
                  toast={toast}
                  swipeDirection={["down", "left"]}
                  data-canvas-hud="true"
                  data-testid="workspace-move-toast"
                >
                  <ToastContent className="items-center justify-between gap-2.5 px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        aria-hidden="true"
                      >
                        <Check className="size-3.5" />
                      </span>
                      {toast.title && (
                        <ToastTitle className="truncate font-medium">
                          {toast.title}
                        </ToastTitle>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {toastData?.moveUndoId && onUndoMoveToast && (
                        <ToastAction
                          type="button"
                          data-testid="workspace-toast-undo-move"
                          onClick={() => {
                            const undoId = toastData.moveUndoId!;
                            onUndoMoveToast(undoId);
                            toastManager.close(toast.id);
                          }}
                        >
                          Undo
                        </ToastAction>
                      )}
                      <ToastClose
                        aria-label="Close notification"
                        data-testid="workspace-toast-close"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </ToastClose>
                    </div>
                  </ToastContent>
                </ToastRoot>
              );
            }

            return (
              <ToastRoot
                key={toast.id}
                toast={toast}
                swipeDirection={["down", "left"]}
                data-canvas-hud="true"
                data-testid="workspace-info-toast"
              >
                <ToastContent className="items-start gap-2.5 p-3 [@media(max-height:460px)]:p-2.5">
                  <span
                    className={cn(
                      "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-md",
                      isHiddenError
                        ? "bg-destructive/15 text-destructive"
                        : "bg-muted text-muted-foreground"
                    )}
                    aria-hidden="true"
                  >
                    {isHiddenInfo ? (
                      <Lock className="size-3.5" />
                    ) : isHiddenError ? (
                      <AlertTriangle className="size-3.5" />
                    ) : (
                      <Info className="size-3.5" />
                    )}
                  </span>
                  <div className="grid min-w-0 flex-1 gap-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="grid min-w-0 gap-0.5">
                        {toast.title && <ToastTitle>{toast.title}</ToastTitle>}
                        {toast.description && (
                          <ToastDescription>{toast.description}</ToastDescription>
                        )}
                      </div>
                      <ToastClose
                        aria-label="Close notification"
                        data-testid="workspace-toast-close"
                        className="-mt-0.5 -mr-1"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </ToastClose>
                    </div>
                    {!isHiddenInfo && !isHiddenError && (
                      <div className="mt-1 flex items-center">
                        {kind === "created-under-filter" ? (
                          <ToastAction
                            type="button"
                            data-testid="workspace-toast-show-all-notes"
                            onClick={handleClearAllSearch}
                          >
                            <span>Show all notes</span>
                          </ToastAction>
                        ) : (
                          <ToastAction
                            type="button"
                            data-testid="workspace-toast-open-settings"
                            onClick={handleOpenSettingsToOffscreenPref}
                          >
                            <Settings className="size-3" aria-hidden="true" />
                            <span>Open Settings</span>
                          </ToastAction>
                        )}
                      </div>
                    )}
                  </div>
                </ToastContent>
              </ToastRoot>
            );
          })}
        </ToastViewport>
      </ToastPortal>

      {/* Backup download & restore dialog */}
      {backupService && (
        <NotesBackupDialog
          open={backupOpen}
          onOpenChange={setBackupOpen}
          provider={provider}
          backupService={backupService}
          records={snapshot.notes}
          finalFocus={() => {
            const el = backupReturnFocusRef.current;
            backupReturnFocusRef.current = null;
            return el?.isConnected ? el : settingsTriggerRef.current;
          }}
          onAfterRestore={
            onAfterRestore ??
            (async () => {
              onRefresh();
              return { ok: true, errorMessage: null };
            })
          }
        />
      )}
    </div>
  );
}
