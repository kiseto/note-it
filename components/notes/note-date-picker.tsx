"use client";

import * as React from "react";
import { isValidNoteDate } from "@/lib/contracts/notes";
import { getTodayManilaDate } from "@/lib/notes-client";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * Parse a canonical YYYY-MM-DD calendar date into a local noon Date so
 * daylight-saving midnight transitions and UTC offsets never shift the day.
 */
export function parseNoteDateToLocalNoon(isoDate: string | null): Date | undefined {
  if (!isoDate || !isValidNoteDate(isoDate)) {
    return undefined;
  }
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(12, 0, 0, 0);
  return date;
}

/**
 * Serialize a local Date back into a canonical zero-padded YYYY-MM-DD string.
 */
export function formatLocalDateToNoteDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface NoteDatePickerProps {
  value: string | null;
  onChange: (nextDate: string | null) => void;
  disabled?: boolean;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom" | "left" | "right";
  sideOffset?: number;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Element rendered as the PopoverTrigger (via Base UI `render` prop). */
  trigger: React.ReactElement;
  /** Children rendered inside the trigger element. */
  children?: React.ReactNode;
  popoverClassName?: string;
}

export function NoteDatePicker({
  value,
  onChange,
  disabled = false,
  align = "start",
  side = "bottom",
  sideOffset = 6,
  open: controlledOpen,
  onOpenChange,
  trigger,
  children,
  popoverClassName,
}: NoteDatePickerProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;

  const selectedDate = React.useMemo(
    () => parseNoteDateToLocalNoon(value),
    [value]
  );
  const todayManila = getTodayManilaDate();
  const todayDate = React.useMemo(
    () => parseNoteDateToLocalNoon(todayManila),
    [todayManila]
  );

  const [month, setMonth] = React.useState<Date>(
    () => selectedDate ?? todayDate ?? new Date()
  );

  const setOpenState = React.useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        setMonth(
          parseNoteDateToLocalNoon(value) ??
            parseNoteDateToLocalNoon(getTodayManilaDate()) ??
            new Date()
        );
      }
      if (!isControlled) {
        setUncontrolledOpen(nextOpen);
      }
      onOpenChange?.(nextOpen);
    },
    [isControlled, onOpenChange, value]
  );

  const handleSelectDay = React.useCallback(
    (date: Date | undefined) => {
      if (!date) return;
      const isoDate = formatLocalDateToNoteDate(date);
      if (isoDate !== value) {
        onChange(isoDate);
      }
      setOpenState(false);
    },
    [onChange, setOpenState, value]
  );

  const handleSelectToday = React.useCallback(() => {
    const today = getTodayManilaDate();
    if (today !== value) {
      onChange(today);
    }
    setOpenState(false);
  }, [onChange, setOpenState, value]);

  const handleClear = React.useCallback(() => {
    if (value !== null) {
      onChange(null);
    }
    setOpenState(false);
  }, [onChange, setOpenState, value]);

  return (
    <Popover
      open={disabled ? false : open}
      onOpenChange={(nextOpen) => {
        if (disabled && nextOpen) return;
        setOpenState(nextOpen);
      }}
    >
      <PopoverTrigger render={trigger}>{children}</PopoverTrigger>
      <PopoverContent
        align={align}
        side={side}
        sideOffset={sideOffset}
        data-testid="note-date-popover"
        data-clickable="true"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={cn(
          "w-auto gap-0 overflow-hidden rounded-xl border border-border/80 bg-popover p-0 shadow-lg ring-1 ring-black/5 dark:border-white/12 dark:ring-white/6",
          popoverClassName
        )}
      >
        <Calendar
          mode="single"
          required
          selected={selectedDate}
          month={month}
          onMonthChange={setMonth}
          today={todayDate}
          onSelect={handleSelectDay}
          captionLayout="label"
          className="bg-transparent p-3 [--cell-size:--spacing(8)]"
          classNames={{
            month: "flex w-full flex-col gap-3",
            caption_label: "text-[13px] font-semibold tracking-[-0.01em] text-popover-foreground select-none",
            weekday:
              "flex-1 rounded-(--cell-radius) text-[11px] font-medium text-muted-foreground select-none",
            week: "mt-1 flex w-full",
            today:
              "rounded-(--cell-radius) bg-muted/80 text-foreground font-medium",
            outside:
              "text-muted-foreground/55 aria-selected:text-muted-foreground/70",
            day_button:
              "data-[selected-single=true]:bg-primary data-[selected-single=true]:text-primary-foreground data-[selected-single=true]:font-semibold data-[selected-single=true]:hover:bg-primary/90 data-[selected-single=true]:hover:text-primary-foreground",
          }}
        />
        <div className="flex items-center justify-between gap-2 border-t border-border/70 px-3 py-2 dark:border-white/10">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={handleSelectToday}
            className="text-xs font-medium text-foreground"
          >
            Today
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={value === null}
            onClick={handleClear}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Clear
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
