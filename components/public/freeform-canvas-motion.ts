/**
 * Pure geometry, camera, HUD, and timeline pacing helpers for the landing page
 * Freeform Canvas demonstration. Kept DOM- and React-free so unit tests can
 * directly verify cursor-anchored zoom invariance, camera-to-HUD coherence,
 * responsive collision avoidance, and loop pacing.
 */

export const CANVAS_WORLD_CENTER = 2048;
export const CANVAS_LOOP_DURATION_S = 9.2;
export const CANVAS_PEAK_ZOOM_DESKTOP = 1.28;
export const CANVAS_PEAK_ZOOM_NARROW = 1.22;

export type CanvasPhase =
  | "static"
  | "approach-note"
  | "grab-note"
  | "drag-note"
  | "release-note"
  | "approach-board"
  | "grab-board"
  | "pan-board"
  | "release-board"
  | "approach-zoom"
  | "zoom-in"
  | "zoom-hold"
  | "zoom-out"
  | "reset";

export type DemoCursorMode =
  | "hidden"
  | "pointer"
  | "grab"
  | "grabbing"
  | "zoom";

export interface CanvasBeatWindow {
  phase: Exclude<CanvasPhase, "static">;
  start: number;
  end: number;
}

/**
 * Ordered ~9.2s loop beats with minimal dead time (only a 0.35s peak-zoom
 * readability breath) and seamless t=0 / t=9.20 identity wrap.
 */
export const CANVAS_BEATS: readonly CanvasBeatWindow[] = [
  { phase: "approach-note", start: 0.0, end: 0.8 },
  { phase: "grab-note", start: 0.8, end: 1.08 },
  { phase: "drag-note", start: 1.08, end: 2.38 },
  { phase: "release-note", start: 2.38, end: 2.74 },
  { phase: "approach-board", start: 2.74, end: 3.44 },
  { phase: "grab-board", start: 3.44, end: 3.7 },
  { phase: "pan-board", start: 3.7, end: 5.0 },
  { phase: "release-board", start: 5.0, end: 5.26 },
  { phase: "approach-zoom", start: 5.26, end: 5.8 },
  { phase: "zoom-in", start: 5.8, end: 6.95 },
  { phase: "zoom-hold", start: 6.95, end: 7.3 },
  { phase: "zoom-out", start: 7.3, end: 8.2 },
  { phase: "reset", start: 8.2, end: CANVAS_LOOP_DURATION_S },
] as const;

export const CANVAS_ZOOM_WINDOW = {
  start: 5.8,
  peakStart: 6.95,
  peakEnd: 7.3,
  end: 8.2,
} as const;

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

export interface DemoCamera {
  camX: number;
  camY: number;
  zoom: number;
}

export interface ViewportDims {
  width: number;
  height: number;
}

export interface BoardGeometryInput {
  boardWidth: number;
  boardHeight: number;
  yellowRect: Rect2D;
  peachRect: Rect2D;
  sageRect: Rect2D;
  peachHeaderHeight: number;
}

