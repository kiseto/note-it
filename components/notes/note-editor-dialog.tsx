"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Calendar,
  Check,
  ChevronDown,
  CircleOff,
  CirclePlus,
  Flag,
  Layers,
  Minus,
  RotateCcw,
  Square,
  X,
} from "lucide-react";
import {
  checklistsEqual,
  clampCoordinate,
  NOTE_LIMITS,
  NOTE_STATUSES,
  type NoteChecklistItem,
  type NoteColor,
  type NotePriority,
  type NoteStatus,
  type UpdateNoteRequest,
} from "@/lib/contracts/notes";
import type { NotesStorageProvider } from "@/lib/contracts/notes-storage";
import { validateNotePatch } from "@/lib/contracts/notes-validation";
import {
  WORLD_CENTER_X,
  WORLD_CENTER_Y,
  clampNoteToWorldBounds,
  getEffectiveNoteSize,
  getExpandNotePatch,
} from "@/lib/canvas-viewport";
import { formatCalendarDate, formatManilaTimestamp } from "@/lib/notes-client";
import {
  getSafeFieldErrorMessage,
  getSafeSaveErrorMessage,
  SAFE_VALIDATION_MESSAGES,
} from "@/lib/note-error-messages";
import {
  countCodePoints,
  getSafeNativeMaxLength,
} from "@/lib/note-text-limits";
import type { WorkspaceTagSummary } from "@/lib/note-search";
import type { NoteRecord } from "@/lib/notes-store";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SaveStatus } from "@/components/shared/save-status";
import {
  BodyHashtagSuggestMenu,
  useBodyHashtagSuggest,
} from "./note-body-tag-suggest";
import { NoteChecklistEditor } from "./note-checklist-editor";
import { NoteColorPicker } from "./note-color-picker";
import { NoteDatePicker } from "./note-date-picker";
import {
  applyChecklistDraftChange,
  applyDimensionDraftChange,
  getChecklistDraftValidationIssue,
  resolveNoteEditorDraft,
  sanitizeChecklistForSave,
  type NoteEditorDraft,
} from "./note-editor-draft";
import { NotePriorityIcon } from "./note-priority-icon";
import { NoteStatusIcon } from "./note-status-icon";
import {
  NOTE_COLOR_THEMES,
  NOTE_PRIORITY_DISPLAY_ORDER,
  NOTE_PRIORITY_META,
  NOTE_STATUS_META,
} from "./note-theme";
import { TextEditContextMenu } from "./text-edit-context-menu";
import { useCodePointInput } from "./use-code-point-input";
import { cn } from "@/lib/utils";

export interface NoteEditorDialogProps {
  record: NoteRecord | null;
  provider?: NotesStorageProvider;
  open: boolean;
  initialFocusField?: "title" | "date" | "priority" | "checklist";
  workspaceTags?: readonly WorkspaceTagSummary[];
  onOpenChange: (open: boolean) => void;
  onUpdate: (id: string, patch: UpdateNoteRequest) => void;
  onRetry: (id: string) => void;
  onBringToFront: (id: string) => void;
}

