"use client";

import * as React from "react";
import {
  Calendar as CalendarIcon,
  Check,
  Circle,
  CircleOff,
  Flag,
  Hash,
  ListFilter,
  Minus,
  Palette,
  Search,
  X,
} from "lucide-react";
import {
  NOTE_COLORS,
  NOTE_STATUSES,
  type NoteColor,
  type NoteDTO,
} from "@/lib/contracts/notes";
import { formatCalendarDate, getTodayManilaDate } from "@/lib/notes-client";
import {
  collectWorkspaceDates,
  collectWorkspaceTags,
  countActiveFilterCategories,
  getActiveDateRange,
  getActiveDateRanges,
  hasActiveSearchOrFilters,
  removeDateRangeToken,
  setDateRangeToken,
  toggleFilterToken,
  type NotePriorityFilterValue,
  type NoteStatusFilterValue,
  type ParsedNoteSearchQuery,
} from "@/lib/note-search";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  formatLocalDateToNoteDate,
  parseNoteDateToLocalNoon,
} from "./note-date-picker";
import { NotePriorityIcon } from "./note-priority-icon";
import { NoteStatusIcon } from "./note-status-icon";
import {
  NOTE_COLOR_THEMES,
  NOTE_PRIORITY_DISPLAY_ORDER,
  NOTE_PRIORITY_META,
  NOTE_STATUS_META,
} from "./note-theme";
import { cn } from "@/lib/utils";

type FilterNavCategory = "tags" | "status" | "color" | "priority" | "date";

const HORIZONTAL_TABS_MEDIA_QUERY = "(max-width: 639px)";

function subscribeHorizontalTabs(callback: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {};
  }
  const mq = window.matchMedia(HORIZONTAL_TABS_MEDIA_QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getHorizontalTabsSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) {
    return false;
  }
  return window.matchMedia(HORIZONTAL_TABS_MEDIA_QUERY).matches;
}

function getHorizontalTabsServerSnapshot(): boolean {
  return false;
}

export interface WorkspaceFilterPanelProps {
  searchQuery: string;
  parsedQuery: ParsedNoteSearchQuery;
  notes: readonly NoteDTO[];
  onChangeQuery: (nextQuery: string) => void;
  onClearAll: () => void;
  triggerClassName?: string;
  align?: "start" | "center" | "end";
}

function FilterCheckboxBox({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
        checked
          ? "border-primary bg-primary text-primary-foreground"
          : "border-muted-foreground/45 bg-transparent"
      )}
    >
      {checked && <Check className="size-2.5" strokeWidth={2.75} />}
    </span>
  );
}

