"use client";

import * as React from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Plus,
  X,
} from "lucide-react";
import {
  NOTE_LIMITS,
  type NoteChecklistItem,
} from "@/lib/contracts/notes";
import {
  countCodePoints,
  getSafeNativeMaxLength,
} from "@/lib/note-text-limits";
import { cn } from "@/lib/utils";
import { useCodePointInput } from "./use-code-point-input";

function generateChecklistItemId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID().toLowerCase();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

export interface NoteChecklistEditorProps {
  items: readonly NoteChecklistItem[];
  onChange: (nextItems: NoteChecklistItem[]) => void;
  errorMessage?: string | null;
  addButtonRef?: React.RefObject<HTMLButtonElement | null>;
  firstInputRef?: React.RefObject<HTMLTextAreaElement | null>;
}

type ChecklistRemovalFocusMode = "previous-input" | "adjacent-remove";

interface ChecklistRowProps {
  item: NoteChecklistItem;
  index: number;
  total: number;
  canAddMore: boolean;
  isDragging: boolean;
  isDragOver: boolean;
  firstInputRef?: React.RefObject<HTMLTextAreaElement | null>;
  registerInputRef: (id: string, el: HTMLTextAreaElement | null) => void;
  registerRemoveButtonRef: (id: string, el: HTMLButtonElement | null) => void;
  onToggleChecked: (index: number) => void;
  onChangeText: (index: number, nextText: string) => void;
  onInsertAfter: (index: number) => void;
  onRemoveAt: (index: number, focusMode: ChecklistRemovalFocusMode) => void;
  onMove: (fromIndex: number, toIndex: number) => void;
  onDragStartRow: (index: number) => void;
  onDragOverRow: (index: number) => void;
  onDropRow: (index: number) => void;
  onDragEndRow: () => void;
}

