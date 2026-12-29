import {
  clampCoordinate,
  NOTE_LIMITS,
  type NoteDTO,
  type UpdateNoteRequest,
} from "./contracts/notes";
import {
  NOTE_CARD_ESTIMATED_HEIGHT,
  NOTE_CARD_MINIMIZED_HEIGHT,
  NOTE_CARD_WIDTH,
  type ViewportSize,
} from "./notes-store";

export function getEffectiveNoteSize(
  note: Pick<NoteDTO, "width" | "height" | "isMinimized">
): { width: number; height: number } {
  return {
    width: note.width ?? NOTE_CARD_WIDTH,
    height: note.isMinimized
      ? NOTE_CARD_MINIMIZED_HEIGHT
      : (note.height ?? NOTE_CARD_ESTIMATED_HEIGHT),
  };
}

/**
 * Returns the patch to expand a minimized note, clamping (x, y) inside the
 * 4096x4096 world if expanding at the right/bottom edge would push the card
 * body or resize handle beyond reachable canvas bounds.
 */
export function getExpandNotePatch(
  note: Pick<NoteDTO, "x" | "y" | "width" | "height">
): UpdateNoteRequest {
  const expandedWidth = note.width ?? NOTE_CARD_WIDTH;
  const expandedHeight = note.height ?? NOTE_CARD_ESTIMATED_HEIGHT;
  const clamped = clampNoteToWorldBounds(
    note.x,
    note.y,
    expandedWidth,
    expandedHeight
  );
  if (clamped.x !== note.x || clamped.y !== note.y) {
    return { isMinimized: false, x: clamped.x, y: clamped.y };
  }
  return { isMinimized: false };
}

export const WORLD_WIDTH = NOTE_LIMITS.coordinateMax;
export const WORLD_HEIGHT = NOTE_LIMITS.coordinateMax;
export const WORLD_CENTER_X = WORLD_WIDTH / 2;
export const WORLD_CENTER_Y = WORLD_HEIGHT / 2;

export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 2;
export const DEFAULT_ZOOM = 1;
export const ZOOM_STEP = 0.25;

