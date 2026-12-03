"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import gsap from "gsap";
import { GripHorizontal } from "lucide-react";
import { NoteStatusIcon } from "@/components/notes/note-status-icon";
import {
  NOTE_COLOR_THEMES,
  NOTE_STATUS_META,
} from "@/components/notes/note-theme";
import { useFeatureDemoPlayback } from "./feature-demo-showcase";
import {
  CANVAS_BEATS,
  CANVAS_LOOP_DURATION_S,
  CANVAS_WORLD_CENTER,
  CANVAS_ZOOM_WINDOW,
  computeCameraForAnchorZoom,
  computeWorldCenterFromCamera,
  computeZoomPercent,
  getCanvasBeatAtTime,
  planFreeformChoreography,
  type DemoCursorMode,
} from "./freeform-canvas-motion";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const RESTING_NOTE_SHADOW = "var(--note-shadow)";
const DRAGGING_NOTE_SHADOW =
  "0 0 0 1px rgba(255, 255, 255, 0.44), var(--note-shadow-dragging)";

interface CanvasTimelineState {
  camX: number;
  camY: number;
  zoom: number;
  peachX: number;
  peachY: number;
  peachLiftY: number;
  peachScale: number;
  peachRotate: number;
  peachDragIntensity: number;
  cursorX: number;
  cursorY: number;
  cursorScale: number;
  ringScale: number;
  ringOpacity: number;
  zoomCueOpacity: number;
}

/**
 * Prominent GSAP-choreographed Freeform Canvas demonstration for the landing
 * page "What you can do" editorial section. Renders a complete static SSR
 * composition at rest and drives cursor-led note drag, rigid world+grid pan,
 * cursor-anchored scroll-like zoom, live HUD readouts, and seamless reset
 * strictly under the shared FeatureDemoMotionProvider playback gate.
 */
