"use client";

import * as React from "react";
import {
  ChevronDown,
  GripHorizontal,
  LayoutGrid,
  List,
  LocateFixed,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  NOTE_COLORS,
  type NoteColor,
  type NoteStatus,
} from "@/lib/contracts/notes";
import { NoteStatusIcon } from "@/components/notes/note-status-icon";
import {
  NOTE_COLOR_THEMES,
  NOTE_STATUS_META,
  nextNoteStatus,
} from "@/components/notes/note-theme";
import { WorkspaceBrandLogo } from "@/components/notes/workspace-brand-logo";
import { ClickSpark, type ClickSparkHandle } from "@/components/public/click-spark";
import { cn } from "@/lib/utils";

interface DemoNote {
  id: string;
  title: string;
  content: string;
  color: NoteColor;
  status: NoteStatus;
  x: number | null;
  y: number;
  zIndex: number;
}

const DEMO_STAGE_HEIGHT = 440;
const DEMO_NOTE_WIDTH = 248;
const DEMO_NOTE_MIN_HEIGHT = 186;
const MAX_DEMO_NOTES = 6;
const MAX_DEMO_ZOOM = 1.15;
const WORLD_OFFSET_X = 1600;
const WORLD_OFFSET_Y = 1780;

const INITIAL_DEMO_NOTES: DemoNote[] = [
  {
    id: "demo-1",
    title: "Morning priorities",
    content:
      "• Review sprint checklist\n• Pick up coffee beans\n• Sketch shelf dimensions",
    color: "yellow",
    status: "todo",
    x: null,
    y: 44,
    zIndex: 1,
  },
  {
    id: "demo-2",
    title: "Try this board",
    content:
      "Drag the header in Canvas view. Select the status to cycle progress.",
    color: "sage",
    status: "in_progress",
    x: null,
    y: 96,
    zIndex: 2,
  },
  {
    id: "demo-3",
    title: "Local-first & portable",
    content:
      "Notes stay in your browser by default. Export a JSON backup anytime.",
    color: "lavender",
    status: "done",
    x: null,
    y: 52,
    zIndex: 3,
  },
];

const NARROW_MEDIA_QUERY = "(max-width: 767px)";

