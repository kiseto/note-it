/**
 * Adapted from React Bits ScrollReveal (TypeScript + Tailwind).
 * https://reactbits.dev/text-animations/scroll-reveal
 * Upstream source: DavidHDev/react-bits src/ts-tailwind/TextAnimations/ScrollReveal/ScrollReveal.tsx
 * Copyright (c) 2026 David Haz. See react-bits.LICENSE.md.
 */
"use client";

import {
  Children,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { cn } from "@/lib/utils";

gsap.registerPlugin(ScrollTrigger);

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const SCRUB_SPAN = 0.5;

export interface ScrollRevealProps {
  id?: string;
  children: ReactNode;
  scrollContainerRef?: RefObject<HTMLElement | null>;
  enableBlur?: boolean;
  baseOpacity?: number;
  baseRotation?: number;
  blurStrength?: number;
  baseOffset?: number;
  stagger?: number;
  duration?: number;
  mode?: "enter" | "scrub";
  smoothing?: number;
  containerClassName?: string;
  textClassName?: string;
  rotationEnd?: string;
  wordAnimationEnd?: string;
}

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);
const easeOut = (value: number) => 1 - Math.pow(1 - value, 3);

function paintPiece(
  piece: HTMLElement,
  t: number,
  options: { baseOpacity: number; blur: number; offset: number }
) {
  const settle = easeOut(clamp01(t));
  const lift = options.offset * (1 - settle);
  const blur = options.blur * (1 - settle);
  piece.style.opacity =
    t >= 1
      ? ""
      : (options.baseOpacity + (1 - options.baseOpacity) * settle).toFixed(3);
  piece.style.transform = lift > 0.05 ? `translateY(${lift.toFixed(2)}px)` : "";
  piece.style.filter = blur > 0.01 ? `blur(${blur.toFixed(2)}px)` : "";
}

export function ScrollReveal({
  id,
  children,
  scrollContainerRef,
  enableBlur = true,
  baseOpacity = 0.22,
  baseRotation = 0,
  blurStrength = 4,
  baseOffset = 10,
  stagger = 0.045,
  duration = 0.52,
  mode = "enter",
  smoothing = 0,
  containerClassName,
  textClassName,
  rotationEnd = "bottom 75%",
  wordAnimationEnd = "bottom 72%",
}: ScrollRevealProps) {
  const containerRef = useRef<HTMLHeadingElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  const text = useMemo(() => {
    const parts = Children.toArray(children);
    return parts.every(
      (part) => typeof part === "string" || typeof part === "number"
    )
      ? parts.join("")
      : null;
  }, [children]);

  const splitText = useMemo(() => {
    if (text === null) return null;
    return text.split(/(\s+)/).map((word, index) =>
      word.trim() === "" ? (
        word
      ) : (
        <span className="inline-block" data-word="" key={index}>
          <span className="inline-block" data-piece="">
            {word}
          </span>
        </span>
      )
    );
  }, [text]);

  useIsomorphicLayoutEffect(() => {
    const el = containerRef.current;
    const textEl = textRef.current;
    if (!el || !textEl) return;
    if (scrollContainerRef && !scrollContainerRef.current) return;

    const scroller = scrollContainerRef?.current || window;
    const wrappers = Array.from(el.querySelectorAll<HTMLElement>("[data-word]"));
    const pieces = wrappers.length
      ? Array.from(el.querySelectorAll<HTMLElement>("[data-piece]"))
      : [textEl];
    const scrub = smoothing > 0 ? smoothing : true;
    const span = mode === "enter" ? Math.max(0.15, duration) : SCRUB_SPAN;
    const gap = Math.max(0, stagger);
    const total = span + Math.max(0, pieces.length - 1) * gap;
    const look = {
      baseOpacity,
      blur: enableBlur ? blurStrength : 0,
      offset: baseOffset,
    };

    const mm = gsap.matchMedia();

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const last = pieces.map(() => -1);
      const state = { p: 0 };

      const render = () => {
        const at = state.p * total;
        pieces.forEach((piece, index) => {
          const t = clamp01((at - index * gap) / span);
          if (t === last[index]) return;
          last[index] = t;
          paintPiece(piece, t, look);
        });
        el.dataset.revealProgress = (
          state.p >= 1 ? 1 : Math.min(0.99, state.p)
        ).toFixed(2);
      };

      pieces.forEach((piece) => {
        piece.style.willChange = "opacity, transform";
      });

      if (mode === "enter") {
        let played = false;
        const play = () => {
          if (played) return;
          played = true;
          el.dataset.revealed = "";
          state.p = 0;
          last.fill(-1);
          render();
          gsap.to(state, {
            p: 1,
            duration: total,
            ease: "none",
            onUpdate: render,
            onComplete: () => {
              state.p = 1;
              render();
            },
          });
          if (baseRotation) {
            gsap.fromTo(
              el,
              { transformOrigin: "0% 50%", rotate: baseRotation },
              { rotate: 0, duration: Math.min(total, 0.9), ease: "power3.out" }
            );
          }
        };

        el.dataset.revealProgress = "0.00";
        const st = ScrollTrigger.create({
          trigger: el,
          scroller,
          start: "top 92%",
          once: true,
          onEnter: play,
          onEnterBack: play,
          onRefresh: (self) => {
            if (self.progress > 0) play();
          },
        });
        if (st.progress > 0) play();
      } else {
        if (baseRotation) {
          gsap.fromTo(
            el,
            { transformOrigin: "0% 50%", rotate: baseRotation },
            {
              ease: "none",
              rotate: 0,
              scrollTrigger: {
                trigger: el,
                scroller,
                start: "top bottom",
                end: rotationEnd,
                scrub,
              },
            }
          );
        }

        const tween = gsap.to(state, {
          p: 1,
          ease: "none",
          onUpdate: render,
          scrollTrigger: {
            trigger: el,
            scroller,
            start: "top 92%",
            end: wordAnimationEnd,
            scrub,
            onRefresh: (self) => {
              state.p = self.progress;
              last.fill(-1);
              render();
            },
          },
        });

        const trigger = tween.scrollTrigger;
        state.p = trigger ? trigger.progress : 0;
        render();
      }

      return () => {
        delete el.dataset.revealProgress;
        delete el.dataset.revealed;
        pieces.forEach((piece) => {
          piece.style.opacity = "";
          piece.style.transform = "";
          piece.style.filter = "";
          piece.style.willChange = "";
        });
      };
    });

    return () => mm.revert();
  }, [
    scrollContainerRef,
    text,
    enableBlur,
    baseOpacity,
    baseRotation,
    blurStrength,
    baseOffset,
    stagger,
    duration,
    mode,
    smoothing,
    rotationEnd,
    wordAnimationEnd,
  ]);

  return (
    <h2
      id={id}
      ref={containerRef}
      data-scroll-reveal=""
      className={cn(
        "text-balance text-3xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-4xl lg:text-[2.65rem] lg:leading-[1.12]",
        containerClassName
      )}
      aria-label={text ?? undefined}
    >
      <span
        ref={textRef}
        className={cn("block", textClassName)}
        aria-hidden={text === null ? undefined : true}
      >
        {splitText ?? children}
      </span>
    </h2>
  );
}