export function NoteEditorDialog({
  record,
  provider,
  open,
  initialFocusField,
  workspaceTags,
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
        initialFocusField={initialFocusField}
        workspaceTags={workspaceTags}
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
  initialFocusField?: "title" | "date" | "priority" | "checklist";
  workspaceTags?: readonly WorkspaceTagSummary[];
  onOpenChange: (open: boolean) => void;
  onUpdate: (id: string, patch: UpdateNoteRequest) => void;
  onRetry: (id: string) => void;
  onBringToFront: (id: string) => void;
}

const PILL_IDLE_CLASS =
  "border-border bg-transparent text-foreground/90 hover:bg-accent/70 hover:text-foreground dark:border-white/14 dark:bg-transparent dark:hover:bg-white/8";
const PILL_ACTIVE_CLASS =
  "border-foreground/22 bg-secondary/80 text-foreground hover:bg-secondary dark:border-white/18 dark:bg-white/10 dark:hover:bg-white/14";

function NoteEditorDialogBody({
  record,
  provider,
  initialFocusField,
  workspaceTags,
  onOpenChange,
  onUpdate,
  onRetry,
  onBringToFront,
}: NoteEditorDialogBodyProps) {
  const [draft, setDraft] = React.useState<NoteEditorDraft>({});
  const formRef = React.useRef<HTMLFormElement | null>(null);
  const titleInputRef = React.useRef<HTMLInputElement | null>(null);
  const contentTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const dateTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const priorityTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const checklistAddButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const checklistFirstInputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const widthInputRef = React.useRef<HTMLInputElement | null>(null);
  const heightInputRef = React.useRef<HTMLInputElement | null>(null);
  const [widthBadInput, setWidthBadInput] = React.useState(false);
  const [heightBadInput, setHeightBadInput] = React.useState(false);
  const [awaitingExpandClamp, setAwaitingExpandClamp] = React.useState(false);

  const { note, syncStatus, error } = record;
  const [prevSyncedChecklist, setPrevSyncedChecklist] = React.useState(
    note.checklist
  );
  if (prevSyncedChecklist !== note.checklist) {
    setPrevSyncedChecklist(note.checklist);
    if (
      draft.checklist !== undefined &&
      checklistsEqual(sanitizeChecklistForSave(draft.checklist), note.checklist)
    ) {
      setDraft((current) =>
        current.checklist
          ? applyChecklistDraftChange(current, current.checklist, note.checklist)
          : current
      );
    }
  }
  const [prevSyncedSize, setPrevSyncedSize] = React.useState<{
    width: number | null;
    height: number | null;
  }>({ width: note.width, height: note.height });
  if (
    prevSyncedSize.width !== note.width ||
    prevSyncedSize.height !== note.height
  ) {
    setPrevSyncedSize({ width: note.width, height: note.height });
    if (draft.width !== undefined || draft.height !== undefined) {
      setDraft((current) => {
        let next = current;
        if (next.width !== undefined) {
          next = applyDimensionDraftChange(next, "width", next.width, note.width);
        }
        if (next.height !== undefined) {
          next = applyDimensionDraftChange(
            next,
            "height",
            next.height,
            note.height
          );
        }
        return next;
      });
    }
  }
  const [prevSyncedPos, setPrevSyncedPos] = React.useState<{
    x: number;
    y: number;
  }>({ x: note.x, y: note.y });
  if (prevSyncedPos.x !== note.x || prevSyncedPos.y !== note.y) {
    const xMovedInward = note.x < prevSyncedPos.x;
    const yMovedInward = note.y < prevSyncedPos.y;
    setPrevSyncedPos({ x: note.x, y: note.y });
    if (awaitingExpandClamp && (xMovedInward || yMovedInward)) {
      setDraft((current) => {
        let changed = false;
        const next = { ...current };
        if (xMovedInward && next.x !== undefined) {
          delete next.x;
          changed = true;
        }
        if (yMovedInward && next.y !== undefined) {
          delete next.y;
          changed = true;
        }
        return changed ? next : current;
      });
    }
  }
  const latestNoteChecklistRef = React.useRef(note.checklist);
  const latestNoteSizeRef = React.useRef({
    width: note.width,
    height: note.height,
  });
  React.useLayoutEffect(() => {
    latestNoteChecklistRef.current = note.checklist;
    latestNoteSizeRef.current = { width: note.width, height: note.height };
  }, [note.checklist, note.height, note.width]);
  const {
    title,
    content,
    checklist,
    checklistEdited,
    checklistValid,
    widthInput,
    heightInput,
    widthValid,
    heightValid,
    sizeValid,
    xInput,
    yInput,
    positionValid,
    patch,
  } = resolveNoteEditorDraft(note, draft);
  const colorTheme = NOTE_COLOR_THEMES[note.color];
  const statusMeta = note.status !== null ? NOTE_STATUS_META[note.status] : null;
  const priorityMeta =
    note.status !== null && note.priority !== null
      ? NOTE_PRIORITY_META[note.priority]
      : null;
  const formattedDate = note.date !== null ? formatCalendarDate(note.date) : "";

  const titleCount = countCodePoints(title);
  const contentCount = countCodePoints(content);
  const titleTooLong = titleCount > NOTE_LIMITS.titleLength;
  const contentTooLong = contentCount > NOTE_LIMITS.contentLength;
  const titleEdited = draft.title !== undefined && title !== note.title;
  const contentEdited = draft.content !== undefined && content !== note.content;
  const checklistDirtyInDialog =
    draft.checklist !== undefined && !checklistsEqual(checklist, note.checklist);
  const widthEdited =
    draft.width !== undefined &&
    widthInput !== (note.width !== null ? String(note.width) : "");
  const heightEdited =
    draft.height !== undefined &&
    heightInput !== (note.height !== null ? String(note.height) : "");
  const hasDraftChanges =
    titleEdited ||
    contentEdited ||
    checklistEdited ||
    checklistDirtyInDialog ||
    widthEdited ||
    heightEdited ||
    xInput !== String(note.x) ||
    yInput !== String(note.y);
  const titleInvalidChars = !title.isWellFormed() || title.includes("\0");
  const contentInvalidChars = !content.isWellFormed() || content.includes("\0");

  const titleBlocksSave =
    (titleTooLong || titleInvalidChars) && (!record.isPersisted || titleEdited);
  const contentBlocksSave =
    (contentTooLong || contentInvalidChars) &&
    (!record.isPersisted || contentEdited);
  const unpersistedChecklistIssue =
    !record.isPersisted && draft.checklist === undefined
      ? getChecklistDraftValidationIssue(checklist)
      : null;
  const checklistBlocksSave = !checklistValid || unpersistedChecklistIssue !== null;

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

  const checklistFieldError = checklistBlocksSave
    ? SAFE_VALIDATION_MESSAGES.checklist
    : !checklistEdited
      ? getSafeFieldErrorMessage("checklist", error)
      : null;

  const dateFieldError = getSafeFieldErrorMessage("date", error);
  const priorityFieldError = getSafeFieldErrorMessage("priority", error);
  const effectiveWidthValid = widthValid && !widthBadInput;
  const effectiveHeightValid = heightValid && !heightBadInput;
  const effectiveSizeValid = sizeValid && !widthBadInput && !heightBadInput;
  const widthFieldError = !effectiveWidthValid
    ? SAFE_VALIDATION_MESSAGES.width
    : !widthEdited
      ? getSafeFieldErrorMessage("width", error)
      : null;
  const heightFieldError = !effectiveHeightValid
    ? SAFE_VALIDATION_MESSAGES.height
    : !heightEdited
      ? getSafeFieldErrorMessage("height", error)
      : null;
  const hasCustomSize =
    note.width !== null ||
    note.height !== null ||
    widthInput.trim() !== "" ||
    heightInput.trim() !== "" ||
    widthBadInput ||
    heightBadInput;

  const safeErrorMessage = error ? getSafeSaveErrorMessage(error, provider) : null;

  const handleTitleDraftChange = React.useCallback((value: string) => {
    setDraft((current) => ({ ...current, title: value }));
  }, []);

  const handleContentDraftChange = React.useCallback((value: string) => {
    setDraft((current) => ({ ...current, content: value }));
  }, []);

  const handleChecklistDraftChange = React.useCallback(
    (nextItems: NoteChecklistItem[]) => {
      setDraft((current) =>
        applyChecklistDraftChange(
          current,
          nextItems,
          latestNoteChecklistRef.current
        )
      );
    },
    []
  );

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

  const bodyTagSuggest = useBodyHashtagSuggest({
    textareaRef: contentTextareaRef,
    value: content,
    workspaceTags,
    onApplyValue: handleContentDraftChange,
  });

  const handleSaveText = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      titleInputHandlers.isComposingRef.current ||
      contentTextareaHandlers.isComposingRef.current ||
      titleBlocksSave ||
      contentBlocksSave ||
      checklistBlocksSave ||
      !positionValid ||
      !effectiveSizeValid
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

  const handleStatusChange = (status: NoteStatus | null) => {
    if (status !== note.status) {
      onUpdate(note.id, { status });
    }
  };

  const handlePriorityChange = (priority: NotePriority | null) => {
    if (note.status === null) return;
    if (priority !== note.priority) {
      onUpdate(note.id, { priority });
    }
  };

  const handleDateChange = (nextDate: string | null) => {
    if (nextDate !== note.date) {
      onUpdate(note.id, { date: nextDate });
    }
  };

  const handleNudge = (dx: number, dy: number) => {
    const nextX = clampCoordinate(note.x + dx);
    const nextY = clampCoordinate(note.y + dy);
    setDraft(
      ({
        title: t,
        content: c,
        checklist: cl,
        checklistBaseline: cb,
        width: w,
        height: h,
      }) => ({
        title: t,
        content: c,
        checklist: cl,
        checklistBaseline: cb,
        width: w,
        height: h,
      })
    );
    onUpdate(note.id, { x: nextX, y: nextY });
  };

  const handleResetPosition = () => {
    const { width, height } = getEffectiveNoteSize(note);
    const centered = clampNoteToWorldBounds(
      WORLD_CENTER_X - width / 2,
      WORLD_CENTER_Y - height / 2,
      width,
      height
    );
    setDraft(
      ({
        title: t,
        content: c,
        checklist: cl,
        checklistBaseline: cb,
        width: w,
        height: h,
      }) => ({
        title: t,
        content: c,
        checklist: cl,
        checklistBaseline: cb,
        width: w,
        height: h,
      })
    );
    onUpdate(note.id, { x: centered.x, y: centered.y, bringToFront: true });
  };

  const handleToggleMinimized = () => {
    if (note.isMinimized) {
      setAwaitingExpandClamp(true);
      const expandPatch = getExpandNotePatch(note);
      if (expandPatch.x !== undefined && expandPatch.y !== undefined) {
        const xClamped = expandPatch.x !== note.x;
        const yClamped = expandPatch.y !== note.y;
        if (xClamped || yClamped) {
          setDraft((current) => {
            const next = { ...current };
            if (xClamped) delete next.x;
            if (yClamped) delete next.y;
            return next;
          });
        }
      }
      onUpdate(note.id, expandPatch);
    } else {
      setAwaitingExpandClamp(false);
      onUpdate(note.id, { isMinimized: true });
    }
  };

  const handleResetSize = () => {
    // Move keyboard focus off the button before clearing/persisting disables it.
    widthInputRef.current?.focus();
    setWidthBadInput(false);
    setHeightBadInput(false);
    if (widthInputRef.current) widthInputRef.current.value = "";
    if (heightInputRef.current) heightInputRef.current.value = "";
    setDraft(
      ({
        title: t,
        content: c,
        checklist: cl,
        checklistBaseline: cb,
        x: dx,
        y: dy,
      }) => ({
        title: t,
        content: c,
        checklist: cl,
        checklistBaseline: cb,
        x: dx,
        y: dy,
      })
    );
    if (note.width !== null || note.height !== null) {
      onUpdate(note.id, { width: null, height: null });
    }
  };

  return (
    <DialogContent
      initialFocus={
        initialFocusField === "date"
          ? dateTriggerRef
          : initialFocusField === "priority" && note.status !== null
            ? priorityTriggerRef
            : initialFocusField === "checklist"
              ? checklist.length >= NOTE_LIMITS.checklistMaxItems
                ? checklistFirstInputRef
                : checklistAddButtonRef
              : undefined
      }
      className="workspace-scrollbar flex flex-col sm:max-w-lg max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden border-border bg-popover p-0 dark:border-white/12"
    >
      <div
        className="h-1.5 w-full shrink-0"
        style={{ backgroundColor: colorTheme.swatch }}
        aria-hidden="true"
      />

      <form
        ref={formRef}
        onSubmit={handleSaveText}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <div className="shrink-0 border-b border-border/50 px-4 pt-4 pb-3 sm:px-5 dark:border-white/8">
          <DialogHeader className="gap-1">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <DialogTitle className="text-base font-semibold tracking-[-0.01em]">
                Edit note
              </DialogTitle>
              <SaveStatus
                status={
                  hasDraftChanges && syncStatus === "saved" ? "idle" : syncStatus
                }
                errorMessage={safeErrorMessage}
                onRetry={() => onRetry(note.id)}
                tone="surface"
              />
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              Last updated {formatManilaTimestamp(note.updatedAt) || "just now"}{" "}
              (Manila time).
            </DialogDescription>
          </DialogHeader>
        </div>

        <div
          data-testid="editor-dialog-body"
          className="workspace-scrollbar grid min-h-0 min-w-0 flex-1 gap-3.5 overflow-y-auto overscroll-contain p-4 sm:px-5 sm:py-4"
        >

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
              <label
                htmlFor="editor-note-title"
                className="text-xs font-medium text-foreground"
              >
                Title
              </label>
              {titleCount >= NOTE_LIMITS.titleLength * 0.9 && (
                <span
                  data-testid="editor-title-count"
                  className={cn(
                    "text-[11px] tabular-nums",
                    titleTooLong
                      ? "font-medium text-red-600 dark:text-red-400"
                      : "text-muted-foreground"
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
              <label
                htmlFor="editor-note-content"
                className="text-xs font-medium text-foreground"
              >
                Note
              </label>
              {contentCount >= NOTE_LIMITS.contentLength * 0.9 && (
                <span
                  data-testid="editor-content-count"
                  className={cn(
                    "text-[11px] tabular-nums",
                    contentTooLong
                      ? "font-medium text-red-600 dark:text-red-400"
                      : "text-muted-foreground"
                  )}
                >
                  {contentCount.toLocaleString()}/
                  {NOTE_LIMITS.contentLength.toLocaleString()}
                </span>
              )}
            </div>
            <div className="relative">
              <Textarea
                ref={contentTextareaRef}
                id="editor-note-content"
                value={content}
                maxLength={getSafeNativeMaxLength(NOTE_LIMITS.contentLength)}
                data-max-code-points={NOTE_LIMITS.contentLength}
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
                onBlur={bodyTagSuggest.close}
                onPaste={contentTextareaHandlers.handlePaste}
                onCompositionStart={(e) => {
                  contentTextareaHandlers.handleCompositionStart(e);
                  bodyTagSuggest.handleCompositionStart();
                }}
                onCompositionEnd={(e) => {
                  contentTextareaHandlers.handleCompositionEnd(e);
                  bodyTagSuggest.handleCompositionEnd(e.currentTarget);
                }}
                placeholder="Write a reminder, checklist, or quick thought…"
                rows={5}
                aria-invalid={Boolean(contentFieldError)}
                className="workspace-scrollbar min-h-28 max-h-60 min-w-0 resize-y overflow-y-auto overscroll-contain break-words"
              />
              <BodyHashtagSuggestMenu
                open={bodyTagSuggest.isOpen}
                suggestions={bodyTagSuggest.suggestions}
                activeIndex={bodyTagSuggest.activeIndex}
                onHoverIndex={bodyTagSuggest.setActiveIndex}
                onSelect={bodyTagSuggest.selectTag}
              />
            </div>
            {contentFieldError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {contentFieldError}
              </p>
            )}
          </div>

          {/* Inline metadata action pill bar: Status, Priority, Date */}
          <div className="grid min-w-0 gap-2">
            <div
              data-testid="editor-metadata-pills"
              className="flex flex-wrap items-center gap-2"
            >
              {/* 1. Task status dropdown pill */}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="editor-status-trigger"
                      data-active={note.status !== null ? "true" : "false"}
                      aria-label={
                        statusMeta
                          ? `Task status: ${statusMeta.label}`
                          : "Add task status"
                      }
                      className={cn(
                        "h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium",
                        note.status !== null ? PILL_ACTIVE_CLASS : PILL_IDLE_CLASS
                      )}
                    />
                  }
                >
                  {note.status !== null && statusMeta ? (
                    <>
                      <NoteStatusIcon
                        status={note.status}
                        className="size-3.5"
                        checkColor="var(--popover)"
                      />
                      <span>{statusMeta.label}</span>
                      <ChevronDown
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </>
                  ) : (
                    <>
                      <CirclePlus
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span>Add task status</span>
                    </>
                  )}
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-48"
                  data-testid="editor-status-menu"
                >
                  <DropdownMenuGroup>
                    {NOTE_STATUSES.map((statusId) => (
                      <DropdownMenuItem
                        key={statusId}
                        onClick={() => handleStatusChange(statusId)}
                      >
                        <NoteStatusIcon
                          status={statusId}
                          className="size-3.5"
                          checkColor="var(--popover)"
                        />
                        <span className="flex-1">
                          {NOTE_STATUS_META[statusId].label}
                        </span>
                        {note.status === statusId && (
                          <Check
                            className="size-3.5 text-muted-foreground"
                            aria-hidden="true"
                          />
                        )}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                  {note.status !== null && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuItem
                          onClick={() => handleStatusChange(null)}
                        >
                          <CircleOff className="size-3.5" />
                          <span>Remove task status</span>
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* 2. Task priority dropdown pill */}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      ref={priorityTriggerRef}
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={note.status === null}
                      data-testid="editor-priority-trigger"
                      data-active={priorityMeta !== null ? "true" : "false"}
                      aria-label={
                        note.status === null
                          ? "Priority (add a task status first)"
                          : priorityMeta
                            ? `Priority: ${priorityMeta.label}`
                            : "Add priority"
                      }
                      className={cn(
                        "h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium",
                        note.status === null
                          ? "border-border/70 bg-transparent text-muted-foreground dark:border-white/10"
                          : priorityMeta !== null
                            ? PILL_ACTIVE_CLASS
                            : PILL_IDLE_CLASS
                      )}
                    />
                  }
                >
                  {note.status === null ? (
                    <>
                      <Flag
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span>Priority</span>
                    </>
                  ) : priorityMeta !== null ? (
                    <>
                      <NotePriorityIcon
                        priority={priorityMeta.id}
                        className="size-3.5"
                      />
                      <span>{priorityMeta.label}</span>
                      <ChevronDown
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </>
                  ) : (
                    <>
                      <Flag
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span>Add priority</span>
                    </>
                  )}
                </DropdownMenuTrigger>
                {note.status !== null && (
                  <DropdownMenuContent
                    align="start"
                    className="w-44"
                    data-testid="editor-priority-menu"
                  >
                    <DropdownMenuGroup>
                      {NOTE_PRIORITY_DISPLAY_ORDER.map((priorityId) => (
                        <DropdownMenuItem
                          key={priorityId}
                          onClick={() => handlePriorityChange(priorityId)}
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
                            onClick={() => handlePriorityChange(null)}
                          >
                            <X className="size-3.5" />
                            <span>Clear priority</span>
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                      </>
                    )}
                  </DropdownMenuContent>
                )}
              </DropdownMenu>

              {/* 3. Calendar date picker pill */}
              <NoteDatePicker
                value={note.date}
                onChange={handleDateChange}
                align="start"
                trigger={
                  <Button
                    ref={dateTriggerRef}
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="editor-date-trigger"
                    data-active={note.date !== null ? "true" : "false"}
                    data-date={note.date ?? undefined}
                    aria-label={
                      formattedDate ? `Date: ${formattedDate}` : "Add date"
                    }
                    className={cn(
                      "h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium",
                      note.date !== null ? PILL_ACTIVE_CLASS : PILL_IDLE_CLASS
                    )}
                  />
                }
              >
                <Calendar
                  className={cn(
                    "size-3.5",
                    note.date === null && "text-muted-foreground"
                  )}
                  aria-hidden="true"
                />
                <span>{formattedDate || "Add date"}</span>
              </NoteDatePicker>
            </div>

            {note.status === null && (
              <p
                data-testid="editor-priority-hint"
                className="text-[11px] text-muted-foreground"
              >
                Add a task status to set priority.
              </p>
            )}
            {priorityFieldError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {priorityFieldError}
              </p>
            )}
            {dateFieldError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {dateFieldError}
              </p>
            )}
          </div>

          <div
            className="border-t border-border/60 dark:border-white/10"
            aria-hidden="true"
          />

          {/* Interactive checklist editor */}
          <NoteChecklistEditor
            items={checklist}
            onChange={handleChecklistDraftChange}
            errorMessage={checklistFieldError}
            addButtonRef={checklistAddButtonRef}
            firstInputRef={checklistFirstInputRef}
          />

          <div
            className="border-t border-border/60 dark:border-white/10"
            aria-hidden="true"
          />

          {/* Color swatches row */}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-medium text-foreground">Color</span>
            <NoteColorPicker
              value={note.color}
              onChange={handleColorChange}
              ariaLabel="Choose note color"
            />
          </div>

          {/* Canvas position controls */}
          <div className="grid min-w-0 gap-2.5 rounded-lg border border-border bg-muted/45 p-3 dark:border-white/10 dark:bg-black/20">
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
                <label
                  htmlFor="editor-note-x"
                  className="text-xs text-muted-foreground"
                >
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
                    setAwaitingExpandClamp(false);
                    setDraft((current) => ({ ...current, x: value }));
                  }}
                  aria-invalid={!positionValid}
                  className="h-7 w-20 text-xs tabular-nums"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="editor-note-y"
                  className="text-xs text-muted-foreground"
                >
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
                    setAwaitingExpandClamp(false);
                    setDraft((current) => ({ ...current, y: value }));
                  }}
                  aria-invalid={!positionValid}
                  className="h-7 w-20 text-xs tabular-nums"
                />
              </div>

              <div
                className="ml-auto flex items-center gap-1"
                aria-label="Nudge position"
              >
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

          {/* Card size & minimize controls */}
          <div
            data-testid="editor-card-size-section"
            className="grid min-w-0 gap-2.5 rounded-lg border border-border bg-muted/45 p-3 dark:border-white/10 dark:bg-black/20"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                Card size
              </span>
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="editor-minimize-toggle"
                  onClick={handleToggleMinimized}
                >
                  {note.isMinimized ? (
                    <>
                      <Square className="size-3" aria-hidden="true" />
                      Expand
                    </>
                  ) : (
                    <>
                      <Minus className="size-3" aria-hidden="true" />
                      Minimize
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="editor-reset-size"
                  disabled={!hasCustomSize}
                  onClick={handleResetSize}
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  Reset size
                </Button>
              </div>
            </div>

            <div className="grid min-w-0 grid-cols-2 gap-2">
              <div className="grid min-w-0 gap-1">
                <label
                  htmlFor="editor-note-width"
                  className="text-xs text-muted-foreground"
                >
                  Width ({NOTE_LIMITS.widthMin}–{NOTE_LIMITS.widthMax})
                </label>
                <Input
                  ref={widthInputRef}
                  id="editor-note-width"
                  data-testid="editor-note-width"
                  type="number"
                  inputMode="numeric"
                  min={NOTE_LIMITS.widthMin}
                  max={NOTE_LIMITS.widthMax}
                  step={1}
                  placeholder="280 (auto)"
                  value={widthInput}
                  onInput={(e) => {
                    setWidthBadInput(Boolean(e.currentTarget.validity.badInput));
                  }}
                  onChange={(e) => {
                    const value = e.target.value;
                    setWidthBadInput(Boolean(e.currentTarget.validity.badInput));
                    setDraft((current) =>
                      applyDimensionDraftChange(
                        current,
                        "width",
                        value,
                        latestNoteSizeRef.current.width
                      )
                    );
                  }}
                  aria-invalid={Boolean(widthFieldError)}
                  className="h-7 min-w-0 text-xs tabular-nums"
                />
              </div>
              <div className="grid min-w-0 gap-1">
                <label
                  htmlFor="editor-note-height"
                  className="text-xs text-muted-foreground"
                >
                  Height ({NOTE_LIMITS.heightMin}–{NOTE_LIMITS.heightMax})
                </label>
                <Input
                  ref={heightInputRef}
                  id="editor-note-height"
                  data-testid="editor-note-height"
                  type="number"
                  inputMode="numeric"
                  min={NOTE_LIMITS.heightMin}
                  max={NOTE_LIMITS.heightMax}
                  step={1}
                  placeholder="Auto"
                  value={heightInput}
                  onInput={(e) => {
                    setHeightBadInput(Boolean(e.currentTarget.validity.badInput));
                  }}
                  onChange={(e) => {
                    const value = e.target.value;
                    setHeightBadInput(Boolean(e.currentTarget.validity.badInput));
                    setDraft((current) =>
                      applyDimensionDraftChange(
                        current,
                        "height",
                        value,
                        latestNoteSizeRef.current.height
                      )
                    );
                  }}
                  aria-invalid={Boolean(heightFieldError)}
                  className="h-7 min-w-0 text-xs tabular-nums"
                />
              </div>
            </div>

            {widthFieldError && (
              <p
                data-testid="editor-width-error"
                className="text-xs text-red-600 dark:text-red-400"
              >
                {widthFieldError}
              </p>
            )}
            {heightFieldError && (
              <p
                data-testid="editor-height-error"
                className="text-xs text-red-600 dark:text-red-400"
              >
                {heightFieldError}
              </p>
            )}
          </div>
        </div>

        <TextEditContextMenu
          containerRef={formRef}
          noticePlacement="dialog"
        />

        <DialogFooter className="mx-0 mb-0 shrink-0 px-4 sm:px-5">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          <Button
            type="submit"
            disabled={
              titleBlocksSave ||
              contentBlocksSave ||
              checklistBlocksSave ||
              !positionValid ||
              !effectiveSizeValid
            }
          >
            Save changes
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
