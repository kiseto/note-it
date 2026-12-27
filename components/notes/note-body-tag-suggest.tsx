"use client";

import * as React from "react";
import { Hash } from "lucide-react";
import { NOTE_LIMITS } from "@/lib/contracts/notes";
import { countCodePoints } from "@/lib/note-text-limits";
import {
  findActiveBodyHashtag,
  type ActiveBodyHashtag,
  type WorkspaceTagSummary,
} from "@/lib/note-search";
import { cn } from "@/lib/utils";
import {
  applyDiscreteEditableValueChange,
  type TextEditSnapshot,
} from "./text-edit-history";

export interface UseBodyHashtagSuggestOptions {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  workspaceTags?: readonly WorkspaceTagSummary[];
  disabled?: boolean;
  isComposing?: boolean;
  onApplyValue: (nextValue: string) => void;
}

function computeBodyTagInsertion(
  value: string,
  match: ActiveBodyHashtag,
  tag: string
): { nextValue: string; inserted: string; nextCaret: number } | null {
  const before = value.slice(0, match.start);
  const after = value.slice(match.end);
  const needsSpace = after.length === 0 || !/^\s/.test(after);
  let inserted = `#${tag}${needsSpace ? " " : ""}`;
  let nextValue = `${before}${inserted}${after}`;

  if (countCodePoints(nextValue) > NOTE_LIMITS.contentLength) {
    inserted = `#${tag}`;
    nextValue = `${before}${inserted}${after}`;
    if (countCodePoints(nextValue) > NOTE_LIMITS.contentLength) {
      return null;
    }
  }

  return {
    nextValue,
    inserted,
    nextCaret: match.start + inserted.length,
  };
}

function isImeComposingKeyEvent(
  event: React.KeyboardEvent<HTMLTextAreaElement>,
  localComposing: boolean,
  externalComposing: boolean
): boolean {
  const nativeEvent = event.nativeEvent as KeyboardEvent;
  return Boolean(
    localComposing ||
      externalComposing ||
      nativeEvent.isComposing ||
      event.keyCode === 229 ||
      nativeEvent.keyCode === 229 ||
      event.key === "Process"
  );
}

