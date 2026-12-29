"use client";

import * as React from "react";
import gsap from "gsap";
import { Draggable } from "gsap/Draggable";
import { useGSAP } from "@gsap/react";
import {
  AlertCircle,
  Calendar,
  Check,
  CircleOff,
  CirclePlus,
  Flag,
  GripHorizontal,
  Layers,
  ListTodo,
  Loader2,
  Lock,
  LockOpen,
  Minus,
  MoreHorizontal,
  MoveDiagonal2,
  Palette,
  Pencil,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  NOTE_COLORS,
  NOTE_LIMITS,
  NOTE_STATUSES,
  type NoteColor,
  type NoteStatus,
  type UpdateNoteRequest,
} from "@/lib/contracts/notes";
import type { NotesStorageProvider } from "@/lib/contracts/notes-storage";
import {
  WORLD_CENTER_X,
  WORLD_CENTER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  clampNoteToWorldBounds,
  getEffectiveNoteSize,
  getExpandNotePatch,
} from "@/lib/canvas-viewport";
import {
  formatCalendarDate,
  formatManilaTimestamp,
  getTodayManilaDate,
} from "@/lib/notes-client";
import {
  getSafeFieldErrorMessage,
  getSafeSaveErrorMessage,
  SAFE_VALIDATION_MESSAGES,
} from "@/lib/note-error-messages";
import {
  countCodePoints,
  getSafeNativeMaxLength,
} from "@/lib/note-text-limits";
import {
  extractNoteTags,
  type WorkspaceTagSummary,
} from "@/lib/note-search";
import {
  NOTE_CARD_ESTIMATED_HEIGHT,
  NOTE_CARD_WIDTH,
  type NoteRecord,
} from "@/lib/notes-store";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SaveStatus } from "@/components/shared/save-status";
import {
  BodyHashtagSuggestMenu,
  useBodyHashtagSuggest,
} from "./note-body-tag-suggest";
import { NoteColorPicker } from "./note-color-picker";
import { NoteDatePicker } from "./note-date-picker";
import { NotePriorityIcon } from "./note-priority-icon";
import { NoteStatusIcon } from "./note-status-icon";
import {
  NOTE_COLOR_THEMES,
  NOTE_PRIORITY_DISPLAY_ORDER,
  NOTE_PRIORITY_META,
  NOTE_STATUS_META,
  nextNoteStatus,
} from "./note-theme";
import { useCodePointInput } from "./use-code-point-input";

export type InlineDraftStatus = "idle" | "saving" | "invalid";

if (typeof window !== "undefined") {
  gsap.registerPlugin(Draggable, useGSAP);
}

export interface StickyNoteProps {
  record: NoteRecord;
  provider?: NotesStorageProvider;
  mode: "canvas" | "stack";
  isActive: boolean;
  reducedMotion: boolean;
  onFocusNote: (id: string) => void;
  onUpdate: (id: string, patch: UpdateNoteRequest) => void;
  onMoveEnd: (id: string, x: number, y: number) => void;
  onBringToFront: (id: string) => void;
  onRetry: (id: string) => void;
  onOpenEditor: (
    id: string,
    focusField?: "title" | "date" | "priority" | "checklist"
  ) => void;
  moveActionLabel?: string;
  moveActionDirection?: "to-hidden" | "to-main";
  onRequestMove?: (id: string) => void;
  onRequestDelete?: (id: string) => void;
  onRetryDelete?: (id: string) => void;
  onDismissDeleteError?: (id: string) => void;
  onRegisterDraftFlush?: (id: string, flush: (() => void) | null) => void;
  onDraftPendingChange?: (id: string, status: InlineDraftStatus) => void;
  onEditingChange?: (id: string, editing: boolean) => void;
  onClaimNoteGesture?: (id: string) => boolean;
  onReleaseNoteGesture?: (id: string) => void;
  isBackgroundGestureActive?: () => boolean;
  getCanvasZoom?: () => number;
  workspaceTags?: readonly WorkspaceTagSummary[];
  activeFilterTags?: readonly string[];
  onTagClick?: (tag: string) => void;
}

const DEBOUNCE_MS = 450;

const CLICKABLE_HEADER_SELECTOR =
  'button:not([data-drag-grip="true"]), input, textarea, select, a, [role="menuitem"], [data-clickable="true"]';

function isClickableHeaderTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(CLICKABLE_HEADER_SELECTOR));
}

