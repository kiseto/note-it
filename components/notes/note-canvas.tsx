"use client";

import * as React from "react";
import {
  AlertTriangle,
  Compass,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  StickyNote as StickyNoteIcon,
} from "lucide-react";
import { NOTE_COLORS, type NoteColor, type UpdateNoteRequest } from "@/lib/contracts/notes";
import {
  NOTE_CARD_ESTIMATED_HEIGHT,
  NOTE_CARD_WIDTH,
  computeReachablePosition,
  getCascadePosition,
  getOffscreenNoteIds,
  type NotesWorkspaceSnapshot,
  type ViewportSize,
} from "@/lib/notes-store";
import { Button } from "@/components/ui/button";
import { StickyNote } from "./sticky-note";
import { NoteEditorDialog } from "./note-editor-dialog";
import { NOTE_COLOR_THEMES } from "./note-theme";
import { cn } from "@/lib/utils";

export interface NoteCanvasProps {
  snapshot: NotesWorkspaceSnapshot;
  onRefresh: () => void;
  onCreateNote: (options: { color: NoteColor; x: number; y: number }) => void;
  onFocusNote: (id: string) => void;
  onUpdateNote: (id: string, patch: UpdateNoteRequest) => void;
  onMoveEnd: (id: string, x: number, y: number) => void;
  onBringToFront: (id: string) => void;
  onRetryNote: (id: string) => void;
}

const NARROW_MEDIA_QUERY = "(max-width: 767px)";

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