export interface FreeformChoreographyPlan {
  cursorRest: Point2D;
  noteGrabPoint: Point2D;
  dragDelta: Point2D;
  noteReleasePoint: Point2D;
  panGrabPoint: Point2D;
  panDelta: Point2D;
  panReleasePoint: Point2D;
  zoomAnchorScreen: Point2D;
  zoomAnchorLocal: Point2D;
  peakZoom: number;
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

export function pointInRect(point: Point2D, rect: Rect2D, pad = 0): boolean {
  return (
    point.x >= rect.left - pad &&
    point.x <= rect.left + rect.width + pad &&
    point.y >= rect.top - pad &&
    point.y <= rect.top + rect.height + pad
  );
}

/**
 * Computes the camera translation required to keep a given world-local point
 * pinned rigidly under `anchorScreen` while scaling the world layer around
 * `transform-origin: 0 0`.
 */
export function computeCameraForAnchorZoom(
  anchorScreen: Point2D,
  anchorLocal: Point2D,
  zoom: number
): DemoCamera {
  return {
    camX: anchorScreen.x - anchorLocal.x * zoom,
    camY: anchorScreen.y - anchorLocal.y * zoom,
    zoom,
  };
}

/**
 * Maps a local world point to viewport screen coordinates under `camera`.
 */
export function worldLocalToScreen(point: Point2D, camera: DemoCamera): Point2D {
  return {
    x: camera.camX + point.x * camera.zoom,
    y: camera.camY + point.y * camera.zoom,
  };
}

/**
 * Computes the canonical 4096×4096 world coordinate at the center of the board
 * viewport, matching Note It!'s centered `(2048, 2048)` resting coordinate.
 */
export function computeWorldCenterFromCamera(
  camera: DemoCamera,
  viewport: ViewportDims
): Point2D {
  const safeZoom = camera.zoom > 0.01 ? camera.zoom : 1;
  const centerLocalX = (viewport.width / 2 - camera.camX) / safeZoom;
  const centerLocalY = (viewport.height / 2 - camera.camY) / safeZoom;
  return {
    x: Math.round(CANVAS_WORLD_CENTER + centerLocalX - viewport.width / 2),
    y: Math.round(CANVAS_WORLD_CENTER + centerLocalY - viewport.height / 2),
  };
}

export function computeZoomPercent(zoom: number): number {
  // Use integer units of the scale precision authored in the canvas transform.
  return Math.round(Math.round(zoom * 10_000) / 100);
}

/**
 * Deterministically resolves the active phase and decorative cursor mode for
 * any timestamp in `[0, CANVAS_LOOP_DURATION_S]`.
 */
export function getCanvasBeatAtTime(timeSeconds: number): {
  phase: Exclude<CanvasPhase, "static">;
  cursorMode: Exclude<DemoCursorMode, "hidden">;
  zoomDirection: "in" | "out" | "idle";
} {
  const wrapped =
    ((timeSeconds % CANVAS_LOOP_DURATION_S) + CANVAS_LOOP_DURATION_S) %
    CANVAS_LOOP_DURATION_S;

  let phase: Exclude<CanvasPhase, "static"> = "reset";
  for (const beat of CANVAS_BEATS) {
    if (wrapped >= beat.start && wrapped < beat.end) {
      phase = beat.phase;
      break;
    }
  }

  let cursorMode: Exclude<DemoCursorMode, "hidden"> = "pointer";
  if (phase === "approach-note") {
    cursorMode = wrapped >= 0.66 ? "grab" : "pointer";
  } else if (phase === "grab-note" || phase === "drag-note") {
    cursorMode = "grabbing";
  } else if (phase === "release-note") {
    cursorMode = wrapped < 2.58 ? "grab" : "pointer";
  } else if (phase === "approach-board") {
    cursorMode = wrapped >= 3.26 ? "grab" : "pointer";
  } else if (phase === "grab-board" || phase === "pan-board") {
    cursorMode = "grabbing";
  } else if (phase === "release-board") {
    cursorMode = wrapped < 5.14 ? "grab" : "pointer";
  } else if (
    phase === "zoom-in" ||
    phase === "zoom-hold" ||
    phase === "zoom-out"
  ) {
    cursorMode = "zoom";
  }

  const zoomDirection =
    phase === "zoom-in" ? "in" : phase === "zoom-out" ? "out" : "idle";

  return { phase, cursorMode, zoomDirection };
}

/**
 * Computes responsive, collision-free choreography coordinates from the actual
 * measured resting board and note rectangles.
 */
export function planFreeformChoreography(
  input: BoardGeometryInput
): FreeformChoreographyPlan {
  const {
    boardWidth,
    boardHeight,
    yellowRect,
    peachRect,
    sageRect,
    peachHeaderHeight,
  } = input;

  const isNarrow = boardWidth < 380;
  const hudClearance = isNarrow ? 44 : 50;
  const edgePad = isNarrow ? 10 : 18;
  const noteGap = isNarrow ? 8 : 18;

  // 1. Grab point centered cleanly in Peach's header bar near its grip
  const headerH = Math.max(20, Math.min(36, peachHeaderHeight));
  const noteGrabPoint: Point2D = {
    x: Math.round(peachRect.left + Math.min(peachRect.width * 0.36, 68)),
    y: Math.round(peachRect.top + headerH * 0.5),
  };

  // 2. Safe Peach drag destination B: clearly displaced across the open center-right
  // space while staying strictly clear of Yellow, Sage, board edges, and bottom HUD.
  const leftBarrier =
    Math.max(yellowRect.left + yellowRect.width, sageRect.left + sageRect.width) +
    noteGap;
  const maxSafeLeft = Math.max(edgePad, boardWidth - edgePad - peachRect.width);
  const minSafeLeft = Math.min(peachRect.left, Math.min(leftBarrier, maxSafeLeft));
  const desiredLeft = peachRect.left - boardWidth * (isNarrow ? 0.04 : 0.19);
  const targetLeft = Math.round(clamp(desiredLeft, minSafeLeft, peachRect.left));

  const maxSafeTop = Math.max(
    peachRect.top,
    boardHeight - hudClearance - peachRect.height - 8
  );
  const desiredTop = peachRect.top + boardHeight * (isNarrow ? 0.25 : 0.28);
  const targetTop = Math.round(
    clamp(desiredTop, peachRect.top + 32, maxSafeTop)
  );

  const dragDelta: Point2D = {
    x: targetLeft - peachRect.left,
    y: targetTop - peachRect.top,
  };

  const noteReleasePoint: Point2D = {
    x: noteGrabPoint.x + dragDelta.x,
    y: noteGrabPoint.y + dragDelta.y,
  };

  const peachAtB: Rect2D = {
    left: peachRect.left + dragDelta.x,
    top: peachRect.top + dragDelta.y,
    width: peachRect.width,
    height: peachRect.height,
  };

  // 3. Guaranteed unobstructed empty board point for pan grab: centered in the
  // vertical open corridor between Yellow (top-left) and Sage (bottom-left),
  // strictly outside all three note bounds.
  const yellowBottom = yellowRect.top + yellowRect.height;
  const corridorMidY = Math.round((yellowBottom + sageRect.top) * 0.5);
  const preferredPanX = Math.round(
    clamp(
      yellowRect.left + yellowRect.width * 0.56,
      edgePad + 16,
      Math.max(edgePad + 16, peachAtB.left - 18)
    )
  );
  const preferredPanY = Math.round(
    clamp(corridorMidY, yellowBottom + 14, Math.max(yellowBottom + 14, sageRect.top - 14))
  );

  let panGrabPoint: Point2D = { x: preferredPanX, y: preferredPanY };
  if (
    pointInRect(panGrabPoint, yellowRect, 6) ||
    pointInRect(panGrabPoint, sageRect, 6) ||
    pointInRect(panGrabPoint, peachAtB, 6)
  ) {
    // Fallback to open lower-right area above bottom HUD if layout is unusually tight
    panGrabPoint = {
      x: Math.round(clamp(boardWidth * 0.5, edgePad + 16, boardWidth - edgePad - 16)),
      y: Math.round(clamp(boardHeight * 0.52, edgePad + 20, boardHeight - hudClearance - 16)),
    };
  }

  // Reserve space on narrow boards for the part of Peach that grows to
  // the right of the zoom anchor. Pan farther vertically on those boards.
  const peakZoom = isNarrow ? CANVAS_PEAK_ZOOM_NARROW : CANVAS_PEAK_ZOOM_DESKTOP;
  const narrowAnchorLocalX = Math.round(peachAtB.left + peachAtB.width * 0.82);
  const peachRight = peachAtB.left + peachAtB.width;
  const zoomedPeachRight =
    narrowAnchorLocalX + (peachRight - narrowAnchorLocalX) * peakZoom;
  const desiredPanX = Math.round(clamp(boardWidth * 0.115, 24, 92));
  const panDx = isNarrow
    ? Math.min(desiredPanX, Math.max(0, Math.floor(boardWidth - 6 - zoomedPeachRight)))
    : desiredPanX;
  const panDy = isNarrow
    ? -Math.round(boardHeight * 0.065)
    : -Math.round(
        clamp(
          Math.min(boardHeight * 0.08, Math.max(12, yellowRect.top * 0.82)),
          12,
          36
        )
      );
  const panDelta: Point2D = { x: panDx, y: panDy };
  const panReleasePoint: Point2D = {
    x: panGrabPoint.x + panDelta.x,
    y: panGrabPoint.y + panDelta.y,
  };

  const peachPostPanCenterX = peachAtB.left + peachAtB.width * 0.44 + panDx;
  const peachPostPanCenterY = peachAtB.top + peachAtB.height * 0.46 + panDy;
  const zoomAnchorScreen: Point2D = {
    x: isNarrow
      ? narrowAnchorLocalX + panDx
      : Math.round(clamp(peachPostPanCenterX, boardWidth * 0.34, boardWidth * 0.78)),
    y: Math.round(clamp(peachPostPanCenterY, boardHeight * 0.26, boardHeight * 0.68)),
  };
  const zoomAnchorLocal: Point2D = {
    x: zoomAnchorScreen.x - panDx,
    y: zoomAnchorScreen.y - panDy,
  };

  // 6. Calm starting / ending cursor resting pose in lower-center open space
  const cursorRest: Point2D = {
    x: Math.round(clamp(boardWidth * 0.54, edgePad + 24, boardWidth - edgePad - 24)),
    y: Math.round(clamp(boardHeight * 0.72, edgePad + 28, boardHeight - hudClearance - 18)),
  };

  return {
    cursorRest,
    noteGrabPoint,
    dragDelta,
    noteReleasePoint,
    panGrabPoint,
    panDelta,
    panReleasePoint,
    zoomAnchorScreen,
    zoomAnchorLocal,
    peakZoom,
  };
}
