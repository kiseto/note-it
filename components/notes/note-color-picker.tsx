"use client";

import { Check } from "lucide-react";
import { NOTE_COLORS, type NoteColor } from "@/lib/contracts/notes";
import { cn } from "@/lib/utils";
import { NOTE_COLOR_THEMES } from "./note-theme";

export interface NoteColorPickerProps {
  value: NoteColor;
  onChange: (color: NoteColor) => void;
  size?: "sm" | "md";
  ariaLabel?: string;
  className?: string;
}

export function NoteColorPicker({
  value,
  onChange,
  size = "md",
  ariaLabel = "Note color",
  className,
}: NoteColorPickerProps) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("inline-flex items-center gap-2", className)}
    >
      {NOTE_COLORS.map((color) => {
        const theme = NOTE_COLOR_THEMES[color];
        const selected = value === color;
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={theme.label}
            title={theme.label}
            data-clickable="true"
            onClick={(e) => {
              e.stopPropagation();
              onChange(color);
            }}
            className={cn(
              "relative inline-flex items-center justify-center rounded-full border transition-transform outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              size === "sm" ? "size-6" : "size-8",
              selected
                ? "scale-105 border-black/55 ring-2 ring-black/25"
                : "border-black/25 hover:scale-105"
            )}
            style={{ backgroundColor: theme.swatch }}
          >
            {selected && (
              <Check
                className={cn(
                  "text-black/80",
                  size === "sm" ? "size-3.5" : "size-4"
                )}
                strokeWidth={2.5}
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
