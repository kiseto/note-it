import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NoteDTO } from "./contracts/notes";
import {
  DEFAULT_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  WORLD_CENTER_X,
  WORLD_CENTER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  applyPinchGesture,
  clampCamera,
  clampNoteToWorldBounds,
  clampWorldPoint,
  computeReachablePositionForCamera,
  createCenteredCamera,
  getContextCreatePosition,
  getEffectiveNoteSize,
  getExpandNotePatch,
  getOffscreenNoteIdsForCamera,
  getViewportWorldCenter,
  getVisibleSpawnPosition,
  getVisibleWorldRect,
  panCameraBy,
  preserveCameraOnResize,
  revealNoteInCamera,
  screenToWorldPoint,
  zoomCameraAtPoint,
} from "./canvas-viewport";

function makeNote(overrides: Partial<NoteDTO> = {}): NoteDTO {
  return {
    id: overrides.id ?? "note-1",
    title: overrides.title ?? "Test",
    content: overrides.content ?? "",
    color: overrides.color ?? "yellow",
    status: overrides.status !== undefined ? overrides.status : null,
    priority: overrides.priority !== undefined ? overrides.priority : null,
    date: overrides.date !== undefined ? overrides.date : null,
    checklist: overrides.checklist ?? [],
    width: overrides.width !== undefined ? overrides.width : null,
    height: overrides.height !== undefined ? overrides.height : null,
    isMinimized: overrides.isMinimized ?? false,
    x: overrides.x ?? 2000,
    y: overrides.y ?? 2000,
    zIndex: overrides.zIndex ?? 1,
    createdAt: overrides.createdAt ?? "2026-11-24T00:00:00.000Z",
    updatedAt: overrides.updatedAt ?? "2026-11-24T00:00:00.000Z",
  };
}

