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

/**
 * Hand-drawn scribble loop / loose oval emphasis inspired by Note It!'s
 * felt-tip marker ink. Features slight asymmetry, variable stroke thickness,
 * and an organic overlapping tail; strictly aria-hidden and pointer-events-none.
 */
export function InkLoop({ className }: InkLoopProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-ink-loop=""
      viewBox="0 0 228 104"
      preserveAspectRatio="none"
      className={cn(
        "pointer-events-none absolute select-none overflow-visible text-[var(--pub-ink-underline)]",
        className
      )}
    >
      <path
        fill="currentColor"
        d="M 140.0 15.3 C 132.8 14.7, 111.3 11.8, 96.8 12.0 C 82.2 12.2, 66.1 13.7, 52.8 16.5 C 39.6 19.3, 25.1 24.2, 17.1 28.9 C 9.1 33.6, 6.6 38.7, 4.9 44.7 C 3.1 50.8, 3.6 58.7, 6.6 65.1 C 9.6 71.5, 11.6 77.8, 22.9 83.0 C 34.3 88.1, 55.3 93.8, 74.5 96.0 C 93.7 98.2, 118.1 97.9, 138.1 96.1 C 158.1 94.3, 181.7 89.6, 194.6 85.2 C 207.5 80.8, 211.1 76.0, 215.5 69.9 C 220.0 63.7, 221.6 55.5, 221.2 48.3 C 220.8 41.1, 218.5 32.8, 213.2 26.6 C 207.8 20.5, 199.4 15.1, 188.9 11.4 C 178.4 7.8, 164.5 5.8, 150.3 4.7 C 136.2 3.6, 116.0 4.3, 103.9 4.9 C 91.8 5.5, 85.8 6.9, 77.8 8.3 C 69.8 9.8, 62.5 11.6, 55.8 13.6 C 49.2 15.6, 40.9 19.1, 37.9 20.2 Q 38.0 20.4, 38.1 20.6 C 41.1 19.7, 49.5 16.6, 56.2 14.9 C 62.9 13.3, 70.2 11.7, 78.2 10.6 C 86.2 9.4, 92.1 8.4, 104.1 7.9 C 116.1 7.4, 136.1 6.7, 150.1 7.8 C 164.1 8.8, 177.9 10.9, 188.0 14.3 C 198.1 17.7, 205.8 22.7, 210.8 28.4 C 215.9 34.1, 218.0 41.8, 218.3 48.4 C 218.7 55.1, 217.1 62.5, 212.9 68.1 C 208.8 73.7, 206.0 77.8, 193.4 81.8 C 180.9 85.8, 157.5 90.4, 137.7 92.0 C 118.0 93.6, 93.8 93.7, 75.0 91.5 C 56.2 89.4, 35.8 83.7, 25.1 79.0 C 14.3 74.3, 13.2 68.9, 10.5 63.4 C 7.8 57.8, 7.3 51.0, 8.7 45.8 C 10.1 40.6, 11.5 36.4, 18.9 32.1 C 26.4 27.8, 40.5 22.7, 53.5 20.0 C 66.5 17.2, 82.5 16.2, 96.9 15.5 C 111.3 14.8, 132.8 15.7, 140.0 15.7 Q 140.0 15.5, 140.0 15.3 Z"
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
