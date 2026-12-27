"use client";

import * as React from "react";
import {
  Calendar,
  Circle,
  Flag,
  Hash,
  Palette,
  Search,
  X,
} from "lucide-react";
import type { NoteDTO } from "@/lib/contracts/notes";
import {
  applySearchSuggestion,
  getSearchSuggestions,
  type SearchSuggestion,
  type SearchSuggestionKind,
} from "@/lib/note-search";
import { cn } from "@/lib/utils";

export interface WorkspaceSearchBarProps {
  value: string;
  onChange: (nextValue: string) => void;
  notes: readonly NoteDTO[];
  inputRef?: React.RefObject<HTMLInputElement | null>;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  onEscapeEmpty?: () => void;
}

function SuggestionIcon({ kind }: { kind: SearchSuggestionKind }) {
  const cls = "size-3.5 shrink-0 text-muted-foreground";
  switch (kind) {
    case "tag":
      return <Hash className={cls} aria-hidden="true" />;
    case "status":
      return <Circle className={cls} aria-hidden="true" />;
    case "color":
      return <Palette className={cls} aria-hidden="true" />;
    case "priority":
      return <Flag className={cls} aria-hidden="true" />;
    case "date":
      return <Calendar className={cls} aria-hidden="true" />;
    case "search":
      return <Search className={cls} aria-hidden="true" />;
  }
}

