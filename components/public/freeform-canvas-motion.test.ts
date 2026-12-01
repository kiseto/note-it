import assert from "node:assert/strict";
import test from "node:test";
import {
  CANVAS_BEATS,
  CANVAS_LOOP_DURATION_S,
  CANVAS_PEAK_ZOOM_DESKTOP,
  CANVAS_PEAK_ZOOM_NARROW,
  CANVAS_WORLD_CENTER,
  CANVAS_ZOOM_WINDOW,
  computeCameraForAnchorZoom,
  computeWorldCenterFromCamera,
  computeZoomPercent,
  getCanvasBeatAtTime,
  planFreeformChoreography,
  pointInRect,
  rectsOverlap,
  worldLocalToScreen,
  type BoardGeometryInput,
  type Rect2D,
} from "./freeform-canvas-motion";

test("timeline beats span ~8-10s contiguously with minimal dead time and deterministic phase resolution", () => {
  assert.ok(
    CANVAS_LOOP_DURATION_S >= 8 && CANVAS_LOOP_DURATION_S <= 10,
    `Expected loop duration in [8, 10]s, got ${CANVAS_LOOP_DURATION_S}`
  );
  assert.equal(CANVAS_BEATS[0].start, 0);
  assert.equal(CANVAS_BEATS[CANVAS_BEATS.length - 1].end, CANVAS_LOOP_DURATION_S);

  for (let i = 1; i < CANVAS_BEATS.length; i++) {
    assert.equal(
      CANVAS_BEATS[i].start,
      CANVAS_BEATS[i - 1].end,
      `Beat ${CANVAS_BEATS[i].phase} must start immediately after ${CANVAS_BEATS[i - 1].phase}`
    );
    assert.ok(CANVAS_BEATS[i].end > CANVAS_BEATS[i].start);
  }

  const holdBeat = CANVAS_BEATS.find((beat) => beat.phase === "zoom-hold");
  assert.ok(holdBeat);
  const holdShare = (holdBeat.end - holdBeat.start) / CANVAS_LOOP_DURATION_S;
  assert.ok(holdShare < 0.08, `Expected minimal hold time, got ${(holdShare * 100).toFixed(1)}%`);

  assert.equal(getCanvasBeatAtTime(0.1).phase, "approach-note");
  assert.equal(getCanvasBeatAtTime(0.1).cursorMode, "pointer");
  assert.equal(getCanvasBeatAtTime(0.72).cursorMode, "grab");
  assert.equal(getCanvasBeatAtTime(0.95).phase, "grab-note");
  assert.equal(getCanvasBeatAtTime(0.95).cursorMode, "grabbing");
  assert.equal(getCanvasBeatAtTime(1.6).phase, "drag-note");
  assert.equal(getCanvasBeatAtTime(2.5).phase, "release-note");
  assert.equal(getCanvasBeatAtTime(3.0).phase, "approach-board");
  assert.equal(getCanvasBeatAtTime(3.55).phase, "grab-board");
  assert.equal(getCanvasBeatAtTime(4.2).phase, "pan-board");
  assert.equal(getCanvasBeatAtTime(5.5).phase, "approach-zoom");
  assert.equal(getCanvasBeatAtTime(6.3).phase, "zoom-in");
  assert.equal(getCanvasBeatAtTime(6.3).cursorMode, "zoom");
  assert.equal(getCanvasBeatAtTime(6.3).zoomDirection, "in");
  assert.equal(getCanvasBeatAtTime(7.1).phase, "zoom-hold");
  assert.equal(getCanvasBeatAtTime(7.7).phase, "zoom-out");
  assert.equal(getCanvasBeatAtTime(7.7).zoomDirection, "out");
  assert.equal(getCanvasBeatAtTime(8.7).phase, "reset");
  assert.equal(getCanvasBeatAtTime(8.7).cursorMode, "pointer");

  // Seamless wrap across cycle boundary
  assert.deepEqual(
    getCanvasBeatAtTime(CANVAS_LOOP_DURATION_S + 0.1),
    getCanvasBeatAtTime(0.1)
  );
  assert.equal(CANVAS_ZOOM_WINDOW.start, 5.8);
  assert.equal(CANVAS_ZOOM_WINDOW.end, 8.2);
});