export function StickyNote({
  record,
  provider,
  mode,
  isActive,
  reducedMotion,
  onFocusNote,
  onUpdate,
  onMoveEnd,
  onBringToFront,
  onRetry,
  onOpenEditor,
  moveActionLabel,
  moveActionDirection,
  onRequestMove,
  onRequestDelete,
  onRetryDelete,
  onDismissDeleteError,
  onRegisterDraftFlush,
  onDraftPendingChange,
  onEditingChange,
  onClaimNoteGesture,
  onReleaseNoteGesture,
  isBackgroundGestureActive,
  getCanvasZoom,
  workspaceTags,
  activeFilterTags,
  onTagClick,
}: StickyNoteProps) {
  const { note, syncStatus, error, deleteStatus, deleteError } = record;
  const isDeleting = deleteStatus === "deleting";
  const theme = NOTE_COLOR_THEMES[note.color];
  const statusMeta = note.status !== null ? NOTE_STATUS_META[note.status] : null;
  const priorityMeta =
    note.status !== null && note.priority !== null
      ? NOTE_PRIORITY_META[note.priority]
      : null;
  const formattedDate = note.date !== null ? formatCalendarDate(note.date) : "";
  const [datePopoverOpen, setDatePopoverOpen] = React.useState(false);

  // Outer cardRef owns ONLY x/y positioning (Draggable + canonical sync).
  // Inner innerRef owns decorative entrance & drag-lift scale animations so
  // scale/clearProps can never corrupt GSAP's x/y transform cache.
  const cardRef = React.useRef<HTMLElement | null>(null);
  const innerRef = React.useRef<HTMLDivElement | null>(null);
  const handleRef = React.useRef<HTMLDivElement | null>(null);
  const titleInputRef = React.useRef<HTMLInputElement | null>(null);
  const contentTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const draggableRef = React.useRef<Draggable | null>(null);
  const isDraggingRef = React.useRef(false);
  const claimedGestureRef = React.useRef(false);
  const dragCanceledRef = React.useRef(false);
  const [isDragging, setIsDragging] = React.useState(false);

  // Local live resize state (Canvas mode only; persists once on pointerup)
  const [resizeDraft, setResizeDraft] = React.useState<{
    width?: number;
    height?: number;
  } | null>(null);
  const [isResizing, setIsResizing] = React.useState(false);
  const resizeDraftRef = React.useRef<{
    width?: number;
    height?: number;
  } | null>(null);
  const resizeSessionRef = React.useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startWidth: number;
    startHeight: number;
    moved: boolean;
    widthMoved: boolean;
    heightMoved: boolean;
    target: HTMLButtonElement;
  } | null>(null);

  // Local text draft state keeps typing responsive without interrupting cursor
  const [titleDraft, setTitleDraft] = React.useState(note.title);
  const [contentDraft, setContentDraft] = React.useState(note.content);
  const titleDraftRef = React.useRef(note.title);
  const contentDraftRef = React.useRef(note.content);
  const titleTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const latestNoteRef = React.useRef({
    id: note.id,
    title: note.title,
    content: note.content,
    width: note.width,
    height: note.height,
    isMinimized: note.isMinimized,
    x: note.x,
    y: note.y,
    isDeleting,
  });

  // Keep latest callbacks in refs so Draggable and unmount flush never see stale closures
  const callbacksRef = React.useRef({
    onFocusNote,
    onUpdate,
    onMoveEnd,
    reducedMotion,
    onClaimNoteGesture,
    onReleaseNoteGesture,
    isBackgroundGestureActive,
    getCanvasZoom,
  });

  React.useLayoutEffect(() => {
    latestNoteRef.current = {
      id: note.id,
      title: note.title,
      content: note.content,
      width: note.width,
      height: note.height,
      isMinimized: note.isMinimized,
      x: note.x,
      y: note.y,
      isDeleting,
    };
    callbacksRef.current = {
      onFocusNote,
      onUpdate,
      onMoveEnd,
      reducedMotion,
      onClaimNoteGesture,
      onReleaseNoteGesture,
      isBackgroundGestureActive,
      getCanvasZoom,
    };
  }, [
    note.id,
    note.title,
    note.content,
    note.width,
    note.height,
    note.isMinimized,
    note.x,
    note.y,
    isDeleting,
    onFocusNote,
    onUpdate,
    onMoveEnd,
    reducedMotion,
    onClaimNoteGesture,
    onReleaseNoteGesture,
    isBackgroundGestureActive,
    getCanvasZoom,
  ]);

  // Flush any pending pre-queue debounced edits so remounts (e.g. Canvas<->List)
  // or opening the editor dialog never drop typed text.
  const flushPendingDrafts = React.useCallback(() => {
    if (latestNoteRef.current.isDeleting) {
      if (titleTimerRef.current) {
        clearTimeout(titleTimerRef.current);
        titleTimerRef.current = null;
      }
      if (contentTimerRef.current) {
        clearTimeout(contentTimerRef.current);
        contentTimerRef.current = null;
      }
      return;
    }

    const patch: UpdateNoteRequest = {};
    let hasChanges = false;

    if (titleTimerRef.current) {
      clearTimeout(titleTimerRef.current);
      titleTimerRef.current = null;
      if (titleDraftRef.current !== latestNoteRef.current.title) {
        patch.title = titleDraftRef.current;
        hasChanges = true;
      }
    }

    if (contentTimerRef.current) {
      clearTimeout(contentTimerRef.current);
      contentTimerRef.current = null;
      if (contentDraftRef.current !== latestNoteRef.current.content) {
        patch.content = contentDraftRef.current;
        hasChanges = true;
      }
    }

    if (hasChanges) {
      callbacksRef.current.onUpdate(latestNoteRef.current.id, patch);
    }
  }, []);

  React.useEffect(() => {
    if (!isDeleting) return;
    if (titleTimerRef.current) {
      clearTimeout(titleTimerRef.current);
      titleTimerRef.current = null;
    }
    if (contentTimerRef.current) {
      clearTimeout(contentTimerRef.current);
      contentTimerRef.current = null;
    }
  }, [isDeleting]);

  React.useEffect(() => {
    onRegisterDraftFlush?.(note.id, flushPendingDrafts);
    return () => {
      onRegisterDraftFlush?.(note.id, null);
    };
  }, [flushPendingDrafts, note.id, onRegisterDraftFlush]);

  React.useEffect(() => {
    return () => {
      flushPendingDrafts();
    };
  }, [flushPendingDrafts]);

  const openEditorWithFlush = React.useCallback(
    (focusField?: "title" | "date" | "priority" | "checklist") => {
      flushPendingDrafts();
      onOpenEditor(latestNoteRef.current.id, focusField);
    },
    [flushPendingDrafts, onOpenEditor]
  );

  const finishResize = React.useCallback((commit: boolean) => {
    const session = resizeSessionRef.current;
    if (!session) return;
    resizeSessionRef.current = null;

    try {
      if (session.target.hasPointerCapture(session.pointerId)) {
        session.target.releasePointerCapture(session.pointerId);
      }
    } catch {
      // Ignore synthetic/emulated pointer capture release errors
    }

    callbacksRef.current.onReleaseNoteGesture?.(latestNoteRef.current.id);
    const finalDraft = resizeDraftRef.current;
    resizeDraftRef.current = null;
    setResizeDraft(null);
    setIsResizing(false);

    if (commit && session.moved && finalDraft) {
      const patch: UpdateNoteRequest = {};
      if (
        session.widthMoved &&
        finalDraft.width !== undefined &&
        finalDraft.width !== session.startWidth &&
        finalDraft.width !== latestNoteRef.current.width
      ) {
        patch.width = finalDraft.width;
      }
      if (
        session.heightMoved &&
        finalDraft.height !== undefined &&
        finalDraft.height !== session.startHeight &&
        finalDraft.height !== latestNoteRef.current.height
      ) {
        patch.height = finalDraft.height;
      }
      if (Object.keys(patch).length > 0) {
        callbacksRef.current.onUpdate(latestNoteRef.current.id, patch);
      }
    }
  }, []);

  React.useEffect(() => {
    if (!isResizing) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finishResize(false);
      }
    };
    const handleWindowBlur = () => {
      finishResize(false);
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [finishResize, isResizing]);

  React.useEffect(() => {
    if (mode !== "canvas" || note.isMinimized || isDeleting) {
      finishResize(false);
    }
  }, [finishResize, isDeleting, mode, note.isMinimized]);

  React.useEffect(() => {
    return () => {
      finishResize(false);
    };
  }, [finishResize]);

  // After a minimized card expands on Canvas, measure its real rendered DOM bounds
  // (using Math.ceil to prevent 1px subpixel overflow) and re-check once syncStatus
  // settles in case the footer height changes between "saving" and "saved".
  const wasMinimizedRef = React.useRef(note.isMinimized);
  const expandedClampPendingRef = React.useRef(false);
  React.useLayoutEffect(() => {
    const wasMinimized = wasMinimizedRef.current;
    wasMinimizedRef.current = note.isMinimized;
    if (note.isMinimized || mode !== "canvas") {
      expandedClampPendingRef.current = false;
      return;
    }
    if (wasMinimized) {
      expandedClampPendingRef.current = true;
    }
    if (!expandedClampPendingRef.current) return;

    const cardEl = cardRef.current;
    if (!cardEl) return;
    const rawZoom = callbacksRef.current.getCanvasZoom?.() ?? 1;
    const safeZoom = Number.isFinite(rawZoom) && rawZoom > 0 ? rawZoom : 1;
    const rect = cardEl.getBoundingClientRect();
    const measuredWidth = Math.max(
      cardEl.offsetWidth,
      Math.ceil(rect.width / safeZoom)
    );
    const measuredHeight = Math.max(
      cardEl.offsetHeight,
      Math.ceil(rect.height / safeZoom)
    );
    const actualWidth =
      measuredWidth > 0
        ? measuredWidth
        : (latestNoteRef.current.width ?? NOTE_CARD_WIDTH);
    const actualHeight =
      measuredHeight > 0
        ? measuredHeight
        : (latestNoteRef.current.height ?? NOTE_CARD_ESTIMATED_HEIGHT);
    const clamped = clampNoteToWorldBounds(
      latestNoteRef.current.x,
      latestNoteRef.current.y,
      actualWidth,
      actualHeight
    );
    if (
      clamped.x < latestNoteRef.current.x ||
      clamped.y < latestNoteRef.current.y
    ) {
      gsap.set(cardEl, { x: clamped.x, y: clamped.y });
      draggableRef.current?.update(true);
      callbacksRef.current.onMoveEnd(
        latestNoteRef.current.id,
        clamped.x,
        clamped.y
      );
    } else if (syncStatus !== "saving") {
      expandedClampPendingRef.current = false;
    }
  }, [mode, note.isMinimized, syncStatus]);

  const handleToggleMinimized = React.useCallback(() => {
    if (latestNoteRef.current.isDeleting) return;
    if (!latestNoteRef.current.isMinimized) {
      finishResize(false);
      flushPendingDrafts();
      onEditingChange?.(latestNoteRef.current.id, false);
      callbacksRef.current.onUpdate(latestNoteRef.current.id, {
        isMinimized: true,
      });
    } else {
      callbacksRef.current.onUpdate(
        latestNoteRef.current.id,
        getExpandNotePatch(latestNoteRef.current)
      );
    }
  }, [finishResize, flushPendingDrafts, onEditingChange]);

  const handleResetSize = React.useCallback(() => {
    if (latestNoteRef.current.isDeleting) return;
    finishResize(false);
    if (
      latestNoteRef.current.width !== null ||
      latestNoteRef.current.height !== null
    ) {
      callbacksRef.current.onUpdate(latestNoteRef.current.id, {
        width: null,
        height: null,
      });
    }
  }, [finishResize]);

  const getResizeMaxBounds = React.useCallback(() => {
    const maxWidth = Math.min(
      NOTE_LIMITS.widthMax,
      Math.max(
        NOTE_LIMITS.widthMin,
        Math.floor(WORLD_WIDTH - latestNoteRef.current.x)
      )
    );
    const maxHeight = Math.min(
      NOTE_LIMITS.heightMax,
      Math.max(
        NOTE_LIMITS.heightMin,
        Math.floor(WORLD_HEIGHT - latestNoteRef.current.y)
      )
    );
    return { maxWidth, maxHeight };
  }, []);

  const handleResizePointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (isDeleting || mode !== "canvas" || note.isMinimized) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      // Ignore secondary pointers (e.g., a second touch finger) while a resize is active.
      if (resizeSessionRef.current) return;

      const claim = callbacksRef.current.onClaimNoteGesture;
      if (claim && !claim(latestNoteRef.current.id)) return;

      callbacksRef.current.onFocusNote(latestNoteRef.current.id);
      const startWidth =
        latestNoteRef.current.width ??
        Math.round(cardRef.current?.offsetWidth || NOTE_CARD_WIDTH);
      const startHeight =
        latestNoteRef.current.height ??
        Math.round(cardRef.current?.offsetHeight || NOTE_CARD_ESTIMATED_HEIGHT);

      resizeSessionRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startWidth,
        startHeight,
        moved: false,
        widthMoved: false,
        heightMoved: false,
        target: e.currentTarget,
      };
      setIsResizing(true);

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic/emulated events may not support pointer capture
      }
    },
    [isDeleting, mode, note.isMinimized]
  );

  const handleResizePointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const session = resizeSessionRef.current;
      if (!session || session.pointerId !== e.pointerId) return;
      e.stopPropagation();

      const dxClient = e.clientX - session.startClientX;
      const dyClient = e.clientY - session.startClientY;
      if (!session.widthMoved && Math.abs(dxClient) >= 1) {
        session.widthMoved = true;
      }
      if (!session.heightMoved && Math.abs(dyClient) >= 1) {
        session.heightMoved = true;
      }
      if (!session.moved && (session.widthMoved || session.heightMoved)) {
        session.moved = true;
      }
      if (!session.moved) return;

      const rawZoom = callbacksRef.current.getCanvasZoom?.() ?? 1;
      const safeZoom =
        Number.isFinite(rawZoom) && rawZoom > 0 ? rawZoom : 1;
      const dxWorld = dxClient / safeZoom;
      const dyWorld = dyClient / safeZoom;
      const { maxWidth, maxHeight } = getResizeMaxBounds();

      const nextWidth = session.widthMoved
        ? Math.min(
            maxWidth,
            Math.max(
              NOTE_LIMITS.widthMin,
              Math.round(session.startWidth + dxWorld)
            )
          )
        : undefined;
      const nextHeight = session.heightMoved
        ? Math.min(
            maxHeight,
            Math.max(
              NOTE_LIMITS.heightMin,
              Math.round(session.startHeight + dyWorld)
            )
          )
        : undefined;

      const prev = resizeDraftRef.current;
      if (prev && prev.width === nextWidth && prev.height === nextHeight) {
        return;
      }
      const next = { width: nextWidth, height: nextHeight };
      resizeDraftRef.current = next;
      setResizeDraft(next);
    },
    [getResizeMaxBounds]
  );

  const handleResizePointerUp = React.useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (resizeSessionRef.current?.pointerId !== e.pointerId) return;
      e.stopPropagation();
      finishResize(true);
    },
    [finishResize]
  );

  const handleResizePointerCancel = React.useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (resizeSessionRef.current?.pointerId !== e.pointerId) return;
      e.stopPropagation();
      finishResize(false);
    },
    [finishResize]
  );

  const handleResizeKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (isDeleting || mode !== "canvas" || note.isMinimized) return;

      if (e.key === "0" || e.key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        handleResetSize();
        return;
      }

      const step = e.shiftKey ? 60 : 20;
      const { maxWidth, maxHeight } = getResizeMaxBounds();

      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        const currentWidth =
          note.width ??
          Math.round(cardRef.current?.offsetWidth || NOTE_CARD_WIDTH);
        const delta = e.key === "ArrowRight" ? step : -step;
        const nextWidth = Math.min(
          maxWidth,
          Math.max(NOTE_LIMITS.widthMin, Math.round(currentWidth + delta))
        );
        if (nextWidth !== note.width) {
          onUpdate(note.id, { width: nextWidth });
        }
        return;
      }

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        const currentHeight =
          note.height ??
          Math.round(cardRef.current?.offsetHeight || NOTE_CARD_ESTIMATED_HEIGHT);
        const delta = e.key === "ArrowDown" ? step : -step;
        const nextHeight = Math.min(
          maxHeight,
          Math.max(NOTE_LIMITS.heightMin, Math.round(currentHeight + delta))
        );
        if (nextHeight !== note.height) {
          onUpdate(note.id, { height: nextHeight });
        }
      }
    },
    [
      getResizeMaxBounds,
      handleResetSize,
      isDeleting,
      mode,
      note.height,
      note.id,
      note.isMinimized,
      note.width,
      onUpdate,
    ]
  );

  // Subtle entrance animation on inner wrapper (mount only, respects prefers-reduced-motion)
  useGSAP(
    () => {
      if (!innerRef.current || callbacksRef.current.reducedMotion) return;
      gsap.fromTo(
        innerRef.current,
        { opacity: 0, scale: 0.96 },
        {
          opacity: 1,
          scale: 1,
          duration: 0.2,
          ease: "power2.out",
          clearProps: "opacity,scale",
        }
      );
    },
    { scope: innerRef, dependencies: [] }
  );

  // Sync canonical store coordinates to outer card transform without reverting on drag state changes
  React.useLayoutEffect(() => {
    const cardEl = cardRef.current;
    if (!cardEl) return;

    if (mode !== "canvas") {
      gsap.set(cardEl, { clearProps: "transform" });
      return;
    }

    if (isDraggingRef.current) return;
    gsap.set(cardEl, { x: note.x, y: note.y });
    draggableRef.current?.update(true);
  }, [mode, note.x, note.y]);

  // GSAP Draggable in canvas mode only (stack mode uses native touch scrolling)
  useGSAP(
    () => {
      if (mode !== "canvas" || !cardRef.current || !handleRef.current) return;

      const cardEl = cardRef.current;
      gsap.set(cardEl, {
        x: latestNoteRef.current.x,
        y: latestNoteRef.current.y,
      });

      const instances = Draggable.create(cardEl, {
        type: "x,y",
        trigger: handleRef.current,
        dragClickables: false,
        allowContextMenu: true,
        zIndexBoost: false,
        minimumMovement: 1,
        clickableTest: (element: Element) => {
          return isClickableHeaderTarget(element);
        },
        // Clamp live during user-driven drags using actual rendered note dimensions,
        // without ever silently relocating untouched legacy edge notes (e.g. 4096,4096).
        liveSnap: {
          x(value: number) {
            const width = cardEl.offsetWidth || NOTE_CARD_WIDTH;
            const maxX = Math.max(
              NOTE_LIMITS.coordinateMin,
              Math.floor(WORLD_WIDTH - width)
            );
            return Math.min(maxX, Math.max(NOTE_LIMITS.coordinateMin, value));
          },
          y(value: number) {
            const height = cardEl.offsetHeight || NOTE_CARD_ESTIMATED_HEIGHT;
            const maxY = Math.max(
              NOTE_LIMITS.coordinateMin,
              Math.floor(WORLD_HEIGHT - height)
            );
            return Math.min(maxY, Math.max(NOTE_LIMITS.coordinateMin, value));
          },
        },
        onPress(event: MouseEvent | TouchEvent | PointerEvent) {
          // Ignore secondary-button presses so right-clicking the header opens the
          // note context menu without claiming a drag gesture.
          if (event && "button" in event && event.button === 2) {
            claimedGestureRef.current = false;
            this.endDrag(event);
            return;
          }
          // GSAP Draggable still invokes onPress even when clickableTest returns true
          // (dragClickables: false). Never claim a drag gesture or stop native pointerdown
          // propagation on header controls, or React-delegated pointerdown handlers
          // (such as Base UI MenuTrigger's useClick) will miss pointerType and close
          // the menu on the subsequent click release.
          if (isClickableHeaderTarget(event?.target ?? null)) {
            claimedGestureRef.current = false;
            return;
          }
          if (latestNoteRef.current.isDeleting) {
            claimedGestureRef.current = false;
            this.endDrag(event);
            return;
          }
          const claim = callbacksRef.current.onClaimNoteGesture;
          if (claim && !claim(latestNoteRef.current.id)) {
            claimedGestureRef.current = false;
            this.endDrag(event);
            return;
          }
          claimedGestureRef.current = true;
          dragCanceledRef.current = false;
          callbacksRef.current.onFocusNote(latestNoteRef.current.id);
        },
        onRelease() {
          if (!isDraggingRef.current && claimedGestureRef.current) {
            claimedGestureRef.current = false;
            callbacksRef.current.onReleaseNoteGesture?.(latestNoteRef.current.id);
          }
        },
        onDragStart() {
          isDraggingRef.current = true;
          setIsDragging(true);

          if (!callbacksRef.current.reducedMotion && innerRef.current) {
            gsap.to(innerRef.current, {
              scale: 1.02,
              duration: 0.14,
              ease: "power2.out",
            });
          }
        },
        onDragEnd(event: MouseEvent | TouchEvent | PointerEvent) {
          isDraggingRef.current = false;
          setIsDragging(false);

          if (claimedGestureRef.current) {
            claimedGestureRef.current = false;
            callbacksRef.current.onReleaseNoteGesture?.(latestNoteRef.current.id);
          }

          if (!callbacksRef.current.reducedMotion && innerRef.current) {
            gsap.to(innerRef.current, {
              scale: 1,
              duration: 0.18,
              ease: "power2.out",
              clearProps: "scale",
            });
          }

          const eventType = (
            event?.type ??
            (this.pointerEvent as Event | undefined)?.type ??
            ""
          ).toLowerCase();
          const wasCanceled =
            dragCanceledRef.current || eventType.includes("cancel");
          dragCanceledRef.current = false;

          if (wasCanceled) {
            gsap.set(cardEl, {
              x: latestNoteRef.current.x,
              y: latestNoteRef.current.y,
            });
            this.update(true);
            return;
          }

          const width = cardEl.offsetWidth || NOTE_CARD_WIDTH;
          const height = cardEl.offsetHeight || NOTE_CARD_ESTIMATED_HEIGHT;
          const clamped = clampNoteToWorldBounds(this.x, this.y, width, height);

          gsap.set(cardEl, { x: clamped.x, y: clamped.y });
          this.update(true);

          callbacksRef.current.onMoveEnd(
            latestNoteRef.current.id,
            clamped.x,
            clamped.y
          );
        },
      });

      draggableRef.current = instances[0] ?? null;

      return () => {
        dragCanceledRef.current = true;
        isDraggingRef.current = false;
        if (claimedGestureRef.current) {
          claimedGestureRef.current = false;
          callbacksRef.current.onReleaseNoteGesture?.(latestNoteRef.current.id);
        }
        draggableRef.current = null;
        for (const instance of instances) {
          instance.kill();
        }
      };
    },
    { scope: cardRef, dependencies: [mode, note.id] }
  );

  const applyTitleDraftChange = React.useCallback((next: string, composing: boolean) => {
    setTitleDraft(next);
    titleDraftRef.current = next;
    if (titleTimerRef.current) {
      clearTimeout(titleTimerRef.current);
      titleTimerRef.current = null;
    }
    if (composing || next === latestNoteRef.current.title) {
      return;
    }
    titleTimerRef.current = setTimeout(() => {
      titleTimerRef.current = null;
      if (titleDraftRef.current !== latestNoteRef.current.title) {
        callbacksRef.current.onUpdate(latestNoteRef.current.id, {
          title: titleDraftRef.current,
        });
      }
    }, DEBOUNCE_MS);
  }, []);

  const applyContentDraftChange = React.useCallback((next: string, composing: boolean) => {
    setContentDraft(next);
    contentDraftRef.current = next;
    if (contentTimerRef.current) {
      clearTimeout(contentTimerRef.current);
      contentTimerRef.current = null;
    }
    if (composing || next === latestNoteRef.current.content) {
      return;
    }
    contentTimerRef.current = setTimeout(() => {
      contentTimerRef.current = null;
      if (contentDraftRef.current !== latestNoteRef.current.content) {
        callbacksRef.current.onUpdate(latestNoteRef.current.id, {
          content: contentDraftRef.current,
        });
      }
    }, DEBOUNCE_MS);
  }, []);

  const titleInputHandlers = useCodePointInput({
    ref: titleInputRef,
    value: titleDraft,
    maxCodePoints: NOTE_LIMITS.titleLength,
    singleLine: true,
    onValueChange: applyTitleDraftChange,
  });

  const contentTextareaHandlers = useCodePointInput({
    ref: contentTextareaRef,
    value: contentDraft,
    maxCodePoints: NOTE_LIMITS.contentLength,
    singleLine: false,
    onValueChange: applyContentDraftChange,
  });

  const handleApplyBodyTagValue = React.useCallback(
    (nextValue: string) => {
      applyContentDraftChange(nextValue, false);
    },
    [applyContentDraftChange]
  );

  const bodyTagSuggest = useBodyHashtagSuggest({
    textareaRef: contentTextareaRef,
    value: contentDraft,
    workspaceTags,
    disabled: isDeleting,
    onApplyValue: handleApplyBodyTagValue,
  });

  const extractedTags = React.useMemo(
    () => extractNoteTags(contentDraft),
    [contentDraft]
  );

  const composingTitle = titleInputHandlers.isComposingRef;
  const composingContent = contentTextareaHandlers.isComposingRef;

  // Focus alone is not a local edit. Follow confirmed cross-tab changes unless
  // this field has a queued draft or an active composition.
  React.useLayoutEffect(() => {
    if (!composingTitle.current && !titleTimerRef.current) {
      titleDraftRef.current = note.title;
      setTitleDraft(note.title);
    }
  }, [composingTitle, note.title]);

  React.useLayoutEffect(() => {
    if (!composingContent.current && !contentTimerRef.current) {
      contentDraftRef.current = note.content;
      setContentDraft(note.content);
    }
  }, [composingContent, note.content]);

  const getActualDimensions = () => {
    const fallback = getEffectiveNoteSize(note);
    return {
      width: cardRef.current?.offsetWidth || fallback.width,
      height: cardRef.current?.offsetHeight || fallback.height,
    };
  };

  const handleMoveToWorldCenter = () => {
    const { width, height } = getActualDimensions();
    const centered = clampNoteToWorldBounds(
      WORLD_CENTER_X - width / 2,
      WORLD_CENTER_Y - height / 2,
      width,
      height
    );
    onMoveEnd(note.id, centered.x, centered.y);
  };

  const handleHandleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isDeleting) return;
    if (mode !== "canvas") {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openEditorWithFlush();
      }
      return;
    }

    const { width, height } = getActualDimensions();
    const step = e.shiftKey ? 80 : 24;
    let nextX = note.x;
    let nextY = note.y;
    let handled = true;

    switch (e.key) {
      case "ArrowLeft": {
        const clamped = clampNoteToWorldBounds(note.x - step, note.y, width, height);
        nextX = clamped.x;
        nextY = clamped.y;
        break;
      }
      case "ArrowRight": {
        const clamped = clampNoteToWorldBounds(note.x + step, note.y, width, height);
        nextX = clamped.x;
        nextY = clamped.y;
        break;
      }
      case "ArrowUp": {
        const clamped = clampNoteToWorldBounds(note.x, note.y - step, width, height);
        nextX = clamped.x;
        nextY = clamped.y;
        break;
      }
      case "ArrowDown": {
        const clamped = clampNoteToWorldBounds(note.x, note.y + step, width, height);
        nextX = clamped.x;
        nextY = clamped.y;
        break;
      }
      case "Home": {
        const centered = clampNoteToWorldBounds(
          WORLD_CENTER_X - width / 2,
          WORLD_CENTER_Y - height / 2,
          width,
          height
        );
        nextX = centered.x;
        nextY = centered.y;
        break;
      }
      case "Enter":
      case " ":
        e.preventDefault();
        openEditorWithFlush();
        return;
      default:
        handled = false;
    }

    if (handled) {
      e.preventDefault();
      if (nextX !== note.x || nextY !== note.y) {
        onMoveEnd(note.id, nextX, nextY);
      }
    }
  };

  const titleEdited = titleDraft !== note.title;
  const contentEdited = contentDraft !== note.content;
  const hasPendingDraft = !isDeleting && (titleEdited || contentEdited);

  const titleTooLong = countCodePoints(titleDraft) > NOTE_LIMITS.titleLength;
  const contentTooLong = countCodePoints(contentDraft) > NOTE_LIMITS.contentLength;
  const titleInvalidChars = !titleDraft.isWellFormed() || titleDraft.includes("\0");
  const contentInvalidChars = !contentDraft.isWellFormed() || contentDraft.includes("\0");

  const titleDraftInvalid =
    (titleTooLong || titleInvalidChars) && (!record.isPersisted || titleEdited);
  const contentDraftInvalid =
    (contentTooLong || contentInvalidChars) && (!record.isPersisted || contentEdited);

  const titleFieldError = titleDraftInvalid
    ? titleInvalidChars
      ? SAFE_VALIDATION_MESSAGES.titleInvalidText
      : SAFE_VALIDATION_MESSAGES.titleLength
    : !titleEdited
      ? getSafeFieldErrorMessage("title", error, titleDraft)
      : null;

  const contentFieldError = contentDraftInvalid
    ? contentInvalidChars
      ? SAFE_VALIDATION_MESSAGES.contentInvalidText
      : SAFE_VALIDATION_MESSAGES.contentLength
    : !contentEdited
      ? getSafeFieldErrorMessage("content", error, contentDraft)
      : null;

  const priorityFieldError = getSafeFieldErrorMessage("priority", error);
  const dateFieldError = getSafeFieldErrorMessage("date", error);
  const checklistFieldError = getSafeFieldErrorMessage("checklist", error);
  const widthFieldError = getSafeFieldErrorMessage("width", error);
  const heightFieldError = getSafeFieldErrorMessage("height", error);
  const fieldCorrectionMessage =
    titleFieldError ??
    contentFieldError ??
    priorityFieldError ??
    dateFieldError ??
    checklistFieldError ??
    widthFieldError ??
    heightFieldError ??
    null;

  const draftPendingStatus: InlineDraftStatus = isDeleting
    ? "idle"
    : titleDraftInvalid || contentDraftInvalid
      ? "invalid"
      : hasPendingDraft
        ? "saving"
        : "idle";

  React.useLayoutEffect(() => {
    onDraftPendingChange?.(note.id, draftPendingStatus);
  }, [draftPendingStatus, note.id, onDraftPendingChange]);

  React.useEffect(() => {
    return () => {
      onDraftPendingChange?.(note.id, "idle");
      onEditingChange?.(note.id, false);
    };
  }, [note.id, onDraftPendingChange, onEditingChange]);

  const pointerDownInsideCardRef = React.useRef(false);

  const isFocusWithinCardOrPortal = React.useCallback((target: EventTarget | null) => {
    if (target === titleInputRef.current || target === contentTextareaRef.current) {
      return true;
    }
    if (target instanceof Node && cardRef.current?.contains(target)) {
      return true;
    }
    if (target instanceof Element) {
      return Boolean(
        target.closest(
          '[data-testid="body-tag-suggestions"], [data-slot="context-menu-content"], [data-slot="context-menu-sub-content"], [data-slot="dropdown-menu-content"], [data-slot="popover-content"]'
        )
      );
    }
    return false;
  }, []);

  const handleCardPointerDownCapture = React.useCallback(() => {
    pointerDownInsideCardRef.current = true;
    const handlePointerEnd = () => {
      window.removeEventListener("pointerup", handlePointerEnd, true);
      window.removeEventListener("pointercancel", handlePointerEnd, true);
      // Wait past the click dispatch so same-card controls (e.g. Edit button) complete first.
      requestAnimationFrame(() => {
        pointerDownInsideCardRef.current = false;
        if (!isFocusWithinCardOrPortal(document.activeElement)) {
          onEditingChange?.(note.id, false);
        }
      });
    };
    window.addEventListener("pointerup", handlePointerEnd, true);
    window.addEventListener("pointercancel", handlePointerEnd, true);
  }, [isFocusWithinCardOrPortal, note.id, onEditingChange]);

  const handleInlineFieldFocus = React.useCallback(() => {
    onFocusNote(note.id);
    onEditingChange?.(note.id, true);
  }, [note.id, onEditingChange, onFocusNote]);

  const handleInlineFieldBlur = React.useCallback(
    (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (pointerDownInsideCardRef.current) return;
      if (!isFocusWithinCardOrPortal(event.relatedTarget)) {
        onEditingChange?.(note.id, false);
      }
    },
    [isFocusWithinCardOrPortal, note.id, onEditingChange]
  );

  const handleCardBlur = React.useCallback(
    (event: React.FocusEvent<HTMLElement>) => {
      if (pointerDownInsideCardRef.current) return;
      if (!isFocusWithinCardOrPortal(event.relatedTarget)) {
        onEditingChange?.(note.id, false);
      }
    },
    [isFocusWithinCardOrPortal, note.id, onEditingChange]
  );

  const effectiveSyncStatus =
    draftPendingStatus === "invalid"
      ? "error"
      : draftPendingStatus === "saving"
        ? "saving"
        : syncStatus;

  const footerErrorMessage =
    draftPendingStatus === "invalid"
      ? (fieldCorrectionMessage ?? SAFE_VALIDATION_MESSAGES.generic)
      : getSafeSaveErrorMessage(error, provider);

  const handleFooterRetry = React.useCallback(() => {
    flushPendingDrafts();
    onRetry(latestNoteRef.current.id);
  }, [flushPendingDrafts, onRetry]);

  const effectiveWidth = resizeDraft?.width ?? note.width ?? NOTE_CARD_WIDTH;
  const reportedHeight = resizeDraft?.height ?? note.height ?? "auto";
  const explicitCanvasHeight =
    mode === "canvas" && !note.isMinimized
      ? (resizeDraft?.height ?? note.height)
      : null;
  const hasCustomSize = note.width !== null || note.height !== null;
  const minimizedTitle = note.title.trim() || "Untitled note";

  return (
    <article
      ref={cardRef}
      data-note-id={note.id}
      data-note-color={note.color}
      data-note-has-status={note.status !== null ? "true" : "false"}
      data-note-priority={priorityMeta?.id}
      data-note-date={note.date ?? undefined}
      data-note-minimized={note.isMinimized ? "true" : "false"}
      data-note-width={effectiveWidth}
      data-note-height={reportedHeight}
      data-dragging={isDragging ? "true" : "false"}
      data-resizing={isResizing ? "true" : "false"}
      data-delete-status={deleteStatus}
      aria-label={note.title.trim() ? `Note: ${note.title}` : "Untitled note"}
      aria-busy={isDeleting || undefined}
      onBlur={handleCardBlur}
      onPointerDownCapture={handleCardPointerDownCapture}
      onPointerDown={() => {
        if (callbacksRef.current.isBackgroundGestureActive?.()) return;
        onFocusNote(note.id);
      }}
      className={cn(
        "group/note select-none",
        mode === "canvas" ? "absolute top-0 left-0" : "relative w-full"
      )}
      style={{
        width: mode === "canvas" ? `${effectiveWidth}px` : undefined,
        height:
          explicitCanvasHeight !== null
            ? `${explicitCanvasHeight}px`
            : undefined,
        zIndex:
          mode === "canvas"
            ? isDragging || isResizing
              ? note.zIndex + 1000
              : note.zIndex
            : undefined,
      }}
    >
      <div
        ref={innerRef}
        className={cn(
          "flex flex-col rounded-xl border transition-shadow",
          explicitCanvasHeight !== null && "h-full",
          isDeleting && "opacity-75",
          isActive
            ? "ring-2 ring-zinc-900/35 dark:ring-white/55 ring-offset-2 ring-offset-[var(--workspace-bg)]"
            : "hover:ring-1 hover:ring-zinc-900/18 dark:hover:ring-white/25"
        )}
        style={{
          backgroundColor: note.isMinimized ? theme.headerVar : theme.bgVar,
          borderColor: theme.borderVar,
          color: theme.inkVar,
          boxShadow: isDragging
            ? "var(--note-shadow-dragging)"
            : isActive
              ? "var(--note-shadow-active)"
              : "var(--note-shadow)",
        }}
      >
        {/* Compact desktop-window header / drag handle */}
        <div
          ref={handleRef}
          data-drag-handle="true"
          className={cn(
            "flex shrink-0 items-center justify-between gap-1.5 px-2.5 py-2",
            note.isMinimized
              ? deleteStatus === "error"
                ? "rounded-t-[var(--note-inner-radius)] border-b"
                : "rounded-[var(--note-inner-radius)]"
              : "rounded-t-[var(--note-inner-radius)] border-b",
            mode === "canvas" ? "cursor-grab active:cursor-grabbing touch-none" : ""
          )}
          style={{
            backgroundColor: theme.headerVar,
            borderColor: theme.borderVar,
          }}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              data-drag-grip={mode === "canvas" ? "true" : undefined}
              onKeyDown={handleHandleKeyDown}
              onClick={(e) => {
                e.stopPropagation();
                e.currentTarget.focus();
                onFocusNote(note.id);
                if (mode === "stack") {
                  openEditorWithFlush();
                }
              }}
              aria-label={
                mode === "canvas"
                  ? `Move note ${note.title || "Untitled"}. Use arrow keys to nudge, Enter to edit.`
                  : `Open note ${note.title || "Untitled"} editor`
              }
              title={
                mode === "canvas"
                  ? "Drag to move, or focus and use arrow keys (Shift for larger steps)"
                  : "Open note editor"
              }
              className={cn(
                "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-black/55 hover:bg-black/8 hover:text-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50",
                mode === "canvas" && "cursor-grab active:cursor-grabbing"
              )}
            >
              <GripHorizontal className="size-3.5" aria-hidden="true" />
            </button>

            {note.isMinimized ? (
              <span
                data-testid="note-minimized-title"
                title={minimizedTitle}
                className={cn(
                  "min-w-0 flex-1 truncate text-[13px] font-semibold tracking-[-0.01em]",
                  note.status === "done" && "line-through"
                )}
                style={{ color: theme.inkVar }}
              >
                {minimizedTitle}
              </span>
            ) : note.status !== null && statusMeta ? (
              <button
                type="button"
                data-clickable="true"
                data-note-status={note.status}
                disabled={isDeleting}
                onClick={(e) => {
                  e.stopPropagation();
                  if (note.status !== null) {
                    onUpdate(note.id, { status: nextNoteStatus(note.status) });
                  }
                }}
                title={`Status: ${statusMeta.label}. Click to cycle status.`}
                aria-label={`Status: ${statusMeta.label}. Activate to change status.`}
                className="inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-black/8 active:bg-black/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                style={{ color: theme.inkVar }}
              >
                <NoteStatusIcon
                  status={note.status}
                  className="size-3.5 shrink-0"
                  checkColor={theme.headerVar}
                />
                <span className="truncate">{statusMeta.label}</span>
              </button>
            ) : (
              <button
                type="button"
                data-clickable="true"
                data-testid="note-add-status-chip"
                disabled={isDeleting}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate(note.id, { status: "todo" });
                }}
                title="Add task status"
                aria-label="Add task status"
                className="inline-flex min-w-0 items-center gap-1 rounded-md border border-dashed border-black/22 bg-transparent px-1.5 py-0.5 text-[11px] font-medium leading-tight transition-colors hover:border-black/32 hover:bg-black/[0.06] active:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                style={{ color: theme.mutedVar }}
              >
                <CirclePlus
                  className="size-3 shrink-0"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span className="truncate">Add status</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {note.isMinimized ? (
              <>
                {isDeleting && (
                  <span
                    role="status"
                    aria-live="polite"
                    aria-label="Deleting note"
                    className="inline-flex size-6 items-center justify-center text-[#7F2121]"
                  >
                    <Loader2
                      className="size-3.5 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  </span>
                )}
                {!isDeleting && effectiveSyncStatus === "error" && (
                  <button
                    type="button"
                    data-clickable="true"
                    data-testid="note-minimized-error-button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (draftPendingStatus !== "invalid") {
                        handleFooterRetry();
                      } else {
                        handleToggleMinimized();
                      }
                    }}
                    title={footerErrorMessage}
                    aria-label={`Not saved: ${footerErrorMessage}`}
                    className="inline-flex size-6 items-center justify-center rounded-md text-[#7F2121] hover:bg-[#7F2121]/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7F2121]/50"
                  >
                    <AlertCircle className="size-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  data-clickable="true"
                  data-testid="note-expand-button"
                  disabled={isDeleting}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleMinimized();
                  }}
                  aria-label="Expand note"
                  title="Expand note"
                  className="inline-flex size-6 items-center justify-center rounded-md text-black/65 hover:bg-black/8 hover:text-black/95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                >
                  <Square className="size-3" strokeWidth={2} aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <Popover>
                  <PopoverTrigger
                    render={
                      <button
                        type="button"
                        data-clickable="true"
                        disabled={isDeleting}
                        aria-label="Change note color"
                        title="Change color"
                        className="inline-flex size-6 items-center justify-center rounded-md text-black/60 hover:bg-black/8 hover:text-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                      />
                    }
                  >
                    <Palette className="size-3.5" aria-hidden="true" />
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    className="w-auto p-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <NoteColorPicker
                      value={note.color}
                      onChange={(color: NoteColor) => {
                        if (color !== note.color) {
                          onUpdate(note.id, { color });
                        }
                      }}
                      size="sm"
                    />
                  </PopoverContent>
                </Popover>

                <button
                  type="button"
                  data-clickable="true"
                  disabled={isDeleting}
                  onClick={(e) => {
                    e.stopPropagation();
                    openEditorWithFlush();
                  }}
                  aria-label="Edit note details and position"
                  title="Edit details & position"
                  className="inline-flex size-6 items-center justify-center rounded-md text-black/60 hover:bg-black/8 hover:text-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-clickable="true"
                  data-testid="note-minimize-button"
                  disabled={isDeleting}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleMinimized();
                  }}
                  aria-label="Minimize note"
                  title="Minimize note"
                  className="inline-flex size-6 items-center justify-center rounded-md text-black/60 hover:bg-black/8 hover:text-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                >
                  <Minus className="size-3.5" aria-hidden="true" />
                </button>
              </>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    data-clickable="true"
                    disabled={isDeleting}
                    aria-label="More note actions"
                    title="More actions"
                    className="inline-flex size-6 items-center justify-center rounded-md text-black/60 hover:bg-black/8 hover:text-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                  />
                }
              >
                <MoreHorizontal className="size-3.5" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={() => openEditorWithFlush()} disabled={isDeleting}>
                    <Pencil className="size-3.5" />
                    Edit note
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => openEditorWithFlush("checklist")}
                    disabled={isDeleting}
                  >
                    <ListTodo className="size-3.5" />
                    {note.checklist.length > 0 ? "Edit checklist…" : "Add checklist…"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleToggleMinimized} disabled={isDeleting}>
                    {note.isMinimized ? (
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
                  </DropdownMenuItem>
                  {hasCustomSize && (
                    <DropdownMenuItem onClick={handleResetSize} disabled={isDeleting}>
                      <RotateCcw className="size-3.5" />
                      Reset size
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => onBringToFront(note.id)} disabled={isDeleting}>
                    <Layers className="size-3.5" />
                    Bring to front
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleMoveToWorldCenter} disabled={isDeleting}>
                    <RotateCcw className="size-3.5" />
                    Move to center
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Status</DropdownMenuLabel>
                  {NOTE_STATUSES.map((statusId: NoteStatus) => (
                    <DropdownMenuItem
                      key={statusId}
                      disabled={isDeleting}
                      onClick={() => {
                        if (statusId !== note.status) {
                          onUpdate(note.id, { status: statusId });
                        }
                      }}
                    >
                      <NoteStatusIcon
                        status={statusId}
                        className="size-3.5"
                        checkColor="var(--popover)"
                      />
                      <span className="flex-1">{NOTE_STATUS_META[statusId].label}</span>
                      {note.status === statusId && (
                        <span className="text-xs text-muted-foreground">Active</span>
                      )}
                    </DropdownMenuItem>
                  ))}
                  {note.status !== null && (
                    <DropdownMenuItem
                      disabled={isDeleting}
                      onClick={() => onUpdate(note.id, { status: null })}
                    >
                      <CircleOff className="size-3.5" />
                      <span className="flex-1">Remove task status</span>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
                {note.status !== null && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Priority</DropdownMenuLabel>
                      {NOTE_PRIORITY_DISPLAY_ORDER.map((priorityId) => (
                        <DropdownMenuItem
                          key={priorityId}
                          disabled={isDeleting}
                          onClick={() => {
                            if (priorityId !== note.priority) {
                              onUpdate(note.id, { priority: priorityId });
                            }
                          }}
                        >
                          <NotePriorityIcon
                            priority={priorityId}
                            className="size-3.5"
                          />
                          <span className="flex-1">{NOTE_PRIORITY_META[priorityId].label}</span>
                          {note.priority === priorityId && (
                            <span className="text-xs text-muted-foreground">Active</span>
                          )}
                        </DropdownMenuItem>
                      ))}
                      {note.priority !== null && (
                        <DropdownMenuItem
                          disabled={isDeleting}
                          onClick={() => onUpdate(note.id, { priority: null })}
                        >
                          <X className="size-3.5" />
                          <span className="flex-1">Clear priority</span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Date</DropdownMenuLabel>
                  <DropdownMenuItem
                    disabled={isDeleting}
                    onClick={() => openEditorWithFlush("date")}
                  >
                    <Calendar className="size-3.5" />
                    <span className="flex-1">{note.date ? "Edit date…" : "Set date…"}</span>
                  </DropdownMenuItem>
                  {note.date !== getTodayManilaDate() && (
                    <DropdownMenuItem
                      disabled={isDeleting}
                      onClick={() => onUpdate(note.id, { date: getTodayManilaDate() })}
                    >
                      <Calendar className="size-3.5" />
                      <span className="flex-1">Set to today</span>
                    </DropdownMenuItem>
                  )}
                  {note.date !== null && (
                    <DropdownMenuItem
                      disabled={isDeleting}
                      onClick={() => onUpdate(note.id, { date: null })}
                    >
                      <X className="size-3.5" />
                      <span className="flex-1">Clear date</span>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Color</DropdownMenuLabel>
                  {NOTE_COLORS.map((colorId) => (
                    <DropdownMenuItem
                      key={colorId}
                      disabled={isDeleting}
                      onClick={() => {
                        if (colorId !== note.color) {
                          onUpdate(note.id, { color: colorId });
                        }
                      }}
                    >
                      <span
                        className="size-3 rounded-full border border-black/20 dark:border-white/20"
                        style={{ backgroundColor: NOTE_COLOR_THEMES[colorId].swatch }}
                        aria-hidden="true"
                      />
                      <span className="flex-1">{NOTE_COLOR_THEMES[colorId].label}</span>
                      {note.color === colorId && (
                        <span className="text-xs text-muted-foreground">Active</span>
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
                {onRequestMove && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuItem
                        disabled={isDeleting}
                        data-testid={
                          moveActionDirection === "to-main"
                            ? "note-menu-move-to-main"
                            : "note-menu-move-to-hidden"
                        }
                        onClick={() => {
                          flushPendingDrafts();
                          onRequestMove(note.id);
                        }}
                      >
                        {moveActionDirection === "to-main" ? (
                          <LockOpen className="size-3.5" />
                        ) : (
                          <Lock className="size-3.5" />
                        )}
                        {moveActionLabel ?? "Move to Hidden notes…"}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </>
                )}
                {onRequestDelete && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={isDeleting}
                        onClick={() => onRequestDelete(note.id)}
                      >
                        <Trash2 className="size-3.5" />
                        Delete note…
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {note.isMinimized ? (
          deleteStatus === "error" && (
            <div
              role="alert"
              aria-live="assertive"
              data-testid="note-delete-error"
              data-clickable="true"
              className="flex flex-col gap-1.5 rounded-b-[var(--note-inner-radius)] bg-red-950/12 px-2.5 py-1.5 text-[11px] font-medium text-red-950"
            >
              <div className="flex items-start gap-1.5">
                <AlertCircle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  Could not delete note: {deleteError?.message ?? "Try again."}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {onRetryDelete && (
                  <button
                    type="button"
                    data-clickable="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRetryDelete(note.id);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-red-950/15 px-1.5 py-0.5 text-[11px] font-semibold text-red-950 hover:bg-red-950/22 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-900/50"
                  >
                    <RotateCw className="size-2.5" aria-hidden="true" />
                    Retry delete
                  </button>
                )}
                {onDismissDeleteError && (
                  <button
                    type="button"
                    data-clickable="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDismissDeleteError(note.id);
                    }}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-red-950/80 hover:bg-black/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-900/50"
                  >
                    <X className="size-2.5" aria-hidden="true" />
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          )
        ) : (
          <>
        {/* Inline editable content area (never initiates drag) */}
        <div
          data-clickable="true"
          className={cn(
            "flex flex-1 flex-col gap-1.5 px-3 pt-2.5 pb-2 select-text",
            explicitCanvasHeight !== null && "min-h-0",
            explicitCanvasHeight !== null &&
              !bodyTagSuggest.isOpen &&
              "note-scrollbar overflow-y-auto overscroll-contain"
          )}
          style={
            explicitCanvasHeight !== null
              ? ({ "--note-scrollbar-ink": theme.inkVar } as React.CSSProperties)
              : undefined
          }
        >
          <input
            ref={titleInputRef}
            type="text"
            value={titleDraft}
            maxLength={getSafeNativeMaxLength(NOTE_LIMITS.titleLength)}
            data-max-code-points={NOTE_LIMITS.titleLength}
            disabled={isDeleting}
            onChange={titleInputHandlers.handleChange}
            onPaste={titleInputHandlers.handlePaste}
            onCompositionStart={titleInputHandlers.handleCompositionStart}
            onCompositionEnd={titleInputHandlers.handleCompositionEnd}
            onFocus={handleInlineFieldFocus}
            onBlur={(e) => {
              flushPendingDrafts();
              handleInlineFieldBlur(e);
            }}
            placeholder="Untitled note"
            aria-label="Note title"
            aria-invalid={Boolean(titleFieldError)}
            className={cn(
              "w-full shrink-0 bg-transparent text-sm font-semibold tracking-[-0.01em] placeholder:text-black/38 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35 rounded px-1 -mx-1 py-0.5 disabled:opacity-60",
              note.status === "done" && "line-through opacity-70"
            )}
            style={{ color: theme.inkVar }}
          />

          <div
            className={cn(
              "relative",
              explicitCanvasHeight !== null &&
                (note.checklist.length > 0
                  ? "flex min-h-[28px] shrink-0 flex-col"
                  : "flex min-h-[28px] flex-1 flex-col")
            )}
          >
            <textarea
              ref={contentTextareaRef}
              value={contentDraft}
              maxLength={getSafeNativeMaxLength(NOTE_LIMITS.contentLength)}
              data-max-code-points={NOTE_LIMITS.contentLength}
              disabled={isDeleting}
              onChange={(e) => {
                contentTextareaHandlers.handleChange(e);
                bodyTagSuggest.syncFromElement(
                  e.currentTarget,
                  e.currentTarget.value,
                  (e.nativeEvent as InputEvent).inputType
                );
              }}
              onKeyDown={bodyTagSuggest.handleKeyDown}
              onKeyUp={(e) => {
                if (
                  e.key !== "ArrowDown" &&
                  e.key !== "ArrowUp" &&
                  e.key !== "Enter" &&
                  e.key !== "Escape" &&
                  e.key !== "Tab"
                ) {
                  bodyTagSuggest.syncFromElement(e.currentTarget);
                }
              }}
              onClick={(e) => bodyTagSuggest.syncFromElement(e.currentTarget)}
              onPaste={contentTextareaHandlers.handlePaste}
              onCompositionStart={(e) => {
                contentTextareaHandlers.handleCompositionStart(e);
                bodyTagSuggest.handleCompositionStart();
              }}
              onCompositionEnd={(e) => {
                contentTextareaHandlers.handleCompositionEnd(e);
                bodyTagSuggest.handleCompositionEnd(e.currentTarget);
              }}
              onFocus={handleInlineFieldFocus}
              onBlur={(e) => {
                bodyTagSuggest.close();
                flushPendingDrafts();
                handleInlineFieldBlur(e);
              }}
              placeholder="Jot down a task or thought…"
              aria-label="Note content"
              aria-invalid={Boolean(contentFieldError)}
              rows={
                explicitCanvasHeight !== null
                  ? note.checklist.length > 0
                    ? 2
                    : 1
                  : note.checklist.length > 0
                    ? 2
                    : 4
              }
              className={cn(
                "note-scrollbar w-full resize-none overflow-y-auto overscroll-contain touch-pan-y break-words bg-transparent text-[13px] leading-relaxed placeholder:text-[var(--note-muted)] placeholder:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35 rounded px-1 -mx-1 py-0.5 disabled:opacity-60",
                explicitCanvasHeight !== null
                  ? note.checklist.length > 0
                    ? "min-h-[28px] max-h-[120px]"
                    : "min-h-[28px] flex-1"
                  : note.checklist.length > 0
                    ? "min-h-[44px]"
                    : "min-h-[96px]"
              )}
              style={
                {
                  color: theme.inkVar,
                  "--note-muted": theme.mutedVar,
                  "--note-scrollbar-ink": theme.inkVar,
                } as React.CSSProperties
              }
            />
            <BodyHashtagSuggestMenu
              open={bodyTagSuggest.isOpen}
              suggestions={bodyTagSuggest.suggestions}
              activeIndex={bodyTagSuggest.activeIndex}
              onHoverIndex={bodyTagSuggest.setActiveIndex}
              onSelect={bodyTagSuggest.selectTag}
            />
          </div>

          {extractedTags.length > 0 && (
            <div
              data-testid="note-tag-chips"
              data-clickable="true"
              className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 pt-0.5"
            >
              {extractedTags.map((tag) => {
                const isFiltered = activeFilterTags?.includes(tag) ?? false;
                return (
                  <button
                    key={tag}
                    type="button"
                    data-clickable="true"
                    data-testid="note-tag-chip"
                    data-note-tag={tag}
                    data-active={isFiltered ? "true" : "false"}
                    disabled={isDeleting}
                    aria-pressed={isFiltered}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTagClick?.(tag);
                    }}
                    title={
                      isFiltered
                        ? `Remove #${tag} filter`
                        : `Filter notes by #${tag}`
                    }
                    className={cn(
                      "inline-flex items-center rounded px-0.5 py-0.5 text-[12px] font-medium leading-tight underline decoration-current/60 underline-offset-2 transition-colors hover:bg-black/8 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50",
                      isFiltered && "bg-black/12 px-1.5 font-semibold no-underline"
                    )}
                    style={{ color: theme.inkVar }}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          )}

          {note.checklist.length > 0 && (
            <div
              data-testid="note-checklist"
              data-clickable="true"
              className={cn(
                "note-scrollbar flex flex-col gap-1 overflow-y-auto overscroll-contain touch-pan-y py-0.5 pr-0.5",
                explicitCanvasHeight !== null
                  ? "min-h-[28px] flex-1"
                  : "max-h-[156px]"
              )}
              style={
                {
                  "--note-scrollbar-ink": theme.inkVar,
                } as React.CSSProperties
              }
            >
              {note.checklist.map((item) => (
                <div
                  key={item.id}
                  data-testid="note-checklist-item"
                  data-item-id={item.id}
                  data-checked={item.checked ? "true" : "false"}
                  data-clickable="true"
                  className="min-w-0"
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.checked}
                    data-clickable="true"
                    data-testid="note-checklist-checkbox"
                    disabled={isDeleting}
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextChecklist = note.checklist.map((entry) =>
                        entry.id === item.id
                          ? { ...entry, checked: !entry.checked }
                          : entry
                      );
                      onUpdate(note.id, { checklist: nextChecklist });
                    }}
                    className="flex w-full items-start gap-2 rounded px-1 py-0.5 text-left transition-colors hover:bg-black/[0.06] active:bg-black/[0.10] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-[2px] inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border-[1.5px] transition-colors"
                      style={{
                        borderColor: theme.inkVar,
                        color: theme.inkVar,
                      }}
                    >
                      {item.checked && (
                        <Check className="size-3" strokeWidth={2.75} aria-hidden="true" />
                      )}
                    </span>
                    <span
                      data-testid="note-checklist-text"
                      className={cn(
                        "min-w-0 flex-1 whitespace-pre-wrap break-words text-[13px] leading-snug",
                        item.checked && "line-through"
                      )}
                      style={{
                        color: item.checked ? theme.mutedVar : theme.inkVar,
                      }}
                    >
                      {item.text}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          )}

          <div
            data-testid="note-metadata-chips"
            data-clickable="true"
            className="flex shrink-0 flex-wrap items-center gap-1.5 pt-0.5"
          >
            {note.status !== null && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    priorityMeta ? (
                      <button
                        type="button"
                        data-clickable="true"
                        data-testid="note-priority-badge"
                        data-priority={priorityMeta.id}
                        disabled={isDeleting}
                        onClick={(e) => e.stopPropagation()}
                        title={`Priority: ${priorityMeta.label}. Click to change priority.`}
                        aria-label={`Priority: ${priorityMeta.label}. Activate to change priority.`}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] leading-tight transition-colors hover:bg-black/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50",
                          priorityMeta.cardChipClassName
                        )}
                        style={{
                          color:
                            priorityMeta.tone === "muted"
                              ? theme.mutedVar
                              : theme.inkVar,
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        data-clickable="true"
                        data-testid="note-add-priority-chip"
                        disabled={isDeleting}
                        onClick={(e) => e.stopPropagation()}
                        title="Add priority"
                        aria-label="Add priority"
                        className="inline-flex items-center gap-1 rounded-md border border-dashed border-black/22 bg-transparent px-1.5 py-0.5 text-[11px] font-medium leading-tight transition-colors hover:border-black/32 hover:bg-black/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                        style={{ color: theme.mutedVar }}
                      />
                    )
                  }
                >
                  {priorityMeta ? (
                    <>
                      <NotePriorityIcon priority={priorityMeta.id} className="size-3" />
                      <span>{priorityMeta.label}</span>
                    </>
                  ) : (
                    <>
                      <Flag
                        className="size-3 shrink-0"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      <span>Add priority</span>
                    </>
                  )}
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-40"
                  data-testid="note-priority-menu"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <DropdownMenuGroup>
                    {NOTE_PRIORITY_DISPLAY_ORDER.map((priorityId) => (
                      <DropdownMenuItem
                        key={priorityId}
                        disabled={isDeleting}
                        onClick={() => {
                          if (priorityId !== note.priority) {
                            onUpdate(note.id, { priority: priorityId });
                          }
                        }}
                      >
                        <NotePriorityIcon
                          priority={priorityId}
                          className="size-3.5"
                        />
                        <span className="flex-1">
                          {NOTE_PRIORITY_META[priorityId].label}
                        </span>
                        {note.priority === priorityId && (
                          <Check
                            className="size-3.5 text-muted-foreground"
                            aria-hidden="true"
                          />
                        )}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                  {note.priority !== null && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuItem
                          disabled={isDeleting}
                          onClick={() => onUpdate(note.id, { priority: null })}
                        >
                          <X className="size-3.5" />
                          <span>Clear priority</span>
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <NoteDatePicker
              value={note.date}
              onChange={(nextDate) => {
                if (nextDate !== note.date) {
                  onUpdate(note.id, { date: nextDate });
                }
              }}
              disabled={isDeleting}
              align="start"
              open={datePopoverOpen}
              onOpenChange={setDatePopoverOpen}
              trigger={
                formattedDate && note.date ? (
                  <button
                    type="button"
                    data-clickable="true"
                    data-testid="note-date-badge"
                    data-date={note.date}
                    disabled={isDeleting}
                    onClick={(e) => e.stopPropagation()}
                    title={`Date: ${formattedDate}. Click to edit date.`}
                    aria-label={`Date: ${formattedDate}. Activate to edit date.`}
                    className="inline-flex items-center gap-1 rounded-md border border-black/16 bg-black/[0.05] px-1.5 py-0.5 text-[11px] font-medium leading-tight transition-colors hover:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                    style={{ color: theme.inkVar }}
                  />
                ) : (
                  <button
                    type="button"
                    data-clickable="true"
                    data-testid="note-add-date-chip"
                    disabled={isDeleting}
                    onClick={(e) => e.stopPropagation()}
                    title="Add date"
                    aria-label="Add date"
                    className="inline-flex items-center gap-1 rounded-md border border-dashed border-black/22 bg-transparent px-1.5 py-0.5 text-[11px] font-medium leading-tight transition-colors hover:border-black/32 hover:bg-black/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
                    style={{ color: theme.mutedVar }}
                  />
                )
              }
            >
              <Calendar className="size-3 shrink-0" aria-hidden="true" />
              <span>{formattedDate || "Add date"}</span>
            </NoteDatePicker>
          </div>

          {deleteStatus === "error" && (
            <div
              role="alert"
              aria-live="assertive"
              data-testid="note-delete-error"
              className="flex flex-col gap-1.5 rounded-md border border-red-900/25 bg-red-950/12 px-2 py-1.5 text-[11px] font-medium text-red-950"
            >
              <div className="flex items-start gap-1.5">
                <AlertCircle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  Could not delete note: {deleteError?.message ?? "Try again."}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {onRetryDelete && (
                  <button
                    type="button"
                    data-clickable="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRetryDelete(note.id);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-red-950/15 px-1.5 py-0.5 text-[11px] font-semibold text-red-950 hover:bg-red-950/22 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-900/50"
                  >
                    <RotateCw className="size-2.5" aria-hidden="true" />
                    Retry delete
                  </button>
                )}
                {onDismissDeleteError && (
                  <button
                    type="button"
                    data-clickable="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDismissDeleteError(note.id);
                    }}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-red-950/80 hover:bg-black/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-900/50"
                  >
                    <X className="size-2.5" aria-hidden="true" />
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          )}

          {fieldCorrectionMessage && (
            <p
              role="alert"
              data-testid="note-field-validation"
              className="rounded-md bg-[#8C2626]/10 px-2 py-1 text-[11px] font-medium text-[#7F2121]"
            >
              {fieldCorrectionMessage}
            </p>
          )}
        </div>

        {/* Compact footer with truthful save status, timestamp & canvas resize handle */}
        <div
          className="flex shrink-0 items-center justify-between gap-2 rounded-b-[var(--note-inner-radius)] px-3 py-2 text-[11px]"
          style={{ color: theme.mutedVar }}
        >
          <div className="min-w-0 flex items-center gap-1.5">
            {isDeleting ? (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7F2121]"
              >
                <Loader2
                  className="size-3 shrink-0 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                <span>Deleting…</span>
              </span>
            ) : effectiveSyncStatus !== "idle" ? (
              <SaveStatus
                status={effectiveSyncStatus}
                errorMessage={footerErrorMessage}
                onRetry={
                  effectiveSyncStatus === "error" && draftPendingStatus !== "invalid"
                    ? handleFooterRetry
                    : undefined
                }
                tone="note"
              />
            ) : (
              <span className="truncate">
                {formatManilaTimestamp(note.updatedAt)}
              </span>
            )}
          </div>

          {mode === "canvas" && (
            <button
              type="button"
              data-testid="note-resize-handle"
              data-clickable="true"
              disabled={isDeleting}
              onPointerDown={handleResizePointerDown}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerCancel}
              onLostPointerCapture={handleResizePointerCancel}
              onDoubleClick={(e) => {
                e.stopPropagation();
                handleResetSize();
              }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={handleResizeKeyDown}
              aria-label="Resize note. Drag corner or use arrow keys to resize, Shift for larger steps, 0 to reset size."
              title="Drag corner to resize, double-click to reset size"
              className="inline-flex size-[26px] -mr-1.5 -my-1.5 shrink-0 items-center justify-center rounded-md text-black/45 transition-colors hover:bg-black/8 hover:text-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 cursor-nwse-resize touch-none disabled:cursor-default disabled:opacity-40"
            >
              <MoveDiagonal2 className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
          </>
        )}
      </div>
    </article>
  );
}
