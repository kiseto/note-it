"use client";

import * as React from "react";
import gsap from "gsap";
import { Draggable } from "gsap/Draggable";
import { useGSAP } from "@gsap/react";
import {
  GripHorizontal,
  Layers,
  MoreHorizontal,
  Palette,
  Pencil,
  RotateCcw,
} from "lucide-react";
import {
  NOTE_COLORS,
  NOTE_LIMITS,
  NOTE_STATUSES,
  type NoteColor,
  type NoteStatus,
  type UpdateNoteRequest,
} from "@/lib/contracts/notes";
import { clampCoordinate, formatManilaTimestamp } from "@/lib/notes-client";
import { NOTE_CARD_WIDTH, type NoteRecord } from "@/lib/notes-store";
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
  canvasBoundsRef: React.RefObject<HTMLDivElement | null>;
  onFocusNote: (id: string) => void;
  onUpdate: (id: string, patch: UpdateNoteRequest) => void;
  onMoveEnd: (id: string, x: number, y: number) => void;
  onBringToFront: (id: string) => void;
  onRetry: (id: string) => void;
  onOpenEditor: (id: string) => void;
}

const DEBOUNCE_MS = 450;

export function StickyNote({
  record,
  mode,
  isActive,
  reducedMotion,
  canvasBoundsRef,
  onFocusNote,
  onUpdate,
  onMoveEnd,
  onBringToFront,
  onRetry,
  onOpenEditor,
}: StickyNoteProps) {
  const { note, syncStatus, error } = record;
  const theme = NOTE_COLOR_THEMES[note.color];
  const statusMeta = NOTE_STATUS_META[note.status];

  const cardRef = React.useRef<HTMLElement | null>(null);
  const handleRef = React.useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);

  // Local text draft state keeps typing responsive without interrupting cursor
  const [titleDraft, setTitleDraft] = React.useState(note.title);
  const [contentDraft, setContentDraft] = React.useState(note.content);
  const titleTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const isEditingTitleRef = React.useRef(false);
  const isEditingContentRef = React.useRef(false);

  // Sync from store when not actively editing that input (e.g. edited via dialog or refreshed)
  React.useEffect(() => {
    if (!isEditingTitleRef.current) {
      setTitleDraft(note.title);
    }
  }, [note.title]);

  React.useEffect(() => {
    if (!isEditingContentRef.current) {
      setContentDraft(note.content);
    }
  }, [note.content]);

  // Clean up debounce timers on unmount
  React.useEffect(() => {
    return () => {
      if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
      if (contentTimerRef.current) clearTimeout(contentTimerRef.current);
    };
  }, []);

  // Keep latest callbacks in refs so Draggable does not recreate on every render
  const callbacksRef = React.useRef({
    onFocusNote,
    onMoveEnd,
    reducedMotion,
  });
  React.useEffect(() => {
    callbacksRef.current = { onFocusNote, onMoveEnd, reducedMotion };
  }, [onFocusNote, onMoveEnd, reducedMotion]);

  // Subtle entrance animation (mount only, respects prefers-reduced-motion)
  useGSAP(
    () => {
      if (!cardRef.current || callbacksRef.current.reducedMotion) return;
      gsap.fromTo(
        cardRef.current,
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
    { scope: cardRef, dependencies: [] }
  );

  // Keep GSAP x/y transform synchronized with canonical store coordinates in canvas mode
  useGSAP(
    () => {
      if (mode !== "canvas" || !cardRef.current || isDragging) return;
      gsap.set(cardRef.current, { x: note.x, y: note.y });
    },
    { scope: cardRef, dependencies: [mode, note.x, note.y, isDragging] }
  );

  // GSAP Draggable in canvas mode only (stack mode uses native touch scrolling)
  useGSAP(
    () => {
      if (mode !== "canvas" || !cardRef.current || !handleRef.current) return;

      const cardEl = cardRef.current;
      gsap.set(cardEl, { x: note.x, y: note.y });

      const instances = Draggable.create(cardEl, {
        type: "x,y",
        trigger: handleRef.current,
        dragClickables: false,
        clickableTest: (element: Element) => {
          return Boolean(
            element.closest(
              'button, input, textarea, select, a, [role="menuitem"], [data-clickable="true"]'
            )
          );
        },
        bounds: {
          minX: NOTE_LIMITS.coordinateMin,
          maxX: NOTE_LIMITS.coordinateMax,
          minY: NOTE_LIMITS.coordinateMin,
          maxY: NOTE_LIMITS.coordinateMax,
        },
        onPress() {
          callbacksRef.current.onFocusNote(note.id);
        },
        onDragStart() {
          setIsDragging(true);
          if (!callbacksRef.current.reducedMotion) {
            gsap.to(cardEl, {
              scale: 1.02,
              duration: 0.14,
              ease: "power2.out",
            });
          }
        },
        onDragEnd() {
          setIsDragging(false);
          const finalX = clampCoordinate(this.x);
          const finalY = clampCoordinate(this.y);
          gsap.set(cardEl, { x: finalX, y: finalY });

          if (!callbacksRef.current.reducedMotion) {
            gsap.to(cardEl, {
              scale: 1,
              duration: 0.18,
              ease: "power2.out",
            });
          }

          callbacksRef.current.onMoveEnd(note.id, finalX, finalY);
        },
      });

      return () => {
        for (const instance of instances) {
          instance.kill();
        }
      };
    },
    { scope: cardRef, dependencies: [mode, note.id, canvasBoundsRef] }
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
    if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
    titleTimerRef.current = setTimeout(() => {
      onUpdate(note.id, { title: next });
    }, DEBOUNCE_MS);
  };

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    setContentDraft(next);
    if (contentTimerRef.current) clearTimeout(contentTimerRef.current);
    contentTimerRef.current = setTimeout(() => {
      onUpdate(note.id, { content: next });
    }, DEBOUNCE_MS);
  };

  const handleHandleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (mode !== "canvas") {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onOpenEditor(note.id);
      }
      return;
    }

    const step = e.shiftKey ? 80 : 24;
    let nextX = note.x;
    let nextY = note.y;
    let handled = true;

    switch (e.key) {
      case "ArrowLeft":
        nextX = clampCoordinate(note.x - step);
        break;
      case "ArrowRight":
        nextX = clampCoordinate(note.x + step);
        break;
      case "ArrowUp":
        nextY = clampCoordinate(note.y - step);
        break;
      case "ArrowDown":
        nextY = clampCoordinate(note.y + step);
        break;
      case "Home":
        nextX = 28;
        nextY = 28;
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        onOpenEditor(note.id);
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
      aria-label={note.title.trim() ? `Note: ${note.title}` : "Untitled note"}
      onPointerDown={() => onFocusNote(note.id)}
      className={cn(
        "group/note flex flex-col rounded-xl border select-none transition-shadow",
        mode === "canvas" ? "absolute top-0 left-0" : "relative w-full",
        isActive
          ? "ring-2 ring-white/55 ring-offset-2 ring-offset-[var(--workspace-bg)]"
          : "hover:ring-1 hover:ring-white/25"
      )}
      style={{
        width: mode === "canvas" ? `${NOTE_CARD_WIDTH}px` : undefined,
        zIndex: mode === "canvas" ? (isDragging ? note.zIndex + 1000 : note.zIndex) : undefined,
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
          "flex items-center justify-between gap-1.5 rounded-t-[11px] border-b px-2.5 py-2",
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
            onKeyDown={handleHandleKeyDown}
            onClick={(e) => {
              e.stopPropagation();
              onFocusNote(note.id);
            }}
            aria-label={
              mode === "canvas"
                ? `Move note ${note.title || "Untitled"}. Use arrow keys to nudge, Enter to edit.`
                : `Open note ${note.title || "Untitled"} editor`
            }
            title={
              mode === "canvas"
                ? "Drag to move, or focus and use arrow keys (Shift for larger steps)"
                : "Press Enter to edit note"
            }
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-black/55 hover:bg-black/8 hover:text-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
          >
            <GripHorizontal className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-clickable="true"
            onClick={(e) => {
              e.stopPropagation();
              onUpdate(note.id, { status: nextNoteStatus(note.status) });
            }}
            title={`Status: ${statusMeta.label}. Click to cycle status.`}
            aria-label={`Status: ${statusMeta.label}. Activate to change status.`}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50",
              statusMeta.badgeClass
            )}
          >
            <span
              className={cn("size-1.5 rounded-full shrink-0", statusMeta.dotClass)}
              aria-hidden="true"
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
                  aria-label="Change note color"
                  title="Change color"
                  className="inline-flex size-6 items-center justify-center rounded-md text-black/60 hover:bg-black/8 hover:text-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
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
            onClick={(e) => {
              e.stopPropagation();
              onOpenEditor(note.id);
            }}
            aria-label="Edit note details and position"
            title="Edit details & position"
            className="inline-flex size-6 items-center justify-center rounded-md text-black/60 hover:bg-black/8 hover:text-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
          >
            <Pencil className="size-3.5" aria-hidden="true" />
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  data-clickable="true"
                  aria-label="More note actions"
                  title="More actions"
                  className="inline-flex size-6 items-center justify-center rounded-md text-black/60 hover:bg-black/8 hover:text-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
                />
              }
            >
              <MoreHorizontal className="size-3.5" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => onOpenEditor(note.id)}>
                  <Pencil className="size-3.5" />
                  Edit note
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onBringToFront(note.id)}>
                  <Layers className="size-3.5" />
                  Bring to front
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onMoveEnd(note.id, 32, 32)}
                >
                  <RotateCcw className="size-3.5" />
                  Reset to top-left
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Status</DropdownMenuLabel>
                {NOTE_STATUSES.map((statusId: NoteStatus) => (
                  <DropdownMenuItem
                    key={statusId}
                    onClick={() => {
                      if (statusId !== note.status) {
                        onUpdate(note.id, { status: statusId });
                      }
                    }}
                  >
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
            "w-full bg-transparent text-sm font-semibold tracking-[-0.01em] placeholder:text-black/38 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35 rounded px-1 -mx-1 py-0.5",
            note.status === "done" && "line-through opacity-70"
          )}
          style={{ color: theme.inkVar }}
        />

        <textarea
          value={contentDraft}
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
          className="w-full min-h-[96px] resize-none bg-transparent text-[13px] leading-relaxed placeholder:text-black/38 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35 rounded px-1 -mx-1 py-0.5"
          style={{ color: theme.inkVar }}
        />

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
        className="flex items-center justify-between gap-2 rounded-b-[11px] px-3 py-2 text-[11px]"
        style={{ color: theme.mutedVar }}
      >
        <div className="min-w-0 flex items-center gap-1.5">
          {syncStatus !== "idle" ? (
            <SaveStatus
              status={syncStatus}
              errorMessage={error?.message}
              onRetry={() => onRetry(note.id)}
              tone="note"
            />
          ) : (
            <span className="truncate opacity-80">
              {formatManilaTimestamp(note.updatedAt)}
            </span>
          )}
        </div>

        <span className="shrink-0 tabular-nums opacity-65 text-[10px]">
          {note.x}, {note.y}
        </span>
      </div>
    </article>
  );
}
