/**
 * Adapted from React Bits Stack (TypeScript + Tailwind).
 * https://reactbits.dev/components/stack
 * Upstream source: DavidHDev/react-bits src/ts-tailwind/Components/Stack/Stack.tsx
 * Copyright (c) 2026 David Haz. See react-bits.LICENSE.md.
 */
"use client";

import {
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { ArrowLeft, ArrowRight, GripHorizontal, RotateCw } from "lucide-react";
import {
  NOTE_COLOR_THEMES,
  NOTE_STATUS_META,
} from "@/components/notes/note-theme";
import type { NoteColor, NoteStatus } from "@/lib/contracts/notes";
import { cn } from "@/lib/utils";

interface ExampleNote {
  title: string;
  text: string;
  footer: string;
  color: NoteColor;
  status: NoteStatus;
}

const EXAMPLE_NOTES: readonly ExampleNote[] = [
  {
    title: "Weekend errands",
    text: "Pick up coffee beans, return library books, and water the balcony herbs.",
    footer: "Everyday list",
    color: "yellow",
    status: "todo",
  },
  {
    title: "Kitchen shelf project",
    text: "Measure the wall, sketch two layouts, and compare the oak brackets.",
    footer: "Home project",
    color: "sage",
    status: "in_progress",
  },
  {
    title: "Ideas to come back to",
    text: "Try a Sunday drawing session using old postcards as visual prompts.",
    footer: "Quick capture",
    color: "lavender",
    status: "todo",
  },
  {
    title: "Release checklist",
    text: "Verify backup export, test keyboard focus order, and check mobile spacing.",
    footer: "Work sprint",
    color: "peach",
    status: "done",
  },
];

export function NoteStack() {
  const [active, setActive] = useState(0);
  const [dragging, setDragging] = useState(false);
  const stackRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ pointerId: number; x: number; y: number } | null>(
    null
  );
  const suppressClick = useRef(false);

  function cycle(direction = 1) {
    setActive(
      (index) => (index + direction + EXAMPLE_NOTES.length) % EXAMPLE_NOTES.length
    );
  }

  function release(event: PointerEvent<HTMLButtonElement>) {
    const start = gesture.current;
    if (!start || start.pointerId !== event.pointerId) return;

    gesture.current = null;
    setDragging(false);
    stackRef.current?.style.removeProperty("--stack-drag");
    stackRef.current?.style.removeProperty("--stack-tilt");
    stackRef.current?.style.removeProperty("--stack-lift");
    if (event.type !== "pointerup") return;

    const distance = event.clientX - start.x;
    suppressClick.current = Math.abs(distance) > 10;
    if (Math.abs(distance) >= 42) cycle(distance < 0 ? 1 : -1);
  }

  const currentNumber = active + 1;

  return (
    <div className="flex w-full flex-col items-center gap-6">
      <div
        ref={stackRef}
        data-stack-dragging={dragging ? "" : undefined}
        className="public-note-stack relative isolate mx-auto h-64 w-full max-w-[24.5rem] sm:h-68 sm:max-w-[26rem]"
      >
        <div aria-live="polite" aria-atomic="true" className="pointer-events-none">
          {EXAMPLE_NOTES.map(({ title, text, footer, color, status }, index) => {
            const depth =
              (index - active + EXAMPLE_NOTES.length) % EXAMPLE_NOTES.length;
            const palette = NOTE_COLOR_THEMES[color];
            const statusMeta = NOTE_STATUS_META[status];
            const isFront = depth === 0;

            return (
              <div
                key={title}
                aria-hidden={!isFront || undefined}
                data-depth={depth}
                className="public-note-stack-card absolute inset-x-3 top-2 flex h-54 flex-col overflow-hidden rounded-2xl border sm:inset-x-4 sm:h-56"
                style={
                  {
                    backgroundColor: palette.bgVar,
                    borderColor: palette.borderVar,
                    color: palette.inkVar,
                    "--stack-header": palette.headerVar,
                    boxShadow: isFront
                      ? "var(--pub-stack-shadow-active)"
                      : "var(--pub-stack-shadow)",
                  } as CSSProperties
                }
              >
                <div
                  className="flex items-center justify-between gap-2 border-b bg-[var(--stack-header)] px-3.5 py-2.5"
                  style={{ borderColor: palette.borderVar }}
                >
                  <div className="public-note-stack-copy flex min-w-0 items-center gap-2">
                    <GripHorizontal
                      className="size-3.5 shrink-0 opacity-55"
                      aria-hidden="true"
                    />
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                        statusMeta.badgeClass
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          statusMeta.dotClass
                        )}
                        aria-hidden="true"
                      />
                      <span>{statusMeta.label}</span>
                    </span>
                  </div>
                  <span
                    className="public-note-stack-copy text-[11px] font-medium tabular-nums"
                    style={{ color: palette.mutedVar }}
                  >
                    {index + 1} / {EXAMPLE_NOTES.length}
                  </span>
                </div>

                <div className="public-note-stack-copy flex flex-1 flex-col justify-between px-4 pt-3.5 pb-3">
                  <div className="space-y-1.5">
                    <p
                      className={cn(
                        "text-base font-semibold tracking-tight sm:text-[17px]",
                        status === "done" && "line-through opacity-75"
                      )}
                    >
                      {title}
                    </p>
                    <p
                      className="text-sm leading-relaxed"
                      style={{ color: palette.inkVar }}
                    >
                      {text}
                    </p>
                  </div>

                  <div
                    className="flex items-center justify-between pt-2 text-xs font-medium"
                    style={{ color: palette.mutedVar }}
                  >
                    <span>{footer}</span>
                    <span
                      aria-hidden="true"
                      className="inline-flex items-center gap-1 font-semibold"
                      style={{ color: palette.inkVar }}
                    >
                      <RotateCw className="size-3.5" />
                      Next example
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          aria-label="Next example note"
          className="absolute inset-x-3 top-2 z-10 h-54 touch-pan-y cursor-grab rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--pub-bg)] active:cursor-grabbing sm:inset-x-4 sm:h-56"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            suppressClick.current = false;
            gesture.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
            };
            setDragging(true);
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // Synthetic pointer events may not support capture
            }
          }}
          onPointerMove={(event) => {
            const start = gesture.current;
            if (start?.pointerId !== event.pointerId) return;
            const dx = event.clientX - start.x;
            const offset = Math.min(48, Math.max(-48, dx));
            const tilt = (offset / 48) * 4.5;
            const lift = Math.min(1, Math.abs(offset) / 48);
            stackRef.current?.style.setProperty("--stack-drag", `${offset}px`);
            stackRef.current?.style.setProperty("--stack-tilt", `${tilt.toFixed(2)}deg`);
            stackRef.current?.style.setProperty("--stack-lift", lift.toFixed(3));
          }}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onClick={(event) => {
            if (event.detail === 0 || !suppressClick.current) cycle(1);
            suppressClick.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
            event.preventDefault();
            cycle(event.key === "ArrowRight" ? 1 : -1);
          }}
        />
      </div>

      {/* Tactile deck controls & progress indicator */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => cycle(-1)}
          aria-label="Previous example note"
          className="inline-flex size-8 items-center justify-center rounded-full border text-[var(--pub-muted)] transition-colors hover:bg-[var(--pub-surface-elevated)] hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{
            backgroundColor: "var(--pub-surface)",
            borderColor: "var(--pub-border-strong)",
          }}
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
        </button>

        <div
          className="flex items-center gap-1.5"
          aria-label={`Example ${currentNumber} of ${EXAMPLE_NOTES.length}`}
        >
          {EXAMPLE_NOTES.map((note, index) => {
            const selected = index === active;
            return (
              <button
                key={note.title}
                type="button"
                aria-label={`Show example ${index + 1}: ${note.title}`}
                aria-pressed={selected}
                onClick={() => setActive(index)}
                className={cn(
                  "h-2 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--pub-bg)]",
                  selected
                    ? "w-6 bg-[var(--pub-fg)]"
                    : "w-2 bg-[var(--pub-border-strong)] hover:bg-[var(--pub-muted)]"
                )}
              />
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => cycle(1)}
          aria-label="Cycle to next example note"
          className="inline-flex size-8 items-center justify-center rounded-full border text-[var(--pub-muted)] transition-colors hover:bg-[var(--pub-surface-elevated)] hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{
            backgroundColor: "var(--pub-surface)",
            borderColor: "var(--pub-border-strong)",
          }}
        >
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
