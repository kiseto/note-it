import { cn } from "@/lib/utils";

export type InkUnderlineVariant = "flow" | "accent";

interface InkUnderlineProps {
  variant: InkUnderlineVariant;
  className?: string;
}

/**
 * Lightweight, decorative hand-drawn ink underlines inspired by the Note It!
 * felt-tip wordmark. Pure SVG filled strokes with organic curvature and soft
 * tapered ends; strictly aria-hidden and pointer-events-none.
 */
export function InkUnderline({ variant, className }: InkUnderlineProps) {
  if (variant === "flow") {
    return (
      <svg
        aria-hidden="true"
        focusable="false"
        data-ink-underline="flow"
        viewBox="0 0 168 18"
        preserveAspectRatio="none"
        className={cn(
          "pointer-events-none absolute select-none overflow-visible text-[var(--pub-ink-underline)]",
          className
        )}
      >
        <path
          fill="currentColor"
          d="M 3.5 11.2 C 28 14.4, 62 13.4, 96 9.8 C 122 7.1, 145 6.4, 163.5 8.1 C 166.1 8.4, 166.2 11.1, 163.0 11.4 C 145 10.1, 124 10.9, 98 13.5 C 63 17.0, 29 17.6, 4.4 14.4 C 1.4 14.0, 1.3 10.9, 3.5 11.2 Z"
        />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-ink-underline="accent"
      viewBox="0 0 176 22"
      preserveAspectRatio="none"
      className={cn(
        "pointer-events-none absolute select-none overflow-visible text-[var(--pub-ink-underline)]",
        className
      )}
    >
      <path
        fill="currentColor"
        d="M 3.2 9.4 C 42 6.8, 108 5.2, 171.8 6.8 C 174.6 6.9, 174.8 10.5, 171.6 10.8 C 110 9.6, 45 10.8, 5.4 13.6 C 2.0 13.8, 0.8 9.6, 3.2 9.4 Z"
      />
      <path
        fill="currentColor"
        fillOpacity="0.72"
        d="M 48 16.4 C 84 14.4, 128 13.8, 160.2 14.8 C 162.5 14.9, 162.6 17.4, 160.0 17.6 C 128 16.9, 86 17.4, 49.6 19.2 C 46.8 19.3, 46.0 16.5, 48 16.4 Z"
      />
    </svg>
  );
}

interface InkLoopProps {
  className?: string;
}

export function InkLoop({ className }: InkLoopProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-ink-loop=""
      viewBox="158 3 138 52"
      preserveAspectRatio="none"
      className={cn(
        "pointer-events-none absolute select-none overflow-visible text-[var(--pub-ink-underline)]",
        className
      )}
    >
      <path
        d="M239 11 C301 5 306 35 265 47 C226 57 163 48 164 29 C164 10 225 4 274 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

interface ListInkMarkProps {
  className?: string;
}

/**
 * Three short stacked horizontal hand-drawn yellow marker strokes placed beside
 * the "List view" heading. Irregular tapered felt-tip shapes with varied
 * lengths, thickness, and rhythm matching InkUnderline; strictly decorative.
 */
export function ListInkMark({ className }: ListInkMarkProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-list-view-mark=""
      viewBox="0 0 28 24"
      className={cn(
        "pointer-events-none shrink-0 select-none overflow-visible text-[var(--pub-ink-underline)]",
        className
      )}
    >
      <path
        fill="currentColor"
        d="M 1.8 4.4 C 7.6 3.5, 16.4 3.1, 24.4 3.9 C 25.8 4.1, 25.7 6.3, 24.1 6.5 C 16.3 6.0, 8.0 6.5, 2.2 7.1 C 0.7 7.2, 0.5 4.6, 1.8 4.4 Z"
      />
      <path
        fill="currentColor"
        d="M 2.8 11.4 C 7.8 10.9, 13.6 10.6, 19.2 11.2 C 20.5 11.4, 20.4 13.3, 19.0 13.5 C 13.5 13.1, 8.0 13.4, 3.1 13.8 C 1.7 13.9, 1.6 11.5, 2.8 11.4 Z"
      />
      <path
        fill="currentColor"
        d="M 1.4 18.6 C 7.2 18.0, 15.2 17.5, 22.0 18.2 C 23.4 18.4, 23.3 20.5, 21.8 20.7 C 15.0 20.2, 7.6 20.8, 1.9 21.2 C 0.5 21.3, 0.3 18.7, 1.4 18.6 Z"
      />
    </svg>
  );
}
