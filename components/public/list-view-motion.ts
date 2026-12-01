/**
 * Pure geometry, FLIP interpolation, typing cadence, and timeline pacing
 * helpers for the landing page List View demonstration. Kept DOM- and
 * React-free so unit tests can directly verify timeline contiguity, typing
 * cadence, Canvas<->List morph continuity, responsive non-overlap geometry,
 * pointer targeting, and exact return to starting Canvas positions.
 */

export const LIST_VIEW_LOOP_DURATION_S = 9.6;

export const LIST_NOTE_IDS = ["yellow", "peach", "sage"] as const;
export type ListNoteId = (typeof LIST_NOTE_IDS)[number];

export const INITIAL_YELLOW_BODY = "Draft agenda";
export const TYPED_YELLOW_SUFFIX = " for Friday";
export const FINAL_YELLOW_BODY = `${INITIAL_YELLOW_BODY}${TYPED_YELLOW_SUFFIX}`;

export type ListViewMode = "canvas" | "list";

export type ListViewPhase =
  | "static"
  | "canvas-rest"
  | "approach-list-tab"
  | "click-list-tab"
  | "morph-to-list"
  | "approach-field"
  | "focus-field"
  | "type-edit"
  | "approach-status"
  | "click-status"
  | "approach-canvas-tab"
  | "click-canvas-tab"
  | "morph-to-canvas"
  | "canvas-hold"
  | "reset-data";

export type ListCursorMode = "hidden" | "pointer" | "text";

export interface ListViewBeatWindow {
  phase: Exclude<ListViewPhase, "static">;
  start: number;
  end: number;
}

/**
 * Contiguous ~9.6s single-timeline beats:
 * Canvas scatter -> click List -> FLIP morph to vertical rows -> click field &
 * type -> click the badge to cycle to In progress -> click Canvas -> FLIP morph
 * back to exact starting Canvas coordinates with edits intact -> hold -> clean
 * synthetic data reset & seamless loop.
 */
export const LIST_VIEW_BEATS: readonly ListViewBeatWindow[] = [
  { phase: "canvas-rest", start: 0.0, end: 0.45 },
  { phase: "approach-list-tab", start: 0.45, end: 1.1 },
  { phase: "click-list-tab", start: 1.1, end: 1.38 },
  { phase: "morph-to-list", start: 1.38, end: 2.28 },
  { phase: "approach-field", start: 2.28, end: 2.86 },
  { phase: "focus-field", start: 2.86, end: 3.16 },
  { phase: "type-edit", start: 3.16, end: 4.56 },
  { phase: "approach-status", start: 4.56, end: 5.14 },
  { phase: "click-status", start: 5.14, end: 5.84 },
  { phase: "approach-canvas-tab", start: 5.84, end: 6.46 },
  { phase: "click-canvas-tab", start: 6.46, end: 6.74 },
  { phase: "morph-to-canvas", start: 6.74, end: 7.64 },
  { phase: "canvas-hold", start: 7.64, end: 8.74 },
  { phase: "reset-data", start: 8.74, end: LIST_VIEW_LOOP_DURATION_S },
] as const;

export const LIST_VIEW_KEY_TIMES = {
  switchToList: 1.22,
  fieldFocused: 2.96,
  statusClickCommit: 5.25,
  switchToCanvas: 6.58,
  resetDataSwap: 9.14,
} as const;

/**
 * Monotonic normalized keystroke timings for " for Friday" (11 characters),
 * modeling a natural slight rhythm across word boundaries and letter pairs.
 */
const TYPING_CHAR_THRESHOLDS: readonly number[] = [
  0.05, // " "
  0.15, // "f"
  0.24, // "o"
  0.33, // "r"
  0.42, // " "
  0.54, // "F"
  0.64, // "r"
  0.73, // "i"
  0.81, // "d"
  0.89, // "a"
  0.96, // "y"
];

