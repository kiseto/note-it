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
  Layers,
  LayoutGrid,
  List,
  Loader2,
  LocateFixed,
  Minus,
  Moon,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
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
import { getTodayManilaDate } from "@/lib/notes-client";
import {
  formatAggregateSaveErrorMessage,
  SAFE_VALIDATION_MESSAGES,
} from "@/lib/note-error-messages";
import { SaveStatus } from "@/components/shared/save-status";
import { StickyNote, type InlineDraftStatus } from "./sticky-note";
import { EmptyWorkspace } from "./empty-workspace";
import { NoteCreationToolbar } from "./note-creation-toolbar";
import { shouldSuppressChromeContextMenu } from "./note-creation-toolbar-state";
import { NoteDeleteDialog } from "./note-delete-dialog";
import { NoteEditorDialog } from "./note-editor-dialog";
import { TextEditContextMenu } from "./text-edit-context-menu";
import { WorkspaceBrandLogo } from "./workspace-brand-logo";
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

export interface NoteCanvasProps {
  snapshot: NotesWorkspaceSnapshot;
  lastSettledBoardStatus?: "ready" | "unavailable";
  provider?: NotesStorageProvider;
  backupService?: NotesBackupService;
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

function shouldDeferWheelToTextarea(event: WheelEvent): boolean {
  if (event.ctrlKey || event.metaKey) return false;
  const target = event.target;
  if (!(target instanceof HTMLTextAreaElement)) return false;
  return (
    target.scrollHeight > target.clientHeight + 1 ||
    target.scrollWidth > target.clientWidth + 1
  );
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
  lastSettledBoardStatus = "ready",
  provider = "indexeddb",
  backupService,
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
  const viewportRef = React.useRef<HTMLDivElement | null>(null);
  const coordIndicatorRef = React.useRef<HTMLDivElement | null>(null);
  const coordXRef = React.useRef<HTMLSpanElement | null>(null);
  const coordYRef = React.useRef<HTMLSpanElement | null>(null);
  const coordModeRef = React.useRef<"pointer" | "center">("center");
  const lastDesktopPointerLocalRef = React.useRef<Point2D | null>(null);

  const [viewport, setViewport] = React.useState<ViewportSize>(DEFAULT_VIEWPORT);
  const [camera, setCamera] = React.useState<CanvasCamera>(() =>
    createCenteredCamera(DEFAULT_VIEWPORT, { x: WORLD_CENTER_X, y: WORLD_CENTER_Y }, DEFAULT_ZOOM)
  );
  const cameraRef = React.useRef<CanvasCamera>(camera);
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
  const toastManager = useToastManager();

  const [deleteConfirmNoteId, setDeleteConfirmNoteId] = React.useState<string | null>(null);
  const [deleteConfirmedNotice, setDeleteConfirmedNotice] = React.useState<string | null>(null);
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

  const [userViewOverride, setUserViewOverride] = React.useState<"canvas" | "stack" | null>(
    null
  );
  const reducedMotion = React.useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );
  const [nextColorIndex, setNextColorIndex] = React.useState(0);
  const [editingSession, setEditingSession] = React.useState<{
    id: string;
    focusField?: "title" | "date" | "priority";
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
        setCamera(
          createCenteredCamera(next, { x: WORLD_CENTER_X, y: WORLD_CENTER_Y }, DEFAULT_ZOOM)
        );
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
      if (shouldDeferWheelToTextarea(event)) return;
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
  }, [camera, canNavigateCanvas, viewport, writeCoordIndicator]);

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

  const switchViewMode = React.useCallback((nextMode: "canvas" | "stack") => {
    setContextMenu(null);
    setUserViewOverride(nextMode);
  }, []);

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

  const notesList = React.useMemo(
    () => snapshot.notes.map((r) => r.note),
    [snapshot.notes]
  );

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

    const width = noteArticle.offsetWidth || NOTE_CARD_WIDTH;
    const height = noteArticle.offsetHeight || NOTE_CARD_ESTIMATED_HEIGHT;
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
    return getOffscreenNoteIdsForCamera(notesList, camera, viewport);
  }, [camera, notesList, viewMode, viewport]);

  const handleCreate = (explicitColor?: NoteColor, explicitPosition?: Point2D) => {
    const color = explicitColor ?? NOTE_COLORS[nextColorIndex % NOTE_COLORS.length];
    if (!explicitColor) {
      setNextColorIndex((prev) => (prev + 1) % NOTE_COLORS.length);
    }
    const pos = explicitPosition ?? getVisibleSpawnPosition(notesList, camera, viewport);
    onCreateNote({ color, x: pos.x, y: pos.y });
  };

  const handleMoveNoteToWorldCenter = (noteId: string) => {
    const noteEl = viewportRef.current?.querySelector<HTMLElement>(
      `article[data-note-id="${noteId}"]`
    );
    const width = noteEl?.offsetWidth || NOTE_CARD_WIDTH;
    const height = noteEl?.offsetHeight || NOTE_CARD_ESTIMATED_HEIGHT;
    const centered = clampNoteToWorldBounds(
      WORLD_CENTER_X - width / 2,
      WORLD_CENTER_Y - height / 2,
      width,
      height
    );
    onMoveEnd(noteId, centered.x, centered.y);
  };

  const handleOpenEditorForNote = React.useCallback(
    (noteId: string, focusField?: "title" | "date" | "priority") => {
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

  const worldCenter = getViewportWorldCenter(camera, viewport);
  const zoomPercent = Math.round(camera.zoom * 100);

  return (
    <div
      data-workspace-theme={workspaceTheme}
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
        className="sticky top-0 z-30 flex items-center justify-between gap-2 sm:gap-3 border-b px-3 sm:px-4 py-2.5 backdrop-blur-md"
        style={{
          backgroundColor: "var(--workspace-chrome)",
          borderColor: "var(--workspace-chrome-border)",
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-4">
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
              deletingCount === 0 &&
                !isRefreshingBoard &&
                workspaceSaveStatus === "idle" &&
                !deleteConfirmedNotice &&
                "hidden sm:block"
            )}
          />

          <div
            className="flex min-w-0 flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-0.5 text-xs text-muted-foreground"
            data-testid="navbar-save-status"
          >
            <span className="sr-only shrink-0 sm:not-sr-only">
              {snapshot.notes.length}{" "}
              {snapshot.notes.length === 1 ? "note" : "notes"}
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
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
              >
                <Check className="size-3 shrink-0" aria-hidden="true" />
                <span>{deleteConfirmedNotice}</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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
              <span className="sr-only sm:not-sr-only">Canvas</span>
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
              <span className="sr-only sm:not-sr-only">List</span>
            </button>
          </div>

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
                {backupService && (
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
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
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
            {snapshot.notes.map((record) => (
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
                onRequestDelete={onDeleteNote ? setDeleteConfirmNoteId : undefined}
                onRetryDelete={onRetryDeleteNote ? handleRetryDelete : undefined}
                onDismissDeleteError={onDismissDeleteError}
                onRegisterDraftFlush={registerDraftFlush}
                onDraftPendingChange={handleDraftPendingChange}
                onClaimNoteGesture={claimNoteGesture}
                onReleaseNoteGesture={releaseNoteGesture}
                isBackgroundGestureActive={isBackgroundGestureActive}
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

        {effectiveEmptyBoardStatus === "ready" && !hasNotes && (
          <EmptyWorkspace
            onCreate={() => handleCreate()}
            onRestore={backupService ? (e) => {
              backupReturnFocusRef.current = e.currentTarget;
              setBackupOpen(true);
            } : undefined}
          />
        )}

        {/* Populated workspace: Stack / narrow-screen list mode */}
        {snapshot.notes.length > 0 && viewMode === "stack" && (
          <div
            data-testid="note-stack-surface"
            className="mx-auto grid max-w-2xl grid-cols-1 gap-4 p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:grid-cols-2 sm:p-6 sm:pb-[calc(6rem+env(safe-area-inset-bottom,0px))]"
          >
            {snapshot.notes.map((record) => (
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
                onRequestDelete={onDeleteNote ? setDeleteConfirmNoteId : undefined}
                onRetryDelete={onRetryDeleteNote ? handleRetryDelete : undefined}
                onDismissDeleteError={onDismissDeleteError}
                onRegisterDraftFlush={registerDraftFlush}
                onDraftPendingChange={handleDraftPendingChange}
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
          {toastManager.toasts.map((toast) => (
            <ToastRoot
              key={toast.id}
              toast={toast}
              swipeDirection={["down", "left"]}
              data-canvas-hud="true"
              data-testid="workspace-info-toast"
            >
              <ToastContent className="items-start gap-2.5 p-3 [@media(max-height:460px)]:p-2.5">
                <span
                  className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
                  aria-hidden="true"
                >
                  <Info className="size-3.5" />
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
                  <div className="mt-1 flex items-center">
                    <ToastAction
                      type="button"
                      data-testid="workspace-toast-open-settings"
                      onClick={handleOpenSettingsToOffscreenPref}
                    >
                      <Settings className="size-3" aria-hidden="true" />
                      <span>Open Settings</span>
                    </ToastAction>
                  </div>
                </div>
              </ToastContent>
            </ToastRoot>
          ))}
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