export function useBodyHashtagSuggest({
  textareaRef,
  value,
  workspaceTags = [],
  disabled = false,
  isComposing: externalComposing = false,
  onApplyValue,
}: UseBodyHashtagSuggestOptions) {
  const [match, setMatch] = React.useState<ActiveBodyHashtag | null>(null);
  const [dismissedSpanKey, setDismissedSpanKey] = React.useState<string | null>(
    null
  );
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [isComposingState, setIsComposingState] = React.useState(false);
  const isComposingRef = React.useRef(false);
  const suppressNextSyncRef = React.useRef(false);

  const isComposing = isComposingState || externalComposing;

  const suggestions = React.useMemo(() => {
    if (disabled || isComposing || !match || workspaceTags.length === 0) {
      return [];
    }
    const q = match.query;
    return workspaceTags
      .filter((entry) => entry.tag.includes(q))
      .sort((a, b) => {
        const aStarts = a.tag.startsWith(q) ? 0 : 1;
        const bStarts = b.tag.startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        if (b.count !== a.count) return b.count - a.count;
        return a.tag.localeCompare(b.tag);
      })
      .slice(0, 5);
  }, [disabled, isComposing, match, workspaceTags]);

  const spanKey = match ? `${match.start}:${match.query}` : null;
  const isOpen =
    !disabled &&
    !isComposing &&
    match !== null &&
    suggestions.length > 0 &&
    dismissedSpanKey !== spanKey;

  const clampedActiveIndex =
    suggestions.length > 0
      ? Math.min(activeIndex, suggestions.length - 1)
      : -1;

  const syncFromElement = React.useCallback(
    (
      el: HTMLTextAreaElement | null,
      overrideValue?: string,
      inputType?: string
    ) => {
      if (suppressNextSyncRef.current) {
        suppressNextSyncRef.current = false;
        return;
      }
      if (
        disabled ||
        !el ||
        isComposingRef.current ||
        externalComposing ||
        inputType === "historyUndo" ||
        inputType === "historyRedo"
      ) {
        setMatch(null);
        return;
      }
      const text = overrideValue ?? el.value;
      const cursor = el.selectionStart ?? text.length;
      const selectionEnd = el.selectionEnd ?? cursor;
      if (selectionEnd !== cursor) {
        setMatch(null);
        return;
      }
      const nextMatch = findActiveBodyHashtag(text, cursor);
      setMatch(nextMatch);
      setActiveIndex(0);
      if (!nextMatch) {
        setDismissedSpanKey(null);
      }
    },
    [disabled, externalComposing]
  );

  const handleCompositionStart = React.useCallback(() => {
    isComposingRef.current = true;
    setIsComposingState(true);
    setMatch(null);
  }, []);

  const handleCompositionEnd = React.useCallback(
    (el: HTMLTextAreaElement | null) => {
      isComposingRef.current = false;
      setIsComposingState(false);
      syncFromElement(el);
    },
    [syncFromElement]
  );

  // Close or resync open suggestions immediately if the controlled value changes
  // externally (for example, a cross-tab remote edit while the popup is open).
  React.useEffect(() => {
    if (!match) return;
    const stillMatchesToken =
      value[match.start] === "#" &&
      value.slice(match.start + 1, match.start + 1 + match.query.length).toLowerCase() ===
        match.query;
    if (!stillMatchesToken) {
      const el = textareaRef.current;
      if (el && el.isConnected && document.activeElement === el) {
        syncFromElement(el);
      } else {
        setMatch(null);
        setActiveIndex(0);
      }
    }
  }, [match, syncFromElement, textareaRef, value]);

  const selectTag = React.useCallback(
    (tag: string): boolean => {
      if (!match) return false;
      const el = textareaRef.current;
      const sourceValue = el && el.isConnected ? el.value : value;

      // Revalidate the active hashtag token and caret against the live textarea value
      // so a cross-tab edit cannot cause cached offsets to corrupt unrelated text.
      if (el && el.isConnected) {
        const liveStart = el.selectionStart ?? sourceValue.length;
        const liveEnd = el.selectionEnd ?? liveStart;
        const liveMatch =
          liveStart === liveEnd
            ? findActiveBodyHashtag(sourceValue, liveStart)
            : null;
        if (
          !liveMatch ||
          liveMatch.start !== match.start ||
          liveMatch.end !== match.end ||
          liveMatch.query !== match.query ||
          sourceValue[match.start] !== "#"
        ) {
          setMatch(liveMatch);
          setActiveIndex(0);
          return false;
        }
      } else if (
        sourceValue[match.start] !== "#" ||
        sourceValue
          .slice(match.start + 1, match.start + 1 + match.query.length)
          .toLowerCase() !== match.query
      ) {
        setMatch(null);
        setActiveIndex(0);
        return false;
      }

      const insertion = computeBodyTagInsertion(sourceValue, match, tag);
      if (!insertion) {
        setDismissedSpanKey(spanKey);
        setMatch(null);
        setActiveIndex(0);
        return false;
      }

      const { nextValue, inserted, nextCaret } = insertion;
      setMatch(null);
      setDismissedSpanKey(null);
      setActiveIndex(0);

      if (el && el.isConnected && !el.disabled && !el.readOnly) {
        const nextSnapshot: TextEditSnapshot = {
          value: nextValue,
          selectionStart: nextCaret,
          selectionEnd: nextCaret,
          selectionDirection: "none",
        };
        suppressNextSyncRef.current = true;
        try {
          el.focus({ preventScroll: true });
          applyDiscreteEditableValueChange(el, nextSnapshot, inserted);
        } finally {
          suppressNextSyncRef.current = false;
        }

        const restoreCaret = () => {
          if (!el.isConnected || el.disabled) return;
          if (document.activeElement !== el) return;
          if (el.value !== nextValue) return;
          try {
            el.setSelectionRange(nextCaret, nextCaret);
          } catch {
            // Ignore selection errors
          }
        };
        queueMicrotask(restoreCaret);
        requestAnimationFrame(restoreCaret);
      } else {
        onApplyValue(nextValue);
      }

      return true;
    },
    [match, onApplyValue, spanKey, textareaRef, value]
  );

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (isImeComposingKeyEvent(event, isComposingRef.current, isComposing)) {
        return;
      }
      if (!isOpen) return;

      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % suggestions.length);
        return;
      }

      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex(
          (prev) => (prev - 1 + suggestions.length) % suggestions.length
        );
        return;
      }

      if (event.key === "Enter" || event.key === "Tab") {
        const chosen = suggestions[clampedActiveIndex];
        if (chosen && match) {
          const el = textareaRef.current;
          const sourceValue = el && el.isConnected ? el.value : value;
          const canInsert =
            computeBodyTagInsertion(sourceValue, match, chosen.tag) !== null;
          if (!canInsert) {
            setDismissedSpanKey(spanKey);
            setMatch(null);
            setActiveIndex(0);
            return;
          }
          event.preventDefault();
          selectTag(chosen.tag);
        }
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation?.();
        setDismissedSpanKey(spanKey);
      }
    },
    [
      clampedActiveIndex,
      isComposing,
      isOpen,
      match,
      selectTag,
      spanKey,
      suggestions,
      textareaRef,
      value,
    ]
  );

  const close = React.useCallback(() => {
    setMatch(null);
    setDismissedSpanKey(null);
  }, []);

  return {
    isOpen,
    suggestions,
    activeIndex: clampedActiveIndex,
    setActiveIndex,
    selectTag,
    syncFromElement,
    handleKeyDown,
    handleCompositionStart,
    handleCompositionEnd,
    close,
  };
}

export interface BodyHashtagSuggestMenuProps {
  open: boolean;
  suggestions: readonly WorkspaceTagSummary[];
  activeIndex: number;
  onHoverIndex: (index: number) => void;
  onSelect: (tag: string) => void;
  className?: string;
}

export function BodyHashtagSuggestMenu({
  open,
  suggestions,
  activeIndex,
  onHoverIndex,
  onSelect,
  className,
}: BodyHashtagSuggestMenuProps) {
  if (!open || suggestions.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="Tag suggestions"
      data-testid="body-tag-suggestions"
      data-clickable="true"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "absolute top-full right-0 left-0 z-40 mt-1 overflow-hidden rounded-lg border border-border/85 bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-black/8 dark:border-white/14 dark:ring-white/6",
        className
      )}
    >
      {suggestions.map((entry, index) => {
        const isSelected = index === activeIndex;
        return (
          <button
            key={entry.tag}
            type="button"
            role="option"
            aria-selected={isSelected}
            data-testid="body-tag-suggestion"
            data-tag={entry.tag}
            onMouseEnter={() => onHoverIndex(index)}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(entry.tag);
            }}
            className={cn(
              "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
              isSelected
                ? "bg-accent font-medium text-accent-foreground dark:bg-white/12"
                : "text-popover-foreground hover:bg-accent/60 dark:hover:bg-white/6"
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <Hash
                className="size-3 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="truncate font-mono text-xs">#{entry.tag}</span>
            </span>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {entry.count === 1 ? "1 note" : `${entry.count} notes`}
            </span>
          </button>
        );
      })}
    </div>
  );
}