export interface Rect2D {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface ListBoardGeometryInput {
  boardWidth: number;
  boardHeight: number;
  surfaceOffsetTop: number;
  surfaceWidth: number;
  surfaceHeight: number;
  listRects: Record<ListNoteId, Rect2D>;
  canvasTabCenter: Point2D;
  listTabCenter: Point2D;
  yellowFieldClickPoint: Point2D;
  yellowStatusPillRect: Rect2D;
}

export interface ListViewChoreographyPlan {
  canvasRects: Record<ListNoteId, Rect2D>;
  listRects: Record<ListNoteId, Rect2D>;
  cursorRest: Point2D;
  listTabPoint: Point2D;
  canvasTabPoint: Point2D;
  fieldClickPoint: Point2D;
  statusPillPoint: Point2D;
}

function clamp(value: number, min: number, max: number): number {
  if (min > max) return min;
  return Math.min(max, Math.max(min, value));
}

export function rectsOverlap(a: Rect2D, b: Rect2D, pad = 0): boolean {
  return !(
    a.left + a.width + pad <= b.left ||
    a.left >= b.left + b.width + pad ||
    a.top + a.height + pad <= b.top ||
    a.top >= b.top + b.height + pad
  );
}

/**
 * Linearly interpolates position and size for a FLIP-style morph between a
 * note's Canvas rect (`t = 0`) and its List row rect (`t = 1`).
 */
export function interpolateRect(from: Rect2D, to: Rect2D, progress: number): Rect2D {
  const t = clamp(progress, 0, 1);
  return {
    left: from.left + (to.left - from.left) * t,
    top: from.top + (to.top - from.top) * t,
    width: from.width + (to.width - from.width) * t,
    height: from.height + (to.height - from.height) * t,
  };
}

/**
 * Resolves the typed Yellow note body string for a normalized progress value
 * in `[0, 1]` during the typing beat.
 */
export function getTypedBodyAtProgress(progress: number): string {
  if (progress <= 0) return INITIAL_YELLOW_BODY;
  if (progress >= 1) return FINAL_YELLOW_BODY;

  let count = 0;
  for (const threshold of TYPING_CHAR_THRESHOLDS) {
    if (progress >= threshold) {
      count += 1;
    } else {
      break;
    }
  }
  return `${INITIAL_YELLOW_BODY}${TYPED_YELLOW_SUFFIX.slice(0, count)}`;
}

/**
 * Deterministically resolves the active phase, view mode, cursor glyph,
 * focus/caret state, and status value for any
 * timestamp in `[0, LIST_VIEW_LOOP_DURATION_S]`.
 */
export function getListViewBeatAtTime(timeSeconds: number): {
  phase: Exclude<ListViewPhase, "static">;
  activeView: ListViewMode;
  cursorMode: Exclude<ListCursorMode, "hidden">;
  fieldFocused: boolean;
  caretVisible: boolean;
  yellowStatus: "todo" | "in_progress";
  editedTextActive: boolean;
} {
  const wrapped =
    ((timeSeconds % LIST_VIEW_LOOP_DURATION_S) + LIST_VIEW_LOOP_DURATION_S) %
    LIST_VIEW_LOOP_DURATION_S;

  let phase: Exclude<ListViewPhase, "static"> = "reset-data";
  for (const beat of LIST_VIEW_BEATS) {
    if (wrapped >= beat.start && wrapped < beat.end) {
      phase = beat.phase;
      break;
    }
  }

  const activeView: ListViewMode =
    wrapped >= LIST_VIEW_KEY_TIMES.switchToList &&
    wrapped < LIST_VIEW_KEY_TIMES.switchToCanvas
      ? "list"
      : "canvas";

  const cursorMode: Exclude<ListCursorMode, "hidden"> =
    wrapped >= 2.72 && wrapped < 4.64 ? "text" : "pointer";

  const fieldFocused =
    wrapped >= LIST_VIEW_KEY_TIMES.fieldFocused && wrapped < 4.56;
  const caretVisible = fieldFocused;

  const yellowStatus: "todo" | "in_progress" =
    wrapped >= LIST_VIEW_KEY_TIMES.statusClickCommit &&
    wrapped < LIST_VIEW_KEY_TIMES.resetDataSwap
      ? "in_progress"
      : "todo";

  const editedTextActive = wrapped < LIST_VIEW_KEY_TIMES.resetDataSwap;

  return {
    phase,
    activeView,
    cursorMode,
    fieldFocused,
    caretVisible,
    yellowStatus,
    editedTextActive,
  };
}

/**
 * Computes responsive, collision-free scattered Canvas rects and exact pointer
 * interaction targets from the measured native List layout and toolbar geometry.
 */
export function planListViewChoreography(
  input: ListBoardGeometryInput
): ListViewChoreographyPlan {
  const {
    boardWidth,
    boardHeight,
    surfaceOffsetTop,
    surfaceWidth,
    surfaceHeight,
    listRects,
    canvasTabCenter,
    listTabCenter,
    yellowFieldClickPoint,
    yellowStatusPillRect,
  } = input;

  const isNarrow = surfaceWidth < 380;
  const isMedium = surfaceWidth >= 380 && surfaceWidth < 560;

  let yellowCanvas: Rect2D;
  let peachCanvas: Rect2D;
  let sageCanvas: Rect2D;

  if (isNarrow) {
    const padX = 10;
    const padY = 12;
    const colGap = 8;
    const cardW = Math.floor(
      clamp((surfaceWidth - padX * 2 - colGap) / 2, 118, 156)
    );
    const yellowH = Math.round(clamp(surfaceHeight * 0.4, 94, 110));
    const peachH = Math.round(clamp(surfaceHeight * 0.37, 90, 104));
    const sageH = Math.round(clamp(surfaceHeight * 0.35, 86, 98));

    const yellowLeft = padX;
    const yellowTop = padY;
    const peachLeft = surfaceWidth - padX - cardW;
    const peachTop = Math.round(
      clamp(padY + surfaceHeight * 0.13, padY + 18, surfaceHeight - padY - peachH - 42)
    );
    const sageMinTop = yellowTop + yellowH + 12;
    const sageTop = Math.round(
      clamp(surfaceHeight - padY - sageH - 6, sageMinTop, surfaceHeight - padY - sageH)
    );
    const maxSageLeftClearOfPeach = Math.max(padX, peachLeft - colGap - cardW);
    const sageLeft =
      sageTop >= peachTop + peachH + 6
        ? Math.round(clamp(padX + 12, padX, surfaceWidth - padX - cardW))
        : Math.round(clamp(padX + 4, padX, maxSageLeftClearOfPeach));

    yellowCanvas = { left: yellowLeft, top: yellowTop, width: cardW, height: yellowH };
    peachCanvas = { left: peachLeft, top: peachTop, width: cardW, height: peachH };
    sageCanvas = { left: sageLeft, top: sageTop, width: cardW, height: sageH };
  } else if (isMedium) {
    const padX = 18;
    const padY = 18;
    const gap = 14;
    const cardW = Math.floor(clamp(surfaceWidth * 0.38, 162, 194));
    const yellowH = Math.round(clamp(surfaceHeight * 0.32, 102, 118));
    const peachH = Math.round(clamp(surfaceHeight * 0.3, 98, 114));
    const sageH = Math.round(clamp(surfaceHeight * 0.28, 92, 106));

    const yellowLeft = padX;
    const yellowTop = padY + 4;
    const peachLeft = Math.max(yellowLeft + cardW + gap, surfaceWidth - padX - cardW);
    const peachTop = Math.round(clamp(surfaceHeight * 0.16, padY + 24, 68));
    const sageMinTop = Math.max(yellowTop + yellowH, peachTop + peachH) + gap;
    const sageTop = Math.round(
      clamp(surfaceHeight * 0.61, sageMinTop, surfaceHeight - padY - sageH)
    );
    const sageLeft = Math.round(
      clamp(surfaceWidth * 0.17, padX + 16, surfaceWidth - padX - cardW)
    );

    yellowCanvas = { left: yellowLeft, top: yellowTop, width: cardW, height: yellowH };
    peachCanvas = { left: peachLeft, top: peachTop, width: cardW, height: peachH };
    sageCanvas = { left: sageLeft, top: sageTop, width: cardW, height: sageH };
  } else {
    const padX = 24;
    const padY = 20;
    const gap = 18;
    const cardW = Math.floor(clamp(surfaceWidth * 0.295, 176, 214));
    const yellowH = Math.round(clamp(surfaceHeight * 0.305, 102, 120));
    const peachH = Math.round(clamp(surfaceHeight * 0.295, 98, 116));
    const sageH = Math.round(clamp(surfaceHeight * 0.275, 92, 108));

    const yellowLeft = Math.round(
      clamp(surfaceWidth * 0.058, padX, surfaceWidth - padX - cardW)
    );
    const yellowTop = Math.round(clamp(surfaceHeight * 0.08, padY, 40));
    const peachLeft = Math.round(
      clamp(
        surfaceWidth * 0.64,
        yellowLeft + cardW + gap,
        surfaceWidth - padX - cardW
      )
    );
    const peachTop = Math.round(clamp(surfaceHeight * 0.16, padY + 14, 72));
    const sageMinTop = Math.max(yellowTop + yellowH, peachTop + peachH) + gap;
    const sageTop = Math.round(
      clamp(surfaceHeight * 0.61, sageMinTop, surfaceHeight - padY - sageH)
    );
    const sageLeft = Math.round(
      clamp(surfaceWidth * 0.27, padX + 20, surfaceWidth - padX - cardW)
    );

    yellowCanvas = { left: yellowLeft, top: yellowTop, width: cardW, height: yellowH };
    peachCanvas = { left: peachLeft, top: peachTop, width: cardW, height: peachH };
    sageCanvas = { left: sageLeft, top: sageTop, width: cardW, height: sageH };
  }

  const statusPillPoint: Point2D = {
    x: Math.round(yellowStatusPillRect.left + yellowStatusPillRect.width * 0.5),
    y: Math.round(
      surfaceOffsetTop + yellowStatusPillRect.top + yellowStatusPillRect.height * 0.5
    ),
  };

  const cursorRest: Point2D = {
    x: Math.round(clamp(boardWidth * 0.68, 28, boardWidth - 28)),
    y: Math.round(clamp(boardHeight * 0.78, surfaceOffsetTop + 28, boardHeight - 22)),
  };

  return {
    canvasRects: {
      yellow: yellowCanvas,
      peach: peachCanvas,
      sage: sageCanvas,
    },
    listRects,
    cursorRest,
    listTabPoint: {
      x: Math.round(listTabCenter.x),
      y: Math.round(listTabCenter.y),
    },
    canvasTabPoint: {
      x: Math.round(canvasTabCenter.x),
      y: Math.round(canvasTabCenter.y),
    },
    fieldClickPoint: {
      x: Math.round(clamp(yellowFieldClickPoint.x, 16, boardWidth - 16)),
      y: Math.round(
        clamp(yellowFieldClickPoint.y, surfaceOffsetTop + 16, boardHeight - 16)
      ),
    },
    statusPillPoint,
  };
}