function subscribeMedia(query: string, callback: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia(query);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getMediaSnapshot(query: string): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia(query).matches;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function WorkspaceShowcase() {
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const clickSparkRef = React.useRef<ClickSparkHandle | null>(null);
  const [stageWidth, setStageWidth] = React.useState(920);
  const [notes, setNotes] = React.useState<DemoNote[]>(INITIAL_DEMO_NOTES);
  const [activeId, setActiveId] = React.useState<string | null>("demo-2");
  const [colorPickerNoteId, setColorPickerNoteId] = React.useState<string | null>(
    null
  );
  const [draggingId, setDraggingId] = React.useState<string | null>(null);
  const [viewOverride, setViewOverride] = React.useState<"canvas" | "list" | null>(
    null
  );
  const [zoom, setZoom] = React.useState(1);
  const [toolbarCollapsed, setToolbarCollapsed] = React.useState(false);
  const [pointerWorld, setPointerWorld] = React.useState<{ x: number; y: number }>({
    x: WORLD_OFFSET_X + 460,
    y: WORLD_OFFSET_Y + 220,
  });
  const nextCounterRef = React.useRef(4);
  const dragStateRef = React.useRef<{
    id: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    noteHeight: number;
  } | null>(null);

  const isNarrow = React.useSyncExternalStore(
    (cb) => subscribeMedia(NARROW_MEDIA_QUERY, cb),
    () => getMediaSnapshot(NARROW_MEDIA_QUERY),
    () => false
  );

  const reducedMotion = React.useSyncExternalStore(
    (cb) => subscribeMedia("(prefers-reduced-motion: reduce)", cb),
    () => getMediaSnapshot("(prefers-reduced-motion: reduce)"),
    () => false
  );

  const viewMode: "canvas" | "list" =
    viewOverride ?? (isNarrow ? "list" : "canvas");

  React.useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const measure = () => {
      if (el.clientWidth > 0) setStageWidth(el.clientWidth);
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewMode]);

  const topZIndex = React.useMemo(
    () => notes.reduce((max, n) => Math.max(max, n.zIndex), 0),
    [notes]
  );

  const noteWidth = Math.max(1, Math.min(
    DEMO_NOTE_WIDTH,
    Math.max(208, Math.floor((stageWidth - 48) / 3)),
    Math.floor(stageWidth / MAX_DEMO_ZOOM - 24),
  ));
  const maxXForStage = Math.max(12, Math.floor(stageWidth / zoom - noteWidth - 12));
  const maxYForStage = Math.max(
    16,
    Math.floor(DEMO_STAGE_HEIGHT / zoom - DEMO_NOTE_MIN_HEIGHT - 56)
  );

  const bringToFront = React.useCallback((id: string) => {
    setActiveId(id);
    setNotes((prev) => {
      const currentMax = prev.reduce((max, item) => Math.max(max, item.zIndex), 0);
      const target = prev.find((item) => item.id === id);
      if (!target || target.zIndex === currentMax) return prev;
      return prev.map((item) =>
        item.id === id ? { ...item, zIndex: currentMax + 1 } : item
      );
    });
  }, []);

  const updateNote = React.useCallback(
    (id: string, patch: Partial<Omit<DemoNote, "id">>) => {
      setNotes((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
      );
    },
    []
  );

  const handleAddNote = React.useCallback(
    (
      explicitColor?: NoteColor,
      originEvent?: React.MouseEvent<HTMLButtonElement>
    ) => {
      if (notes.length >= MAX_DEMO_NOTES) return;
      const count = nextCounterRef.current++;
      const color =
        explicitColor ?? NOTE_COLORS[(count - 1) % NOTE_COLORS.length];
      const newId = `demo-${count}`;

      setNotes((prev) => {
        if (prev.length >= MAX_DEMO_NOTES) return prev;
        const currentMax = prev.reduce((max, item) => Math.max(max, item.zIndex), 0);
        const offset = (prev.length % 4) * 32;
        const x = clamp(120 + offset * 2, 12, maxXForStage);
        const y = clamp(68 + offset, 16, maxYForStage);
        return [
          ...prev,
          {
            id: newId,
            title: "Quick thought",
            content: "Transient preview note — not saved to storage.",
            color,
            status: "todo",
            x,
            y,
            zIndex: currentMax + 1,
          },
        ];
      });
      setActiveId(newId);

      if (originEvent && clickSparkRef.current) {
        const sparkColors = [NOTE_COLOR_THEMES[color].swatch, "#FAF0B8", "#ffffff"];
        if (originEvent.detail === 0) {
          const rect = originEvent.currentTarget.getBoundingClientRect();
          clickSparkRef.current.spark(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
            { colors: sparkColors, clientCoords: true }
          );
        } else {
          clickSparkRef.current.spark(originEvent.clientX, originEvent.clientY, {
            colors: sparkColors,
            clientCoords: true,
          });
        }
      }
    },
    [maxXForStage, maxYForStage, notes.length]
  );

  const handleDeleteNote = React.useCallback((id: string) => {
    setNotes((prev) => prev.filter((item) => item.id !== id));
    setActiveId((prev) => (prev === id ? null : prev));
    setColorPickerNoteId((prev) => (prev === id ? null : prev));
  }, []);

  const handleResetDemo = React.useCallback(() => {
    setNotes(INITIAL_DEMO_NOTES);
    setActiveId("demo-2");
    setColorPickerNoteId(null);
    setZoom(1);
    nextCounterRef.current = 4;
  }, []);

  const handleHeaderPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    note: DemoNote
  ) => {
    if (viewMode !== "canvas") return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target instanceof Element ? e.target : null;
    if (
      target?.closest(
        'button:not([data-demo-grip="true"]), input, textarea, [data-clickable="true"]'
      )
    ) {
      return;
    }

    bringToFront(note.id);
    setColorPickerNoteId(null);

    const articleEl = e.currentTarget.closest("article");
    const noteHeight = articleEl?.offsetHeight || DEMO_NOTE_MIN_HEIGHT;
    const position = getVisualPosition(note);

    dragStateRef.current = {
      id: note.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: position.x,
      originY: position.y,
      noteHeight,
    };
    setDraggingId(note.id);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events may not support capture
    }
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = (e.clientX - drag.startClientX) / zoom;
    const dy = (e.clientY - drag.startClientY) / zoom;
    const maxY = Math.max(12, Math.floor(DEMO_STAGE_HEIGHT / zoom - drag.noteHeight - 52));
    const nextX = Math.round(clamp(drag.originX + dx, 12, maxXForStage));
    const nextY = Math.round(clamp(drag.originY + dy, 12, maxY));

    updateNote(drag.id, { x: nextX, y: nextY });
    setPointerWorld({
      x: WORLD_OFFSET_X + nextX,
      y: WORLD_OFFSET_Y + nextY,
    });
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setDraggingId(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
  };

  const handleGripKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    note: DemoNote
  ) => {
    if (viewMode !== "canvas") return;
    const step = e.shiftKey ? 64 : 24;
    const position = getVisualPosition(note);
    let nextX = position.x;
    let nextY = position.y;
    switch (e.key) {
      case "ArrowLeft":
        nextX = clamp(position.x - step, 12, maxXForStage);
        break;
      case "ArrowRight":
        nextX = clamp(position.x + step, 12, maxXForStage);
        break;
      case "ArrowUp":
        nextY = clamp(position.y - step, 12, maxYForStage);
        break;
      case "ArrowDown":
        nextY = clamp(position.y + step, 12, maxYForStage);
        break;
      default:
        return;
    }
    e.preventDefault();
    bringToFront(note.id);
    updateNote(note.id, { x: Math.round(nextX), y: Math.round(nextY) });
    setPointerWorld({
      x: WORLD_OFFSET_X + Math.round(nextX),
      y: WORLD_OFFSET_Y + Math.round(nextY),
    });
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode !== "canvas" || e.pointerType === "touch") return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const localX = Math.round((e.clientX - rect.left) / zoom);
    const localY = Math.round((e.clientY - rect.top) / zoom);
    setPointerWorld({
      x: clamp(WORLD_OFFSET_X + localX, 0, 4096),
      y: clamp(WORLD_OFFSET_Y + localY, 0, 4096),
    });
  };

  // Fit the sample notes to the available stage until the user moves them.
  const getVisualPosition = (note: DemoNote) => {
    const stride = Math.min(284, (maxXForStage - 12) / (INITIAL_DEMO_NOTES.length - 1));
    const inset = Math.min(40, Math.max(12, (stageWidth / zoom - noteWidth - stride * 2) / 2));
    const seedColumn = INITIAL_DEMO_NOTES.findIndex(({ id }) => id === note.id);
    return {
      x: clamp(note.x ?? Math.round(inset + seedColumn * stride), 12, maxXForStage),
      y: clamp(note.y, 12, maxYForStage),
    };
  };

  const canAddMore = notes.length < MAX_DEMO_NOTES;
  const zoomPercent = Math.round(zoom * 100);

  return (
    <section
      aria-label="Interactive sticky-note workspace preview"
      className="public-workspace-preview mx-auto w-full max-w-5xl"
    >
      <ClickSpark
        ref={clickSparkRef}
        trigger="manual"
        sparkSize={10}
        sparkRadius={24}
        sparkCount={8}
        sparkWidth={2}
        duration={380}
        easing="ease-out"
        sparkColor={["#FAF0B8", "#FAD8C4", "#D5ECD7", "#E2DAF9"]}
      >
        <div
          className="overflow-hidden rounded-2xl border"
          style={{
            backgroundColor: "var(--workspace-bg)",
            borderColor: "var(--pub-stage-border)",
            boxShadow: "var(--pub-stage-shadow)",
            color: "var(--pub-fg)",
          }}
        >
        {/* Mock workspace chrome mirroring revised NoteCanvas header */}
        <div
          data-preview-toolbar=""
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4"
          style={{
            backgroundColor: "var(--preview-chrome)",
            borderColor: "var(--pub-border)",
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <WorkspaceBrandLogo
              className="h-6 sm:h-[26px]"
              imageClassName="pointer-events-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap sm:gap-2">
            {/* Canvas / List toggle */}
            <div
              role="group"
              aria-label="Preview layout"
              className="inline-flex items-center rounded-lg border border-border bg-(--preview-switcher-bg) p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewOverride("canvas")}
                aria-pressed={viewMode === "canvas"}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  viewMode === "canvas"
                    ? "bg-(--preview-control-selected) text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <LayoutGrid className="size-3.5" aria-hidden="true" />
                <span>Canvas</span>
              </button>
              <button
                type="button"
                onClick={() => setViewOverride("list")}
                aria-pressed={viewMode === "list"}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  viewMode === "list"
                    ? "bg-(--preview-control-selected) text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <List className="size-3.5" aria-hidden="true" />
                <span>List</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetDemo}
              aria-label="Reset preview notes"
              title="Reset preview"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-(--preview-control-bg) px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-(--preview-control-hover) hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>
        </div>

        {/* Workspace stage */}
        <div
          ref={stageRef}
          onPointerMove={handleStagePointerMove}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              setColorPickerNoteId(null);
            }
          }}
          className={cn(
            "note-canvas-surface relative w-full",
            viewMode === "canvas"
              ? "overflow-hidden select-none"
              : "min-h-[340px] p-4 pb-16 sm:p-6 sm:pb-16"
          )}
          style={{
            height: viewMode === "canvas" ? `${DEMO_STAGE_HEIGHT}px` : undefined,
          }}
        >
          {notes.length === 0 ? (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-4 p-6 text-center">
              <div className="relative flex items-center justify-center" aria-hidden="true">
                <div className="size-12 -rotate-6 rounded-xl border border-[#DEC96A] bg-[#FAF0B8] shadow-md" />
                <div className="-ml-6 size-12 rotate-6 rounded-xl border border-[#97C49D] bg-[#D5ECD7] shadow-md" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  Preview board is clear
                </p>
                <p className="text-xs text-muted-foreground">
                  Add a synthetic note or reset the sample cards.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(event) => handleAddNote(undefined, event)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#F5E9B8] px-3 text-xs font-medium text-[#1c1a12] hover:opacity-90"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  New note
                </button>
                <button
                  type="button"
                  onClick={handleResetDemo}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-(--preview-control-bg) px-3 text-xs font-medium text-muted-foreground hover:bg-(--preview-control-hover)"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  Reset preview
                </button>
              </div>
            </div>
          ) : viewMode === "canvas" ? (
            <div
              className="relative h-full w-full origin-top-left"
              style={{
                transform: `scale(${zoom})`,
                width: `${100 / zoom}%`,
                height: `${100 / zoom}%`,
              }}
            >
              {notes.map((note) => {
                const pos = getVisualPosition(note);
                const theme = NOTE_COLOR_THEMES[note.color];
                const statusMeta = NOTE_STATUS_META[note.status];
                const isDragging = draggingId === note.id;
                const isActive = activeId === note.id;
                const showPalette = colorPickerNoteId === note.id;

                return (
                  <article
                    key={note.id}
                    aria-label={
                      note.title.trim()
                        ? `Preview note: ${note.title}`
                        : "Untitled preview note"
                    }
                    onPointerDown={() => bringToFront(note.id)}
                    onFocusCapture={() => bringToFront(note.id)}
                    className="absolute top-0 left-0 select-none"
                    style={{
                      width: `${noteWidth}px`,
                      transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
                      zIndex: isDragging ? topZIndex + 10 : note.zIndex,
                    }}
                  >
                    <div
                      className="flex flex-col rounded-xl border transition-shadow"
                      style={{
                        backgroundColor: theme.bgVar,
                        borderColor: theme.borderVar,
                        color: theme.inkVar,
                        transform:
                          isDragging && !reducedMotion
                            ? "scale(1.015)"
                            : undefined,
                        boxShadow: isDragging || isActive
                          ? "var(--preview-note-lift)"
                          : "var(--preview-note-shadow)",
                      }}
                    >
                      {/* Window-style header / drag handle */}
                      <div
                        onPointerDown={(e) => handleHeaderPointerDown(e, note)}
                        onPointerMove={handleHeaderPointerMove}
                        onPointerUp={handleHeaderPointerUp}
                        onPointerCancel={handleHeaderPointerUp}
                        className="flex cursor-grab items-center justify-between gap-1 rounded-t-[var(--note-inner-radius)] border-b px-2 py-1.5 touch-none active:cursor-grabbing"
                        style={{
                          backgroundColor: theme.headerVar,
                          borderColor: theme.borderVar,
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-1">
                          <button
                            type="button"
                            data-demo-grip="true"
                            onKeyDown={(e) => handleGripKeyDown(e, note)}
                            aria-label={`Move preview note ${note.title || "Untitled"}. Use arrow keys to nudge.`}
                            title="Drag to move, or focus and press arrow keys"
                            className="inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded-md text-black/55 hover:bg-black/8 hover:text-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50 active:cursor-grabbing"
                          >
                            <GripHorizontal
                              className="size-3.5"
                              aria-hidden="true"
                            />
                          </button>

                          <button
                            type="button"
                            data-clickable="true"
                            data-note-status={note.status}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateNote(note.id, {
                                status: nextNoteStatus(note.status),
                              });
                            }}
                            aria-label={`Status: ${statusMeta.label}. Click to cycle status.`}
                            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-black/8 active:bg-black/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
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

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            data-clickable="true"
                            aria-label="Change preview note color"
                            aria-expanded={showPalette}
                            onClick={(e) => {
                              e.stopPropagation();
                              setColorPickerNoteId((prev) =>
                                prev === note.id ? null : note.id
                              );
                            }}
                            className="inline-flex size-6 items-center justify-center rounded-md text-black/60 hover:bg-black/8 hover:text-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
                          >
                            <Palette className="size-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            data-clickable="true"
                            aria-label={`Remove preview note ${note.title || "Untitled"}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteNote(note.id);
                            }}
                            className="inline-flex size-6 items-center justify-center rounded-md text-black/55 hover:bg-black/8 hover:text-red-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {showPalette && (
                        <div
                          role="radiogroup"
                          aria-label="Preview note color"
                          data-clickable="true"
                          className="flex items-center justify-between border-b px-2.5 py-1.5"
                          style={{
                            borderColor: theme.borderVar,
                            backgroundColor: "rgba(0,0,0,0.04)",
                          }}
                        >
                          <span className="text-[11px] font-medium opacity-75">
                            Color
                          </span>
                          <div className="flex items-center gap-1.5">
                            {NOTE_COLORS.map((colorId) => {
                              const swatchTheme = NOTE_COLOR_THEMES[colorId];
                              const selected = note.color === colorId;
                              return (
                                <button
                                  key={colorId}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  aria-label={swatchTheme.label}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateNote(note.id, { color: colorId });
                                    setColorPickerNoteId(null);
                                  }}
                                  className={cn(
                                    "size-5 rounded-full border transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50",
                                    selected
                                      ? "scale-110 border-black/60 ring-2 ring-black/25"
                                      : "border-black/25 hover:scale-105"
                                  )}
                                  style={{ backgroundColor: swatchTheme.swatch }}
                                />
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Editable body */}
                      <div
                        data-clickable="true"
                        className="flex flex-col gap-1 px-3 pt-2 pb-1.5 select-text"
                      >
                        <input
                          type="text"
                          value={note.title}
                          onChange={(e) =>
                            updateNote(note.id, { title: e.target.value })
                          }
                          placeholder="Untitled note"
                          aria-label="Preview note title"
                          className={cn(
                            "-mx-1 w-full rounded bg-transparent px-1 py-0.5 text-[13px] font-semibold tracking-[-0.01em] placeholder:text-black/38 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35",
                            note.status === "done" && "line-through opacity-70"
                          )}
                          style={{ color: theme.inkVar }}
                        />
                        <textarea
                          value={note.content}
                          onChange={(e) =>
                            updateNote(note.id, { content: e.target.value })
                          }
                          placeholder="Jot down a task or thought…"
                          aria-label="Preview note content"
                          rows={3}
                          className="note-scrollbar -mx-1 w-full resize-none overflow-y-auto overscroll-contain touch-pan-y break-words rounded bg-transparent px-1 py-0.5 text-xs leading-relaxed placeholder:text-[var(--note-muted)] placeholder:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35"
                          style={
                            {
                              color: theme.inkVar,
                              "--note-muted": theme.mutedVar,
                              "--note-scrollbar-ink": theme.inkVar,
                            } as React.CSSProperties
                          }
                        />
                      </div>

                      {/* Footer */}
                      <div
                        className="flex items-center justify-between rounded-b-[var(--note-inner-radius)] px-3 py-1.5 text-[10px]"
                        style={{ color: theme.mutedVar }}
                      >
                        <span>Preview only</span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="mx-auto grid max-w-2xl grid-cols-1 gap-3.5 sm:grid-cols-2">
              {notes.map((note) => {
                const theme = NOTE_COLOR_THEMES[note.color];
                const statusMeta = NOTE_STATUS_META[note.status];
                const showPalette = colorPickerNoteId === note.id;

                return (
                  <article
                    key={note.id}
                    aria-label={
                      note.title.trim()
                        ? `Preview note: ${note.title}`
                        : "Untitled preview note"
                    }
                    className="flex flex-col rounded-xl border"
                    style={{
                      backgroundColor: theme.bgVar,
                      borderColor: theme.borderVar,
                      color: theme.inkVar,
                      boxShadow: "var(--preview-note-shadow)",
                    }}
                  >
                    <div
                      className="flex items-center justify-between gap-1 rounded-t-[var(--note-inner-radius)] border-b px-2.5 py-2"
                      style={{
                        backgroundColor: theme.headerVar,
                        borderColor: theme.borderVar,
                      }}
                    >
                      <button
                        type="button"
                        data-note-status={note.status}
                        onClick={() =>
                          updateNote(note.id, {
                            status: nextNoteStatus(note.status),
                          })
                        }
                        aria-label={`Status: ${statusMeta.label}. Click to cycle status.`}
                        className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-black/8 active:bg-black/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
                        style={{ color: theme.inkVar }}
                      >
                        <NoteStatusIcon
                          status={note.status}
                          className="size-3.5"
                          checkColor={theme.headerVar}
                        />
                        <span>{statusMeta.label}</span>
                      </button>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          aria-label="Change preview note color"
                          aria-expanded={showPalette}
                          onClick={() =>
                            setColorPickerNoteId((prev) =>
                              prev === note.id ? null : note.id
                            )
                          }
                          className="inline-flex size-6 items-center justify-center rounded-md text-black/60 hover:bg-black/8 hover:text-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
                        >
                          <Palette className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove preview note ${note.title || "Untitled"}`}
                          onClick={() => handleDeleteNote(note.id)}
                          className="inline-flex size-6 items-center justify-center rounded-md text-black/55 hover:bg-black/8 hover:text-red-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {showPalette && (
                      <div
                        role="radiogroup"
                        aria-label="Preview note color"
                        className="flex items-center justify-between border-b px-3 py-1.5"
                        style={{
                          borderColor: theme.borderVar,
                          backgroundColor: "rgba(0,0,0,0.04)",
                        }}
                      >
                        <span className="text-[11px] font-medium opacity-75">
                          Color
                        </span>
                        <div className="flex items-center gap-1.5">
                          {NOTE_COLORS.map((colorId) => {
                            const swatchTheme = NOTE_COLOR_THEMES[colorId];
                            const selected = note.color === colorId;
                            return (
                              <button
                                key={colorId}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                aria-label={swatchTheme.label}
                                onClick={() => {
                                  updateNote(note.id, { color: colorId });
                                  setColorPickerNoteId(null);
                                }}
                                className={cn(
                                  "size-5 rounded-full border transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/50",
                                  selected
                                    ? "scale-110 border-black/60 ring-2 ring-black/25"
                                    : "border-black/25 hover:scale-105"
                                )}
                                style={{ backgroundColor: swatchTheme.swatch }}
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col gap-1 px-3 pt-2.5 pb-3">
                      <input
                        type="text"
                        value={note.title}
                        onChange={(e) =>
                          updateNote(note.id, { title: e.target.value })
                        }
                        placeholder="Untitled note"
                        aria-label="Preview note title"
                        className={cn(
                          "-mx-1 w-full rounded bg-transparent px-1 py-0.5 text-sm font-semibold placeholder:text-black/38 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35",
                          note.status === "done" && "line-through opacity-70"
                        )}
                        style={{ color: theme.inkVar }}
                      />
                      <textarea
                        value={note.content}
                        onChange={(e) =>
                          updateNote(note.id, { content: e.target.value })
                        }
                        placeholder="Jot down a task or thought…"
                        aria-label="Preview note content"
                        rows={3}
                        className="note-scrollbar -mx-1 w-full resize-none overflow-y-auto overscroll-contain touch-pan-y break-words rounded bg-transparent px-1 py-0.5 text-xs leading-relaxed placeholder:text-[var(--note-muted)] placeholder:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35"
                        style={
                          {
                            color: theme.inkVar,
                            "--note-muted": theme.mutedVar,
                            "--note-scrollbar-ink": theme.inkVar,
                          } as React.CSSProperties
                        }
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Bottom-left coordinate pill (Canvas mode) */}
          {viewMode === "canvas" && (
            <div
              aria-label="Preview canvas coordinates"
              className="pointer-events-none absolute bottom-14 left-3 z-20 inline-flex items-center gap-1.5 rounded-xl border border-border px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-foreground shadow-sm backdrop-blur-md md:bottom-3"
              style={{ backgroundColor: "var(--preview-chrome)" }}
            >
              <span className="text-muted-foreground">X</span>
              <span>{pointerWorld.x}</span>
              <span className="text-foreground/25" aria-hidden="true">
                ·
              </span>
              <span className="text-muted-foreground">Y</span>
              <span>{pointerWorld.y}</span>
            </div>
          )}

          {/* Bottom-centered viewport-relative preview creation toolbar (expanded / compact) */}
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
            <div
              role="toolbar"
              aria-label="Preview note creation toolbar"
              data-preview-creation-toolbar=""
              data-toolbar-state={toolbarCollapsed ? "collapsed" : "expanded"}
              className="pointer-events-auto inline-flex h-9 max-w-full items-stretch overflow-hidden rounded-xl border border-border shadow-sm backdrop-blur-md select-none"
              style={{ backgroundColor: "var(--preview-chrome)" }}
            >
              <button
                type="button"
                disabled={!canAddMore}
                onClick={(event) => handleAddNote(undefined, event)}
                aria-label="New note"
                title={
                  canAddMore
                    ? "New note"
                    : `Preview limit (${MAX_DEMO_NOTES} notes)`
                }
                className="inline-flex h-full shrink-0 items-center justify-center px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-(--preview-control-hover) active:bg-(--preview-control-hover) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                {!toolbarCollapsed && (
                  <span className="whitespace-nowrap pl-1.5 pr-0.5">
                    New note
                  </span>
                )}
              </button>

              <span
                aria-hidden="true"
                data-preview-toolbar-divider="primary"
                className="w-px shrink-0 self-stretch bg-border"
              />

              {!toolbarCollapsed && (
                <>
                  <div
                    role="group"
                    aria-label="Add demo note by color"
                    className="flex h-full shrink-0 items-center gap-1.5 px-2.5"
                  >
                    {NOTE_COLORS.map((color) => {
                      const theme = NOTE_COLOR_THEMES[color];
                      return (
                        <button
                          key={color}
                          type="button"
                          disabled={!canAddMore}
                          onClick={(event) => handleAddNote(color, event)}
                          title={
                            canAddMore
                              ? `Add ${theme.label.toLowerCase()} demo note`
                              : `Preview limit (${MAX_DEMO_NOTES} notes)`
                          }
                          aria-label={`Add ${theme.label.toLowerCase()} demo note`}
                          data-preview-color-preset={color}
                          className="inline-flex size-5.5 items-center justify-center rounded-full transition-transform hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <span
                            className="size-4 rounded-full border border-black/30"
                            style={{ backgroundColor: theme.swatch }}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>

                  <span
                    aria-hidden="true"
                    data-preview-toolbar-divider="secondary"
                    className="w-px shrink-0 self-stretch bg-border"
                  />
                </>
              )}

              <button
                type="button"
                data-preview-toolbar-toggle=""
                aria-expanded={!toolbarCollapsed}
                aria-label={
                  toolbarCollapsed
                    ? "Expand preview toolbar"
                    : "Collapse preview toolbar"
                }
                title={
                  toolbarCollapsed
                    ? "Expand preview toolbar"
                    : "Collapse preview toolbar"
                }
                onClick={() => setToolbarCollapsed((prev) => !prev)}
                className="inline-flex h-full w-8 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-(--preview-control-hover) hover:text-foreground active:bg-(--preview-control-hover) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <ChevronDown
                  className={cn(
                    "size-3.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
                    toolbarCollapsed && "rotate-180"
                  )}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {/* Bottom-right zoom & reset HUD (Canvas mode) */}
          {viewMode === "canvas" && (
            <div
              role="toolbar"
              aria-label="Preview zoom controls"
              className="absolute right-3 bottom-14 z-20 inline-flex items-center gap-1 rounded-xl border border-border px-1.5 py-1 shadow-sm backdrop-blur-md md:bottom-3"
              style={{ backgroundColor: "var(--preview-chrome)" }}
            >
              <button
                type="button"
                aria-label="Zoom out preview"
                disabled={zoom <= 0.75}
                onClick={() => setZoom((z) => clamp(Number((z - 0.15).toFixed(2)), 0.75, MAX_DEMO_ZOOM))}
                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-(--preview-control-hover) disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Minus className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={`Reset preview zoom to 100% (currently ${zoomPercent}%)`}
                onClick={() => setZoom(1)}
                className="min-w-[2.75rem] rounded-md px-1.5 py-0.5 text-center text-xs font-medium tabular-nums text-foreground hover:bg-(--preview-control-hover) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {zoomPercent}%
              </button>
              <button
                type="button"
                aria-label="Zoom in preview"
                disabled={zoom >= MAX_DEMO_ZOOM}
                onClick={() => setZoom((z) => clamp(Number((z + 0.15).toFixed(2)), 0.75, MAX_DEMO_ZOOM))}
                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-(--preview-control-hover) disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
              <span className="mx-0.5 -my-1 w-px self-stretch bg-border" aria-hidden="true" />
              <button
                type="button"
                aria-label="Reset preview layout"
                title="Reset preview layout"
                onClick={handleResetDemo}
                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-(--preview-control-hover) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LocateFixed className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
      </ClickSpark>

      <p className="mt-3 text-center text-xs text-[var(--pub-muted)]">
        This preview runs only in page memory.{" "}
        <a
          href="/workspace"
          className="font-medium text-[var(--pub-fg)] underline underline-offset-4 hover:opacity-80"
        >
          Open the workspace
        </a>{" "}
        to save notes locally in your browser.
      </p>
    </section>
  );
}
