/**
 * Adapted from React Bits SpotlightCard (TypeScript + Tailwind).
 * https://reactbits.dev/components/spotlight-card
 * Copyright (c) 2026 David Haz. See react-bits.LICENSE.md.
 */
"use client";

import type { CSSProperties, HTMLAttributes, PointerEvent } from "react";
import { cn } from "@/lib/utils";

export type SpotlightTone = "default" | "yellow" | "peach" | "sage" | "lavender";

type SpotlightCardProps = HTMLAttributes<HTMLDivElement> & {
  tone?: SpotlightTone;
  spotlightColor?: string;
};

export function SpotlightCard({
  children,
  className,
  tone = "default",
  spotlightColor,
  style,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  ...rest
}: SpotlightCardProps) {
  function positionLight(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") return;
    const card = event.currentTarget;
    const bounds = card.getBoundingClientRect();
    card.style.setProperty("--spotlight-x", `${event.clientX - bounds.left}px`);
    card.style.setProperty("--spotlight-y", `${event.clientY - bounds.top}px`);
    card.setAttribute("data-spotlight-tracking", "");
  }

  return (
    <div
      {...rest}
      className={cn("public-spotlight relative isolate overflow-hidden rounded-2xl border p-6", className)}
      style={{
        "--spotlight-color": spotlightColor ?? `var(--pub-spotlight-${tone})`,
        ...style,
      } as CSSProperties}
      onPointerDown={(event) => {
        if (event.pointerType === "touch" && event.isPrimary) {
          event.currentTarget.setAttribute("data-spotlight-pressed", "");
        }
        onPointerDown?.(event);
      }}
      onPointerUp={(event) => {
        if (event.isPrimary) event.currentTarget.removeAttribute("data-spotlight-pressed");
        onPointerUp?.(event);
      }}
      onPointerCancel={(event) => {
        if (event.isPrimary) event.currentTarget.removeAttribute("data-spotlight-pressed");
        onPointerCancel?.(event);
      }}
      onPointerEnter={(event) => {
        positionLight(event);
        onPointerEnter?.(event);
      }}
      onPointerMove={(event) => {
        positionLight(event);
        onPointerMove?.(event);
      }}
      onPointerLeave={(event) => {
        event.currentTarget.removeAttribute("data-spotlight-tracking");
        if (event.isPrimary) event.currentTarget.removeAttribute("data-spotlight-pressed");
        onPointerLeave?.(event);
      }}
    >
      <span aria-hidden="true" className="public-spotlight-light pointer-events-none absolute -inset-px" />
      <div className="relative">{children}</div>
    </div>
  );
}