export interface CanvasCamera {
  panX: number;
  panY: number;
  zoom: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface VisibleWorldRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function clampCamera(
  camera: CanvasCamera,
  viewport: ViewportSize
): CanvasCamera {
  const zoom = clampZoom(camera.zoom);
  const viewW = Math.max(1, viewport.width);
  const viewH = Math.max(1, viewport.height);
  const scaledW = WORLD_WIDTH * zoom;
  const scaledH = WORLD_HEIGHT * zoom;

  const panX =
    scaledW >= viewW
      ? Math.min(0, Math.max(viewW - scaledW, camera.panX))
      : (viewW - scaledW) / 2;

  const panY =
    scaledH >= viewH
      ? Math.min(0, Math.max(viewH - scaledH, camera.panY))
      : (viewH - scaledH) / 2;

  return { panX, panY, zoom };
}

export function createCenteredCamera(
  viewport: ViewportSize,
  center: Point2D = { x: WORLD_CENTER_X, y: WORLD_CENTER_Y },
  zoom: number = DEFAULT_ZOOM
): CanvasCamera {
  const safeZoom = clampZoom(zoom);
  const panX = viewport.width / 2 - center.x * safeZoom;
  const panY = viewport.height / 2 - center.y * safeZoom;
  return clampCamera({ panX, panY, zoom: safeZoom }, viewport);
}

export function getViewportWorldCenter(
  camera: CanvasCamera,
  viewport: ViewportSize
): Point2D {
  return {
    x: (viewport.width / 2 - camera.panX) / camera.zoom,
    y: (viewport.height / 2 - camera.panY) / camera.zoom,
  };
}

export function screenToWorldPoint(
  screenPoint: Point2D,
  camera: CanvasCamera
): Point2D {
  const safeZoom = clampZoom(camera.zoom);
  return {
    x: (screenPoint.x - camera.panX) / safeZoom,
    y: (screenPoint.y - camera.panY) / safeZoom,
  };
}

export function clampWorldPoint(point: Point2D): Point2D {
  return {
    x: clampCoordinate(point.x),
    y: clampCoordinate(point.y),
  };
}

export function getContextCreatePosition(
  screenPoint: Point2D,
  camera: CanvasCamera,
  noteWidth: number = NOTE_CARD_WIDTH,
  noteHeight: number = NOTE_CARD_ESTIMATED_HEIGHT
): Point2D {
  const world = screenToWorldPoint(screenPoint, camera);
  return clampNoteToWorldBounds(world.x, world.y, noteWidth, noteHeight);
}

export function preserveCameraOnResize(
  camera: CanvasCamera,
  prevViewport: ViewportSize,
  nextViewport: ViewportSize
): CanvasCamera {
  if (prevViewport.width <= 0 || prevViewport.height <= 0) {
    return createCenteredCamera(nextViewport);
  }
  const worldCenter = getViewportWorldCenter(camera, prevViewport);
  return createCenteredCamera(nextViewport, worldCenter, camera.zoom);
}

export function panCameraBy(
  camera: CanvasCamera,
  dxScreen: number,
  dyScreen: number,
  viewport: ViewportSize
): CanvasCamera {
  return clampCamera(
    {
      panX: camera.panX + dxScreen,
      panY: camera.panY + dyScreen,
      zoom: camera.zoom,
    },
    viewport
  );
}

export function zoomCameraAtPoint(
  camera: CanvasCamera,
  targetZoom: number,
  anchorScreenX: number,
  anchorScreenY: number,
  viewport: ViewportSize
): CanvasCamera {
  const nextZoom = clampZoom(targetZoom);
  const worldX = (anchorScreenX - camera.panX) / camera.zoom;
  const worldY = (anchorScreenY - camera.panY) / camera.zoom;
  const nextPanX = anchorScreenX - worldX * nextZoom;
  const nextPanY = anchorScreenY - worldY * nextZoom;
  return clampCamera({ panX: nextPanX, panY: nextPanY, zoom: nextZoom }, viewport);
}

export function applyPinchGesture(
  camera: CanvasCamera,
  prevMidpoint: Point2D,
  currMidpoint: Point2D,
  scaleRatio: number,
  viewport: ViewportSize
): CanvasCamera {
  if (!Number.isFinite(scaleRatio) || scaleRatio <= 0) {
    return panCameraBy(
      camera,
      currMidpoint.x - prevMidpoint.x,
      currMidpoint.y - prevMidpoint.y,
      viewport
    );
  }
  const nextZoom = clampZoom(camera.zoom * scaleRatio);
  const worldX = (prevMidpoint.x - camera.panX) / camera.zoom;
  const worldY = (prevMidpoint.y - camera.panY) / camera.zoom;
  const nextPanX = currMidpoint.x - worldX * nextZoom;
  const nextPanY = currMidpoint.y - worldY * nextZoom;
  return clampCamera({ panX: nextPanX, panY: nextPanY, zoom: nextZoom }, viewport);
}

export function getVisibleWorldRect(
  camera: CanvasCamera,
  viewport: ViewportSize
): VisibleWorldRect {
  const left = (0 - camera.panX) / camera.zoom;
  const top = (0 - camera.panY) / camera.zoom;
  const width = viewport.width / camera.zoom;
  const height = viewport.height / camera.zoom;
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

export function clampNoteToWorldBounds(
  x: number,
  y: number,
  noteWidth: number = NOTE_CARD_WIDTH,
  noteHeight: number = NOTE_CARD_ESTIMATED_HEIGHT
): Point2D {
  const safeW = Number.isFinite(noteWidth) && noteWidth > 0 ? noteWidth : NOTE_CARD_WIDTH;
  const safeH =
    Number.isFinite(noteHeight) && noteHeight > 0 ? noteHeight : NOTE_CARD_ESTIMATED_HEIGHT;

  const maxX = Math.max(NOTE_LIMITS.coordinateMin, Math.floor(WORLD_WIDTH - safeW));
  const maxY = Math.max(NOTE_LIMITS.coordinateMin, Math.floor(WORLD_HEIGHT - safeH));

  const clampedX = Number.isFinite(x)
    ? Math.min(maxX, Math.max(NOTE_LIMITS.coordinateMin, Math.round(x)))
    : NOTE_LIMITS.coordinateMin;
  const clampedY = Number.isFinite(y)
    ? Math.min(maxY, Math.max(NOTE_LIMITS.coordinateMin, Math.round(y)))
    : NOTE_LIMITS.coordinateMin;

  return { x: clampedX, y: clampedY };
}

export function getVisibleSpawnPosition(
  existingNotes: readonly NoteDTO[],
  camera: CanvasCamera,
  viewport: ViewportSize,
  noteWidth: number = NOTE_CARD_WIDTH,
  noteHeight: number = NOTE_CARD_ESTIMATED_HEIGHT
): Point2D {
  const visible = getVisibleWorldRect(camera, viewport);
  const margin = 24;

  const minVisX = visible.left + margin;
  const maxVisX = visible.right - noteWidth - margin;
  const minVisY = visible.top + margin;
  const maxVisY = visible.bottom - noteHeight - margin;

  const baseCenterX = visible.left + (visible.width - noteWidth) / 2;
  const baseCenterY = visible.top + (visible.height - noteHeight) / 2;

  // Cascade slightly around the visible viewport center when notes already occupy that area
  const stepX = 28;
  const stepY = 24;
  const offsets: Point2D[] = [
    { x: 0, y: 0 },
    { x: stepX, y: stepY },
    { x: -stepX, y: stepY },
    { x: stepX * 2, y: stepY * 2 },
    { x: -stepX * 2, y: -stepY },
    { x: stepX, y: -stepY * 2 },
    { x: -stepX, y: -stepY * 2 },
  ];

  const isOccupied = (candidateX: number, candidateY: number) =>
    existingNotes.some(
      (n) => Math.abs(n.x - candidateX) < 20 && Math.abs(n.y - candidateY) < 20
    );

  const clampToVisibleAndWorld = (rawX: number, rawY: number): Point2D => {
    const xInVis =
      maxVisX >= minVisX
        ? Math.min(maxVisX, Math.max(minVisX, rawX))
        : baseCenterX;
    const yInVis =
      maxVisY >= minVisY
        ? Math.min(maxVisY, Math.max(minVisY, rawY))
        : baseCenterY;
    return clampNoteToWorldBounds(xInVis, yInVis, noteWidth, noteHeight);
  };

  for (let round = 0; round < 3; round += 1) {
    for (const offset of offsets) {
      const candidate = clampToVisibleAndWorld(
        baseCenterX + offset.x + round * 18,
        baseCenterY + offset.y + round * 18
      );
      if (!isOccupied(candidate.x, candidate.y)) {
        return candidate;
      }
    }
  }

  const fallbackIndex = existingNotes.length % 8;
  return clampToVisibleAndWorld(
    baseCenterX + (fallbackIndex - 3) * 20,
    baseCenterY + (fallbackIndex - 3) * 16
  );
}

export function getOffscreenNoteIdsForCamera(
  notes: readonly NoteDTO[],
  camera: CanvasCamera,
  viewport: ViewportSize
): string[] {
  if (viewport.width <= 0 || viewport.height <= 0) {
    return [];
  }
  const visible = getVisibleWorldRect(camera, viewport);
  const overlapThreshold = Math.min(48, Math.max(16, 48 / camera.zoom));

  return notes
    .filter((note) => {
      const { width, height } = getEffectiveNoteSize(note);
      const noteRight = note.x + width;
      const noteBottom = note.y + height;
      const horizontallyOutside =
        noteRight < visible.left + overlapThreshold ||
        note.x > visible.right - overlapThreshold;
      const verticallyOutside =
        noteBottom < visible.top + overlapThreshold ||
        note.y > visible.bottom - overlapThreshold;
      return horizontallyOutside || verticallyOutside;
    })
    .map((note) => note.id);
}

export function computeReachablePositionForCamera(
  note: NoteDTO,
  camera: CanvasCamera,
  viewport: ViewportSize,
  offsetIndex: number = 0
): Point2D {
  const visible = getVisibleWorldRect(camera, viewport);
  const { width, height } = getEffectiveNoteSize(note);
  const margin = 24;
  const minX = visible.left + margin;
  const maxX = visible.right - width - margin;
  const minY = visible.top + margin;
  const maxY = visible.bottom - height - margin;

  const targetX =
    maxX >= minX
      ? Math.min(maxX, Math.max(minX, note.x)) + offsetIndex * 20
      : visible.left + (visible.width - width) / 2;
  const targetY =
    maxY >= minY
      ? Math.min(maxY, Math.max(minY, note.y)) + offsetIndex * 20
      : visible.top + (visible.height - height) / 2;

  return clampNoteToWorldBounds(targetX, targetY, width, height);
}

export interface WorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes a bounded camera that reveals the given note rect inside the visible
 * viewport without mutating note coordinates or changing zoom. Returns the
 * original camera reference when no pan adjustment is needed.
 */
export function revealNoteInCamera(
  camera: CanvasCamera,
  viewport: ViewportSize,
  noteRect: WorldRect,
  screenMargin: number = 48
): CanvasCamera {
  if (viewport.width <= 0 || viewport.height <= 0) {
    return camera;
  }

  const visible = getVisibleWorldRect(camera, viewport);
  const safeWidth =
    Number.isFinite(noteRect.width) && noteRect.width > 0
      ? noteRect.width
      : NOTE_CARD_WIDTH;
  const safeHeight =
    Number.isFinite(noteRect.height) && noteRect.height > 0
      ? noteRect.height
      : NOTE_CARD_ESTIMATED_HEIGHT;

  const noteLeft = noteRect.x;
  const noteTop = noteRect.y;
  const noteRight = noteLeft + safeWidth;
  const noteBottom = noteTop + safeHeight;

  const marginScreenX = Math.min(screenMargin, viewport.width * 0.12);
  const marginScreenY = Math.min(screenMargin, viewport.height * 0.12);
  const marginWorldX = marginScreenX / camera.zoom;
  const marginWorldY = marginScreenY / camera.zoom;

  let nextPanX = camera.panX;
  const completelyOffX = noteRight <= visible.left || noteLeft >= visible.right;
  const widerThanView = safeWidth > visible.width - marginWorldX * 2;

  if (completelyOffX || widerThanView) {
    const noteCenterX = noteLeft + safeWidth / 2;
    nextPanX = viewport.width / 2 - noteCenterX * camera.zoom;
  } else if (noteLeft < visible.left + marginWorldX) {
    nextPanX = marginScreenX - noteLeft * camera.zoom;
  } else if (noteRight > visible.right - marginWorldX) {
    nextPanX = viewport.width - marginScreenX - noteRight * camera.zoom;
  }

  let nextPanY = camera.panY;
  const completelyOffY = noteBottom <= visible.top || noteTop >= visible.bottom;
  const tallerThanView = safeHeight > visible.height - marginWorldY * 2;

  if (completelyOffY || tallerThanView) {
    const noteCenterY = noteTop + safeHeight / 2;
    nextPanY = viewport.height / 2 - noteCenterY * camera.zoom;
  } else if (noteTop < visible.top + marginWorldY) {
    nextPanY = marginScreenY - noteTop * camera.zoom;
  } else if (noteBottom > visible.bottom - marginWorldY) {
    nextPanY = viewport.height - marginScreenY - noteBottom * camera.zoom;
  }

  const clamped = clampCamera(
    { panX: nextPanX, panY: nextPanY, zoom: camera.zoom },
    viewport
  );

  if (
    Math.abs(clamped.panX - camera.panX) < 0.5 &&
    Math.abs(clamped.panY - camera.panY) < 0.5
  ) {
    return camera;
  }

  return clamped;
}
