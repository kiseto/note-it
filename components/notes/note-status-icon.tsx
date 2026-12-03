import * as React from "react";
import type { NoteStatus } from "@/lib/contracts/notes";
import { cn } from "@/lib/utils";

export interface NoteStatusIconProps
  extends Omit<React.SVGProps<SVGSVGElement>, "children"> {
  status: NoteStatus;
  /**
   * Stroke color for the inner check mark when `status === "done"`.
   * Defaults to the dark popover surface; pass the note header surface on pastel notes
   * or `var(--primary)` on selected primary buttons for high contrast.
   */
  checkColor?: string;
}

/**
 * Unified monochrome status glyph shared across sticky notes, editor, menus, and previews.
 * All three states share identical 16x16 viewBox proportions and outer circle geometry (r=6, strokeWidth=1.5):
 * - todo: outlined circle with empty interior
 * - in_progress: same outlined circle with left half filled
 * - done: same circle fully filled with currentColor and a high-contrast check mark
 */
export function NoteStatusIcon({
  status,
  checkColor = "var(--popover)",
  className,
  ...props
}: NoteStatusIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
      data-status-icon={status}
      className={cn("size-3.5 shrink-0", className)}
      {...props}
    >
      {status === "todo" && (
        <circle
          cx="8"
          cy="8"
          r="6"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
        />
      )}

      {status === "in_progress" && (
        <>
          <path
            d="M 8 2 A 6 6 0 0 0 8 14 Z"
            fill="currentColor"
            data-status-part="half-fill"
          />
          <circle
            cx="8"
            cy="8"
            r="6"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
          />
        </>
      )}

      {status === "done" && (
        <>
          <circle
            cx="8"
            cy="8"
            r="6"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1.5"
            data-status-part="filled-circle"
          />
          <path
            d="M 5.15 8.2 L 7.1 10.15 L 11.05 6.05"
            stroke={checkColor}
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            data-status-part="check"
          />
        </>
      )}
    </svg>
  );
}
