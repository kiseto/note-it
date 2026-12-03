"use client";

import * as React from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Layers, RotateCcw } from "lucide-react";
import {
  clampCoordinate,
  NOTE_LIMITS,
  NOTE_STATUSES,
  type NoteColor,
  type NoteStatus,
  type UpdateNoteRequest,
} from "@/lib/contracts/notes";
import { validateNotePatch } from "@/lib/contracts/notes-validation";
import {
  WORLD_CENTER_X,
  WORLD_CENTER_Y,
  clampNoteToWorldBounds,
} from "@/lib/canvas-viewport";
import { formatManilaTimestamp } from "@/lib/notes-client";
import {
  NOTE_CARD_ESTIMATED_HEIGHT,
  NOTE_CARD_WIDTH,
  type NoteRecord,
} from "@/lib/notes-store";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SaveStatus } from "@/components/shared/save-status";
import { NoteColorPicker } from "./note-color-picker";
import { resolveNoteEditorDraft, type NoteEditorDraft } from "./note-editor-draft";
import { NoteStatusIcon } from "./note-status-icon";
import { NOTE_COLOR_THEMES, NOTE_STATUS_META } from "./note-theme";
import { TextEditContextMenu } from "./text-edit-context-menu";
import { cn } from "@/lib/utils";

export interface NoteEditorDialogProps {
  record: NoteRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdate: (id: string, patch: UpdateNoteRequest) => void;
  onRetry: (id: string) => void;
  onBringToFront: (id: string) => void;
}

export function NoteEditorDialog({
  record,
  open,
  onOpenChange,
  onUpdate,
  onRetry,
  onBringToFront,
}: NoteEditorDialogProps) {
  if (!record) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <NoteEditorDialogBody
        key={`${record.note.id}-${open ? "open" : "closed"}`}
        record={record}
        onOpenChange={onOpenChange}
        onUpdate={onUpdate}
        onRetry={onRetry}
        onBringToFront={onBringToFront}
      />
    </Dialog>
  );
}

interface NoteEditorDialogBodyProps {
  record: NoteRecord;
  onOpenChange: (open: boolean) => void;
  onUpdate: (id: string, patch: UpdateNoteRequest) => void;
  onRetry: (id: string) => void;
  onBringToFront: (id: string) => void;
}

