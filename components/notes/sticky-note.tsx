"use client";

import * as React from "react";
import gsap from "gsap";
import { Draggable } from "gsap/Draggable";
import { useGSAP } from "@gsap/react";
import {
  AlertCircle,
  GripHorizontal,
  Layers,
  Loader2,
  MoreHorizontal,
  Palette,
  Pencil,
  RotateCcw,
  RotateCw,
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
import {
  WORLD_CENTER_X,
  WORLD_CENTER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  clampNoteToWorldBounds,
} from "@/lib/canvas-viewport";
import { formatManilaTimestamp } from "@/lib/notes-client";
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
import { NoteColorPicker } from "./note-color-picker";
import { NoteStatusIcon } from "./note-status-icon";
import {
  NOTE_COLOR_THEMES,
  NOTE_STATUS_META,
  nextNoteStatus,
} from "./note-theme";

if (typeof window !== "undefined") {
  gsap.registerPlugin(Draggable, useGSAP);
}

export interface StickyNoteProps {
  record: NoteRecord;
  mode: "canvas" | "stack";
  isActive: boolean;
  reducedMotion: boolean;
  onFocusNote: (id: string) => void;
  onUpdate: (id: string, patch: UpdateNoteRequest) => void;
  onMoveEnd: (id: string, x: number, y: number) => void;
  onBringToFront: (id: string) => void;
  onRetry: (id: string) => void;
  onOpenEditor: (id: string) => void;
  onRequestDelete?: (id: string) => void;
  onRetryDelete?: (id: string) => void;
  onDismissDeleteError?: (id: string) => void;
  onRegisterDraftFlush?: (id: string, flush: (() => void) | null) => void;
  onClaimNoteGesture?: (id: string) => boolean;
  onReleaseNoteGesture?: (id: string) => void;
  isBackgroundGestureActive?: () => boolean;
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
  mode,
  isActive,
  reducedMotion,
  onFocusNote,
  onUpdate,
  onMoveEnd,
  onBringToFront,
  onRetry,
  onOpenEditor,
  onRequestDelete,
  onRetryDelete,
  onDismissDeleteError,
  onRegisterDraftFlush,
  onClaimNoteGesture,
  onReleaseNoteGesture,
  isBackgroundGestureActive,
}: StickyNoteProps) {
  const { note, syncStatus, error, deleteStatus, deleteError } = record;
  const isDeleting = deleteStatus === "deleting";
  const theme = NOTE_COLOR_THEMES[note.color];
  const statusMeta = NOTE_STATUS_META[note.status];

  // Outer cardRef owns ONLY x/y positioning (Draggable + canonical sync).
  // Inner innerRef owns decorative entrance & drag-lift scale animations so
  // scale/clearProps can never corrupt GSAP's x/y transform cache.
  const cardRef = React.useRef<HTMLElement | null>(null);
  const innerRef = React.useRef<HTMLDivElement | null>(null);
  const handleRef = React.useRef<HTMLDivElement | null>(null);
  const draggableRef = React.useRef<Draggable | null>(null);
  const isDraggingRef = React.useRef(false);
  const claimedGestureRef = React.useRef(false);
  const dragCanceledRef = React.useRef(false);
  const [isDragging, setIsDragging] = React.useState(false);

  // Local text draft state keeps typing responsive without interrupting cursor
  const [titleDraft, setTitleDraft] = React.useState(note.title);
  const [contentDraft, setContentDraft] = React.useState(note.content);
  const titleDraftRef = React.useRef(note.title);
  const contentDraftRef = React.useRef(note.content);
  const titleTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const isEditingTitleRef = React.useRef(false);
  const isEditingContentRef = React.useRef(false);

  const latestNoteRef = React.useRef({
    id: note.id,
    title: note.title,
    content: note.content,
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
  });

  React.useLayoutEffect(() => {
    latestNoteRef.current = {
      id: note.id,
      title: note.title,
      content: note.content,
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
    };
  }, [
    note.id,
    note.title,
    note.content,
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
  ]);

  // Sync from store when not actively editing that input (e.g. edited via dialog or refreshed)
  React.useEffect(() => {
    if (!isEditingTitleRef.current && !titleTimerRef.current) {
      setTitleDraft(note.title);
      titleDraftRef.current = note.title;
    }
  }, [note.title]);

  React.useEffect(() => {
    if (!isEditingContentRef.current && !contentTimerRef.current) {
      setContentDraft(note.content);
      contentDraftRef.current = note.content;
    }
  }, [note.content]);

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

  const openEditorWithFlush = React.useCallback(() => {
    flushPendingDrafts();
    onOpenEditor(latestNoteRef.current.id);
  }, [flushPendingDrafts, onOpenEditor]);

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

  const commitTitle = React.useCallback(
    (nextValue: string) => {
      if (titleTimerRef.current) {
        clearTimeout(titleTimerRef.current);
        titleTimerRef.current = null;
      }
      if (nextValue !== note.title) {
        onUpdate(note.id, { title: nextValue });
      }
    },
    [note.id, note.title, onUpdate]
  );

  const commitContent = React.useCallback(
    (nextValue: string) => {
      if (contentTimerRef.current) {
        clearTimeout(contentTimerRef.current);
        contentTimerRef.current = null;
      }
      if (nextValue !== note.content) {
        onUpdate(note.id, { content: nextValue });
      }
    },
    [note.id, note.content, onUpdate]
  );

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setTitleDraft(next);
    titleDraftRef.current = next;
    if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
    titleTimerRef.current = setTimeout(() => {
      titleTimerRef.current = null;
      callbacksRef.current.onUpdate(latestNoteRef.current.id, { title: next });
    }, DEBOUNCE_MS);
  };

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    setContentDraft(next);
    contentDraftRef.current = next;
    if (contentTimerRef.current) clearTimeout(contentTimerRef.current);
    contentTimerRef.current = setTimeout(() => {
      contentTimerRef.current = null;
      callbacksRef.current.onUpdate(latestNoteRef.current.id, { content: next });
    }, DEBOUNCE_MS);
  };

  const getActualDimensions = () => ({
    width: cardRef.current?.offsetWidth || NOTE_CARD_WIDTH,
    height: cardRef.current?.offsetHeight || NOTE_CARD_ESTIMATED_HEIGHT,
  });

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

  const titleTooLong = titleDraft.length > NOTE_LIMITS.titleLength;
  const contentTooLong = contentDraft.length > NOTE_LIMITS.contentLength;
  const validationMessage =
    (titleTooLong
      ? `Title must be ${NOTE_LIMITS.titleLength} characters or fewer.`
      : contentTooLong
        ? `Note must be ${NOTE_LIMITS.contentLength.toLocaleString()} characters or fewer.`
        : error?.message) ?? null;

  return (
    <article
      ref={cardRef}
      data-note-id={note.id}
      data-note-color={note.color}
      data-dragging={isDragging ? "true" : "false"}
      data-delete-status={deleteStatus}
      aria-label={note.title.trim() ? `Note: ${note.title}` : "Untitled note"}
      aria-busy={isDeleting || undefined}
      onPointerDown={() => {
        if (callbacksRef.current.isBackgroundGestureActive?.()) return;
        onFocusNote(note.id);
      }}
      className={cn(
        "group/note select-none",
        mode === "canvas" ? "absolute top-0 left-0" : "relative w-full"
      )}
      style={{
        width: mode === "canvas" ? `${NOTE_CARD_WIDTH}px` : undefined,
        zIndex: mode === "canvas" ? (isDragging ? note.zIndex + 1000 : note.zIndex) : undefined,
      }}
    >
      <div
        ref={innerRef}
        className={cn(
          "flex flex-col rounded-xl border transition-shadow",
          isDeleting && "opacity-75",
          isActive
            ? "ring-2 ring-white/55 ring-offset-2 ring-offset-[var(--workspace-bg)]"
            : "hover:ring-1 hover:ring-white/25"
        )}
        style={{
          backgroundColor: theme.bgVar,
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
            "flex items-center justify-between gap-1.5 rounded-t-[var(--note-inner-radius)] border-b px-2.5 py-2",
            mode === "canvas" ? "cursor-grab active:cursor-grabbing touch-none" : ""
          )}
          style={{
            backgroundColor: theme.headerVar,
            borderColor: theme.borderVar,
          }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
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

            <button
              type="button"
              data-clickable="true"
              data-note-status={note.status}
              disabled={isDeleting}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate(note.id, { status: nextNoteStatus(note.status) });
              }}
              title={`Status: ${statusMeta.label}. Click to cycle status.`}
              aria-label={`Status: ${statusMeta.label}. Activate to change status.`}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-black/8 active:bg-black/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 disabled:opacity-50"
              style={{ color: theme.inkVar }}
            >
              <NoteStatusIcon
                status={note.status}
                className="size-3.5"
                checkColor={theme.headerVar}
              />
              <span>{statusMeta.label}</span>
            </button>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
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
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={openEditorWithFlush} disabled={isDeleting}>
                    <Pencil className="size-3.5" />
                    Edit note
                  </DropdownMenuItem>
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
                        className="size-3 rounded-full border border-white/20"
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

        {/* Inline editable content area (never initiates drag) */}
        <div
          data-clickable="true"
          className="flex flex-1 flex-col gap-1.5 px-3 pt-2.5 pb-2 select-text"
        >
          <input
            type="text"
            value={titleDraft}
            disabled={isDeleting}
            onChange={handleTitleChange}
            onFocus={() => {
              isEditingTitleRef.current = true;
              onFocusNote(note.id);
            }}
            onBlur={() => {
              isEditingTitleRef.current = false;
              commitTitle(titleDraft);
            }}
            placeholder="Untitled note"
            aria-label="Note title"
            aria-invalid={titleTooLong || Boolean(error?.fieldErrors?.title)}
            className={cn(
              "w-full bg-transparent text-sm font-semibold tracking-[-0.01em] placeholder:text-black/38 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35 rounded px-1 -mx-1 py-0.5 disabled:opacity-60",
              note.status === "done" && "line-through opacity-70"
            )}
            style={{ color: theme.inkVar }}
          />

          <textarea
            value={contentDraft}
            disabled={isDeleting}
            onChange={handleContentChange}
            onFocus={() => {
              isEditingContentRef.current = true;
              onFocusNote(note.id);
            }}
            onBlur={() => {
              isEditingContentRef.current = false;
              commitContent(contentDraft);
            }}
            placeholder="Jot down a task or thought…"
            aria-label="Note content"
            aria-invalid={contentTooLong || Boolean(error?.fieldErrors?.content)}
            rows={4}
            className="note-scrollbar w-full min-h-[96px] resize-none overflow-y-auto overscroll-contain touch-pan-y break-words bg-transparent text-[13px] leading-relaxed placeholder:text-[var(--note-muted)] placeholder:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35 rounded px-1 -mx-1 py-0.5 disabled:opacity-60"
            style={
              {
                color: theme.inkVar,
                "--note-muted": theme.mutedVar,
                "--note-scrollbar-ink": theme.inkVar,
              } as React.CSSProperties
            }
          />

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

          {validationMessage && syncStatus === "error" && (
            <p
              role="alert"
              className="rounded-md bg-red-950/10 px-2 py-1 text-[11px] font-medium text-red-950"
            >
              {validationMessage}
            </p>
          )}
        </div>

        {/* Compact footer with truthful save status & timestamp */}
        <div
          className="flex items-center justify-between gap-2 rounded-b-[var(--note-inner-radius)] px-3 py-2 text-[11px]"
          style={{ color: theme.mutedVar }}
        >
          <div className="min-w-0 flex items-center gap-1.5">
            {isDeleting ? (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-red-950/80"
              >
                <Loader2
                  className="size-3 shrink-0 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                <span>Deleting…</span>
              </span>
            ) : syncStatus !== "idle" ? (
              <SaveStatus
                status={syncStatus}
                errorMessage={error?.message}
                onRetry={() => onRetry(note.id)}
                tone="note"
              />
            ) : (
              <span className="truncate">
                {formatManilaTimestamp(note.updatedAt)}
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