function ChecklistEditorRow({
  item,
  index,
  total,
  canAddMore,
  isDragging,
  isDragOver,
  firstInputRef,
  registerInputRef,
  registerRemoveButtonRef,
  onToggleChecked,
  onChangeText,
  onInsertAfter,
  onRemoveAt,
  onMove,
  onDragStartRow,
  onDragOverRow,
  onDropRow,
  onDragEndRow,
}: ChecklistRowProps) {
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const [dragArmed, setDragArmed] = React.useState(false);

  const setCombinedRef = React.useCallback(
    (el: HTMLTextAreaElement | null) => {
      inputRef.current = el;
      registerInputRef(item.id, el);
      if (index === 0 && firstInputRef) {
        firstInputRef.current = el;
      }
    },
    [firstInputRef, index, item.id, registerInputRef]
  );

  const setRemoveButtonRef = React.useCallback(
    (el: HTMLButtonElement | null) => {
      registerRemoveButtonRef(item.id, el);
    },
    [item.id, registerRemoveButtonRef]
  );

  const handleValueChange = React.useCallback(
    (nextValue: string) => {
      onChangeText(index, nextValue);
    },
    [index, onChangeText]
  );

  const inputHandlers = useCodePointInput({
    ref: inputRef,
    value: item.text,
    maxCodePoints: NOTE_LIMITS.checklistItemLength,
    singleLine: false,
    onValueChange: handleValueChange,
  });

  const codePointCount = countCodePoints(item.text);
  const isRowInvalid =
    !item.text.isWellFormed() ||
    item.text.includes("\0") ||
    codePointCount > NOTE_LIMITS.checklistItemLength;
  const showItemCount = codePointCount >= NOTE_LIMITS.checklistItemLength * 0.85;
  const lineCount = Math.min(4, Math.max(1, item.text.split("\n").length));

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (inputHandlers.isComposingRef.current || event.nativeEvent.isComposing) {
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (canAddMore || index + 1 < total) {
        onInsertAfter(index);
      }
      return;
    }

    if (event.key === "Backspace" && item.text.length === 0) {
      event.preventDefault();
      onRemoveAt(index, "previous-input");
    }
  };

  const itemLabel = item.text.trim() || `item ${index + 1}`;

  return (
    <div
      data-testid="editor-checklist-item"
      data-item-id={item.id}
      data-checked={item.checked ? "true" : "false"}
      draggable={dragArmed}
      onDragStart={(event) => {
        if (!dragArmed) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(index));
        onDragStartRow(index);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onDragOverRow(index);
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDropRow(index);
        setDragArmed(false);
      }}
      onDragEnd={() => {
        setDragArmed(false);
        onDragEndRow();
      }}
      className={cn(
        "group/checkrow flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors",
        "border-border/80 bg-background/40 focus-within:border-ring/70 dark:border-white/12 dark:bg-black/20",
        isRowInvalid && "border-red-500/70 dark:border-red-400/70",
        isDragging && "opacity-55",
        isDragOver && "border-primary/70 bg-accent/40"
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={item.checked}
        aria-label={
          item.checked
            ? `Mark "${itemLabel}" as incomplete`
            : `Mark "${itemLabel}" as complete`
        }
        data-testid="editor-checklist-checkbox"
        onClick={() => onToggleChecked(index)}
        className={cn(
          "inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          item.checked
            ? "border-foreground/80 bg-foreground text-background"
            : "border-muted-foreground/55 bg-transparent hover:border-foreground/80"
        )}
      >
        {item.checked && (
          <Check className="size-3" strokeWidth={2.75} aria-hidden="true" />
        )}
      </button>

      <textarea
        ref={setCombinedRef}
        rows={lineCount}
        value={item.text}
        maxLength={getSafeNativeMaxLength(NOTE_LIMITS.checklistItemLength)}
        data-max-code-points={NOTE_LIMITS.checklistItemLength}
        data-testid="editor-checklist-input"
        aria-label={`Checklist item ${index + 1}`}
        aria-invalid={isRowInvalid || undefined}
        placeholder="Checklist item…"
        onChange={inputHandlers.handleChange}
        onPaste={inputHandlers.handlePaste}
        onCompositionStart={inputHandlers.handleCompositionStart}
        onCompositionEnd={inputHandlers.handleCompositionEnd}
        onKeyDown={handleKeyDown}
        className={cn(
          "block min-w-0 flex-1 resize-none bg-transparent text-xs sm:text-[13px] leading-snug text-foreground placeholder:text-muted-foreground/70 focus:outline-none",
          item.checked && "line-through text-muted-foreground"
        )}
      />

      {showItemCount && (
        <span
          className={cn(
            "shrink-0 text-[10px] tabular-nums",
            isRowInvalid
              ? "font-medium text-red-600 dark:text-red-400"
              : "text-muted-foreground"
          )}
        >
          {codePointCount}/{NOTE_LIMITS.checklistItemLength}
        </span>
      )}

      <div className="flex shrink-0 items-center gap-0.5">
        <span
          aria-hidden="true"
          title="Drag to reorder"
          data-testid="editor-checklist-drag-handle"
          onPointerDown={() => setDragArmed(true)}
          onPointerUp={() => setDragArmed(false)}
          onPointerCancel={() => setDragArmed(false)}
          onMouseLeave={() => {
            if (!isDragging) setDragArmed(false);
          }}
          className="inline-flex size-5 cursor-grab items-center justify-center rounded text-muted-foreground/75 transition-colors hover:bg-accent/70 hover:text-foreground active:cursor-grabbing"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </span>

        <button
          type="button"
          data-testid="editor-checklist-move-up"
          disabled={index === 0}
          aria-label={`Move "${itemLabel}" up`}
          title="Move up"
          onClick={() => onMove(index, index - 1)}
          className="inline-flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
        >
          <ChevronUp className="size-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="editor-checklist-move-down"
          disabled={index === total - 1}
          aria-label={`Move "${itemLabel}" down`}
          title="Move down"
          onClick={() => onMove(index, index + 1)}
          className="inline-flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
        >
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </button>

        <button
          ref={setRemoveButtonRef}
          type="button"
          data-testid="editor-checklist-remove"
          aria-label={`Remove "${itemLabel}"`}
          title="Remove item"
          onClick={() => onRemoveAt(index, "adjacent-remove")}
          className="inline-flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function NoteChecklistEditor({
  items,
  onChange,
  errorMessage,
  addButtonRef,
  firstInputRef,
}: NoteChecklistEditorProps) {
  const inputRefs = React.useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const removeButtonRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());
  const localAddButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const resolvedAddRef = addButtonRef ?? localAddButtonRef;
  const pendingFocusRef = React.useRef<{
    targetKind: "input" | "remove-button" | "add-button";
    targetId?: string;
    caretToEnd?: boolean;
  } | null>(null);
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = React.useState<number | null>(null);

  const registerInputRef = React.useCallback(
    (id: string, el: HTMLTextAreaElement | null) => {
      if (el) {
        inputRefs.current.set(id, el);
      } else {
        inputRefs.current.delete(id);
      }
    },
    []
  );

  const registerRemoveButtonRef = React.useCallback(
    (id: string, el: HTMLButtonElement | null) => {
      if (el) {
        removeButtonRefs.current.set(id, el);
      } else {
        removeButtonRefs.current.delete(id);
      }
    },
    []
  );

  React.useLayoutEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    if (pending.targetKind === "add-button") {
      resolvedAddRef.current?.focus();
      return;
    }
    if (pending.targetKind === "remove-button" && pending.targetId) {
      const targetButton = removeButtonRefs.current.get(pending.targetId);
      if (targetButton) {
        targetButton.focus();
        return;
      }
      resolvedAddRef.current?.focus();
      return;
    }
    if (pending.targetKind === "input" && pending.targetId) {
      const targetInput = inputRefs.current.get(pending.targetId);
      if (targetInput) {
        targetInput.focus();
        if (pending.caretToEnd) {
          const end = targetInput.value.length;
          targetInput.setSelectionRange(end, end);
        }
      }
    }
  }, [items, resolvedAddRef]);

  const atLimit = items.length >= NOTE_LIMITS.checklistMaxItems;
  const nearLimit = items.length >= NOTE_LIMITS.checklistMaxItems - 5;
  const nonEmptyItems = items.filter((item) => item.text.trim().length > 0);
  const completedCount = nonEmptyItems.filter((item) => item.checked).length;

  const handleToggleChecked = React.useCallback(
    (index: number) => {
      const next = items.map((item, i) =>
        i === index ? { ...item, checked: !item.checked } : item
      );
      onChange(next);
    },
    [items, onChange]
  );

  const handleChangeText = React.useCallback(
    (index: number, nextText: string) => {
      const next = items.map((item, i) =>
        i === index ? { ...item, text: nextText } : item
      );
      onChange(next);
    },
    [items, onChange]
  );

  const handleAddItem = React.useCallback(() => {
    if (items.length >= NOTE_LIMITS.checklistMaxItems) return;
    const newItem: NoteChecklistItem = {
      id: generateChecklistItemId(),
      text: "",
      checked: false,
    };
    pendingFocusRef.current = { targetKind: "input", targetId: newItem.id };
    onChange([...items, newItem]);
  }, [items, onChange]);

  const handleInsertAfter = React.useCallback(
    (index: number) => {
      // If at the max item cap, jump focus to the next existing item cleanly.
      if (items.length >= NOTE_LIMITS.checklistMaxItems) {
        const nextExisting = items[index + 1];
        if (nextExisting) {
          inputRefs.current.get(nextExisting.id)?.focus();
        }
        return;
      }
      // If the very next item is already blank, focus it instead of creating duplicate blank rows.
      const nextExisting = items[index + 1];
      if (nextExisting && nextExisting.text.length === 0) {
        inputRefs.current.get(nextExisting.id)?.focus();
        return;
      }
      const newItem: NoteChecklistItem = {
        id: generateChecklistItemId(),
        text: "",
        checked: false,
      };
      const next = [
        ...items.slice(0, index + 1),
        newItem,
        ...items.slice(index + 1),
      ];
      pendingFocusRef.current = { targetKind: "input", targetId: newItem.id };
      onChange(next);
    },
    [items, onChange]
  );

  const handleRemoveAt = React.useCallback(
    (index: number, focusMode: ChecklistRemovalFocusMode) => {
      const next = items.filter((_, i) => i !== index);
      if (focusMode === "previous-input") {
        if (index > 0 && next[index - 1]) {
          pendingFocusRef.current = {
            targetKind: "input",
            targetId: next[index - 1].id,
            caretToEnd: true,
          };
        } else if (next[0]) {
          pendingFocusRef.current = {
            targetKind: "input",
            targetId: next[0].id,
            caretToEnd: true,
          };
        } else {
          pendingFocusRef.current = { targetKind: "add-button" };
        }
      } else {
        const adjacent = next[Math.min(index, next.length - 1)];
        if (adjacent) {
          pendingFocusRef.current = {
            targetKind: "remove-button",
            targetId: adjacent.id,
          };
        } else {
          pendingFocusRef.current = { targetKind: "add-button" };
        }
      }
      onChange(next);
    },
    [items, onChange]
  );

  const handleMove = React.useCallback(
    (fromIndex: number, toIndex: number) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= items.length ||
        toIndex >= items.length
      ) {
        return;
      }
      const next = items.slice();
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return;
      next.splice(toIndex, 0, moved);
      onChange(next);
    },
    [items, onChange]
  );

  const handleDropRow = React.useCallback(
    (targetIndex: number) => {
      if (dragIndex !== null && dragIndex !== targetIndex) {
        handleMove(dragIndex, targetIndex);
      }
      setDragIndex(null);
      setDragOverIndex(null);
    },
    [dragIndex, handleMove]
  );

  const handleDragEndRow = React.useCallback(() => {
    setDragIndex(null);
    setDragOverIndex(null);
  }, []);

  return (
    <div data-testid="editor-checklist-section" className="grid min-w-0 gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">Checklist</span>
        <div className="flex items-center gap-2 text-[11px] tabular-nums text-muted-foreground">
          {nonEmptyItems.length > 0 && (
            <span data-testid="editor-checklist-progress">
              {completedCount}/{nonEmptyItems.length} done
            </span>
          )}
          {nearLimit && (
            <span
              data-testid="editor-checklist-limit"
              className={cn(
                atLimit && "font-medium text-amber-600 dark:text-amber-300"
              )}
            >
              {atLimit
                ? `Max ${NOTE_LIMITS.checklistMaxItems} items`
                : `${items.length}/${NOTE_LIMITS.checklistMaxItems} items`}
            </span>
          )}
        </div>
      </div>

      {items.length > 0 && (
        <div
          data-testid="editor-checklist-list"
          className="workspace-scrollbar grid max-h-56 min-w-0 gap-1.5 overflow-y-auto overscroll-contain pr-0.5"
        >
          {items.map((item, index) => (
            <ChecklistEditorRow
              key={item.id}
              item={item}
              index={index}
              total={items.length}
              canAddMore={!atLimit}
              isDragging={dragIndex === index}
              isDragOver={dragOverIndex === index && dragIndex !== index}
              firstInputRef={index === 0 ? firstInputRef : undefined}
              registerInputRef={registerInputRef}
              registerRemoveButtonRef={registerRemoveButtonRef}
              onToggleChecked={handleToggleChecked}
              onChangeText={handleChangeText}
              onInsertAfter={handleInsertAfter}
              onRemoveAt={handleRemoveAt}
              onMove={handleMove}
              onDragStartRow={setDragIndex}
              onDragOverRow={setDragOverIndex}
              onDropRow={handleDropRow}
              onDragEndRow={handleDragEndRow}
            />
          ))}
        </div>
      )}

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <button
          ref={resolvedAddRef}
          type="button"
          data-testid="editor-checklist-add"
          disabled={atLimit}
          onClick={handleAddItem}
          className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>Add item</span>
        </button>

        {atLimit && (
          <span className="text-[11px] text-muted-foreground">
            Limit of {NOTE_LIMITS.checklistMaxItems} items reached.
          </span>
        )}
      </div>

      {errorMessage && (
        <p
          role="alert"
          data-testid="editor-checklist-error"
          className="text-xs text-red-600 dark:text-red-400"
        >
          {errorMessage}
        </p>
      )}
    </div>
  );
}
