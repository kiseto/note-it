/**
 * Adapted from React Bits DotGrid (TypeScript + Tailwind).
 * https://reactbits.dev/backgrounds/dot-grid
 * Copyright (c) 2026 David Haz. See react-bits.LICENSE.md.
 */
"use client";

import { useEffect, useRef } from "react";

const CELL_SIZE = 24;
const PROXIMITY = 144;
const CANVAS_SIZE = 2 * (PROXIMITY + CELL_SIZE);

export function DotGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const surface = canvas?.parentElement;
    if (!canvas || !surface) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const motion = window.matchMedia("(any-hover: hover) and (prefers-reduced-motion: no-preference)");
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const margin = CANVAS_SIZE / 2;
    canvas.width = Math.round(CANVAS_SIZE * ratio);
    canvas.height = Math.round(CANVAS_SIZE * ratio);
    context.scale(ratio, ratio);

    let frame = 0;
    let strength = 0;
    let pointerInside = false;
    let x = 0;
    let y = 0;
    let color = "";
    let lastDraw = 0;

    function paint(now: number) {
      if (!canvas || !context) return;
      frame = 0;
      const elapsed = lastDraw ? Math.min(now - lastDraw, 50) : 16;
      lastDraw = now;
      const target = pointerInside ? 1 : 0;
      strength += (target - strength) * (1 - Math.exp(-elapsed / 55));
      if (Math.abs(target - strength) < 0.01) strength = target;
      context.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      if (!strength) return;

      const left = x - margin;
      const top = y - margin;
      canvas.style.transform = `translate(${left}px, ${top}px)`;
      context.fillStyle = color;

      const firstX = (Math.floor(left / CELL_SIZE) + 0.5) * CELL_SIZE;
      const firstY = (Math.floor(top / CELL_SIZE) + 0.5) * CELL_SIZE;
      for (let dotY = firstY; dotY < top + CANVAS_SIZE; dotY += CELL_SIZE) {
        for (let dotX = firstX; dotX < left + CANVAS_SIZE; dotX += CELL_SIZE) {
          const dx = dotX - x;
          const dy = dotY - y;
          const distance = Math.hypot(dx, dy);
          if (distance >= PROXIMITY) continue;

          const proximity = (1 - distance / PROXIMITY) ** 1.5;
          const displacement = 15 * proximity * strength / Math.max(distance, 1);
          context.globalAlpha = strength * proximity;
          context.beginPath();
          context.arc(
            dotX - left + dx * displacement,
            dotY - top + dy * displacement,
            1.15 + 2.2 * proximity,
            0,
            2 * Math.PI,
          );
          context.fill();
        }
      }

      if (strength !== target) frame = requestAnimationFrame(paint);
    }

    function schedulePaint() {
      if (!frame) frame = requestAnimationFrame(paint);
    }

    function track(event: PointerEvent) {
      if (!motion.matches || event.pointerType === "touch" || !surface) return;
      const bounds = surface.getBoundingClientRect();
      x = event.clientX - bounds.left;
      y = event.clientY - bounds.top;
      color = getComputedStyle(surface).getPropertyValue("--pub-dot-active");
      pointerInside = true;
      schedulePaint();
    }

    function fade() {
      pointerInside = false;
      if (strength) schedulePaint();
    }

    function clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      lastDraw = 0;
      pointerInside = false;
      strength = 0;
      context?.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    }

    surface.addEventListener("pointermove", track, { passive: true });
    surface.addEventListener("pointerleave", fade);
    motion.addEventListener("change", clear);
    return () => {
      clear();
      surface.removeEventListener("pointermove", track);
      surface.removeEventListener("pointerleave", fade);
      motion.removeEventListener("change", clear);
    };
  }, []);

  return (
    <canvas
      aria-hidden="true"
      ref={canvasRef}
      className="public-dot-grid pointer-events-none absolute top-0 left-0"
      style={{ width: CANVAS_SIZE, height: CANVAS_SIZE }}
    />
  );
}