export function NoteCanvas({
  snapshot,
  onRefresh,
  onCreateNote,
  onFocusNote,
  onUpdateNote,
  onMoveEnd,
  onBringToFront,
  onRetryNote,
}: NoteCanvasProps) {
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const canvasSurfaceRef = React.useRef<HTMLDivElement | null>(null);

  const [viewport, setViewport] = React.useState<ViewportSize>({
    width: 1200,
    height: 720,
  });
  const [scrollPos, setScrollPos] = React.useState({ left: 0, top: 0 });
  const [userViewOverride, setUserViewOverride] = React.useState<"canvas" | "stack" | null>(
    null
  );
  const reducedMotion = React.useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );
  const [nextColorIndex, setNextColorIndex] = React.useState(0);
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);

  // Measure visible canvas viewport for responsive layout & off-screen reachability
  React.useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const updateSize = () => {
      setViewport({
        width: el.clientWidth,
        height: el.clientHeight,
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const isNarrow = React.useSyncExternalStore(
    subscribeNarrowViewport,
    getNarrowViewportSnapshot,
    getNarrowViewportServerSnapshot
  );
  const viewMode: "canvas" | "stack" = userViewOverride ?? (isNarrow ? "stack" : "canvas");

  const notesList = snapshot.notes.map((r) => r.note);

  const offscreenNoteIds = React.useMemo(() => {
    if (viewMode !== "canvas") return [];
    return getOffscreenNoteIds(notesList, viewport, scrollPos);
  }, [notesList, scrollPos, viewMode, viewport]);

  // Expand canvas bounds so any saved coordinate (0..4096) is reachable by scroll
  const canvasDimensions = React.useMemo(() => {
    let maxRight = Math.max(viewport.width, 960);
    let maxBottom = Math.max(viewport.height, 640);
    for (const note of notesList) {
      maxRight = Math.max(maxRight, note.x + NOTE_CARD_WIDTH + 96);
      maxBottom = Math.max(maxBottom, note.y + NOTE_CARD_ESTIMATED_HEIGHT + 96);
    }
    return {
      width: Math.min(maxRight, 4096 + NOTE_CARD_WIDTH + 96),
      height: Math.min(maxBottom, 4096 + NOTE_CARD_ESTIMATED_HEIGHT + 96),
    };
  }, [notesList, viewport.height, viewport.width]);

  const handleCreate = (explicitColor?: NoteColor) => {
    const color = explicitColor ?? NOTE_COLORS[nextColorIndex % NOTE_COLORS.length];
    if (!explicitColor) {
      setNextColorIndex((prev) => (prev + 1) % NOTE_COLORS.length);
    }
    const pos = getCascadePosition(notesList, viewport);
    const targetX = pos.x + scrollPos.left;
    const targetY = pos.y + scrollPos.top;
    onCreateNote({ color, x: targetX, y: targetY });
  };

  const handleBringOffscreenIntoView = () => {
    const targetIds = new Set(offscreenNoteIds);
    let offset = 0;
    for (const record of snapshot.notes) {
      if (!targetIds.has(record.note.id)) continue;
      const reachable = computeReachablePosition(record.note, viewport);
      const nextX = reachable.x + scrollPos.left + offset * 20;
      const nextY = reachable.y + scrollPos.top + offset * 20;
      onMoveEnd(record.note.id, nextX, nextY);
      offset += 1;
    }
  };

  const editingRecord =
    editingNoteId !== null
      ? snapshot.notes.find((r) => r.note.id === editingNoteId) ?? null
      : null;

  const savingCount = snapshot.notes.filter((r) => r.syncStatus === "saving").length;
  const errorCount = snapshot.notes.filter((r) => r.syncStatus === "error").length;

  return (
    <div className="flex h-dvh flex-col bg-[var(--workspace-bg)] text-foreground">
      {/* Top workspace bar */}
      <header
        className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 backdrop-blur-md"
        style={{
          backgroundColor: "var(--workspace-chrome)",
          borderColor: "var(--workspace-chrome-border)",
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="inline-flex size-7 items-center justify-center rounded-lg bg-[#FAF0B8] text-[#231E10] shadow-xs"
              aria-hidden="true"
            >
              <StickyNoteIcon className="size-4" strokeWidth={2.2} />
            </span>
            <h1 className="text-sm font-semibold tracking-tight text-foreground">
              Note It!
            </h1>
          </div>

          <span className="hidden sm:inline-block h-4 w-px bg-white/12" aria-hidden="true" />

          <div
            className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground"
            aria-live="polite"
          >
            <span>
              {snapshot.notes.length}{" "}
              {snapshot.notes.length === 1 ? "note" : "notes"}
            </span>
            {savingCount > 0 && (
              <span className="text-amber-200/90">· Saving {savingCount}…</span>
            )}
            {errorCount > 0 && (
              <span className="text-red-300 font-medium">
                · {errorCount} unsaved
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Quick color-seeded create buttons on wider viewports */}
          <div
            className="hidden md:flex items-center gap-1 rounded-lg border border-white/10 bg-black/25 px-1.5 py-1"
            aria-label="Quick create note by color"
          >
            {NOTE_COLORS.map((color) => {
              const theme = NOTE_COLOR_THEMES[color];
              return (
                <button
                  key={color}
                  type="button"
                  onClick={() => handleCreate(color)}
                  title={`New ${theme.label.toLowerCase()} note`}
                  aria-label={`New ${theme.label.toLowerCase()} note`}
                  className="size-5 rounded-full border border-black/30 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ backgroundColor: theme.swatch }}
                />
              );
            })}
          </div>

          {/* View switcher: Canvas vs Stack */}
          <div
            className="inline-flex items-center rounded-lg border border-white/10 bg-black/25 p-0.5"
            role="group"
            aria-label="Workspace layout"
          >
            <button
              type="button"
              onClick={() => setUserViewOverride("canvas")}
              aria-pressed={viewMode === "canvas"}
              title="Freeform canvas"
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "canvas"
                  ? "bg-white/14 text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Canvas</span>
            </button>
            <button
              type="button"
              onClick={() => setUserViewOverride("stack")}
              aria-pressed={viewMode === "stack"}
              title="Stacked list (touch & narrow-screen friendly)"
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "stack"
                  ? "bg-white/14 text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <List className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">List</span>
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={snapshot.boardStatus === "loading"}
            aria-label="Refresh notes"
          >
            <RefreshCw
              className={cn(
                "size-3.5",
                snapshot.boardStatus === "loading" && "animate-spin"
              )}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Refresh</span>
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => handleCreate()}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>New note</span>
          </Button>
        </div>
      </header>

      {/* Off-screen recovery banner */}
      {viewMode === "canvas" && offscreenNoteIds.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300/15 bg-amber-400/8 px-4 py-1.5 text-xs text-amber-100"
        >
          <span className="inline-flex items-center gap-1.5">
            <Compass className="size-3.5 text-amber-300" aria-hidden="true" />
            {offscreenNoteIds.length === 1
              ? "1 note is outside the current view."
              : `${offscreenNoteIds.length} notes are outside the current view.`}
          </span>
          <div className="flex items-center gap-2">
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
              onClick={() => setUserViewOverride("stack")}
            >
              Switch to list
            </Button>
          </div>
        </div>
      )}

      {/* Main workspace viewport */}
      <main
        ref={scrollContainerRef}
        onScroll={(e) => {
          const target = e.currentTarget;
          setScrollPos({ left: target.scrollLeft, top: target.scrollTop });
        }}
        className="note-canvas-surface relative flex-1 overflow-auto"
      >
        {/* Loading state */}
        {snapshot.boardStatus === "loading" && snapshot.notes.length === 0 && (
          <div
            role="status"
            aria-live="polite"
            className="mx-auto flex max-w-4xl flex-col gap-6 p-6 sm:p-10"
          >
            <p className="text-sm text-muted-foreground">Loading your workspace…</p>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  className="h-52 rounded-xl border border-white/8 bg-white/[0.04] animate-pulse"
                />
              ))}
            </div>
          </div>
        )}

        {/* Unavailable / backend error state */}
        {snapshot.boardStatus === "unavailable" && (
          <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="inline-flex size-12 items-center justify-center rounded-2xl border border-red-400/25 bg-red-500/10 text-red-300">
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
              <Button type="button" onClick={onRefresh}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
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

        {/* Empty workspace state */}
        {snapshot.boardStatus === "ready" && snapshot.notes.length === 0 && (
          <div className="mx-auto flex min-h-[65vh] max-w-md flex-col items-center justify-center gap-5 p-6 text-center">
            <div className="relative flex items-center justify-center">
              <div
                className="size-16 -rotate-6 rounded-xl border border-[#DEC96A] bg-[#FAF0B8] shadow-md"
                aria-hidden="true"
              />
              <div
                className="size-16 -ml-8 rotate-6 rounded-xl border border-[#97C49D] bg-[#D5ECD7] shadow-md"
                aria-hidden="true"
              />
            </div>
            <div className="grid gap-1.5">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                Your workspace is clear
              </h2>
              <p className="text-sm text-muted-foreground">
                Create your first sticky note to capture tasks, ideas, or reminders. Drag notes freely on desktop or edit them in list view on mobile.
              </p>
            </div>
            <Button type="button" size="lg" onClick={() => handleCreate()}>
              <Plus className="size-4" aria-hidden="true" />
              New note
            </Button>
          </div>
        )}

        {/* Populated workspace: Canvas mode */}
        {snapshot.notes.length > 0 && viewMode === "canvas" && (
          <div
            ref={canvasSurfaceRef}
            data-testid="note-canvas-surface"
            className="relative"
            style={{
              width: `${canvasDimensions.width}px`,
              height: `${canvasDimensions.height}px`,
            }}
          >
            {snapshot.notes.map((record) => (
              <StickyNote
                key={record.note.id}
                record={record}
                mode="canvas"
                isActive={snapshot.activeNoteId === record.note.id}
                reducedMotion={reducedMotion}
                canvasBoundsRef={canvasSurfaceRef}
                onFocusNote={onFocusNote}
                onUpdate={onUpdateNote}
                onMoveEnd={onMoveEnd}
                onBringToFront={onBringToFront}
                onRetry={onRetryNote}
                onOpenEditor={setEditingNoteId}
              />
            ))}
          </div>
        )}

        {/* Populated workspace: Stack / narrow-screen list mode */}
        {snapshot.notes.length > 0 && viewMode === "stack" && (
          <div
            data-testid="note-stack-surface"
            className="mx-auto grid max-w-2xl grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-6"
          >
            {snapshot.notes.map((record) => (
              <StickyNote
                key={record.note.id}
                record={record}
                mode="stack"
                isActive={snapshot.activeNoteId === record.note.id}
                reducedMotion={reducedMotion}
                canvasBoundsRef={canvasSurfaceRef}
                onFocusNote={onFocusNote}
                onUpdate={onUpdateNote}
                onMoveEnd={onMoveEnd}
                onBringToFront={onBringToFront}
                onRetry={onRetryNote}
                onOpenEditor={setEditingNoteId}
              />
            ))}
          </div>
        )}
      </main>

      {/* Full accessible editor & non-drag position dialog */}
      <NoteEditorDialog
        record={editingRecord}
        open={Boolean(editingRecord)}
        onOpenChange={(open) => {
          if (!open) setEditingNoteId(null);
        }}
        onUpdate={onUpdateNote}
        onRetry={onRetryNote}
        onBringToFront={onBringToFront}
      />
    </div>
  );
}