test("cursor-anchored zoom pins the exact world point beneath the cursor across zoom levels", () => {
  const pan = { x: 84, y: -32 };
  const anchorScreen = { x: 512, y: 214 };
  const anchorLocal = { x: anchorScreen.x - pan.x, y: anchorScreen.y - pan.y };

  for (const zoom of [1, 1.08, 1.16, 1.22, 1.28, 1.4]) {
    const cam = computeCameraForAnchorZoom(anchorScreen, anchorLocal, zoom);
    const projected = worldLocalToScreen(anchorLocal, cam);
    assert.ok(
      Math.abs(projected.x - anchorScreen.x) < 1e-9,
      `X drift at zoom ${zoom}: ${projected.x} vs ${anchorScreen.x}`
    );
    assert.ok(
      Math.abs(projected.y - anchorScreen.y) < 1e-9,
      `Y drift at zoom ${zoom}: ${projected.y} vs ${anchorScreen.y}`
    );
  }

  // Returning zoom to 1 restores exact pre-zoom pan translation
  const restored = computeCameraForAnchorZoom(anchorScreen, anchorLocal, 1);
  assert.equal(restored.camX, pan.x);
  assert.equal(restored.camY, pan.y);
});

test("camera-to-HUD conversion keeps X/Y coordinates and zoom percentage strictly coherent", () => {
  const viewport = { width: 740, height: 440 };

  assert.deepEqual(
    computeWorldCenterFromCamera({ camX: 0, camY: 0, zoom: 1 }, viewport),
    { x: CANVAS_WORLD_CENTER, y: CANVAS_WORLD_CENTER }
  );
  assert.equal(computeZoomPercent(1), 100);
  assert.equal(computeZoomPercent(1.2749), 127);
  assert.equal(computeZoomPercent(1.275), 128);
  assert.equal(computeZoomPercent(1.2751), 128);
  assert.equal(computeZoomPercent(1.28), 128);

  // Panning the board right (+80) and up (-30) shifts viewport center left (-80) and down (+30)
  assert.deepEqual(
    computeWorldCenterFromCamera({ camX: 80, camY: -30, zoom: 1 }, viewport),
    { x: CANVAS_WORLD_CENTER - 80, y: CANVAS_WORLD_CENTER + 30 }
  );

  // Center-anchored zoom preserves (2048, 2048)
  const center = { x: viewport.width / 2, y: viewport.height / 2 };
  const centerZoomCam = computeCameraForAnchorZoom(center, center, 1.28);
  assert.deepEqual(computeWorldCenterFromCamera(centerZoomCam, viewport), {
    x: CANVAS_WORLD_CENTER,
    y: CANVAS_WORLD_CENTER,
  });

  // Off-center cursor-anchored zoom shifts viewport center smoothly toward the anchor side
  const offCenter = { x: 560, y: 180 };
  const offCenterZoomCam = computeCameraForAnchorZoom(offCenter, offCenter, 1.28);
  const shiftedCenter = computeWorldCenterFromCamera(offCenterZoomCam, viewport);
  assert.ok(shiftedCenter.x > CANVAS_WORLD_CENTER);
  assert.ok(shiftedCenter.y < CANVAS_WORLD_CENTER);
});

