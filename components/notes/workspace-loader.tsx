"use client";

import * as React from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { WorkspaceBrandLogo } from "./workspace-brand-logo";
import { cn } from "@/lib/utils";

if (typeof window !== "undefined") {
  gsap.registerPlugin(useGSAP);
}

/**
 * Custom horizontal asymmetrical handwritten single stroke:
 * starts low -> rises to a broad crest -> descends into an extended shallow dip
 * -> ends in a gentle rising sweep.
 */
export const WORKSPACE_LOADER_STROKE_PATH =
  "M 8 20.5 C 24 19.5, 38 8.2, 60 8.5 C 84 8.8, 96 19.8, 128 19.2 C 148 18.8, 160 15.2, 172 11.8";

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

export interface WorkspaceLoaderProps {
  className?: string;
}

export function WorkspaceLoader({ className }: WorkspaceLoaderProps) {
  const containerRef = React.useRef<HTMLElement | null>(null);
  const logoRef = React.useRef<HTMLDivElement | null>(null);
  const strokePathRef = React.useRef<SVGPathElement | null>(null);

  const reducedMotion = React.useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );

  useGSAP(
    () => {
      const logoEl = logoRef.current;
      const strokePath = strokePathRef.current;
      if (!logoEl || !strokePath) return;

      const measuredLength = Math.ceil(strokePath.getTotalLength()) || 180;
      strokePath.dataset.strokeLength = String(measuredLength);

      const prefersReduced =
        reducedMotion ||
        (typeof window !== "undefined" &&
          Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches));

      if (prefersReduced) {
        gsap.set(logoEl, { opacity: 1, y: 0, clearProps: "transform" });
        gsap.set(strokePath, {
          strokeDasharray: "none",
          strokeDashoffset: 0,
          opacity: 1,
        });
        return;
      }

      gsap.fromTo(
        logoEl,
        { opacity: 0.72, y: 3 },
        {
          opacity: 1,
          y: 0,
          duration: 0.42,
          ease: "power2.out",
        }
      );

      gsap.set(strokePath, {
        strokeDasharray: `${measuredLength} ${measuredLength}`,
        strokeDashoffset: measuredLength,
        opacity: 1,
      });

      const tl = gsap.timeline({ repeat: -1, repeatDelay: 0.14 });
      tl.to(strokePath, {
        strokeDashoffset: 0,
        duration: 1.0,
        ease: "power2.inOut",
      })
        .to(strokePath, {
          strokeDashoffset: 0,
          duration: 0.18,
        })
        .to(strokePath, {
          strokeDashoffset: -measuredLength,
          duration: 0.72,
          ease: "power2.in",
        });
    },
    { scope: containerRef, dependencies: [reducedMotion], revertOnUpdate: true }
  );

  return (
    <main
      ref={containerRef}
      data-testid="workspace-loader"
      data-loader-motion={reducedMotion ? "reduced" : "animated"}
      className={cn(
        "flex min-h-dvh w-full flex-col items-center justify-center bg-[var(--workspace-bg)] px-6 text-foreground select-none",
        className
      )}
    >
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex flex-col items-center justify-center gap-3 text-center"
      >
        <div
          ref={logoRef}
          data-testid="workspace-loader-logo"
          className="inline-flex items-center justify-center"
        >
          <WorkspaceBrandLogo
            className="h-[32px] sm:h-[36px]"
            imageClassName="workspace-brand-logo-img opacity-95 pointer-events-none"
          />
        </div>

        <p className="text-sm font-medium tracking-[-0.01em] text-muted-foreground">
          Loading your workspace…
        </p>

        <svg
          aria-hidden="true"
          focusable="false"
          data-testid="workspace-loader-stroke-svg"
          viewBox="0 0 180 28"
          className="h-6 w-[156px] sm:w-[172px] overflow-visible"
        >
          <path
            ref={strokePathRef}
            data-testid="workspace-loader-stroke-path"
            d={WORKSPACE_LOADER_STROKE_PATH}
            fill="none"
            stroke="var(--workspace-loader-stroke)"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

      </div>
    </main>
  );
}
