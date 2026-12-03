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
import type { NotesStorageProvider } from "@/lib/contracts/notes-storage";
import { validateNotePatch } from "@/lib/contracts/notes-validation";
import {
  WORLD_CENTER_X,
  WORLD_CENTER_Y,
  clampNoteToWorldBounds,
} from "@/lib/canvas-viewport";
import { formatManilaTimestamp } from "@/lib/notes-client";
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
import { useCodePointInput } from "./use-code-point-input";
import { cn } from "@/lib/utils";

export interface NoteEditorDialogProps {
  record: NoteRecord | null;
  provider?: NotesStorageProvider;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdate: (id: string, patch: UpdateNoteRequest) => void;
  onRetry: (id: string) => void;
  onBringToFront: (id: string) => void;
}

export function NoteEditorDialog({
  record,
  provider,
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
        provider={provider}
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
  provider?: NotesStorageProvider;
  onOpenChange: (open: boolean) => void;
  onUpdate: (id: string, patch: UpdateNoteRequest) => void;
  onRetry: (id: string) => void;
  onBringToFront: (id: string) => void;
}

function NoteEditorDialogBody({
  record,
  provider,
  onOpenChange,
  onUpdate,
  onRetry,
  onBringToFront,
}: NoteEditorDialogBodyProps) {
  const [draft, setDraft] = React.useState<NoteEditorDraft>({});
  const formRef = React.useRef<HTMLFormElement | null>(null);
  const titleInputRef = React.useRef<HTMLInputElement | null>(null);
  const contentTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  const { note, syncStatus, error } = record;
  const { title, content, xInput, yInput, positionValid, patch } = resolveNoteEditorDraft(note, draft);
  const colorTheme = NOTE_COLOR_THEMES[note.color];
  const titleCount = countCodePoints(title);
  const contentCount = countCodePoints(content);
  const titleTooLong = titleCount > NOTE_LIMITS.titleLength;
  const contentTooLong = contentCount > NOTE_LIMITS.contentLength;
  const titleEdited = draft.title !== undefined && title !== note.title;
  const contentEdited = draft.content !== undefined && content !== note.content;
  const hasDraftChanges = titleEdited || contentEdited ||
    xInput !== String(note.x) || yInput !== String(note.y);
  const titleInvalidChars = !title.isWellFormed() || title.includes("\0");
  const contentInvalidChars = !content.isWellFormed() || content.includes("\0");

  const titleBlocksSave =
    (titleTooLong || titleInvalidChars) && (!record.isPersisted || titleEdited);
  const contentBlocksSave =
    (contentTooLong || contentInvalidChars) && (!record.isPersisted || contentEdited);

  const titleFieldError = titleBlocksSave
    ? titleInvalidChars
      ? SAFE_VALIDATION_MESSAGES.titleInvalidText
      : SAFE_VALIDATION_MESSAGES.titleLength
    : !titleEdited
      ? getSafeFieldErrorMessage("title", error, title)
      : null;

  const contentFieldError = contentBlocksSave
    ? contentInvalidChars
      ? SAFE_VALIDATION_MESSAGES.contentInvalidText
      : SAFE_VALIDATION_MESSAGES.contentLength
    : !contentEdited
      ? getSafeFieldErrorMessage("content", error, content)
      : null;

  const safeErrorMessage = error ? getSafeSaveErrorMessage(error, provider) : null;

  const handleTitleDraftChange = React.useCallback((value: string) => {
    setDraft((current) => ({ ...current, title: value }));
  }, []);

  const handleContentDraftChange = React.useCallback((value: string) => {
    setDraft((current) => ({ ...current, content: value }));
  }, []);

  const titleInputHandlers = useCodePointInput({
    ref: titleInputRef,
    value: title,
    maxCodePoints: NOTE_LIMITS.titleLength,
    singleLine: true,
    onValueChange: handleTitleDraftChange,
  });

  const contentTextareaHandlers = useCodePointInput({
    ref: contentTextareaRef,
    value: content,
    maxCodePoints: NOTE_LIMITS.contentLength,
    singleLine: false,
    onValueChange: handleContentDraftChange,
  });

  const handleSaveText = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      titleInputHandlers.isComposingRef.current ||
      contentTextareaHandlers.isComposingRef.current ||
      titleBlocksSave || contentBlocksSave || !positionValid
    ) {
      return;
    }
    if (Object.keys(patch).length > 0) {
      onUpdate(note.id, patch);
    }
    if (validateNotePatch(patch).valid) {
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
    <DialogContent className="workspace-scrollbar sm:max-w-lg max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto overscroll-contain border-border dark:border-white/12 bg-popover p-0">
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
                  status={hasDraftChanges && syncStatus === "saved" ? "idle" : syncStatus}
                  errorMessage={safeErrorMessage}
                  onRetry={() => onRetry(note.id)}
                  tone="surface"
                />
              </div>
              <DialogDescription className="text-xs text-muted-foreground">
                Changes save to your workspace. Last updated{" "}
                {formatManilaTimestamp(note.updatedAt) || "just now"} (Manila time).
              </DialogDescription>
            </DialogHeader>

            {safeErrorMessage && syncStatus === "error" && (
              <div
                role="alert"
                data-testid="editor-error-banner"
                className="min-w-0 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-red-700 dark:border-destructive/40 dark:text-red-200"
              >
                {safeErrorMessage}
              </div>
            )}

            <div className="grid min-w-0 gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="editor-note-title" className="text-xs font-medium text-foreground">
                  Title
                </label>
                {titleCount >= NOTE_LIMITS.titleLength * 0.9 && (
                  <span
                    data-testid="editor-title-count"
                    className={cn(
                      "text-[11px] tabular-nums",
                      titleTooLong ? "text-red-600 dark:text-red-400 font-medium" : "text-muted-foreground"
                    )}
                  >
                    {titleCount}/{NOTE_LIMITS.titleLength}
                  </span>
                )}
              </div>
              <Input
                ref={titleInputRef}
                id="editor-note-title"
                value={title}
                maxLength={getSafeNativeMaxLength(NOTE_LIMITS.titleLength)}
                data-max-code-points={NOTE_LIMITS.titleLength}
                onChange={titleInputHandlers.handleChange}
                onPaste={titleInputHandlers.handlePaste}
                onCompositionStart={titleInputHandlers.handleCompositionStart}
                onCompositionEnd={titleInputHandlers.handleCompositionEnd}
                placeholder="Short heading (optional)"
                aria-invalid={Boolean(titleFieldError)}
                className="h-9 min-w-0"
              />
              {titleFieldError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {titleFieldError}
                </p>
              )}
            </div>

            <div className="grid min-w-0 gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="editor-note-content" className="text-xs font-medium text-foreground">
                  Note
                </label>
                {contentCount >= NOTE_LIMITS.contentLength * 0.9 && (
                  <span
                    data-testid="editor-content-count"
                    className={cn(
                      "text-[11px] tabular-nums",
                      contentTooLong ? "text-red-600 dark:text-red-400 font-medium" : "text-muted-foreground"
                    )}
                  >
                    {contentCount.toLocaleString()}/{NOTE_LIMITS.contentLength.toLocaleString()}
                  </span>
                )}
              </div>
              <Textarea
                ref={contentTextareaRef}
                id="editor-note-content"
                value={content}
                maxLength={getSafeNativeMaxLength(NOTE_LIMITS.contentLength)}
                data-max-code-points={NOTE_LIMITS.contentLength}
                onChange={contentTextareaHandlers.handleChange}
                onPaste={contentTextareaHandlers.handlePaste}
                onCompositionStart={contentTextareaHandlers.handleCompositionStart}
                onCompositionEnd={contentTextareaHandlers.handleCompositionEnd}
                placeholder="Write a reminder, checklist, or quick thought…"
                rows={5}
                aria-invalid={Boolean(contentFieldError)}
                className="workspace-scrollbar min-h-28 max-h-60 min-w-0 resize-y overflow-y-auto overscroll-contain break-words"
              />
              {contentFieldError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {contentFieldError}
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

            <div className="grid min-w-0 gap-2.5 rounded-lg border border-border bg-muted/45 dark:border-white/10 dark:bg-black/20 p-3">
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
                <p className="text-xs text-red-600 dark:text-red-400">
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
              disabled={titleBlocksSave || contentBlocksSave || !positionValid}
            >
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
  );
}
