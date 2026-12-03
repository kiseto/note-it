"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import gsap from "gsap";
import { GripHorizontal, LayoutGrid, List } from "lucide-react";
import { NoteStatusIcon } from "@/components/notes/note-status-icon";
import {
  NOTE_COLOR_THEMES,
  NOTE_STATUS_META,
} from "@/components/notes/note-theme";
import { useFeatureDemoPlayback } from "./feature-demo-showcase";
import {
  INITIAL_YELLOW_BODY,
  LIST_NOTE_IDS,
  LIST_VIEW_BEATS,
  LIST_VIEW_KEY_TIMES,
  LIST_VIEW_LOOP_DURATION_S,
  getListViewBeatAtTime,
  getTypedBodyAtProgress,
  interpolateRect,
  planListViewChoreography,
  type ListCursorMode,
  type ListNoteId,
  type ListViewMode,
  type Rect2D,
} from "./list-view-motion";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const RESTING_NOTE_SHADOW = "var(--note-shadow)";
const MORPHING_NOTE_SHADOW =
  "0 14px 28px -10px rgba(0, 0, 0, 0.45), 0 4px 10px -2px rgba(0, 0, 0, 0.28)";

interface ListTimelineState {
  morphYellow: number;
  morphPeach: number;
  morphSage: number;
  gridOpacity: number;
  typingProgress: number;
  dataResetOpacity: number;
  cursorX: number;
  cursorY: number;
  cursorOpacity: number;
  cursorScale: number;
  ringScale: number;
  ringOpacity: number;
}

/**
 * Prominent GSAP-choreographed List View demonstration for the landing page
 * "What you can do" editorial section. Renders a complete static List view in
 * SSR, no-JS, and reduced-motion modes, and runs a single ~9.6s FLIP-style
 * Canvas -> List -> inline edit -> status change -> Canvas loop strictly under
 * the shared FeatureDemoMotionProvider playback gate.
 */