function NoteEditorDialogBody({
  record,
  onOpenChange,
  onUpdate,
  onRetry,
  onBringToFront,
}: NoteEditorDialogBodyProps) {
  const [draft, setDraft] = React.useState<NoteEditorDraft>({});
  const formRef = React.useRef<HTMLFormElement | null>(null);

  const { note, syncStatus, error } = record;
  const { title, content, xInput, yInput, positionValid, patch } = resolveNoteEditorDraft(note, draft);
  const colorTheme = NOTE_COLOR_THEMES[note.color];
  const titleRemaining = NOTE_LIMITS.titleLength - title.length;
  const contentRemaining = NOTE_LIMITS.contentLength - content.length;
  const titleTooLong = titleRemaining < 0;
  const contentTooLong = contentRemaining < 0;

  const handleSaveText = (e: React.FormEvent) => {
    e.preventDefault();
    if (Object.keys(patch).length > 0) {
      onUpdate(note.id, patch);
    }
    if (!titleTooLong && !contentTooLong && positionValid && validateNotePatch(patch).valid) {
      onOpenChange(false);
    }
  };

  const handleColorChange = (color: NoteColor) => {
    if (color !== note.color) {
      onUpdate(note.id, { color });
    }
  };

  const handleStatusChange = (status: NoteStatus) => {
    if (status !== note.status) {
      onUpdate(note.id, { status });
    }
  };

  const handleNudge = (dx: number, dy: number) => {
    const nextX = clampCoordinate(note.x + dx);
    const nextY = clampCoordinate(note.y + dy);
    setDraft(({ title, content }) => ({ title, content }));
    onUpdate(note.id, { x: nextX, y: nextY });
  };

  const handleResetPosition = () => {
    const centered = clampNoteToWorldBounds(
      WORLD_CENTER_X - NOTE_CARD_WIDTH / 2,
      WORLD_CENTER_Y - NOTE_CARD_ESTIMATED_HEIGHT / 2
    );
    setDraft(({ title, content }) => ({ title, content }));
    onUpdate(note.id, { x: centered.x, y: centered.y, bringToFront: true });
  };

  return (
    <DialogContent className="workspace-scrollbar sm:max-w-lg max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto overscroll-contain border-white/12 bg-popover p-0">
        <div
          className="h-2 w-full shrink-0"
          style={{ backgroundColor: colorTheme.swatch }}
          aria-hidden="true"
        />

        <form ref={formRef} onSubmit={handleSaveText} className="grid min-w-0">
          <div className="grid min-w-0 gap-4 p-4 sm:p-5">
            <DialogHeader>
              <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
                <DialogTitle className="text-base font-semibold">Edit note</DialogTitle>
                <SaveStatus
                  status={syncStatus}
                  errorMessage={error?.message}
                  onRetry={() => onRetry(note.id)}
                  tone="surface"
                />
              </div>
              <DialogDescription className="text-xs text-muted-foreground">
                Changes save to your workspace. Last updated{" "}
                {formatManilaTimestamp(note.updatedAt) || "just now"} (Manila time).
              </DialogDescription>
            </DialogHeader>

            {error && (
              <div
                role="alert"
                className="min-w-0 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-red-200"
              >
                {error.message}
              </div>
            )}

            <div className="grid min-w-0 gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="editor-note-title" className="text-xs font-medium text-foreground">
                  Title
                </label>
                <span
                  className={cn(
                    "text-[11px] tabular-nums",
                    titleTooLong ? "text-red-400 font-medium" : "text-muted-foreground"
                  )}
                >
                  {title.length}/{NOTE_LIMITS.titleLength}
                </span>
              </div>
              <Input
                id="editor-note-title"
                value={title}
                onChange={(e) => {
                  const value = e.target.value;
                  setDraft((current) => ({ ...current, title: value }));
                }}
                placeholder="Short heading (optional)"
                aria-invalid={titleTooLong || Boolean(error?.fieldErrors?.title)}
                className="h-9 min-w-0"
              />
              {(titleTooLong || error?.fieldErrors?.title) && (
                <p className="text-xs text-red-400">
                  {error?.fieldErrors?.title?.[0] ??
                    `Title must be ${NOTE_LIMITS.titleLength} characters or fewer.`}
                </p>
              )}
            </div>

            <div className="grid min-w-0 gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="editor-note-content" className="text-xs font-medium text-foreground">
                  Note
                </label>
                <span
                  className={cn(
                    "text-[11px] tabular-nums",
                    contentTooLong ? "text-red-400 font-medium" : "text-muted-foreground"
                  )}
                >
                  {content.length.toLocaleString()}/{NOTE_LIMITS.contentLength.toLocaleString()}
                </span>
              </div>
              <Textarea
                id="editor-note-content"
                value={content}
                onChange={(e) => {
                  const value = e.target.value;
                  setDraft((current) => ({ ...current, content: value }));
                }}
                placeholder="Write a reminder, checklist, or quick thought…"
                rows={5}
                aria-invalid={contentTooLong || Boolean(error?.fieldErrors?.content)}
                className="workspace-scrollbar min-h-28 max-h-60 min-w-0 resize-y overflow-y-auto overscroll-contain break-words"
              />
              {(contentTooLong || error?.fieldErrors?.content) && (
                <p className="text-xs text-red-400">
                  {error?.fieldErrors?.content?.[0] ??
                    `Content must be ${NOTE_LIMITS.contentLength.toLocaleString()} characters or fewer.`}
                </p>
              )}
            </div>

            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className="grid min-w-0 gap-1.5">
                <span className="text-xs font-medium text-foreground">Color</span>
                <NoteColorPicker
                  value={note.color}
                  onChange={handleColorChange}
                  ariaLabel="Choose note color"
                />
              </div>

              <div className="grid min-w-0 gap-1.5">
                <span className="text-xs font-medium text-foreground">Status</span>
                <div className="inline-flex flex-wrap gap-1.5" role="radiogroup" aria-label="Note status">
                  {NOTE_STATUSES.map((statusId) => {
                    const meta = NOTE_STATUS_META[statusId];
                    const active = note.status === statusId;
                    return (
                      <Button
                        key={statusId}
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="text-foreground [&[aria-checked=true]>span]:underline [&[aria-checked=true]>span]:underline-offset-3"
                        role="radio"
                        aria-checked={active}
                        onClick={() => handleStatusChange(statusId)}
                      >
                        <NoteStatusIcon
                          status={statusId}
                          className="size-3.5"
                        />
                        <span>{meta.label}</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid min-w-0 gap-2.5 rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  Canvas position (0–{NOTE_LIMITS.coordinateMax})
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => onBringToFront(note.id)}
                  >
                    <Layers className="size-3" aria-hidden="true" />
                    Bring to front
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={handleResetPosition}
                  >
                    <RotateCcw className="size-3" aria-hidden="true" />
                    Center
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="editor-note-x" className="text-xs text-muted-foreground">
                    X
                  </label>
                  <Input
                    id="editor-note-x"
                    type="number"
                    inputMode="numeric"
                    min={NOTE_LIMITS.coordinateMin}
                    max={NOTE_LIMITS.coordinateMax}
                    step={1}
                    value={xInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraft((current) => ({ ...current, x: value }));
                    }}
                    aria-invalid={!positionValid}
                    className="w-20 h-7 text-xs tabular-nums"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label htmlFor="editor-note-y" className="text-xs text-muted-foreground">
                    Y
                  </label>
                  <Input
                    id="editor-note-y"
                    type="number"
                    inputMode="numeric"
                    min={NOTE_LIMITS.coordinateMin}
                    max={NOTE_LIMITS.coordinateMax}
                    step={1}
                    value={yInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraft((current) => ({ ...current, y: value }));
                    }}
                    aria-invalid={!positionValid}
                    className="w-20 h-7 text-xs tabular-nums"
                  />
                </div>

                <div className="ml-auto flex items-center gap-1" aria-label="Nudge position">
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="outline"
                    aria-label="Move left 40 pixels"
                    onClick={() => handleNudge(-40, 0)}
                  >
                    <ArrowLeft className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="outline"
                    aria-label="Move up 40 pixels"
                    onClick={() => handleNudge(0, -40)}
                  >
                    <ArrowUp className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="outline"
                    aria-label="Move down 40 pixels"
                    onClick={() => handleNudge(0, 40)}
                  >
                    <ArrowDown className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="outline"
                    aria-label="Move right 40 pixels"
                    onClick={() => handleNudge(40, 0)}
                  >
                    <ArrowRight className="size-3" />
                  </Button>
                </div>
              </div>
              {!positionValid && (
                <p className="text-xs text-red-400">
                  Enter whole numbers between {NOTE_LIMITS.coordinateMin} and{" "}
                  {NOTE_LIMITS.coordinateMax}.
                </p>
              )}
            </div>
          </div>

          <TextEditContextMenu
            containerRef={formRef}
            noticePlacement="dialog"
          />

          <DialogFooter className="mx-0 mb-0 px-4 sm:px-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
            <Button
              type="submit"
              disabled={titleTooLong || contentTooLong || !positionValid}
            >
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
  );
}