export function FreeformCanvasDemo() {
  const { motionAllowed, playback, started } =
    useFeatureDemoPlayback("freeform-canvas");

  const boardRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const yellowRef = useRef<HTMLDivElement | null>(null);
  const peachRef = useRef<HTMLDivElement | null>(null);
  const peachSurfaceRef = useRef<HTMLDivElement | null>(null);
  const peachHeaderRef = useRef<HTMLDivElement | null>(null);
  const peachGripRef = useRef<SVGSVGElement | null>(null);
  const sageRef = useRef<HTMLDivElement | null>(null);

  const cursorRef = useRef<HTMLDivElement | null>(null);
  const cursorVisualRef = useRef<HTMLDivElement | null>(null);
  const pointerGlyphRef = useRef<SVGSVGElement | null>(null);
  const grabGlyphRef = useRef<SVGSVGElement | null>(null);
  const grabbingGlyphRef = useRef<SVGSVGElement | null>(null);
  const pressRingRef = useRef<HTMLSpanElement | null>(null);
  const zoomCueRef = useRef<HTMLDivElement | null>(null);
  const zoomCueSymbolRef = useRef<HTMLSpanElement | null>(null);

  const hudXRef = useRef<HTMLSpanElement | null>(null);
  const hudYRef = useRef<HTMLSpanElement | null>(null);
  const hudZoomRef = useRef<HTMLSpanElement | null>(null);

  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const resetToStaticRef = useRef<(() => void) | null>(null);
  const syncVisibilityRef = useRef<((showCursor: boolean) => void) | null>(
    null
  );
  const playbackRef = useRef(playback);
  const startedRef = useRef(started);

  useIsomorphicLayoutEffect(() => {
    playbackRef.current = playback;
    startedRef.current = started;
  }, [playback, started]);

  useIsomorphicLayoutEffect(() => {
    const board = boardRef.current;
    const world = worldRef.current;
    const yellow = yellowRef.current;
    const peach = peachRef.current;
    const peachSurface = peachSurfaceRef.current;
    const peachHeader = peachHeaderRef.current;
    const peachGrip = peachGripRef.current;
    const sage = sageRef.current;
    const cursor = cursorRef.current;
    const cursorVisual = cursorVisualRef.current;
    const pointerGlyph = pointerGlyphRef.current;
    const grabGlyph = grabGlyphRef.current;
    const grabbingGlyph = grabbingGlyphRef.current;
    const pressRing = pressRingRef.current;
    const zoomCue = zoomCueRef.current;
    const zoomCueSymbol = zoomCueSymbolRef.current;
    const hudX = hudXRef.current;
    const hudY = hudYRef.current;
    const hudZoom = hudZoomRef.current;

    if (
      !board ||
      !world ||
      !yellow ||
      !peach ||
      !peachSurface ||
      !peachHeader ||
      !peachGrip ||
      !sage ||
      !cursor ||
      !cursorVisual ||
      !pointerGlyph ||
      !grabGlyph ||
      !grabbingGlyph ||
      !pressRing ||
      !zoomCue ||
      !zoomCueSymbol ||
      !hudX ||
      !hudY ||
      !hudZoom
    ) {
      return;
    }

    let lastHudX = String(CANVAS_WORLD_CENTER);
    let lastHudY = String(CANVAS_WORLD_CENTER);
    let lastHudZoom = "100%";
    let lastCursorMode: DemoCursorMode = "hidden";
    let lastZoomDir: "in" | "out" | "idle" = "idle";

    const setCursorGlyph = (mode: DemoCursorMode) => {
      if (mode === lastCursorMode) return;
      lastCursorMode = mode;
      cursor.dataset.demoCursorMode = mode;
      pointerGlyph.style.display =
        mode === "pointer" || mode === "zoom" ? "block" : "none";
      grabGlyph.style.display = mode === "grab" ? "block" : "none";
      grabbingGlyph.style.display = mode === "grabbing" ? "block" : "none";
    };

    const resetToStatic = (stateLabel: "static" | "paused" = "static") => {
      world.style.transform = "";
      peach.style.transform = "";
      peachSurface.style.transform = "";
      peachSurface.style.transformOrigin = "";
      peachSurface.style.boxShadow = "";
      peachGrip.style.opacity = "";

      cursor.style.opacity = "0";
      cursor.style.transform = "";
      cursorVisual.style.transform = "";
      pressRing.style.opacity = "0";
      pressRing.style.transform = "";
      zoomCue.style.opacity = "0";
      setCursorGlyph("hidden");
      cursor.dataset.demoCursorX = "0";
      cursor.dataset.demoCursorY = "0";

      lastHudX = String(CANVAS_WORLD_CENTER);
      lastHudY = String(CANVAS_WORLD_CENTER);
      lastHudZoom = "100%";
      hudX.textContent = lastHudX;
      hudY.textContent = lastHudY;
      hudZoom.textContent = lastHudZoom;

      board.dataset.demoCanvasState = stateLabel;
      board.dataset.demoPhase = "static";
      board.dataset.demoTime = "0.000";
      board.dataset.demoCycle = "0";
      board.dataset.demoCamX = "0.00";
      board.dataset.demoCamY = "0.00";
      board.dataset.demoZoom = "1.000";
      board.dataset.demoPeachX = "0.00";
      board.dataset.demoPeachY = "0.00";
    };

    resetToStaticRef.current = () => resetToStatic("static");

    if (!motionAllowed) {
      resetToStatic("static");
      return;
    }

    let ctx: gsap.Context | null = null;
    let lastMeasuredKey = "";

    const buildTimeline = (preserveProgress = false) => {
      const boardWidth = board.clientWidth;
      const boardHeight = board.clientHeight;
      if (boardWidth < 120 || boardHeight < 120) return;

      const yellowRect = {
        left: yellow.offsetLeft,
        top: yellow.offsetTop,
        width: yellow.offsetWidth,
        height: yellow.offsetHeight,
      };
      const peachRect = {
        left: peach.offsetLeft,
        top: peach.offsetTop,
        width: peach.offsetWidth,
        height: peach.offsetHeight,
      };
      const sageRect = {
        left: sage.offsetLeft,
        top: sage.offsetTop,
        width: sage.offsetWidth,
        height: sage.offsetHeight,
      };
      const peachHeaderHeight = peachHeader.offsetHeight || 28;

      const measuredKey = [
        boardWidth,
        boardHeight,
        yellowRect.left,
        yellowRect.top,
        yellowRect.width,
        peachRect.left,
        peachRect.top,
        peachRect.width,
        sageRect.left,
        sageRect.top,
        sageRect.width,
      ].join(":");

      if (preserveProgress && measuredKey === lastMeasuredKey) return;
      lastMeasuredKey = measuredKey;

      const prevProgress = preserveProgress
        ? (timelineRef.current?.progress() ?? 0)
        : 0;
      const prevTotalTime = preserveProgress
        ? (timelineRef.current?.totalTime() ?? 0)
        : 0;

      ctx?.revert();
      timelineRef.current = null;

      const plan = planFreeformChoreography({
        boardWidth,
        boardHeight,
        yellowRect,
        peachRect,
        sageRect,
        peachHeaderHeight,
      });

      // Pivot lift scale & drag tilt directly around the header grab point
      const grabOriginX = plan.noteGrabPoint.x - peachRect.left;
      const grabOriginY = plan.noteGrabPoint.y - peachRect.top;
      peachSurface.style.transformOrigin = `${grabOriginX}px ${grabOriginY}px`;

      const state: CanvasTimelineState = {
        camX: 0,
        camY: 0,
        zoom: 1,
        peachX: 0,
        peachY: 0,
        peachLiftY: 0,
        peachScale: 1,
        peachRotate: 0,
        peachDragIntensity: 0,
        cursorX: plan.cursorRest.x,
        cursorY: plan.cursorRest.y,
        cursorScale: 1,
        ringScale: 0.35,
        ringOpacity: 0,
        zoomCueOpacity: 0,
      };

      const renderFrame = (tl: gsap.core.Timeline, showCursor: boolean) => {
        const t = tl.time();
        const isZoomPhase =
          t >= CANVAS_ZOOM_WINDOW.start && t <= CANVAS_ZOOM_WINDOW.end;
        const effectiveCam = isZoomPhase
          ? computeCameraForAnchorZoom(
              plan.zoomAnchorScreen,
              plan.zoomAnchorLocal,
              state.zoom
            )
          : { camX: state.camX, camY: state.camY, zoom: 1 };

        const { phase, cursorMode, zoomDirection } = getCanvasBeatAtTime(t);

        // 1. Rigid world transform (moves & scales all notes + dot grid together)
        const renderedZoom = Math.round(effectiveCam.zoom * 10_000) / 10_000;
        world.style.transform = `translate3d(${effectiveCam.camX.toFixed(2)}px, ${effectiveCam.camY.toFixed(2)}px, 0) scale(${renderedZoom})`;

        // 2. Peach outer x/y (world space) & inner decorative lift/shadow
        peach.style.transform = `translate3d(${state.peachX.toFixed(2)}px, ${state.peachY.toFixed(2)}px, 0)`;
        peachSurface.style.transform = `translate3d(0, ${state.peachLiftY.toFixed(2)}px, 0) scale(${state.peachScale.toFixed(4)}) rotate(${state.peachRotate.toFixed(2)}deg)`;
        peachSurface.style.boxShadow =
          state.peachDragIntensity > 0.25
            ? DRAGGING_NOTE_SHADOW
            : RESTING_NOTE_SHADOW;
        peachGrip.style.opacity = (
          0.55 +
          state.peachDragIntensity * 0.4
        ).toFixed(2);

        // 3. Decorative simulated cursor & press/scroll cues
        if (showCursor) {
          const renderedCursorX = state.cursorX;
          const renderedCursorY = state.cursorY + state.peachLiftY;
          cursor.style.opacity = "1";
          cursor.style.transform = `translate3d(${renderedCursorX.toFixed(2)}px, ${renderedCursorY.toFixed(2)}px, 0)`;
          cursorVisual.style.transform = `scale(${state.cursorScale.toFixed(3)})`;
          setCursorGlyph(cursorMode);
          cursor.dataset.demoCursorX = renderedCursorX.toFixed(1);
          cursor.dataset.demoCursorY = renderedCursorY.toFixed(1);

          pressRing.style.opacity = state.ringOpacity.toFixed(3);
          pressRing.style.transform = `translate(-50%, -50%) scale(${state.ringScale.toFixed(3)})`;

          zoomCue.style.opacity = state.zoomCueOpacity.toFixed(3);
          if (zoomDirection !== lastZoomDir) {
            lastZoomDir = zoomDirection;
            zoomCueSymbol.textContent =
              zoomDirection === "out" ? "−" : "+";
          }
        } else {
          cursor.style.opacity = "0";
          pressRing.style.opacity = "0";
          zoomCue.style.opacity = "0";
          setCursorGlyph("hidden");
        }

        // 4. Coherent HUD readouts directly from live board camera transform
        const worldCenter = computeWorldCenterFromCamera(effectiveCam, {
          width: boardWidth,
          height: boardHeight,
        });
        const nextHudX = String(worldCenter.x);
        const nextHudY = String(worldCenter.y);
        const nextHudZoom = `${computeZoomPercent(renderedZoom)}%`;

        if (nextHudX !== lastHudX) {
          lastHudX = nextHudX;
          hudX.textContent = nextHudX;
        }
        if (nextHudY !== lastHudY) {
          lastHudY = nextHudY;
          hudY.textContent = nextHudY;
        }
        if (nextHudZoom !== lastHudZoom) {
          lastHudZoom = nextHudZoom;
          hudZoom.textContent = nextHudZoom;
        }

        // 5. Observable frame metadata aligned 1:1 with actual rendered state
        board.dataset.demoPhase = showCursor ? phase : "static";
        board.dataset.demoTime = t.toFixed(3);
        board.dataset.demoCycle = String(
          Math.floor(tl.totalTime() / CANVAS_LOOP_DURATION_S)
        );
        board.dataset.demoCamX = effectiveCam.camX.toFixed(2);
        board.dataset.demoCamY = effectiveCam.camY.toFixed(2);
        board.dataset.demoZoom = effectiveCam.zoom.toFixed(3);
        board.dataset.demoPeachX = state.peachX.toFixed(2);
        board.dataset.demoPeachY = state.peachY.toFixed(2);
      };

      const beat = Object.fromEntries(
        CANVAS_BEATS.map((entry) => [entry.phase, entry])
      ) as Record<(typeof CANVAS_BEATS)[number]["phase"], (typeof CANVAS_BEATS)[number]>;

      ctx = gsap.context(() => {
        const tl = gsap.timeline({
          repeat: -1,
          paused: true,
          defaults: { ease: "power2.inOut" },
          onUpdate: () => {
            renderFrame(
              tl,
              startedRef.current || playbackRef.current === "running"
            );
          },
        });

        // Beat 1: Cursor approaches Peach header
        tl.to(
          state,
          {
            cursorX: plan.noteGrabPoint.x,
            cursorY: plan.noteGrabPoint.y,
            duration: beat["approach-note"].end - beat["approach-note"].start,
            ease: "power2.inOut",
          },
          beat["approach-note"].start
        );

        // Beat 2: Grab + tactile press feedback + note lift
        tl.to(
          state,
          {
            cursorScale: 0.88,
            duration: 0.11,
            ease: "power2.out",
          },
          beat["grab-note"].start
        );
        tl.to(
          state,
          {
            cursorScale: 0.96,
            duration: 0.16,
            ease: "power2.out",
          },
          beat["grab-note"].start + 0.11
        );
        tl.fromTo(
          state,
          { ringScale: 0.35, ringOpacity: 0.82 },
          {
            ringScale: 1.65,
            ringOpacity: 0,
            duration: 0.36,
            ease: "power2.out",
            immediateRender: false,
          },
          beat["grab-note"].start
        );
        tl.to(
          state,
          {
            peachLiftY: -4,
            peachScale: 1.035,
            peachRotate: -1.15,
            peachDragIntensity: 1,
            duration: beat["grab-note"].end - beat["grab-note"].start,
            ease: "power2.out",
          },
          beat["grab-note"].start
        );

        // Beat 3: Drag Peach locked under cursor to safe open destination B
        tl.to(
          state,
          {
            peachX: plan.dragDelta.x,
            peachY: plan.dragDelta.y,
            cursorX: plan.noteReleasePoint.x,
            cursorY: plan.noteReleasePoint.y,
            duration: beat["drag-note"].end - beat["drag-note"].start,
            ease: "power2.inOut",
          },
          beat["drag-note"].start
        );
        tl.to(
          state,
          {
            peachRotate: 0.55,
            duration: beat["drag-note"].end - beat["drag-note"].start,
            ease: "power1.inOut",
          },
          beat["drag-note"].start
        );

        // Beat 4: Release & settle Peach onto canvas
        tl.to(
          state,
          {
            cursorScale: 1,
            duration: 0.18,
            ease: "power2.out",
          },
          beat["release-note"].start
        );
        tl.to(
          state,
          {
            peachLiftY: 0,
            peachScale: 1,
            peachRotate: 0,
            peachDragIntensity: 0,
            duration: beat["release-note"].end - beat["release-note"].start,
            ease: "power3.out",
          },
          beat["release-note"].start
        );

        // Beat 5: Cursor glides to unobstructed empty board point
        tl.to(
          state,
          {
            cursorX: plan.panGrabPoint.x,
            cursorY: plan.panGrabPoint.y,
            duration:
              beat["approach-board"].end - beat["approach-board"].start,
            ease: "power2.inOut",
          },
          beat["approach-board"].start
        );

        // Beat 6: Grab empty board point with press feedback
        tl.to(
          state,
          {
            cursorScale: 0.88,
            duration: 0.1,
            ease: "power2.out",
          },
          beat["grab-board"].start
        );
        tl.to(
          state,
          {
            cursorScale: 0.95,
            duration: 0.14,
            ease: "power2.out",
          },
          beat["grab-board"].start + 0.1
        );
        tl.fromTo(
          state,
          { ringScale: 0.35, ringOpacity: 0.78 },
          {
            ringScale: 1.7,
            ringOpacity: 0,
            duration: 0.36,
            ease: "power2.out",
            immediateRender: false,
          },
          beat["grab-board"].start
        );

        // Beat 7: Pan rigid world layer (all notes + dot grid) locked to cursor
        tl.to(
          state,
          {
            camX: plan.panDelta.x,
            camY: plan.panDelta.y,
            cursorX: plan.panReleasePoint.x,
            cursorY: plan.panReleasePoint.y,
            duration: beat["pan-board"].end - beat["pan-board"].start,
            ease: "power2.inOut",
          },
          beat["pan-board"].start
        );

        // Beat 8: Release board pan
        tl.to(
          state,
          {
            cursorScale: 1,
            duration: 0.18,
            ease: "power2.out",
          },
          beat["release-board"].start
        );

        // Beat 9: Move cursor over focal area to anchor scroll-like zoom
        tl.to(
          state,
          {
            cursorX: plan.zoomAnchorScreen.x,
            cursorY: plan.zoomAnchorScreen.y,
            duration: beat["approach-zoom"].end - beat["approach-zoom"].start,
            ease: "power2.inOut",
          },
          beat["approach-zoom"].start
        );

        // Beat 10: Cursor-anchored scroll-like zoom in
        tl.to(
          state,
          {
            zoomCueOpacity: 1,
            duration: 0.16,
            ease: "power2.out",
          },
          beat["zoom-in"].start
        );
        tl.fromTo(
          state,
          { ringScale: 0.45, ringOpacity: 0.56 },
          {
            ringScale: 1.48,
            ringOpacity: 0,
            duration: 0.4,
            ease: "power2.out",
            immediateRender: false,
          },
          beat["zoom-in"].start + 0.04
        );
        tl.to(
          state,
          {
            zoom: plan.peakZoom,
            duration: beat["zoom-in"].end - beat["zoom-in"].start,
            ease: "power2.inOut",
          },
          beat["zoom-in"].start
        );

        // Beat 11: Brief readable peak-zoom hold (0.35s)
        // Beat 12: Cursor-anchored scroll-like zoom back out to 100%
        tl.fromTo(
          state,
          { ringScale: 1.38, ringOpacity: 0.52 },
          {
            ringScale: 0.45,
            ringOpacity: 0,
            duration: 0.36,
            ease: "power2.out",
            immediateRender: false,
          },
          beat["zoom-out"].start + 0.02
        );
        tl.to(
          state,
          {
            zoom: 1,
            duration: beat["zoom-out"].end - beat["zoom-out"].start,
            ease: "power2.inOut",
          },
          beat["zoom-out"].start
        );
        tl.to(
          state,
          {
            zoomCueOpacity: 0,
            duration: 0.16,
            ease: "power2.in",
          },
          beat["zoom-out"].end - 0.16
        );

        // Beat 13: Smooth synchronized reset to exact t=0 starting composition
        tl.to(
          state,
          {
            camX: 0,
            camY: 0,
            peachX: 0,
            peachY: 0,
            cursorX: plan.cursorRest.x,
            cursorY: plan.cursorRest.y,
            duration: beat["reset"].end - beat["reset"].start,
            ease: "power2.inOut",
          },
          beat["reset"].start
        );

        timelineRef.current = tl;
        syncVisibilityRef.current = (showCursor: boolean) => {
          renderFrame(tl, showCursor);
        };

        if (preserveProgress && prevTotalTime > 0) {
          tl.totalTime(prevTotalTime, true);
        } else if (preserveProgress && prevProgress > 0) {
          tl.progress(prevProgress, true);
        }

        if (playbackRef.current === "running") {
          board.dataset.demoCanvasState = "running";
          renderFrame(tl, true);
          tl.play();
        } else if (playbackRef.current === "paused") {
          tl.pause();
          if (startedRef.current) {
            board.dataset.demoCanvasState = "paused";
            renderFrame(tl, true);
          } else {
            resetToStatic("paused");
          }
        } else {
          tl.pause(0);
          resetToStatic("static");
        }
      }, board);
    };

    buildTimeline(false);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        buildTimeline(true);
      });
      resizeObserver.observe(board);
    }

    return () => {
      resizeObserver?.disconnect();
      ctx?.revert();
      timelineRef.current = null;
      syncVisibilityRef.current = null;
      resetToStatic("static");
    };
  }, [motionAllowed]);

  // React cleanly to viewport visibility, tab visibility, and Pause/Resume changes
  useIsomorphicLayoutEffect(() => {
    const board = boardRef.current;
    const tl = timelineRef.current;
    if (!board) return;

    if (!motionAllowed) {
      resetToStaticRef.current?.();
      return;
    }

    if (!tl) return;

    if (playback === "running") {
      board.dataset.demoCanvasState = "running";
      syncVisibilityRef.current?.(true);
      tl.play();
    } else if (playback === "paused") {
      tl.pause();
      board.dataset.demoCanvasState = "paused";
      if (started) {
        syncVisibilityRef.current?.(true);
      } else {
        resetToStaticRef.current?.();
        board.dataset.demoCanvasState = "paused";
      }
    } else {
      tl.pause(0);
      resetToStaticRef.current?.();
    }
  }, [motionAllowed, playback, started]);

  const yellowTheme = NOTE_COLOR_THEMES.yellow;
  const peachTheme = NOTE_COLOR_THEMES.peach;
  const sageTheme = NOTE_COLOR_THEMES.sage;
  const todoMeta = NOTE_STATUS_META.todo;
  const inProgressMeta = NOTE_STATUS_META.in_progress;
  const doneMeta = NOTE_STATUS_META.done;

  return (
    <div
      ref={boardRef}
      aria-hidden="true"
      data-demo-kind="freeform-canvas"
      data-demo-canvas-state="static"
      data-demo-phase="static"
      data-demo-time="0.000"
      data-demo-cycle="0"
      data-demo-cam-x="0.00"
      data-demo-cam-y="0.00"
      data-demo-zoom="1.000"
      data-demo-peach-x="0.00"
      data-demo-peach-y="0.00"
      className="relative h-[310px] w-full overflow-hidden rounded-2xl border ring-1 ring-inset ring-white/[0.07] select-none sm:h-[368px] md:h-[388px] lg:h-[440px]"
      style={{
        backgroundColor: "var(--pub-stage-bg)",
        borderColor:
          "light-dark(color-mix(in srgb, var(--pub-stage-bg), var(--pub-bg) 18%), var(--pub-stage-border))",
        boxShadow: "var(--pub-stage-shadow)",
      }}
    >
      {/* Rigid world layer: dot grid + all notes transform together on pan and zoom */}
      <div
        ref={worldRef}
        data-demo-canvas-world=""
        className="absolute inset-0 origin-top-left will-change-transform"
      >
        {/* Oversized world-space 24px dot lattice so pan & zoom never expose bare seams */}
        <div
          data-demo-canvas-grid=""
          className="pointer-events-none absolute -inset-[360px]"
          style={{
            backgroundImage:
              "radial-gradient(circle, rgba(255, 255, 255, 0.13) 1.15px, transparent 1.15px)",
            backgroundSize: "24px 24px",
          }}
        />

        {/* Yellow note — anchored upper-left world reference (moves only with board camera) */}
        <div
          ref={yellowRef}
          data-demo-canvas-note="yellow"
          className="absolute top-3.5 left-3 w-[124px] rounded-xl border sm:top-7 sm:left-8 sm:w-[174px] md:top-7 md:left-6 md:w-[160px] lg:top-9 lg:left-11 lg:w-[206px]"
          style={{
            backgroundColor: yellowTheme.bgVar,
            borderColor: yellowTheme.borderVar,
            color: yellowTheme.inkVar,
            boxShadow: RESTING_NOTE_SHADOW,
          }}
        >
          <div
            className="flex items-center justify-between rounded-t-[11px] border-b px-2.5 py-1.5"
            style={{
              backgroundColor: yellowTheme.headerVar,
              borderColor: yellowTheme.borderVar,
            }}
          >
            <GripHorizontal className="size-3.5 opacity-55" />
            <span
              className="inline-flex items-center gap-1 text-[9.5px] font-medium"
              style={{ color: yellowTheme.inkVar }}
            >
              <NoteStatusIcon
                status="todo"
                className="size-3"
                checkColor={yellowTheme.headerVar}
              />
              <span>{todoMeta.label}</span>
            </span>
          </div>
          <div className="space-y-1 px-2.5 py-2 sm:px-3 sm:py-2.5">
            <p className="truncate text-[11.5px] font-semibold leading-tight sm:text-[13px]">
              Sprint notes
            </p>
            <p
              className="line-clamp-2 text-[10px] leading-snug sm:text-[11.5px]"
              style={{ color: yellowTheme.mutedVar }}
            >
              Draft checklist and pin open tasks.
            </p>
          </div>
        </div>

        {/* Peach note — outer owns world x/y translation; inner owns lift scale/rotate/shadow */}
        <div
          ref={peachRef}
          data-demo-canvas-note="peach"
          className="absolute top-7 right-3 z-10 w-[126px] will-change-transform sm:top-10 sm:right-9 sm:w-[184px] md:top-10 md:right-6 md:w-[168px] lg:top-11 lg:right-12 lg:w-[214px]"
        >
          <div
            ref={peachSurfaceRef}
            data-demo-canvas-peach-surface=""
            className="rounded-xl border will-change-transform"
            style={{
              backgroundColor: peachTheme.bgVar,
              borderColor: peachTheme.borderVar,
              color: peachTheme.inkVar,
              boxShadow: RESTING_NOTE_SHADOW,
            }}
          >
            <div
              ref={peachHeaderRef}
              data-demo-canvas-peach-header=""
              className="flex items-center justify-between rounded-t-[11px] border-b px-2.5 py-1.5"
              style={{
                backgroundColor: peachTheme.headerVar,
                borderColor: peachTheme.borderVar,
              }}
            >
              <GripHorizontal
                ref={peachGripRef}
                data-demo-canvas-grip=""
                className="size-3.5 opacity-55"
              />
              <span
                className="inline-flex items-center gap-1 text-[9.5px] font-medium"
                style={{ color: peachTheme.inkVar }}
              >
                <NoteStatusIcon
                  status="in_progress"
                  className="size-3"
                  checkColor={peachTheme.headerVar}
                />
                <span>{inProgressMeta.label}</span>
              </span>
            </div>
            <div className="space-y-1 px-2.5 py-2 sm:px-3 sm:py-2.5">
              <p className="truncate text-[11.5px] font-semibold leading-tight sm:text-[13px]">
                Shelf layout
              </p>
              <p
                className="line-clamp-2 text-[10px] leading-snug sm:text-[11.5px]"
                style={{ color: peachTheme.mutedVar }}
              >
                Compare oak brackets and wall width.
              </p>
            </div>
          </div>
        </div>

        {/* Sage note — lower-left spatial anchor visible across narrow and desktop viewports */}
        <div
          ref={sageRef}
          data-demo-canvas-note="sage"
          className="absolute bottom-[52px] left-3 w-[128px] rounded-xl border sm:bottom-16 sm:left-10 sm:w-[172px] md:bottom-16 md:left-7 md:w-[160px] lg:bottom-[72px] lg:left-14 lg:w-[198px]"
          style={{
            backgroundColor: sageTheme.bgVar,
            borderColor: sageTheme.borderVar,
            color: sageTheme.inkVar,
            boxShadow: RESTING_NOTE_SHADOW,
          }}
        >
          <div
            className="flex items-center justify-between rounded-t-[11px] border-b px-2.5 py-1.5"
            style={{
              backgroundColor: sageTheme.headerVar,
              borderColor: sageTheme.borderVar,
            }}
          >
            <GripHorizontal className="size-3.5 opacity-55" />
            <span
              className="inline-flex items-center gap-1 text-[9.5px] font-medium"
              style={{ color: sageTheme.inkVar }}
            >
              <NoteStatusIcon
                status="done"
                className="size-3"
                checkColor={sageTheme.headerVar}
              />
              <span>{doneMeta.label}</span>
            </span>
          </div>
          <div className="px-2.5 py-2 sm:px-3 sm:py-2.5">
            <p className="truncate text-[11.5px] font-semibold leading-tight line-through opacity-75 sm:text-[13px]">
              Order coffee beans
            </p>
          </div>
        </div>
      </div>

      {/* Subtle monochrome depth vignette & top specular rim */}
      <div
        className="pointer-events-none absolute inset-0 rounded-2xl"
        style={{
          background:
            "radial-gradient(ellipse at 50% 46%, transparent 56%, light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.34)) 100%)",
        }}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />

      {/* Decorative simulated cursor overlay (pointer-events-none; never replaces user cursor) */}
      <div
        ref={cursorRef}
        data-demo-canvas-cursor=""
        data-demo-cursor-mode="hidden"
        data-demo-cursor-x="0"
        data-demo-cursor-y="0"
        className="pointer-events-none absolute top-0 left-0 z-20 opacity-0 will-change-transform"
      >
        {/* Tactile press / scroll ripple centered directly at the cursor hotspot */}
        <span
          ref={pressRingRef}
          data-demo-canvas-press-ring=""
          className="absolute top-0 left-0 size-7 rounded-full border-[1.5px] border-white/80 opacity-0 will-change-transform"
          style={{
            boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.32)",
          }}
        />

        <div
          ref={cursorVisualRef}
          className="relative will-change-transform"
          style={{
            filter: "drop-shadow(0 3px 6px rgba(0, 0, 0, 0.5))",
          }}
        >
          {/* Pointer arrow (tip hotspot aligned to 0,0) */}
          <svg
            ref={pointerGlyphRef}
            data-cursor-glyph="pointer"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            className="block"
            style={{
              display: "none",
              transform: "translate(-4px, -3px)",
            }}
          >
            <path
              d="M4.5 3.2L18.4 13.6L12.1 14.5L9.1 20.2L4.5 3.2Z"
              fill="#FAFAFA"
              stroke="#151619"
              strokeWidth="1.65"
              strokeLinejoin="round"
            />
          </svg>

          {/* Open hand (grab hover hotspot aligned to 0,0) */}
          <svg
            ref={grabGlyphRef}
            data-cursor-glyph="grab"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            className="block"
            style={{
              display: "none",
              transform: "translate(-12px, -11px)",
            }}
          >
            <path
              d="M9 11.2V5.8C9 5 9.6 4.4 10.3 4.4C11 4.4 11.6 5 11.6 5.8V10.2M11.6 10.2V4.8C11.6 4 12.2 3.4 12.9 3.4C13.6 3.4 14.2 4 14.2 4.8V10.4M14.2 10.4V5.9C14.2 5.1 14.8 4.5 15.5 4.5C16.2 4.5 16.8 5.1 16.8 5.9V11.2M16.8 11.2V8.2C16.8 7.5 17.4 6.9 18.1 6.9C18.8 6.9 19.4 7.5 19.4 8.2V13.8C19.4 17.5 16.7 20 13.2 20H11.6C9.5 20 7.9 18.9 6.8 17.1L4.8 13.8C4.4 13.1 4.6 12.2 5.3 11.8C6 11.4 6.9 11.6 7.4 12.2L9 14.1V11.2Z"
              fill="#FAFAFA"
              stroke="#151619"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          {/* Closed hand (grabbing hotspot aligned to 0,0) */}
          <svg
            ref={grabbingGlyphRef}
            data-cursor-glyph="grabbing"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            className="block"
            style={{
              display: "none",
              transform: "translate(-12px, -11px)",
            }}
          >
            <path
              d="M8.8 11.4V8.8C8.8 8 9.4 7.4 10.2 7.4C10.9 7.4 11.5 8 11.5 8.8V10.8M11.5 10.6V7.9C11.5 7.1 12.1 6.5 12.9 6.5C13.6 6.5 14.2 7.1 14.2 7.9V10.8M14.2 10.8V8.4C14.2 7.6 14.8 7 15.6 7C16.3 7 16.9 7.6 16.9 8.4V11.1M16.9 11.1V9.6C16.9 8.9 17.5 8.3 18.2 8.3C18.9 8.3 19.5 8.9 19.5 9.6V13.6C19.5 17.2 16.9 19.6 13.4 19.6H11.6C9.4 19.6 7.8 18.5 6.8 16.6L5.4 13.9C5 13.2 5.2 12.3 5.9 11.9C6.6 11.5 7.4 11.7 7.9 12.3L8.8 13.4V11.4Z"
              fill="#FAFAFA"
              stroke="#151619"
              strokeWidth="1.55"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          {/* Compact monochrome scroll-zoom cue beside pointer during zoom beats */}
          <div
            ref={zoomCueRef}
            data-demo-canvas-zoom-cue=""
            className="absolute top-3.5 left-3.5 inline-flex items-center gap-1 rounded-full border border-white/25 bg-[#151619]/92 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-white opacity-0 shadow-md max-[411px]:-left-5"
          >
            <span className="inline-block h-2.5 w-1.5 rounded-full border border-white/75">
              <span className="mx-auto mt-0.5 block h-1 w-0.5 rounded-full bg-white" />
            </span>
            <span ref={zoomCueSymbolRef}>+</span>
          </div>
        </div>
      </div>

      {/* Live coherent bottom-left world coordinate HUD */}
      <div
        data-demo-hud-coords=""
        className="pointer-events-none absolute bottom-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-xl border border-white/14 px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-white/90 shadow-sm backdrop-blur-md"
        style={{ backgroundColor: "var(--pub-stage-chrome)" }}
      >
        <span className="text-white/55">X</span>
        <span ref={hudXRef} data-demo-hud-x="">
          {CANVAS_WORLD_CENTER}
        </span>
        <span className="text-white/25">·</span>
        <span className="text-white/55">Y</span>
        <span ref={hudYRef} data-demo-hud-y="">
          {CANVAS_WORLD_CENTER}
        </span>
      </div>

      {/* Live coherent bottom-right zoom HUD */}
      <div
        data-demo-hud-zoom-pill=""
        className="pointer-events-none absolute right-3 bottom-3 z-20 inline-flex items-center gap-1.5 rounded-xl border border-white/14 px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-white/90 shadow-sm backdrop-blur-md"
        style={{ backgroundColor: "var(--pub-stage-chrome)" }}
      >
        <span className="hidden text-white/60 sm:inline">4096×4096</span>
        <span className="hidden text-white/25 sm:inline">·</span>
        <span ref={hudZoomRef} data-demo-hud-zoom="" className="text-white">
          100%
        </span>
      </div>
    </div>
  );
}
