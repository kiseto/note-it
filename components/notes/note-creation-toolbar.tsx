"use client";

import * as React from "react";
import gsap from "gsap";
import { ChevronDown, Plus } from "lucide-react";
import { NOTE_COLORS, type NoteColor } from "@/lib/contracts/notes";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { NOTE_COLOR_THEMES } from "./note-theme";
import {
  CREATION_TOOLBAR_COLLAPSE_DURATION_S,
  CREATION_TOOLBAR_EXPAND_DURATION_S,
  getCreationToolbarCollapsedServerSnapshot,
  getCreationToolbarCollapsedSnapshot,
  shouldSuppressChromeContextMenu,
  subscribeCreationToolbarCollapsed,
  writeCreationToolbarCollapsed,
} from "./note-creation-toolbar-state";

export interface NoteCreationToolbarProps {
  onCreateNote: (color?: NoteColor) => void;
  reducedMotion: boolean;
}

export function NoteCreationToolbar({
  onCreateNote,
  reducedMotion,
}: NoteCreationToolbarProps) {
  const persistedCollapsed = React.useSyncExternalStore(
    subscribeCreationToolbarCollapsed,
    getCreationToolbarCollapsedSnapshot,
    getCreationToolbarCollapsedServerSnapshot
  );
  // Fallback local state if storage is disabled/throwing (e.g. strict private mode)
  const [fallbackCollapsed, setFallbackCollapsed] = React.useState<boolean | null>(null);
  const isCollapsed = fallbackCollapsed ?? persistedCollapsed;

  const labelClipRef = React.useRef<HTMLSpanElement | null>(null);
  const labelInnerRef = React.useRef<HTMLSpanElement | null>(null);
  const presetsClipRef = React.useRef<HTMLDivElement | null>(null);
  const presetsInnerRef = React.useRef<HTMLDivElement | null>(null);
  const chevronRef = React.useRef<HTMLSpanElement | null>(null);

  const timelineRef = React.useRef<gsap.core.Timeline | null>(null);
  const shouldAnimateNextRef = React.useRef(false);

  React.useLayoutEffect(() => {
    const labelClip = labelClipRef.current;
    const labelInner = labelInnerRef.current;
    const presetsClip = presetsClipRef.current;
    const presetsInner = presetsInnerRef.current;
    const chevron = chevronRef.current;
    if (!labelClip || !labelInner || !presetsClip || !presetsInner || !chevron) {
      return;
    }

    timelineRef.current?.kill();
    timelineRef.current = null;

    const animate = shouldAnimateNextRef.current && !reducedMotion;
    shouldAnimateNextRef.current = false;

    if (!animate) {
      if (isCollapsed) {
        gsap.set(labelClip, { width: 0, opacity: 0 });
        gsap.set(presetsClip, { width: 0, opacity: 0, visibility: "hidden" });
        gsap.set(chevron, { rotation: 180 });
      } else {
        gsap.set(labelClip, { width: "auto", opacity: 1 });
        gsap.set(presetsClip, { width: "auto", opacity: 1, visibility: "visible" });
        gsap.set(chevron, { rotation: 0 });
      }
      return;
    }

    const tl = gsap.timeline({
      onComplete: () => {
        if (timelineRef.current === tl) {
          timelineRef.current = null;
        }
      },
    });
    timelineRef.current = tl;

    if (isCollapsed) {
      // Lock current measured pixel widths before contracting so mid-flight
      // interrupts always animate smoothly from the live width.
      gsap.set(labelClip, { width: labelClip.getBoundingClientRect().width });
      gsap.set(presetsClip, { width: presetsClip.getBoundingClientRect().width });

      tl.to(
        [labelClip, presetsClip],
        {
          opacity: 0,
          duration: 0.16,
          ease: "power1.out",
        },
        0
      )
        .to(
          [labelClip, presetsClip],
          {
            width: 0,
            duration: CREATION_TOOLBAR_COLLAPSE_DURATION_S,
            ease: "power2.inOut",
          },
          0
        )
        .to(
          chevron,
          {
            rotation: 180,
            duration: CREATION_TOOLBAR_COLLAPSE_DURATION_S,
            ease: "power2.inOut",
          },
          0
        )
        .set(presetsClip, { visibility: "hidden" });
    } else {
      const targetLabelWidth = labelInner.offsetWidth;
      const targetPresetsWidth = presetsInner.offsetWidth;

      gsap.set(presetsClip, { visibility: "visible" });
      gsap.set(labelClip, { width: labelClip.getBoundingClientRect().width });
      gsap.set(presetsClip, { width: presetsClip.getBoundingClientRect().width });

      tl.to(
        labelClip,
        {
          width: targetLabelWidth,
          duration: CREATION_TOOLBAR_EXPAND_DURATION_S,
          ease: "power2.out",
        },
        0
      )
        .to(
          presetsClip,
          {
            width: targetPresetsWidth,
            duration: CREATION_TOOLBAR_EXPAND_DURATION_S,
            ease: "power2.out",
          },
          0
        )
        .to(
          [labelClip, presetsClip],
          {
            opacity: 1,
            duration: 0.22,
            delay: 0.06,
            ease: "power1.out",
          },
          0
        )
        .to(
          chevron,
          {
            rotation: 0,
            duration: CREATION_TOOLBAR_EXPAND_DURATION_S,
            ease: "power2.out",
          },
          0
        )
        .set([labelClip, presetsClip], { width: "auto" });
    }
  }, [isCollapsed, reducedMotion]);

  React.useEffect(() => {
    return () => {
      timelineRef.current?.kill();
      timelineRef.current = null;
    };
  }, []);

  const handleToggle = () => {
    shouldAnimateNextRef.current = true;
    const next = !isCollapsed;
    const persisted = writeCreationToolbarCollapsed(next);
    setFallbackCollapsed(persisted ? null : next);
  };

  const handleToolbarContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (shouldSuppressChromeContextMenu(e.target)) {
      e.preventDefault();
    }
  };

  const toggleLabel = isCollapsed ? "Expand toolbar" : "Collapse toolbar";

  return (
    <div
      data-canvas-hud="true"
      className="pointer-events-none absolute inset-x-0 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-20 flex justify-center px-3 md:bottom-[calc(1rem+env(safe-area-inset-bottom,0px))]"
    >
      <div
        role="toolbar"
        aria-label="Note creation toolbar"
        data-testid="note-creation-toolbar"
        data-canvas-hud="true"
        data-toolbar-state={isCollapsed ? "collapsed" : "expanded"}
        onContextMenu={handleToolbarContextMenu}
        className="pointer-events-auto inline-flex h-10 max-w-full items-stretch overflow-hidden rounded-xl border border-black/10 dark:border-white/12 shadow-sm backdrop-blur-md select-none"
        style={{ backgroundColor: "var(--workspace-chrome)" }}
      >
        <Tooltip disabled={!isCollapsed}>
          <TooltipTrigger
            delay={200}
            render={
              <button
                type="button"
                data-testid="creation-toolbar-new-note"
                onClick={() => onCreateNote()}
                aria-label="New note"
                className="inline-flex h-full shrink-0 items-center justify-center px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-black/6 active:bg-black/10 dark:hover:bg-white/10 dark:active:bg-white/14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            }
          >
            <Plus className="size-4 shrink-0" aria-hidden="true" />
            <span
              ref={labelClipRef}
              data-testid="creation-toolbar-new-note-label"
              aria-hidden={isCollapsed || undefined}
              className="inline-flex items-center overflow-hidden transition-none"
            >
              <span ref={labelInnerRef} className="whitespace-nowrap pl-1.5 pr-0.5">
                New note
              </span>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={8}>
            New note
          </TooltipContent>
        </Tooltip>

        <span
          aria-hidden="true"
          data-toolbar-divider="primary"
          className="w-px shrink-0 self-stretch bg-black/10 dark:bg-white/12"
        />

        <div
          ref={presetsClipRef}
          data-testid="creation-toolbar-presets"
          aria-hidden={isCollapsed || undefined}
          inert={isCollapsed}
          className="flex h-full items-stretch overflow-hidden transition-none"
        >
          <div ref={presetsInnerRef} className="flex h-full shrink-0 items-stretch">
            <div
              role="group"
              aria-label="Quick create note by color"
              className="flex h-full shrink-0 items-center gap-1.5 px-2.5"
            >
              {NOTE_COLORS.map((color) => {
                const theme = NOTE_COLOR_THEMES[color];
                const label = `New ${theme.label.toLowerCase()} note`;
                return (
                  <Tooltip key={color} disabled={isCollapsed}>
                    <TooltipTrigger
                      delay={200}
                      render={
                        <button
                          type="button"
                          onClick={() => onCreateNote(color)}
                          disabled={isCollapsed}
                          tabIndex={isCollapsed ? -1 : 0}
                          aria-label={label}
                          data-color-preset={color}
                          className="inline-flex size-6 items-center justify-center rounded-full transition-transform hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"
                        />
                      }
                    >
                      <span
                        className="size-4.5 rounded-full border border-black/30"
                        style={{ backgroundColor: theme.swatch }}
                        aria-hidden="true"
                      />
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={8}>
                      {label}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>

            <span
              aria-hidden="true"
              data-toolbar-divider="secondary"
              className="w-px shrink-0 self-stretch bg-black/10 dark:bg-white/12"
            />
          </div>
        </div>

        <Tooltip>
          <TooltipTrigger
            delay={200}
            render={
              <button
                type="button"
                data-testid="creation-toolbar-toggle"
                onClick={handleToggle}
                aria-expanded={!isCollapsed}
                aria-label={toggleLabel}
                className="inline-flex h-full w-9 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-black/6 hover:text-foreground active:bg-black/10 dark:hover:bg-white/10 dark:active:bg-white/14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            }
          >
            <span
              ref={chevronRef}
              data-testid="creation-toolbar-chevron"
              className="inline-flex items-center justify-center transition-none"
            >
              <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={8}>
            {toggleLabel}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