export function WorkspaceFilterPanel({
  searchQuery,
  parsedQuery,
  notes,
  onChangeQuery,
  onClearAll,
  triggerClassName,
  align = "center",
}: WorkspaceFilterPanelProps) {
  const [open, setOpen] = React.useState(false);
  const [activeCategory, setActiveCategory] =
    React.useState<FilterNavCategory>("tags");
  const [tagSearch, setTagSearch] = React.useState("");
  const [dateRangeExpanded, setDateRangeExpanded] = React.useState(false);
  const [pendingRangeStart, setPendingRangeStart] = React.useState<string | null>(
    null
  );
  const tabRefs = React.useRef<Record<FilterNavCategory, HTMLButtonElement | null>>({
    tags: null,
    status: null,
    color: null,
    priority: null,
    date: null,
  });
  const isHorizontalTabs = React.useSyncExternalStore(
    subscribeHorizontalTabs,
    getHorizontalTabsSnapshot,
    getHorizontalTabsServerSnapshot
  );

  const workspaceTags = React.useMemo(() => collectWorkspaceTags(notes), [notes]);
  const workspaceDates = React.useMemo(() => collectWorkspaceDates(notes), [notes]);

  const mergedTags = React.useMemo(() => {
    const existing = new Set(workspaceTags.map((entry) => entry.tag));
    const missingActive = parsedQuery.tags
      .filter((tag) => !existing.has(tag))
      .map((tag) => ({ tag, count: 0 }));
    if (missingActive.length === 0) return workspaceTags;
    return [...workspaceTags, ...missingActive];
  }, [parsedQuery.tags, workspaceTags]);

  const mergedDates = React.useMemo(() => {
    const existing = new Set(workspaceDates.map((entry) => entry.date));
    const missingActive: Array<{ date: string; count: number }> = [];
    for (const entry of parsedQuery.dates) {
      if (entry.kind === "exact" && !existing.has(entry.date)) {
        existing.add(entry.date);
        missingActive.push({ date: entry.date, count: 0 });
      }
    }
    if (missingActive.length === 0) return workspaceDates;
    return [...workspaceDates, ...missingActive].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
  }, [parsedQuery.dates, workspaceDates]);

  const activeCategoryCount = countActiveFilterCategories(parsedQuery);
  const hasAnyActive = hasActiveSearchOrFilters(parsedQuery);
  const activeDateRanges = getActiveDateRanges(parsedQuery);
  const activeDateRange = getActiveDateRange(parsedQuery);

  const todayManila = getTodayManilaDate();
  const todayDate = React.useMemo(
    () => parseNoteDateToLocalNoon(todayManila),
    [todayManila]
  );

  const [calendarMonth, setCalendarMonth] = React.useState<Date>(
    () =>
      parseNoteDateToLocalNoon(activeDateRange?.from ?? mergedDates[0]?.date ?? todayManila) ??
      new Date()
  );

  const normalizedTagSearch = tagSearch.trim().toLowerCase().replace(/^#/, "");
  const visibleTags = React.useMemo(() => {
    if (!normalizedTagSearch) return mergedTags;
    return mergedTags.filter((entry) =>
      entry.tag.includes(normalizedTagSearch)
    );
  }, [mergedTags, normalizedTagSearch]);

  const categoryCounts: Record<FilterNavCategory, number> = {
    tags: parsedQuery.tags.length,
    status: parsedQuery.statuses.length,
    color: parsedQuery.colors.length,
    priority: parsedQuery.priorities.length,
    date: parsedQuery.dates.length,
  };

  const navItems: ReadonlyArray<{
    id: FilterNavCategory;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "tags", label: "Tags", Icon: Hash },
    { id: "status", label: "Status", Icon: Circle },
    { id: "color", label: "Color", Icon: Palette },
    { id: "priority", label: "Priority", Icon: Flag },
    { id: "date", label: "Date", Icon: CalendarIcon },
  ];

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % navItems.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + navItems.length) % navItems.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = navItems.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const nextId = navItems[nextIndex].id;
      setActiveCategory(nextId);
      tabRefs.current[nextId]?.focus();
    }
  };

  const handleRangeDayClick = (clickedDate: Date) => {
    const iso = formatLocalDateToNoteDate(clickedDate);
    if (pendingRangeStart === null) {
      setPendingRangeStart(iso);
      return;
    }
    const [from, to] =
      pendingRangeStart <= iso
        ? [pendingRangeStart, iso]
        : [iso, pendingRangeStart];
    setPendingRangeStart(null);
    onChangeQuery(
      setDateRangeToken(
        searchQuery,
        { from, to },
        activeDateRanges.length > 1
          ? "append"
          : activeDateRanges.length === 1
            ? { replace: activeDateRanges[0] }
            : "replace-all"
      )
    );
  };

  const calendarSelectedRange = React.useMemo(() => {
    if (pendingRangeStart) {
      return {
        from: parseNoteDateToLocalNoon(pendingRangeStart),
        to: undefined,
      };
    }
    if (activeDateRange) {
      return {
        from: parseNoteDateToLocalNoon(activeDateRange.from),
        to: parseNoteDateToLocalNoon(activeDateRange.to),
      };
    }
    return undefined;
  }, [activeDateRange, pendingRangeStart]);

  const exactSelectedDates = React.useMemo(() => {
    const set = new Set<string>();
    for (const d of parsedQuery.dates) {
      if (d.kind === "exact") set.add(d.date);
    }
    return set;
  }, [parsedQuery.dates]);

  const hasDateNone = parsedQuery.dates.some((d) => d.kind === "none");

  const handleToggleDateRangeRow = () => {
    const nextExpanded = !dateRangeExpanded;
    if (nextExpanded) {
      const targetIso =
        activeDateRange?.from ?? mergedDates[0]?.date ?? getTodayManilaDate();
      const targetDate = parseNoteDateToLocalNoon(targetIso);
      if (targetDate) {
        setCalendarMonth(targetDate);
      }
    } else {
      setPendingRangeStart(null);
    }
    setDateRangeExpanded(nextExpanded);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setPendingRangeStart(null);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={
              activeCategoryCount > 0
                ? `Filter notes (${activeCategoryCount} active)`
                : "Filter notes"
            }
            title="Filter notes"
            data-testid="workspace-filter-trigger"
            data-active-filters={activeCategoryCount}
            className={cn(
              "relative size-7 sm:size-8",
              activeCategoryCount > 0 &&
                "border-foreground/30 bg-accent text-foreground dark:border-white/28 dark:bg-white/12",
              triggerClassName
            )}
          />
        }
      >
        <ListFilter className="size-3.5 sm:size-4" aria-hidden="true" />
        {activeCategoryCount > 0 && (
          <span
            data-testid="workspace-filter-badge"
            aria-hidden="true"
            className="absolute -top-1 -right-1 inline-flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold leading-none text-primary-foreground shadow-xs"
          >
            {activeCategoryCount}
          </span>
        )}
      </PopoverTrigger>

      <PopoverContent
        align={align}
        side="bottom"
        sideOffset={8}
        data-testid="workspace-filter-panel"
        data-canvas-hud="true"
        className="w-[420px] max-w-[calc(100vw-1rem)] gap-0 overflow-hidden rounded-xl border border-border/85 bg-popover p-0 text-popover-foreground shadow-lg ring-1 ring-black/5 dark:border-white/12 dark:ring-white/6"
      >
        {/* Panel header */}
        <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3.5 py-2.5 dark:border-white/10">
          <span className="text-sm font-semibold tracking-[-0.01em] text-popover-foreground">
            Filters
          </span>
          <button
            type="button"
            data-testid="filter-panel-clear-all"
            disabled={!hasAnyActive}
            onClick={() => {
              setPendingRangeStart(null);
              setTagSearch("");
              onClearAll();
            }}
            className="rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45"
          >
            Clear all
          </button>
        </div>

        {/* Responsive category nav (compact horizontal row on <640px, vertical sidebar on sm:+) + active category pane */}
        <div className="flex min-h-[264px] max-h-[min(460px,calc(100dvh-8rem))] flex-col sm:flex-row">
          {/* Category tabs */}
          <div
            role="tablist"
            aria-label="Filter categories"
            aria-orientation={isHorizontalTabs ? "horizontal" : "vertical"}
            className="flex shrink-0 flex-wrap gap-1 border-b border-border/70 p-2 sm:w-[134px] sm:flex-col sm:flex-nowrap sm:border-r sm:border-b-0 dark:border-white/10"
          >
            {navItems.map(({ id, label, Icon }, index) => {
              const selected = activeCategory === id;
              const count = categoryCounts[id];
              return (
                <button
                  key={id}
                  ref={(node) => {
                    tabRefs.current[id] = node;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  data-testid={`filter-tab-${id}`}
                  onClick={() => setActiveCategory(id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={cn(
                    "inline-flex items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex sm:w-full",
                    selected
                      ? "bg-accent font-medium text-accent-foreground dark:bg-white/10"
                      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground dark:hover:bg-white/6"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                    <Icon className="size-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </span>
                  {count > 0 && (
                    <span
                      data-testid={`filter-tab-count-${id}`}
                      className="inline-flex min-w-4 items-center justify-center rounded-full bg-primary/18 px-1 text-[10px] font-semibold tabular-nums text-foreground dark:bg-white/16"
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Active category pane */}
          <div
            role="tabpanel"
            aria-label={`${activeCategory} filter options`}
            className="workspace-scrollbar flex min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto p-2.5 sm:p-3"
          >
            {activeCategory === "tags" && (
              <div className="flex flex-1 flex-col gap-2.5">
                <div className="relative flex items-center">
                  <Search
                    className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={tagSearch}
                    onChange={(e) => setTagSearch(e.currentTarget.value)}
                    placeholder="Find a tag…"
                    aria-label="Find a tag"
                    data-testid="filter-tags-search"
                    className="h-8 w-full rounded-lg border border-border bg-background/70 pr-7 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40 dark:border-white/12 dark:bg-black/25"
                  />
                  {tagSearch.length > 0 && (
                    <button
                      type="button"
                      aria-label="Clear tag search"
                      onClick={() => setTagSearch("")}
                      className="absolute right-1.5 inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <p className="text-[11px] font-medium text-muted-foreground">
                  {normalizedTagSearch ? "Matching tags" : "Most used"}
                </p>

                {visibleTags.length > 0 ? (
                  <div
                    data-testid="filter-tags-list"
                    className="workspace-scrollbar flex max-h-[170px] flex-col gap-0.5 overflow-y-auto pr-0.5"
                  >
                    {visibleTags.map((entry) => {
                      const checked = parsedQuery.tags.includes(entry.tag);
                      return (
                        <button
                          key={entry.tag}
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          data-testid="filter-tag-option"
                          data-tag={entry.tag}
                          onClick={() =>
                            onChangeQuery(
                              toggleFilterToken(searchQuery, {
                                category: "tag",
                                value: entry.tag,
                              })
                            )
                          }
                          className={cn(
                            "flex h-[34px] w-full shrink-0 items-center justify-between gap-2 rounded-lg px-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            checked
                              ? "bg-accent/80 font-medium text-accent-foreground dark:bg-white/10"
                              : "text-popover-foreground hover:bg-accent/50 dark:hover:bg-white/6"
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <FilterCheckboxBox checked={checked} />
                            <span className="truncate">#{entry.tag}</span>
                          </span>
                          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                            {entry.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p
                    data-testid="filter-tags-empty"
                    className="py-5 text-center text-xs text-muted-foreground"
                  >
                    {mergedTags.length === 0
                      ? "No tags yet. Type #tag in any note."
                      : "No matching tags."}
                  </p>
                )}

                <p
                  data-testid="filter-tags-summary"
                  className="mt-auto pt-1 text-[11px] text-muted-foreground"
                >
                  {parsedQuery.tags.length === 0
                    ? "Select one or more tags"
                    : parsedQuery.tags.length === 1
                      ? "1 tag selected"
                      : `${parsedQuery.tags.length} tags selected`}
                </p>
              </div>
            )}

            {activeCategory === "status" && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-popover-foreground">
                  Status
                </p>
                <div className="flex flex-col gap-0.5">
                  {([
                    ...NOTE_STATUSES.map((statusId) => ({
                      value: statusId as NoteStatusFilterValue,
                      label: NOTE_STATUS_META[statusId].label,
                    })),
                    { value: "none" as NoteStatusFilterValue, label: "No status" },
                  ] as const).map((option) => {
                    const checked = parsedQuery.statuses.includes(option.value);
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        data-testid={`filter-status-${option.value}`}
                        onClick={() =>
                          onChangeQuery(
                            toggleFilterToken(searchQuery, {
                              category: "status",
                              value: option.value,
                            })
                          )
                        }
                        className={cn(
                          "flex h-[34px] w-full items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          checked
                            ? "bg-accent/80 font-medium text-accent-foreground dark:bg-white/10"
                            : "text-popover-foreground hover:bg-accent/50 dark:hover:bg-white/6"
                        )}
                      >
                        <FilterCheckboxBox checked={checked} />
                        {option.value === "none" ? (
                          <CircleOff
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        ) : (
                          <NoteStatusIcon
                            status={option.value}
                            className="size-3.5"
                            checkColor="var(--popover)"
                          />
                        )}
                        <span className="truncate">{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeCategory === "color" && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-popover-foreground">
                  Color
                </p>
                <div className="flex flex-col gap-0.5">
                  {NOTE_COLORS.map((colorId: NoteColor) => {
                    const checked = parsedQuery.colors.includes(colorId);
                    const theme = NOTE_COLOR_THEMES[colorId];
                    return (
                      <button
                        key={colorId}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        data-testid={`filter-color-${colorId}`}
                        onClick={() =>
                          onChangeQuery(
                            toggleFilterToken(searchQuery, {
                              category: "color",
                              value: colorId,
                            })
                          )
                        }
                        className={cn(
                          "flex h-[34px] w-full items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          checked
                            ? "bg-accent/80 font-medium text-accent-foreground dark:bg-white/10"
                            : "text-popover-foreground hover:bg-accent/50 dark:hover:bg-white/6"
                        )}
                      >
                        <FilterCheckboxBox checked={checked} />
                        <span
                          className="size-3 shrink-0 rounded-full border border-black/20 dark:border-white/25"
                          style={{ backgroundColor: theme.swatch }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{theme.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeCategory === "priority" && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-popover-foreground">
                  Priority
                </p>
                <div className="flex flex-col gap-0.5">
                  {([
                    ...NOTE_PRIORITY_DISPLAY_ORDER.map((priorityId) => ({
                      value: priorityId as NotePriorityFilterValue,
                      label: NOTE_PRIORITY_META[priorityId].label,
                    })),
                    {
                      value: "none" as NotePriorityFilterValue,
                      label: "No priority",
                    },
                  ] as const).map((option) => {
                    const checked = parsedQuery.priorities.includes(option.value);
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        data-testid={`filter-priority-${option.value}`}
                        onClick={() =>
                          onChangeQuery(
                            toggleFilterToken(searchQuery, {
                              category: "priority",
                              value: option.value,
                            })
                          )
                        }
                        className={cn(
                          "flex h-[34px] w-full items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          checked
                            ? "bg-accent/80 font-medium text-accent-foreground dark:bg-white/10"
                            : "text-popover-foreground hover:bg-accent/50 dark:hover:bg-white/6"
                        )}
                      >
                        <FilterCheckboxBox checked={checked} />
                        {option.value === "none" ? (
                          <Minus
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        ) : (
                          <NotePriorityIcon
                            priority={option.value}
                            className="size-3.5"
                          />
                        )}
                        <span className="truncate">{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeCategory === "date" && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-popover-foreground">
                  Note date
                </p>
                <div className="flex flex-col gap-0.5">
                  {mergedDates.length > 0 && (
                    <div
                      data-testid="filter-dates-list"
                      className="workspace-scrollbar flex max-h-[136px] flex-col gap-0.5 overflow-y-auto pr-0.5"
                    >
                      {mergedDates.map((entry) => {
                        const checked = exactSelectedDates.has(entry.date);
                        return (
                          <button
                            key={entry.date}
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            data-testid="filter-date-option"
                            data-date={entry.date}
                            onClick={() =>
                              onChangeQuery(
                                toggleFilterToken(searchQuery, {
                                  category: "date",
                                  value: entry.date,
                                })
                              )
                            }
                            className={cn(
                              "flex h-[34px] w-full shrink-0 items-center justify-between gap-2 rounded-lg px-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              checked
                                ? "bg-accent/80 font-medium text-accent-foreground dark:bg-white/10"
                                : "text-popover-foreground hover:bg-accent/50 dark:hover:bg-white/6"
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <FilterCheckboxBox checked={checked} />
                              <span className="truncate">
                                {formatCalendarDate(entry.date)}
                              </span>
                            </span>
                            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                              {entry.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Individually toggleable active date range rows when multiple ranges exist */}
                  {activeDateRanges.length > 1 && (
                    <div
                      data-testid="filter-date-ranges-list"
                      className="flex flex-col gap-0.5"
                    >
                      {activeDateRanges.map((range) => (
                        <button
                          key={`${range.from}..${range.to}`}
                          type="button"
                          role="checkbox"
                          aria-checked={true}
                          data-testid="filter-date-range-item"
                          data-range={`${range.from}..${range.to}`}
                          onClick={() =>
                            onChangeQuery(removeDateRangeToken(searchQuery, range))
                          }
                          className="flex min-h-[34px] w-full items-center justify-between gap-2 rounded-lg bg-accent/80 px-2 py-1 text-left text-xs font-medium text-accent-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/10"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <FilterCheckboxBox checked={true} />
                            <span className="truncate">
                              {formatCalendarDate(range.from)} – {formatCalendarDate(range.to)}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Date range toggle + collapsible shadcn Calendar */}
                  <button
                    type="button"
                    aria-expanded={dateRangeExpanded}
                    data-testid="filter-date-range-toggle"
                    onClick={handleToggleDateRangeRow}
                    className={cn(
                      "flex min-h-[34px] w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      activeDateRanges.length === 1
                        ? "bg-accent/80 font-medium text-accent-foreground dark:bg-white/10"
                        : "text-popover-foreground hover:bg-accent/50 dark:hover:bg-white/6"
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <FilterCheckboxBox checked={activeDateRanges.length === 1} />
                      <span className="truncate">
                        {activeDateRanges.length === 1
                          ? `${formatCalendarDate(activeDateRanges[0].from)} – ${formatCalendarDate(activeDateRanges[0].to)}`
                          : activeDateRanges.length > 1
                            ? "Add date range…"
                            : "Date range…"}
                      </span>
                    </span>
                  </button>

                  {dateRangeExpanded && (
                    <div
                      data-testid="filter-date-range-calendar"
                      className="my-1 min-w-0 overflow-hidden rounded-lg border border-border/75 bg-background/60 p-1.5 dark:border-white/10 dark:bg-black/20"
                    >
                      <Calendar
                        mode="range"
                        selected={calendarSelectedRange}
                        month={calendarMonth}
                        onMonthChange={setCalendarMonth}
                        today={todayDate}
                        onDayClick={handleRangeDayClick}
                        captionLayout="label"
                        className="mx-auto w-full max-w-full bg-transparent p-1 [--cell-size:--spacing(7)] max-[360px]:[--cell-size:--spacing(6)]"
                        classNames={{
                          root: "w-full max-w-full",
                          months: "relative flex w-full flex-col gap-2",
                          month: "flex w-full flex-col gap-2",
                          caption_label:
                            "text-xs font-semibold tracking-[-0.01em] text-popover-foreground select-none",
                          weekday:
                            "flex-1 rounded-(--cell-radius) text-[10px] font-medium text-muted-foreground select-none",
                          week: "mt-0.5 flex w-full",
                        }}
                      />
                      <div className="mt-1 flex items-center justify-between gap-2 border-t border-border/65 px-1.5 pt-1.5 text-[11px] dark:border-white/10">
                        <span className="text-muted-foreground">
                          {pendingRangeStart
                            ? `From ${formatCalendarDate(pendingRangeStart)} — pick end date`
                            : activeDateRange
                              ? `${activeDateRange.from}..${activeDateRange.to}`
                              : "Pick start and end dates"}
                        </span>
                        {(activeDateRange || pendingRangeStart) && (
                          <button
                            type="button"
                            data-testid="filter-date-range-clear"
                            onClick={() => {
                              setPendingRangeStart(null);
                              onChangeQuery(
                                activeDateRange
                                  ? removeDateRangeToken(searchQuery, activeDateRange)
                                  : setDateRangeToken(searchQuery, null)
                              );
                            }}
                            className="shrink-0 rounded px-1.5 py-0.5 font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={hasDateNone}
                    data-testid="filter-date-none"
                    onClick={() =>
                      onChangeQuery(
                        toggleFilterToken(searchQuery, {
                          category: "date",
                          value: "none",
                        })
                      )
                    }
                    className={cn(
                      "flex h-[34px] w-full items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      hasDateNone
                        ? "bg-accent/80 font-medium text-accent-foreground dark:bg-white/10"
                        : "text-popover-foreground hover:bg-accent/50 dark:hover:bg-white/6"
                    )}
                  >
                    <FilterCheckboxBox checked={hasDateNone} />
                    <span>No date</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