test("responsive choreography stays collision-free, locked to cursor, and inside board bounds from 320px to 1440px", () => {
  const breakpoints: Array<{ name: string; input: BoardGeometryInput; expectedZoom: number }> = [
    {
      name: "320px mobile",
      expectedZoom: CANVAS_PEAK_ZOOM_NARROW,
      input: {
        boardWidth: 288,
        boardHeight: 310,
        yellowRect: { left: 12, top: 14, width: 124, height: 88 },
        peachRect: { left: 150, top: 28, width: 126, height: 88 },
        sageRect: { left: 12, top: 192, width: 128, height: 66 },
        peachHeaderHeight: 26,
      },
    },
    {
      name: "640px sm",
      expectedZoom: CANVAS_PEAK_ZOOM_DESKTOP,
      input: {
        boardWidth: 592,
        boardHeight: 368,
        yellowRect: { left: 32, top: 28, width: 174, height: 106 },
        peachRect: { left: 372, top: 40, width: 184, height: 108 },
        sageRect: { left: 40, top: 230, width: 172, height: 74 },
        peachHeaderHeight: 28,
      },
    },
    {
      name: "768px md",
      expectedZoom: CANVAS_PEAK_ZOOM_DESKTOP,
      input: {
        boardWidth: 458,
        boardHeight: 388,
        yellowRect: { left: 24, top: 28, width: 160, height: 104 },
        peachRect: { left: 266, top: 40, width: 168, height: 104 },
        sageRect: { left: 28, top: 248, width: 160, height: 76 },
        peachHeaderHeight: 28,
      },
    },
    {
      name: "1024px lg",
      expectedZoom: CANVAS_PEAK_ZOOM_DESKTOP,
      input: {
        boardWidth: 650,
        boardHeight: 440,
        yellowRect: { left: 44, top: 36, width: 206, height: 118 },
        peachRect: { left: 388, top: 44, width: 214, height: 120 },
        sageRect: { left: 56, top: 284, width: 198, height: 84 },
        peachHeaderHeight: 30,
      },
    },
    {
      name: "1280px desktop",
      expectedZoom: CANVAS_PEAK_ZOOM_DESKTOP,
      input: {
        boardWidth: 739,
        boardHeight: 440,
        yellowRect: { left: 44, top: 36, width: 206, height: 118 },
        peachRect: { left: 477, top: 44, width: 214, height: 120 },
        sageRect: { left: 56, top: 284, width: 198, height: 84 },
        peachHeaderHeight: 30,
      },
    },
  ];

  for (const { name, input, expectedZoom } of breakpoints) {
    const plan = planFreeformChoreography(input);
    assert.equal(plan.peakZoom, expectedZoom, name);

    // Cursor lands cleanly on Peach's header bar
    assert.ok(
      plan.noteGrabPoint.x >= input.peachRect.left &&
        plan.noteGrabPoint.x <= input.peachRect.left + input.peachRect.width,
      `${name}: noteGrabPoint.x must land inside Peach header`
    );
    assert.ok(
      plan.noteGrabPoint.y >= input.peachRect.top &&
        plan.noteGrabPoint.y <= input.peachRect.top + input.peachHeaderHeight,
      `${name}: noteGrabPoint.y must land inside Peach header`
    );

    // Dragged Peach stays inside board bounds above HUD and never collides with Yellow or Sage
    const peachAtB: Rect2D = {
      left: input.peachRect.left + plan.dragDelta.x,
      top: input.peachRect.top + plan.dragDelta.y,
      width: input.peachRect.width,
      height: input.peachRect.height,
    };
    assert.ok(
      Math.hypot(plan.dragDelta.x, plan.dragDelta.y) >= 32,
      `${name}: drag displacement should be clearly visible`
    );
    assert.ok(peachAtB.left >= 0 && peachAtB.left + peachAtB.width <= input.boardWidth, name);
    assert.ok(peachAtB.top >= 0 && peachAtB.top + peachAtB.height <= input.boardHeight - 36, name);
    assert.equal(rectsOverlap(peachAtB, input.yellowRect), false, `${name}: Peach B overlaps Yellow`);
    assert.equal(rectsOverlap(peachAtB, input.sageRect), false, `${name}: Peach B overlaps Sage`);

    // Pan grab point is strictly on empty canvas (outside all three notes)
    assert.equal(pointInRect(plan.panGrabPoint, input.yellowRect, 2), false, `${name}: pan grab on Yellow`);
    assert.equal(pointInRect(plan.panGrabPoint, input.sageRect, 2), false, `${name}: pan grab on Sage`);
    assert.equal(pointInRect(plan.panGrabPoint, peachAtB, 2), false, `${name}: pan grab on Peach B`);

    // Exact cursor-to-note and cursor-to-board lock invariants
    assert.equal(plan.noteReleasePoint.x - plan.noteGrabPoint.x, plan.dragDelta.x, name);
    assert.equal(plan.noteReleasePoint.y - plan.noteGrabPoint.y, plan.dragDelta.y, name);
    assert.equal(plan.panReleasePoint.x - plan.panGrabPoint.x, plan.panDelta.x, name);
    assert.equal(plan.panReleasePoint.y - plan.panGrabPoint.y, plan.panDelta.y, name);

    // Seamless camera entry into cursor-anchored zoom
    const zoomEntryCam = computeCameraForAnchorZoom(
      plan.zoomAnchorScreen,
      plan.zoomAnchorLocal,
      1
    );
    assert.equal(zoomEntryCam.camX, plan.panDelta.x, name);
    assert.equal(zoomEntryCam.camY, plan.panDelta.y, name);

    const peakCam = computeCameraForAnchorZoom(
      plan.zoomAnchorScreen,
      plan.zoomAnchorLocal,
      plan.peakZoom
    );
    const bottomRight = {
      x: peachAtB.left + peachAtB.width,
      y: peachAtB.top + peachAtB.height,
    };
    for (const camera of [zoomEntryCam, peakCam]) {
      const corner = worldLocalToScreen(bottomRight, camera);
      assert.ok(
        corner.x <= input.boardWidth && corner.y <= input.boardHeight,
        `${name}: focal note must fit during pan and zoom (${corner.x}, ${corner.y})`
      );
    }
  }
});