export function WorkspaceSearchBar({
  value,
  onChange,
  notes,
  inputRef: externalInputRef,
  placeholder = "Search notes…",
  className,
  autoFocus = false,
  onEscapeEmpty,
}: WorkspaceSearchBarProps) {
  const internalInputRef = React.useRef<HTMLInputElement | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const listboxId = React.useId();

  const assignInputRef = React.useCallback(
    (node: HTMLInputElement | null) => {
      internalInputRef.current = node;
      if (externalInputRef) {
        externalInputRef.current = node;
      }
    },
    [externalInputRef]
  );

  const [isOpen, setIsOpen] = React.useState(false);
  const [cursorPos, setCursorPos] = React.useState(value.length);
  const [activeIndex, setActiveIndex] = React.useState(value.length > 0 ? 0 : -1);

  const suggestions = React.useMemo(
    () => getSearchSuggestions(value, cursorPos, notes),
    [value, cursorPos, notes]
  );

  const showDropdown = isOpen && suggestions.items.length > 0;
  const clampedActiveIndex =
    suggestions.items.length > 0 && activeIndex >= 0
      ? Math.min(activeIndex, suggestions.items.length - 1)
      : -1;

  React.useEffect(() => {
    if (autoFocus) {
      internalInputRef.current?.focus();
    }
  }, [autoFocus]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown, {
      capture: true,
    });
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown, {
        capture: true,
      });
    };
  }, [isOpen]);

  const syncCursorFromInput = React.useCallback(() => {
    const el = internalInputRef.current;
    if (!el) return;
    setCursorPos(el.selectionStart ?? el.value.length);
  }, []);

  const handleSelectSuggestion = React.useCallback(
    (suggestion: SearchSuggestion) => {
      const { nextQuery, nextCursor } = applySearchSuggestion(value, suggestion);
      onChange(nextQuery);
      setCursorPos(nextCursor);
      setActiveIndex(nextQuery.length > 0 ? 0 : -1);
      setIsOpen(false);

      requestAnimationFrame(() => {
        const el = internalInputRef.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        try {
          el.setSelectionRange(nextCursor, nextCursor);
        } catch {
          // Ignore selection errors on unsupported inputs
        }
      });
    },
    [onChange, value]
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) {
        syncCursorFromInput();
        setIsOpen(true);
        setActiveIndex(0);
        return;
      }
      if (suggestions.items.length > 0) {
        setActiveIndex((prev) =>
          prev < 0 ? 0 : (prev + 1) % suggestions.items.length
        );
      }
      return;
    }

    if (event.key === "ArrowUp") {
      if (!showDropdown) return;
      event.preventDefault();
      setActiveIndex((prev) =>
        prev < 0
          ? suggestions.items.length - 1
          : (prev - 1 + suggestions.items.length) % suggestions.items.length
      );
      return;
    }

    if (event.key === "Enter" || event.key === "Tab") {
      if (showDropdown && clampedActiveIndex >= 0) {
        const chosen = suggestions.items[clampedActiveIndex];
        if (chosen) {
          event.preventDefault();
          handleSelectSuggestion(chosen);
          return;
        }
      }
      if (event.key === "Tab" && isOpen) {
        setIsOpen(false);
      }
      return;
    }

    if (event.key === "Escape") {
      if (showDropdown) {
        event.preventDefault();
        setIsOpen(false);
      } else if (onEscapeEmpty) {
        event.preventDefault();
        setIsOpen(false);
        onEscapeEmpty();
      }
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid="workspace-search-container"
      className={cn("relative flex items-center", className)}
    >
      <Search
        className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        ref={assignInputRef}
        type="text"
        role="combobox"
        aria-label="Search notes"
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? listboxId : undefined}
        aria-activedescendant={
          showDropdown && clampedActiveIndex >= 0
            ? `${listboxId}-opt-${clampedActiveIndex}`
            : undefined
        }
        data-testid="workspace-search-input"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onFocus={(e) => {
          setCursorPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
          setActiveIndex(e.currentTarget.value.length > 0 ? 0 : -1);
          setIsOpen(true);
        }}
        onBlur={(e) => {
          const nextFocus = e.relatedTarget;
          if (
            nextFocus instanceof Node &&
            containerRef.current?.contains(nextFocus)
          ) {
            return;
          }
          setIsOpen(false);
        }}
        onClick={(e) => {
          setCursorPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
          setIsOpen(true);
        }}
        onChange={(e) => {
          const next = e.currentTarget.value;
          const nextCursor = e.currentTarget.selectionStart ?? next.length;
          onChange(next);
          setCursorPos(nextCursor);
          setActiveIndex(next.length > 0 ? 0 : -1);
          setIsOpen(true);
        }}
        onKeyUp={(e) => {
          if (
            e.key !== "ArrowDown" &&
            e.key !== "ArrowUp" &&
            e.key !== "Enter" &&
            e.key !== "Escape" &&
            e.key !== "Tab"
          ) {
            syncCursorFromInput();
          }
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          "h-8 w-full rounded-lg border border-border bg-background/70 pr-7 pl-8 text-[13px] text-foreground placeholder:text-muted-foreground transition-colors focus:border-ring focus:bg-background focus:outline-none focus:ring-2 focus:ring-ring/40 dark:border-white/12 dark:bg-black/25 dark:focus:border-white/28 dark:focus:bg-black/40",
          value.length > 0 && "font-mono text-xs"
        )}
      />
      {value.length > 0 && (
        <button
          type="button"
          data-testid="workspace-search-clear"
          aria-label="Clear search"
          title="Clear search"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange("");
            setCursorPos(0);
            setActiveIndex(-1);
            internalInputRef.current?.focus({ preventScroll: true });
          }}
          className="absolute right-1.5 inline-flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}

      {showDropdown && (
        <div
          data-testid="workspace-search-autocomplete"
          data-canvas-hud="true"
          className="absolute top-full right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-border/85 bg-popover text-popover-foreground shadow-lg ring-1 ring-black/5 dark:border-white/12 dark:ring-white/6"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/65 px-3 py-2 dark:border-white/10">
            <span className="text-[11px] font-medium text-muted-foreground">
              {suggestions.heading}
            </span>
            <button
              type="button"
              data-testid="workspace-search-autocomplete-close"
              aria-label="Close search suggestions"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setIsOpen(false)}
              className="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
          <ul
            id={listboxId}
            role="listbox"
            aria-label={suggestions.heading}
            className="workspace-scrollbar max-h-64 overflow-y-auto p-1.5"
          >
            {suggestions.items.map((item, index) => {
              const isSelected = index === clampedActiveIndex;
              return (
                <li
                  key={item.id}
                  id={`${listboxId}-opt-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  data-testid="workspace-search-suggestion"
                  data-suggestion-insert={item.insertText}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectSuggestion(item);
                  }}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs transition-colors select-none",
                    isSelected
                      ? "bg-accent text-accent-foreground dark:bg-white/10"
                      : "text-popover-foreground hover:bg-accent/60 dark:hover:bg-white/6"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <SuggestionIcon kind={item.kind} />
                    <span className="truncate font-mono text-xs font-medium">
                      {item.label}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {item.meta}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
