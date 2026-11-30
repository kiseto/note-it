/**
 * Adapted from React Bits Stack (TypeScript + Tailwind).
 * https://reactbits.dev/components/stack
 * Copyright (c) 2026 David Haz. See react-bits.LICENSE.md.
 */
"use client";

import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Layers, RotateCw } from "lucide-react";
import { NOTE_COLOR_THEMES } from "@/components/notes/note-theme";

const EXAMPLE_NOTES = [
  { title: "Weekend errands", text: "Pick up coffee beans, return library books, and water the balcony herbs.", color: "yellow" },
  { title: "Kitchen shelf project", text: "Measure the wall, sketch two layouts, and compare the brackets.", color: "sage" },
  { title: "Ideas to come back to", text: "Try a Sunday drawing session with postcards as prompts.", color: "lavender" },
] as const;

export function NoteStack() {
  const [active, setActive] = useState(0);
  const stackRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ pointerId: number; x: number } | null>(null);
  const suppressClick = useRef(false);

  function cycle(direction = 1) {
    setActive((index) => (index + direction + EXAMPLE_NOTES.length) % EXAMPLE_NOTES.length);
  }

  function release(event: PointerEvent<HTMLButtonElement>) {
    const start = gesture.current;
    if (!start || start.pointerId !== event.pointerId) return;

    gesture.current = null;
    stackRef.current?.style.removeProperty("--stack-drag");
    if (event.type !== "pointerup") return;

    const distance = event.clientX - start.x;
    suppressClick.current = Math.abs(distance) > 10;
    if (Math.abs(distance) >= 42) cycle(distance < 0 ? 1 : -1);
  }

  return (
    <div ref={stackRef} className="public-note-stack relative isolate mx-auto h-44 w-full max-w-[19rem]">
      <div aria-live="polite" aria-atomic="true">
        {EXAMPLE_NOTES.map(({ title, text, color }, index) => {
          const depth = (index - active + EXAMPLE_NOTES.length) % EXAMPLE_NOTES.length;
          const palette = NOTE_COLOR_THEMES[color];

          return (
            <div
              key={title}
              aria-hidden={depth !== 0 || undefined}
              data-depth={depth}
              className="public-note-stack-card absolute inset-x-3 top-1 h-36 overflow-hidden rounded-xl border shadow-md"
              style={{
                backgroundColor: palette.bgVar,
                borderColor: palette.borderVar,
                color: palette.inkVar,
                "--stack-header": palette.headerVar,
              } as CSSProperties}
            >
              <div className="flex items-center gap-2 border-b border-black/10 bg-[var(--stack-header)] px-3 py-2">
                <Layers className="public-note-stack-copy size-3.5 shrink-0" aria-hidden="true" />
                <p className="public-note-stack-copy text-sm font-semibold">{title}</p>
              </div>
              <p className="public-note-stack-copy px-3 pt-2.5 text-sm leading-snug">{text}</p>
              <span aria-hidden="true" className="public-note-stack-copy absolute right-3 bottom-2.5 inline-flex items-center gap-1 text-xs font-semibold">
                <RotateCw className="size-3.5" />
                Next example
              </span>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        aria-label="Next example note"
        className="absolute inset-x-3 top-1 h-36 touch-pan-y cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--pub-bg)] active:cursor-grabbing"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          suppressClick.current = false;
          gesture.current = { pointerId: event.pointerId, x: event.clientX };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = gesture.current;
          if (start?.pointerId !== event.pointerId) return;
          const offset = Math.min(26, Math.max(-26, event.clientX - start.x));
          stackRef.current?.style.setProperty("--stack-drag", `${offset}px`);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onClick={(event) => {
          if (event.detail === 0 || !suppressClick.current) cycle();
          suppressClick.current = false;
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          event.preventDefault();
          cycle(event.key === "ArrowRight" ? 1 : -1);
        }}
      />
    </div>
  );
}