export function ListViewDemo() {
  const { motionAllowed, playback, started } =
    useFeatureDemoPlayback("list-view");

  const boardRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const viewSummaryRef = useRef<HTMLSpanElement | null>(null);
  const canvasTabRef = useRef<HTMLSpanElement | null>(null);
  const listTabRef = useRef<HTMLSpanElement | null>(null);

  const yellowRef = useRef<HTMLDivElement | null>(null);
  const peachRef = useRef<HTMLDivElement | null>(null);
  const sageRef = useRef<HTMLDivElement | null>(null);

  const yellowFieldRef = useRef<HTMLDivElement | null>(null);
  const yellowBodyTextRef = useRef<HTMLSpanElement | null>(null);
  const caretRef = useRef<HTMLSpanElement | null>(null);

  const yellowStatusPillRef = useRef<HTMLSpanElement | null>(null);
  const yellowStatusIconRef = useRef<SVGSVGElement | null>(null);
  const yellowStatusHalfFillRef = useRef<SVGPathElement | null>(null);
  const yellowStatusLabelRef = useRef<HTMLSpanElement | null>(null);


  const cursorRef = useRef<HTMLDivElement | null>(null);
  const cursorVisualRef = useRef<HTMLDivElement | null>(null);
  const pointerGlyphRef = useRef<SVGSVGElement | null>(null);
  const textGlyphRef = useRef<SVGSVGElement | null>(null);
  const pressRingRef = useRef<HTMLSpanElement | null>(null);

  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const resetToStaticRef = useRef<(() => void) | null>(null);
  const syncFrameRef = useRef<((showCursor: boolean) => void) | null>(null);
  const playbackRef = useRef(playback);
  const startedRef = useRef(started);

  useIsomorphicLayoutEffect(() => {
    playbackRef.current = playback;
    startedRef.current = started;
  }, [playback, started]);

  useIsomorphicLayoutEffect(() => {
    const board = boardRef.current;
    const surface = surfaceRef.current;
    const grid = gridRef.current;
    const viewSummary = viewSummaryRef.current;
    const canvasTab = canvasTabRef.current;
    const listTab = listTabRef.current;
    const yellow = yellowRef.current;
    const peach = peachRef.current;
    const sage = sageRef.current;
    const yellowField = yellowFieldRef.current;
    const yellowBodyText = yellowBodyTextRef.current;
    const caret = caretRef.current;
    const yellowStatusPill = yellowStatusPillRef.current;
    const yellowStatusIcon = yellowStatusIconRef.current;
    const yellowStatusHalfFill = yellowStatusHalfFillRef.current;
    const yellowStatusLabel = yellowStatusLabelRef.current;
    const cursor = cursorRef.current;
    const cursorVisual = cursorVisualRef.current;
    const pointerGlyph = pointerGlyphRef.current;
    const textGlyph = textGlyphRef.current;
    const pressRing = pressRingRef.current;

    if (
      !board ||
      !surface ||
      !grid ||
      !viewSummary ||
      !canvasTab ||
      !listTab ||
      !yellow ||
      !peach ||
      !sage ||
      !yellowField ||
      !yellowBodyText ||
      !caret ||
      !yellowStatusPill ||
      !yellowStatusIcon ||
      !yellowStatusHalfFill ||
      !yellowStatusLabel ||
      !cursor ||
      !cursorVisual ||
      !pointerGlyph ||
      !textGlyph ||
      !pressRing
    ) {
      return;
    }

    const noteEls: Record<ListNoteId, HTMLDivElement> = {
      yellow,
      peach,
      sage,
    };

    let lastView: ListViewMode | null = null;
    let lastStatus: "todo" | "in_progress" | null = null;
    let lastBodyText = INITIAL_YELLOW_BODY;
    let lastFieldFocused: boolean | null = null;
    let lastCursorMode: ListCursorMode = "hidden";

    const applyTabStyles = (view: ListViewMode) => {
      if (view === lastView) return;
      lastView = view;
      const isCanvas = view === "canvas";
      canvasTab.dataset.active = isCanvas ? "true" : "false";
      listTab.dataset.active = isCanvas ? "false" : "true";
      canvasTab.style.backgroundColor = isCanvas
        ? "rgba(255, 255, 255, 0.15)"
        : "transparent";
      canvasTab.style.color = isCanvas
        ? "#ffffff"
        : "rgba(255, 255, 255, 0.58)";
      canvasTab.style.fontWeight = isCanvas ? "500" : "400";
      listTab.style.backgroundColor = isCanvas
        ? "transparent"
        : "rgba(255, 255, 255, 0.15)";
      listTab.style.color = isCanvas
        ? "rgba(255, 255, 255, 0.58)"
        : "#ffffff";
      listTab.style.fontWeight = isCanvas ? "400" : "500";
      viewSummary.textContent = isCanvas ? "3 notes · Canvas" : "3 notes · List";
      board.dataset.demoView = view;
    };

    const applyYellowStatus = (status: "todo" | "in_progress") => {
      if (status === lastStatus) return;
      lastStatus = status;
      yellowStatusPill.dataset.demoStatusBadge = status;
      yellowStatusIcon.dataset.statusIcon = status;
      yellowStatusHalfFill.style.opacity = status === "in_progress" ? "1" : "0";
      yellowStatusLabel.textContent = NOTE_STATUS_META[status].label;
      board.dataset.demoYellowStatus = status;
    };

    const applyBodyText = (text: string) => {
      if (text === lastBodyText) return;
      lastBodyText = text;
      yellowBodyText.textContent = text;
    };

    const applyFieldFocus = (focused: boolean) => {
      if (focused === lastFieldFocused) return;
      lastFieldFocused = focused;
      yellowField.style.boxShadow = focused
        ? "0 0 0 1.5px rgba(28, 25, 23, 0.36)"
        : "";
      yellowField.style.backgroundColor = focused
        ? "rgba(28, 25, 23, 0.05)"
        : "";
      board.dataset.demoFieldFocused = focused ? "true" : "false";
    };

    const setCursorGlyph = (mode: ListCursorMode) => {
      if (mode === lastCursorMode) return;
      lastCursorMode = mode;
      cursor.dataset.demoCursorMode = mode;
      pointerGlyph.style.display = mode === "pointer" ? "block" : "none";
      textGlyph.style.display = mode === "text" ? "block" : "none";
    };

    const clearNoteInlineGeometry = () => {
      for (const id of LIST_NOTE_IDS) {
        const el = noteEls[id];
        el.style.position = "";
        el.style.top = "";
        el.style.left = "";
        el.style.width = "";
        el.style.height = "";
        el.style.transform = "";
        el.style.boxShadow = RESTING_NOTE_SHADOW;
        el.style.zIndex = "";
      }
    };

    const resetToStatic = (stateLabel: "static" | "paused" = "static") => {
      clearNoteInlineGeometry();
      grid.style.opacity = "";

      lastView = null;
      applyTabStyles("list");
      lastStatus = null;
      applyYellowStatus("todo");
      applyBodyText(INITIAL_YELLOW_BODY);
      yellowBodyText.style.opacity = "";
      yellowStatusPill.style.opacity = "";
      lastFieldFocused = null;
      applyFieldFocus(false);
      caret.style.opacity = "0";


      cursor.style.opacity = "0";
      cursor.style.transform = "";
      cursorVisual.style.transform = "";
      pressRing.style.opacity = "0";
      pressRing.style.transform = "";
      setCursorGlyph("hidden");
      cursor.dataset.demoCursorX = "0";
      cursor.dataset.demoCursorY = "0";

      board.dataset.demoListState = stateLabel;
      board.dataset.demoPhase = "static";
      board.dataset.demoTime = "0.000";
      board.dataset.demoCycle = "0";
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
      const surfaceWidth = surface.clientWidth;
      const surfaceHeight = surface.clientHeight;
      if (boardWidth < 160 || surfaceWidth < 160 || surfaceHeight < 140) return;

      const measuredKey = `${boardWidth}:${boardHeight}:${surfaceWidth}:${surfaceHeight}`;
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

      // Measure native CSS List layout cleanly with baseline data & zero transforms
      clearNoteInlineGeometry();
      applyBodyText(INITIAL_YELLOW_BODY);
      applyYellowStatus("todo");

      const boardRect = board.getBoundingClientRect();
      const surfaceRect = surface.getBoundingClientRect();
      const surfaceOffsetTop = surfaceRect.top - boardRect.top;

      const listRects: Record<ListNoteId, Rect2D> = {
        yellow: {
          left: yellow.offsetLeft,
          top: yellow.offsetTop,
          width: yellow.offsetWidth,
          height: yellow.offsetHeight,
        },
        peach: {
          left: peach.offsetLeft,
          top: peach.offsetTop,
          width: peach.offsetWidth,
          height: peach.offsetHeight,
        },
        sage: {
          left: sage.offsetLeft,
          top: sage.offsetTop,
          width: sage.offsetWidth,
          height: sage.offsetHeight,
        },
      };

      const canvasTabRect = canvasTab.getBoundingClientRect();
      const listTabRect = listTab.getBoundingClientRect();
      const yellowBodyRect = yellowBodyText.getBoundingClientRect();
      const yellowFieldRect = yellowField.getBoundingClientRect();
      const yellowPillRect = yellowStatusPill.getBoundingClientRect();

      const plan = planListViewChoreography({
        boardWidth,
        boardHeight,
        surfaceOffsetTop,
        surfaceWidth,
        surfaceHeight,
        listRects,
        canvasTabCenter: {
          x: canvasTabRect.left - boardRect.left + canvasTabRect.width * 0.5,
          y: canvasTabRect.top - boardRect.top + canvasTabRect.height * 0.5,
        },
        listTabCenter: {
          x: listTabRect.left - boardRect.left + listTabRect.width * 0.5,
          y: listTabRect.top - boardRect.top + listTabRect.height * 0.5,
        },
        yellowFieldClickPoint: {
          x: Math.min(
            yellowBodyRect.right - boardRect.left + 3,
            yellowFieldRect.right - boardRect.left - 8
          ),
          y: yellowFieldRect.top - boardRect.top + yellowFieldRect.height * 0.5,
        },
        yellowStatusPillRect: {
          left: yellowPillRect.left - surfaceRect.left,
          top: yellowPillRect.top - surfaceRect.top,
          width: yellowPillRect.width,
          height: yellowPillRect.height,
        },
      });

      const state: ListTimelineState = {
        morphYellow: 0,
        morphPeach: 0,
        morphSage: 0,
        gridOpacity: 1,
        typingProgress: 0,
        dataResetOpacity: 1,
        cursorX: plan.cursorRest.x,
        cursorY: plan.cursorRest.y,
        cursorOpacity: 1,
        cursorScale: 1,
        ringScale: 0.35,
        ringOpacity: 0,
      };

      const renderFrame = (tl: gsap.core.Timeline, showCursor: boolean) => {
        const t = tl.time();
        const beatInfo = getListViewBeatAtTime(t);

        // 1. Place the exact same 3 note DOM nodes at their FLIP-interpolated rects
        const morphByNote: Record<ListNoteId, number> = {
          yellow: state.morphYellow,
          peach: state.morphPeach,
          sage: state.morphSage,
        };

        for (const id of LIST_NOTE_IDS) {
          const el = noteEls[id];
          const p = morphByNote[id];
          const rect = interpolateRect(plan.canvasRects[id], plan.listRects[id], p);
          const isMidMorph = p > 0.02 && p < 0.98;
          el.style.position = "absolute";
          el.style.top = "0px";
          el.style.left = "0px";
          el.style.width = `${rect.width.toFixed(2)}px`;
          el.style.height = `${rect.height.toFixed(2)}px`;
          el.style.transform = `translate3d(${rect.left.toFixed(2)}px, ${rect.top.toFixed(2)}px, 0)`;
          el.style.boxShadow = isMidMorph
            ? MORPHING_NOTE_SHADOW
            : RESTING_NOTE_SHADOW;
          el.style.zIndex = id === "yellow" ? "12" : id === "peach" ? "11" : "10";
        }

        grid.style.opacity = state.gridOpacity.toFixed(3);

        // 2. View switcher tabs & summary
        applyTabStyles(beatInfo.activeView);

        // 3. Editable field focus, typing cadence & blinking/steady caret
        applyFieldFocus(beatInfo.fieldFocused);
        const bodyText = beatInfo.editedTextActive
          ? getTypedBodyAtProgress(state.typingProgress)
          : INITIAL_YELLOW_BODY;
        applyBodyText(bodyText);

        if (beatInfo.caretVisible) {
          const isTypingActive = beatInfo.phase === "type-edit";
          const blinkOn = isTypingActive || Math.floor(t * 2.6) % 2 === 0;
          caret.style.opacity = blinkOn ? "1" : "0.18";
        } else {
          caret.style.opacity = "0";
        }

        // 4. Status badge and synthetic data reset
        applyYellowStatus(beatInfo.yellowStatus);

        const resetOpacityStr = state.dataResetOpacity.toFixed(3);
        yellowBodyText.style.opacity = resetOpacityStr;
        yellowStatusPill.style.opacity = resetOpacityStr;

        // 5. Decorative simulated cursor & tactile press feedback
        if (showCursor) {
          cursor.style.opacity = state.cursorOpacity.toFixed(3);
          cursor.style.transform = `translate3d(${state.cursorX.toFixed(2)}px, ${state.cursorY.toFixed(2)}px, 0)`;
          cursorVisual.style.transform = `scale(${state.cursorScale.toFixed(3)})`;
          setCursorGlyph(beatInfo.cursorMode);
          cursor.dataset.demoCursorX = state.cursorX.toFixed(1);
          cursor.dataset.demoCursorY = state.cursorY.toFixed(1);

          pressRing.style.opacity = state.ringOpacity.toFixed(3);
          pressRing.style.transform = `translate(-50%, -50%) scale(${state.ringScale.toFixed(3)})`;
        } else {
          cursor.style.opacity = "0";
          pressRing.style.opacity = "0";
          setCursorGlyph("hidden");
        }

        // 6. Frame metadata synced 1:1 with rendered DOM
        board.dataset.demoPhase = showCursor ? beatInfo.phase : "canvas-rest";
        board.dataset.demoTime = t.toFixed(3);
        board.dataset.demoCycle = String(
          Math.floor(tl.totalTime() / LIST_VIEW_LOOP_DURATION_S)
        );
      };

      const beat = Object.fromEntries(
        LIST_VIEW_BEATS.map((entry) => [entry.phase, entry])
      ) as Record<
        (typeof LIST_VIEW_BEATS)[number]["phase"],
        (typeof LIST_VIEW_BEATS)[number]
      >;

      const addClickPulse = (tl: gsap.core.Timeline, at: number) => {
        tl.to(
          state,
          { cursorScale: 0.85, duration: 0.09, ease: "power2.out" },
          at
        );
        tl.to(
          state,
          { cursorScale: 1, duration: 0.15, ease: "power2.out" },
          at + 0.09
        );
        tl.fromTo(
          state,
          { ringScale: 0.35, ringOpacity: 0.82 },
          {
            ringScale: 1.62,
            ringOpacity: 0,
            duration: 0.32,
            ease: "power2.out",
            immediateRender: false,
          },
          at
        );
      };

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

        // Anchor total duration at exact LIST_VIEW_LOOP_DURATION_S
        tl.to(
          state,
          { cursorOpacity: 1, duration: 0.01 },
          LIST_VIEW_LOOP_DURATION_S - 0.01
        );

        // Beat 2: Approach List tab
        tl.to(
          state,
          {
            cursorX: plan.listTabPoint.x,
            cursorY: plan.listTabPoint.y,
            duration:
              beat["approach-list-tab"].end - beat["approach-list-tab"].start,
            ease: "power2.inOut",
          },
          beat["approach-list-tab"].start
        );

        // Beat 3: Click List tab
        addClickPulse(tl, beat["click-list-tab"].start);

        // Beat 4: FLIP morph same 3 notes from scattered Canvas -> vertical List rows
        tl.to(
          state,
          { morphYellow: 1, duration: 0.78, ease: "power3.inOut" },
          beat["morph-to-list"].start
        );
        tl.to(
          state,
          { morphPeach: 1, duration: 0.78, ease: "power3.inOut" },
          beat["morph-to-list"].start + 0.06
        );
        tl.to(
          state,
          { morphSage: 1, duration: 0.78, ease: "power3.inOut" },
          beat["morph-to-list"].start + 0.12
        );
        tl.to(
          state,
          { gridOpacity: 0.52, duration: 0.7, ease: "power2.inOut" },
          beat["morph-to-list"].start
        );

        // Beat 5: Approach editable field on Yellow note
        tl.to(
          state,
          {
            cursorX: plan.fieldClickPoint.x,
            cursorY: plan.fieldClickPoint.y,
            duration:
              beat["approach-field"].end - beat["approach-field"].start,
            ease: "power2.inOut",
          },
          beat["approach-field"].start
        );

        // Beat 6: Click to focus editable field
        addClickPulse(tl, beat["focus-field"].start);

        // Beat 7: Type " for Friday" at natural cadence; nudge I-beam subtly clear of incoming text
        tl.to(
          state,
          {
            typingProgress: 1,
            duration: beat["type-edit"].end - beat["type-edit"].start,
            ease: "none",
          },
          beat["type-edit"].start
        );
        tl.to(
          state,
          {
            cursorX: Math.min(boardWidth - 20, plan.fieldClickPoint.x + 26),
            cursorY: Math.min(boardHeight - 20, plan.fieldClickPoint.y + 18),
            duration: 0.36,
            ease: "power2.out",
          },
          beat["type-edit"].start + 0.08
        );

        // Beat 8: Move cursor to Yellow's status pill
        tl.to(
          state,
          {
            cursorX: plan.statusPillPoint.x,
            cursorY: plan.statusPillPoint.y,
            duration:
              beat["approach-status"].end - beat["approach-status"].start,
            ease: "power2.inOut",
          },
          beat["approach-status"].start
        );

        // Click the badge to cycle its status, as in the workspace.
        addClickPulse(tl, beat["click-status"].start);

        // Beat 10: Approach Canvas tab
        tl.to(
          state,
          {
            cursorX: plan.canvasTabPoint.x,
            cursorY: plan.canvasTabPoint.y,
            duration:
              beat["approach-canvas-tab"].end -
              beat["approach-canvas-tab"].start,
            ease: "power2.inOut",
          },
          beat["approach-canvas-tab"].start
        );

        // Beat 11: Click Canvas tab
        addClickPulse(tl, beat["click-canvas-tab"].start);

        // Beat 12: FLIP morph exact same 3 notes back to starting Canvas positions
        tl.to(
          state,
          { morphYellow: 0, duration: 0.78, ease: "power3.inOut" },
          beat["morph-to-canvas"].start
        );
        tl.to(
          state,
          { morphPeach: 0, duration: 0.78, ease: "power3.inOut" },
          beat["morph-to-canvas"].start + 0.06
        );
        tl.to(
          state,
          { morphSage: 0, duration: 0.78, ease: "power3.inOut" },
          beat["morph-to-canvas"].start + 0.12
        );
        tl.to(
          state,
          { gridOpacity: 1, duration: 0.7, ease: "power2.inOut" },
          beat["morph-to-canvas"].start
        );

        // Beat 13: Calm readable hold in Canvas; cursor returns gently to rest
        tl.to(
          state,
          {
            cursorX: plan.cursorRest.x,
            cursorY: plan.cursorRest.y,
            duration: 0.7,
            ease: "power2.inOut",
          },
          beat["canvas-hold"].start + 0.12
        );

        // Beat 14: Natural zero-layout-jump synthetic data cross-dissolve reset
        tl.to(
          state,
          {
            dataResetOpacity: 0.14,
            duration:
              LIST_VIEW_KEY_TIMES.resetDataSwap - beat["reset-data"].start,
            ease: "power2.in",
          },
          beat["reset-data"].start
        );
        tl.set(
          state,
          { typingProgress: 0 },
          LIST_VIEW_KEY_TIMES.resetDataSwap
        );
        tl.to(
          state,
          {
            dataResetOpacity: 1,
            duration:
              beat["reset-data"].end - LIST_VIEW_KEY_TIMES.resetDataSwap,
            ease: "power2.out",
          },
          LIST_VIEW_KEY_TIMES.resetDataSwap
        );

        timelineRef.current = tl;
        syncFrameRef.current = (showCursor: boolean) => {
          renderFrame(tl, showCursor);
        };

        if (preserveProgress && prevTotalTime > 0) {
          tl.totalTime(prevTotalTime, true);
        } else if (preserveProgress && prevProgress > 0) {
          tl.progress(prevProgress, true);
        }

        if (playbackRef.current === "running") {
          board.dataset.demoListState = "running";
          renderFrame(tl, true);
          tl.play();
        } else if (playbackRef.current === "paused") {
          tl.pause();
          board.dataset.demoListState = "paused";
          if (startedRef.current) {
            renderFrame(tl, true);
          } else {
            // Sit calmly at exact t=0 Canvas pose offscreen so entering view has zero snap
            renderFrame(tl, false);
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
      syncFrameRef.current = null;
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
      board.dataset.demoListState = "running";
      syncFrameRef.current?.(true);
      tl.play();
    } else if (playback === "paused") {
      tl.pause();
      board.dataset.demoListState = "paused";
      if (started) {
        syncFrameRef.current?.(true);
      } else {
        syncFrameRef.current?.(false);
      }
    } else {
      tl.pause(0);
      resetToStaticRef.current?.();
    }
  }, [motionAllowed, playback, started]);

  const yellowTheme = NOTE_COLOR_THEMES.yellow;
  const peachTheme = NOTE_COLOR_THEMES.peach;
  const sageTheme = NOTE_COLOR_THEMES.sage;
  const inProgressMeta = NOTE_STATUS_META.in_progress;
  const doneMeta = NOTE_STATUS_META.done;

  return (
    <div
      ref={boardRef}
      aria-hidden="true"
      data-demo-kind="list-view"
      data-demo-list-state="static"
      data-demo-phase="static"
      data-demo-view="list"
      data-demo-time="0.000"
      data-demo-cycle="0"
      data-demo-yellow-status="todo"
      data-demo-field-focused="false"
      className="relative flex h-[310px] w-full flex-col overflow-hidden rounded-2xl border ring-1 ring-inset ring-white/[0.07] select-none sm:h-[368px] md:h-[388px] lg:h-[440px]"
      style={{
        backgroundColor: "var(--pub-stage-bg)",
        borderColor: "var(--pub-stage-border)",
        boxShadow: "var(--pub-stage-shadow)",
      }}
    >
      {/* Mini workspace top chrome with live Canvas / List view switcher */}
      <div
        className="relative z-20 flex h-10 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 sm:h-11 sm:px-4"
        style={{ backgroundColor: "var(--pub-stage-chrome)" }}
      >
        <span
          ref={viewSummaryRef}
          data-demo-view-summary=""
          className="text-[10.5px] font-medium text-white/65 sm:text-[11px]"
        >
          3 notes · List
        </span>

        <div
          data-demo-view-switcher=""
          className="inline-flex items-center rounded-lg border border-white/12 bg-black/35 p-0.5 text-[10px] sm:text-[11px]"
        >
          <span
            ref={canvasTabRef}
            data-demo-view-tab="canvas"
            data-active="false"
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-white/58"
          >
            <LayoutGrid className="size-3 shrink-0" />
            <span>Canvas</span>
          </span>
          <span
            ref={listTabRef}
            data-demo-view-tab="list"
            data-active="true"
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium text-white"
            style={{ backgroundColor: "rgba(255, 255, 255, 0.15)" }}
          >
            <List className="size-3 shrink-0" />
            <span>List</span>
          </span>
        </div>
      </div>

      {/* Interactive stage surface: single set of 3 stable sticky-note DOM elements */}
      <div
        ref={surfaceRef}
        data-demo-list-surface=""
        className="relative flex-1 overflow-hidden"
      >
        {/* Continuous 24px dot lattice & subtle monochrome depth vignette behind cards */}
        <div
          ref={gridRef}
          data-demo-list-grid=""
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(circle, rgba(255, 255, 255, 0.13) 1.15px, transparent 1.15px)",
            backgroundSize: "24px 24px",
          }}
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse at 50% 46%, transparent 56%, rgba(0, 0, 0, 0.34) 100%)",
          }}
        />

        {/* Static native List flow (used directly in SSR / no-JS / reduced motion, measured for FLIP targets) */}
        <div
          data-demo-list-items=""
          className="mx-auto flex h-full w-full max-w-[580px] flex-col justify-center gap-2 px-3 py-2.5 sm:gap-2.5 sm:px-5 sm:py-4 lg:gap-3 lg:px-7"
        >
          {/* Note 1: Yellow — focal note edited inline & promoted To do -> In progress */}
          <div
            ref={yellowRef}
            data-demo-list-note="yellow"
            className="relative z-10 flex flex-col overflow-hidden rounded-xl border will-change-transform"
            style={{
              backgroundColor: yellowTheme.bgVar,
              borderColor: yellowTheme.borderVar,
              color: yellowTheme.inkVar,
              boxShadow: RESTING_NOTE_SHADOW,
            }}
          >
            <div
              className="flex shrink-0 items-center justify-between gap-1.5 rounded-t-[11px] border-b px-2.5 py-1.5"
              style={{
                backgroundColor: yellowTheme.headerVar,
                borderColor: yellowTheme.borderVar,
              }}
            >
              <GripHorizontal className="size-3.5 shrink-0 opacity-55" />
              <span
                ref={yellowStatusPillRef}
                data-demo-status-badge="todo"
                className="inline-flex shrink-0 items-center gap-1 text-[9.5px] font-medium"
                style={{ color: yellowTheme.inkVar }}
              >
                <svg
                  ref={yellowStatusIconRef}
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  focusable="false"
                  data-status-icon="todo"
                  className="size-3 shrink-0"
                >
                  <path
                    ref={yellowStatusHalfFillRef}
                    d="M 8 2 A 6 6 0 0 0 8 14 Z"
                    fill="currentColor"
                    data-status-part="half-fill"
                    style={{ opacity: 0 }}
                  />
                  <circle
                    cx="8"
                    cy="8"
                    r="6"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    fill="none"
                  />
                </svg>
                <span ref={yellowStatusLabelRef}>
                  {NOTE_STATUS_META.todo.label}
                </span>
              </span>
            </div>
            <div className="flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-2.5 py-1.5 sm:px-3 sm:py-2">
              <p className="truncate text-[11.5px] font-semibold leading-tight sm:text-[13px]">
                Morning priorities
              </p>
              <div
                ref={yellowFieldRef}
                data-demo-list-editable=""
                className="-mx-1 rounded px-1 py-0.5"
              >
                <p
                  className="line-clamp-2 text-[10px] leading-snug sm:text-[11.5px]"
                  style={{ color: yellowTheme.mutedVar }}
                >
                  <span ref={yellowBodyTextRef} data-demo-list-body-text="">
                    {INITIAL_YELLOW_BODY}
                  </span>
                  <span
                    ref={caretRef}
                    data-demo-list-caret=""
                    className="ml-px inline-block h-[10px] w-[1.5px] align-[-1.5px] bg-current opacity-0 sm:h-[11.5px]"
                  />
                </p>
              </div>
            </div>
          </div>

          {/* Note 2: Peach — stable In progress note */}
          <div
            ref={peachRef}
            data-demo-list-note="peach"
            className="relative z-10 flex flex-col overflow-hidden rounded-xl border will-change-transform"
            style={{
              backgroundColor: peachTheme.bgVar,
              borderColor: peachTheme.borderVar,
              color: peachTheme.inkVar,
              boxShadow: RESTING_NOTE_SHADOW,
            }}
          >
            <div
              className="flex shrink-0 items-center justify-between gap-1.5 rounded-t-[11px] border-b px-2.5 py-1.5"
              style={{
                backgroundColor: peachTheme.headerVar,
                borderColor: peachTheme.borderVar,
              }}
            >
              <GripHorizontal className="size-3.5 shrink-0 opacity-55" />
              <span
                className="inline-flex shrink-0 items-center gap-1 text-[9.5px] font-medium"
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
            <div className="flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-2.5 py-1.5 sm:px-3 sm:py-2">
              <p className="truncate text-[11.5px] font-semibold leading-tight sm:text-[13px]">
                Measure kitchen wall
              </p>
              <p
                className="line-clamp-2 text-[10px] leading-snug sm:text-[11.5px]"
                style={{ color: peachTheme.mutedVar }}
              >
                Check oak shelf width
              </p>
            </div>
          </div>

          {/* Note 3: Sage — stable Done note */}
          <div
            ref={sageRef}
            data-demo-list-note="sage"
            className="relative z-10 flex flex-col overflow-hidden rounded-xl border will-change-transform"
            style={{
              backgroundColor: sageTheme.bgVar,
              borderColor: sageTheme.borderVar,
              color: sageTheme.inkVar,
              boxShadow: RESTING_NOTE_SHADOW,
            }}
          >
            <div
              className="flex shrink-0 items-center justify-between gap-1.5 rounded-t-[11px] border-b px-2.5 py-1.5"
              style={{
                backgroundColor: sageTheme.headerVar,
                borderColor: sageTheme.borderVar,
              }}
            >
              <GripHorizontal className="size-3.5 shrink-0 opacity-55" />
              <span
                className="inline-flex shrink-0 items-center gap-1 text-[9.5px] font-medium"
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
            <div className="flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-2.5 py-1.5 sm:px-3 sm:py-2">
              <p className="truncate text-[11.5px] font-semibold leading-tight line-through opacity-75 sm:text-[13px]">
                Return library books
              </p>
              <p
                className="line-clamp-2 text-[10px] leading-snug sm:text-[11.5px]"
                style={{ color: sageTheme.mutedVar }}
              >
                Drop off before 6 pm
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Top specular rim matching FreeformCanvasDemo */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />

      {/* Decorative simulated cursor overlay (pointer-events-none; never replaces user cursor) */}
      <div
        ref={cursorRef}
        data-demo-list-cursor=""
        data-demo-cursor-mode="hidden"
        data-demo-cursor-x="0"
        data-demo-cursor-y="0"
        className="pointer-events-none absolute top-0 left-0 z-40 opacity-0 will-change-transform"
      >
        <span
          ref={pressRingRef}
          data-demo-list-press-ring=""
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

          {/* Text I-beam cursor (center hotspot aligned to 0,0) */}
          <svg
            ref={textGlyphRef}
            data-cursor-glyph="text"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            className="block"
            style={{
              display: "none",
              transform: "translate(-10px, -10px)",
            }}
          >
            <path
              d="M7 3.5H13M7 16.5H13M10 3.5V16.5"
              stroke="#151619"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <path
              d="M7 3.5H13M7 16.5H13M10 3.5V16.5"
              stroke="#FAFAFA"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}