describe("canvas-viewport finite 4096x4096 camera and bounds", () => {
  it("initializes fresh workspace centered at (2048, 2048) at 100% zoom", () => {
    const viewport = { width: 1280, height: 720 };
    const camera = createCenteredCamera(viewport);
    assert.equal(camera.zoom, DEFAULT_ZOOM);
    const center = getViewportWorldCenter(camera, viewport);
    assert.equal(Math.round(center.x), WORLD_CENTER_X);
    assert.equal(Math.round(center.y), WORLD_CENTER_Y);
  });

  it("bounds panning smoothly in all four directions to [0..4096]", () => {
    const viewport = { width: 1000, height: 600 };
    const start = createCenteredCamera(viewport);

    // Pan far toward top-left corner (positive screen delta)
    const topLeft = panCameraBy(start, 10_000, 10_000, viewport);
    assert.equal(topLeft.panX, 0);
    assert.equal(topLeft.panY, 0);

    // Pan far toward bottom-right corner (negative screen delta)
    const bottomRight = panCameraBy(start, -10_000, -10_000, viewport);
    assert.equal(bottomRight.panX, viewport.width - WORLD_WIDTH);
    assert.equal(bottomRight.panY, viewport.height - WORLD_HEIGHT);
  });

  it("keeps the anchored world point fixed during cursor zoom and midpoint pinch zoom", () => {
    const viewport = { width: 1200, height: 800 };
    const start = createCenteredCamera(viewport);
    const anchorX = 320;
    const anchorY = 240;

    const worldBefore = {
      x: (anchorX - start.panX) / start.zoom,
      y: (anchorY - start.panY) / start.zoom,
    };

    const zoomed = zoomCameraAtPoint(start, 1.5, anchorX, anchorY, viewport);
    assert.equal(zoomed.zoom, 1.5);
    const worldAfter = {
      x: (anchorX - zoomed.panX) / zoomed.zoom,
      y: (anchorY - zoomed.panY) / zoomed.zoom,
    };
    assert.ok(Math.abs(worldAfter.x - worldBefore.x) < 0.01);
    assert.ok(Math.abs(worldAfter.y - worldBefore.y) < 0.01);

    // Midpoint-anchored pinch zoom with simultaneous midpoint shift
    const prevMid = { x: 400, y: 300 };
    const currMid = { x: 440, y: 270 };
    const pinchWorldBefore = {
      x: (prevMid.x - start.panX) / start.zoom,
      y: (prevMid.y - start.panY) / start.zoom,
    };
    const pinched = applyPinchGesture(start, prevMid, currMid, 1.25, viewport);
    assert.equal(pinched.zoom, 1.25);
    const pinchWorldAfter = {
      x: (currMid.x - pinched.panX) / pinched.zoom,
      y: (currMid.y - pinched.panY) / pinched.zoom,
    };
    assert.ok(Math.abs(pinchWorldAfter.x - pinchWorldBefore.x) < 0.01);
    assert.ok(Math.abs(pinchWorldAfter.y - pinchWorldBefore.y) < 0.01);
  });

  it("clamps zoom to [MIN_ZOOM, MAX_ZOOM]", () => {
    const viewport = { width: 1200, height: 800 };
    const low = clampCamera({ panX: 0, panY: 0, zoom: 0.05 }, viewport);
    const high = clampCamera({ panX: 0, panY: 0, zoom: 9 }, viewport);
    assert.equal(low.zoom, MIN_ZOOM);
    assert.equal(high.zoom, MAX_ZOOM);
  });

  it("preserves world center and zoom across viewport resizes", () => {
    const prevViewport = { width: 1280, height: 720 };
    const nextViewport = { width: 390, height: 844 };
    const camera = createCenteredCamera(prevViewport, { x: 1620, y: 2310 }, 1.25);

    const resized = preserveCameraOnResize(camera, prevViewport, nextViewport);
    assert.equal(resized.zoom, 1.25);
    const nextCenter = getViewportWorldCenter(resized, nextViewport);
    assert.ok(Math.abs(nextCenter.x - 1620) < 1);
    assert.ok(Math.abs(nextCenter.y - 2310) < 1);
  });

  it("spawns new notes inside the visible viewport including narrow screens and panned/zoomed views", () => {
    const desktopViewport = { width: 1280, height: 720 };
    const pannedCamera = createCenteredCamera(desktopViewport, { x: 900, y: 3100 }, 1.25);
    const visible = getVisibleWorldRect(pannedCamera, desktopViewport);

    const pos = getVisibleSpawnPosition([], pannedCamera, desktopViewport);
    assert.ok(pos.x >= visible.left && pos.x + 280 <= visible.right);
    assert.ok(pos.y >= visible.top && pos.y + 250 <= visible.bottom);

    // Narrow mobile viewport (e.g. creating from List view)
    const mobileViewport = { width: 375, height: 667 };
    const mobileCamera = createCenteredCamera(mobileViewport);
    const mobileVisible = getVisibleWorldRect(mobileCamera, mobileViewport);
    const mobilePos = getVisibleSpawnPosition([], mobileCamera, mobileViewport);
    assert.ok(mobilePos.x >= mobileVisible.left && mobilePos.x + 280 <= mobileVisible.right);
    assert.ok(mobilePos.y >= mobileVisible.top && mobilePos.y + 250 <= mobileVisible.bottom);
  });

  it("clamps dragged notes to bounded world using actual note dimensions", () => {
    const clamped = clampNoteToWorldBounds(4096, 4096, 280, 340);
    assert.equal(clamped.x, 4096 - 280);
    assert.equal(clamped.y, 4096 - 340);

    const clampedLow = clampNoteToWorldBounds(-50, -120, 280, 340);
    assert.equal(clampedLow.x, 0);
    assert.equal(clampedLow.y, 0);
  });

  it("detects off-screen notes relative to camera and brings them into the visible viewport", () => {
    const viewport = { width: 1200, height: 700 };
    const camera = createCenteredCamera(viewport);
    const visibleNote = makeNote({ id: "vis", x: 1950, y: 1950 });
    const legacyEdgeNote = makeNote({ id: "edge", x: 4096, y: 4096 });

    const offscreen = getOffscreenNoteIdsForCamera(
      [visibleNote, legacyEdgeNote],
      camera,
      viewport
    );
    assert.deepEqual(offscreen, ["edge"]);

    const reachable = computeReachablePositionForCamera(legacyEdgeNote, camera, viewport, 0);
    const rect = getVisibleWorldRect(camera, viewport);
    assert.ok(reachable.x >= rect.left && reachable.x + 280 <= rect.right);
    assert.ok(reachable.y >= rect.top && reachable.y + 250 <= rect.bottom);
  });

  it("reveals off-screen focused notes via bounded camera pan while leaving visible notes untouched", () => {
    const viewport = { width: 1280, height: 800 };
    const centered = createCenteredCamera(viewport);

    // Already comfortably visible note should not shift camera
    const visibleNote = { x: 1920, y: 1920, width: 280, height: 250 };
    const unchanged = revealNoteInCamera(centered, viewport, visibleNote);
    assert.strictEqual(unchanged, centered);

    // Off-screen note at (3600, 3600) should pan camera to bring note fully inside viewport
    const offscreenNote = { x: 3600, y: 3600, width: 280, height: 250 };
    const revealed = revealNoteInCamera(centered, viewport, offscreenNote);
    assert.equal(revealed.zoom, centered.zoom);
    const visRect = getVisibleWorldRect(revealed, viewport);
    assert.ok(offscreenNote.x >= visRect.left);
    assert.ok(offscreenNote.x + offscreenNote.width <= visRect.right);
    assert.ok(offscreenNote.y >= visRect.top);
    assert.ok(offscreenNote.y + offscreenNote.height <= visRect.bottom);

    // Calling reveal again once visible is a no-op
    assert.strictEqual(revealNoteInCamera(revealed, viewport, offscreenNote), revealed);

    // Works at zoomed-in viewports too
    const zoomed = createCenteredCamera(viewport, { x: WORLD_CENTER_X, y: WORLD_CENTER_Y }, 1.5);
    const revealedZoomed = revealNoteInCamera(zoomed, viewport, offscreenNote);
    assert.equal(revealedZoomed.zoom, 1.5);
    const zoomedRect = getVisibleWorldRect(revealedZoomed, viewport);
    assert.ok(offscreenNote.x >= zoomedRect.left);
    assert.ok(offscreenNote.x + offscreenNote.width <= zoomedRect.right);
    assert.ok(offscreenNote.y >= zoomedRect.top);
    assert.ok(offscreenNote.y + offscreenNote.height <= zoomedRect.bottom);
  });

  it("converts screen coordinates to clamped world coordinates and contextual note spawn positions across zoom and pan", () => {
    const viewport = { width: 1200, height: 800 };

    for (const zoom of [0.5, 1, 1.5, 2]) {
      const camera = createCenteredCamera(viewport, { x: 1600, y: 2400 }, zoom);
      const centerScreen = { x: viewport.width / 2, y: viewport.height / 2 };
      const centerWorld = clampWorldPoint(screenToWorldPoint(centerScreen, camera));
      assert.equal(centerWorld.x, 1600);
      assert.equal(centerWorld.y, 2400);

      const offsetScreen = { x: centerScreen.x + 150, y: centerScreen.y - 90 };
      const expectedWorld = clampWorldPoint({
        x: 1600 + 150 / zoom,
        y: 2400 - 90 / zoom,
      });
      assert.deepEqual(clampWorldPoint(screenToWorldPoint(offsetScreen, camera)), expectedWorld);
      assert.deepEqual(getContextCreatePosition(offsetScreen, camera), expectedWorld);
    }

    // Edge clamping near top-left and bottom-right of the 4096x4096 world
    const topLeftCam = clampCamera({ panX: 0, panY: 0, zoom: 1 }, viewport);
    assert.deepEqual(clampWorldPoint(screenToWorldPoint({ x: -25, y: -40 }, topLeftCam)), {
      x: 0,
      y: 0,
    });
    assert.deepEqual(getContextCreatePosition({ x: -25, y: -40 }, topLeftCam), { x: 0, y: 0 });

    const bottomRightCam = panCameraBy(topLeftCam, -10_000, -10_000, viewport);
    const farEdgeScreen = { x: viewport.width - 10, y: viewport.height - 10 };
    assert.deepEqual(clampWorldPoint(screenToWorldPoint(farEdgeScreen, bottomRightCam)), {
      x: WORLD_WIDTH - 10,
      y: WORLD_HEIGHT - 10,
    });
    assert.deepEqual(getContextCreatePosition(farEdgeScreen, bottomRightCam, 280, 250), {
      x: WORLD_WIDTH - 280,
      y: WORLD_HEIGHT - 250,
    });
  });

  it("uses effective note dimensions (custom width/height and minimized height) for offscreen detection, reachability, and reveal", () => {
    assert.deepEqual(getEffectiveNoteSize(makeNote()), { width: 280, height: 250 });
    assert.deepEqual(
      getEffectiveNoteSize(makeNote({ width: 520, height: 480, isMinimized: false })),
      { width: 520, height: 480 }
    );
    assert.deepEqual(
      getEffectiveNoteSize(makeNote({ width: 520, height: 480, isMinimized: true })),
      { width: 520, height: 40 }
    );

    const viewport = { width: 1200, height: 700 };
    const camera = createCenteredCamera(viewport);
    const visible = getVisibleWorldRect(camera, viewport);

    // Wide note anchored to the left of the viewport so only its right edge extends inside
    const wideNote = makeNote({
      id: "wide",
      x: Math.round(visible.left - 350),
      y: 1950,
      width: 520,
      height: 300,
    });
    // Default 280px note at the same x would be offscreen, but 520px wide note overlaps by 170px -> NOT offscreen
    const narrowNote = makeNote({
      id: "narrow",
      x: Math.round(visible.left - 350),
      y: 1950,
      width: null,
      height: null,
    });
    assert.deepEqual(
      getOffscreenNoteIdsForCamera([wideNote, narrowNote], camera, viewport),
      ["narrow"]
    );

    // Minimized note positioned just above visible top: an expanded 250px card would overlap,
    // but a 40px minimized header sits completely above the viewport -> detected as offscreen.
    const minimizedAbove = makeNote({
      id: "min-above",
      x: 1950,
      y: Math.round(visible.top - 80),
      width: 300,
      height: 400,
      isMinimized: true,
    });
    const expandedAbove = makeNote({
      id: "exp-above",
      x: 1950,
      y: Math.round(visible.top - 80),
      width: 300,
      height: 400,
      isMinimized: false,
    });
    assert.deepEqual(
      getOffscreenNoteIdsForCamera([minimizedAbove, expandedAbove], camera, viewport),
      ["min-above"]
    );

    // Reachable position keeps wide/tall note fully inside visible viewport bounds
    const offscreenLarge = makeNote({
      id: "large-edge",
      x: 4096,
      y: 4096,
      width: 600,
      height: 500,
    });
    const reachableLarge = computeReachablePositionForCamera(
      offscreenLarge,
      camera,
      viewport,
      0
    );
    assert.ok(reachableLarge.x >= visible.left);
    assert.ok(reachableLarge.x + 600 <= visible.right);
    assert.ok(reachableLarge.y >= visible.top);
    assert.ok(reachableLarge.y + 500 <= visible.bottom);

    // Reveal pans camera cleanly for a tall custom-sized offscreen note
    const tallOffscreen = makeNote({
      id: "tall-off",
      x: 3400,
      y: 3300,
      width: 500,
      height: 520,
    });
    const effective = getEffectiveNoteSize(tallOffscreen);
    const revealed = revealNoteInCamera(camera, viewport, {
      x: tallOffscreen.x,
      y: tallOffscreen.y,
      width: effective.width,
      height: effective.height,
    });
    const revRect = getVisibleWorldRect(revealed, viewport);
    assert.ok(tallOffscreen.x >= revRect.left);
    assert.ok(tallOffscreen.x + effective.width <= revRect.right);
    assert.ok(tallOffscreen.y >= revRect.top);
    assert.ok(tallOffscreen.y + effective.height <= revRect.bottom);

    // Expanding at the bottom/right world edge clamps (x, y) so body & resize handle stay reachable
    const bottomMinimized = makeNote({
      id: "bottom-min",
      x: 1800,
      y: 4054,
      width: 240,
      height: 200,
      isMinimized: true,
    });
    assert.deepEqual(getExpandNotePatch(bottomMinimized), {
      isMinimized: false,
      x: 1800,
      y: 3896,
    });
    const centeredMinimized = makeNote({
      id: "center-min",
      x: 1800,
      y: 1900,
      width: 240,
      height: 200,
      isMinimized: true,
    });
    assert.deepEqual(getExpandNotePatch(centeredMinimized), {
      isMinimized: false,
    });
  });
});
