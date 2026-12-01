import assert from "node:assert/strict";
import test from "node:test";
import {
  FINAL_YELLOW_BODY,
  INITIAL_YELLOW_BODY,
  LIST_NOTE_IDS,
  LIST_VIEW_BEATS,
  LIST_VIEW_KEY_TIMES,
  LIST_VIEW_LOOP_DURATION_S,
  TYPED_YELLOW_SUFFIX,
  getListViewBeatAtTime,
  getTypedBodyAtProgress,
  interpolateRect,
  planListViewChoreography,
  rectsOverlap,
  type ListBoardGeometryInput,
} from "./list-view-motion";

test("List View timeline beats span ~9-11s contiguously with deterministic phase, view, focus, and status resolution", () => {
  assert.ok(
    LIST_VIEW_LOOP_DURATION_S >= 9 && LIST_VIEW_LOOP_DURATION_S <= 11,
    `Expected loop duration in [9, 11]s, got ${LIST_VIEW_LOOP_DURATION_S}`
  );
  assert.equal(LIST_VIEW_BEATS[0].start, 0);
  assert.equal(
    LIST_VIEW_BEATS[LIST_VIEW_BEATS.length - 1].end,
    LIST_VIEW_LOOP_DURATION_S
  );

  for (let i = 1; i < LIST_VIEW_BEATS.length; i++) {
    assert.equal(
      LIST_VIEW_BEATS[i].start,
      LIST_VIEW_BEATS[i - 1].end,
      `Beat ${LIST_VIEW_BEATS[i].phase} must start immediately after ${LIST_VIEW_BEATS[i - 1].phase}`
    );
    assert.ok(LIST_VIEW_BEATS[i].end > LIST_VIEW_BEATS[i].start);
  }

  // Starts in Canvas with To do and unedited state
  const start = getListViewBeatAtTime(0.1);
  assert.equal(start.phase, "canvas-rest");
  assert.equal(start.activeView, "canvas");
  assert.equal(start.cursorMode, "pointer");
  assert.equal(start.fieldFocused, false);
  assert.equal(start.yellowStatus, "todo");

  // Switches to List on List tab click and morphs notes
  assert.equal(getListViewBeatAtTime(1.15).activeView, "canvas");
  assert.equal(getListViewBeatAtTime(1.25).activeView, "list");
  assert.equal(getListViewBeatAtTime(1.8).phase, "morph-to-list");
  assert.equal(getListViewBeatAtTime(1.8).activeView, "list");

  // Field focus, text cursor, and typing caret
  const typing = getListViewBeatAtTime(3.6);
  assert.equal(typing.phase, "type-edit");
  assert.equal(typing.activeView, "list");
  assert.equal(typing.cursorMode, "text");
  assert.equal(typing.fieldFocused, true);
  assert.equal(typing.caretVisible, true);
  assert.equal(typing.yellowStatus, "todo");

  // A single badge click cycles the status, just as the workspace does.
  assert.equal(getListViewBeatAtTime(5.16).yellowStatus, "todo");
  const clickedStatus = getListViewBeatAtTime(5.3);
  assert.equal(clickedStatus.phase, "click-status");
  assert.equal(clickedStatus.fieldFocused, false);
  assert.equal(clickedStatus.cursorMode, "pointer");
  assert.equal(clickedStatus.yellowStatus, "in_progress");

  // Switches back to Canvas while preserving edited text & In progress status
  const morphBack = getListViewBeatAtTime(7.2);
  assert.equal(morphBack.phase, "morph-to-canvas");
  assert.equal(morphBack.activeView, "canvas");
  assert.equal(morphBack.yellowStatus, "in_progress");
  assert.equal(morphBack.editedTextActive, true);

  const hold = getListViewBeatAtTime(8.2);
  assert.equal(hold.phase, "canvas-hold");
  assert.equal(hold.activeView, "canvas");
  assert.equal(hold.yellowStatus, "in_progress");
  assert.equal(hold.editedTextActive, true);

  // Synthetic data resets cleanly only after resetDataSwap during reset-data
  const beforeSwap = getListViewBeatAtTime(LIST_VIEW_KEY_TIMES.resetDataSwap - 0.05);
  assert.equal(beforeSwap.phase, "reset-data");
  assert.equal(beforeSwap.yellowStatus, "in_progress");
  assert.equal(beforeSwap.editedTextActive, true);

  const afterSwap = getListViewBeatAtTime(LIST_VIEW_KEY_TIMES.resetDataSwap + 0.05);
  assert.equal(afterSwap.phase, "reset-data");
  assert.equal(afterSwap.yellowStatus, "todo");
  assert.equal(afterSwap.editedTextActive, false);

  // Seamless wrap across cycle boundary
  assert.deepEqual(
    getListViewBeatAtTime(LIST_VIEW_LOOP_DURATION_S + 0.1),
    getListViewBeatAtTime(0.1)
  );
});

test("typing cadence progresses monotonically from initial body to final edited string", () => {
  assert.equal(getTypedBodyAtProgress(0), INITIAL_YELLOW_BODY);
  assert.equal(getTypedBodyAtProgress(-0.2), INITIAL_YELLOW_BODY);
  assert.equal(getTypedBodyAtProgress(1), FINAL_YELLOW_BODY);
  assert.equal(getTypedBodyAtProgress(1.2), FINAL_YELLOW_BODY);

  let prevLen = INITIAL_YELLOW_BODY.length;
  const distinctLengths = new Set<number>();
  for (let step = 0; step <= 100; step++) {
    const text = getTypedBodyAtProgress(step / 100);
    assert.ok(
      FINAL_YELLOW_BODY.startsWith(text),
      `Intermediate text "${text}" must be a prefix of "${FINAL_YELLOW_BODY}"`
    );
    assert.ok(text.length >= prevLen, "Typing progress must be monotonic");
    prevLen = text.length;
    distinctLengths.add(text.length);
  }
  assert.equal(
    distinctLengths.size,
    TYPED_YELLOW_SUFFIX.length + 1,
    "Expected every character step to be reachable across [0, 1]"
  );
});

test("FLIP rect interpolation preserves exact endpoints and continuous intermediate geometry", () => {
  const from = { left: 43, top: 32, width: 214, height: 120 };
  const to = { left: 80, top: 44, width: 579, height: 86 };

  assert.deepEqual(interpolateRect(from, to, 0), from);
  assert.deepEqual(interpolateRect(from, to, 1), to);

  const mid = interpolateRect(from, to, 0.5);
  assert.equal(mid.left, (from.left + to.left) / 2);
  assert.equal(mid.top, (from.top + to.top) / 2);
  assert.equal(mid.width, (from.width + to.width) / 2);
  assert.equal(mid.height, (from.height + to.height) / 2);
});

test("responsive Canvas and List geometry stays collision-free and strictly inside bounds across 320px to 1440px", () => {
  const cases: Array<{ name: string; input: ListBoardGeometryInput }> = [
    {
      name: "320px mobile",
      input: {
        boardWidth: 288,
        boardHeight: 310,
        surfaceOffsetTop: 40,
        surfaceWidth: 288,
        surfaceHeight: 270,
        listRects: {
          yellow: { left: 12, top: 14, width: 264, height: 74 },
          peach: { left: 12, top: 96, width: 264, height: 74 },
          sage: { left: 12, top: 178, width: 264, height: 74 },
        },
        canvasTabCenter: { x: 184, y: 20 },
        listTabCenter: { x: 244, y: 20 },
        yellowFieldClickPoint: { x: 102, y: 106 },
        yellowStatusPillRect: { left: 208, top: 20, width: 58, height: 18 },
      },
    },
    {
      name: "390px mobile",
      input: {
        boardWidth: 358,
        boardHeight: 310,
        surfaceOffsetTop: 40,
        surfaceWidth: 358,
        surfaceHeight: 270,
        listRects: {
          yellow: { left: 14, top: 14, width: 330, height: 74 },
          peach: { left: 14, top: 96, width: 330, height: 74 },
          sage: { left: 14, top: 178, width: 330, height: 74 },
        },
        canvasTabCenter: { x: 254, y: 20 },
        listTabCenter: { x: 314, y: 20 },
        yellowFieldClickPoint: { x: 112, y: 106 },
        yellowStatusPillRect: { left: 276, top: 20, width: 58, height: 18 },
      },
    },
    {
      name: "640px sm",
      input: {
        boardWidth: 592,
        boardHeight: 368,
        surfaceOffsetTop: 44,
        surfaceWidth: 592,
        surfaceHeight: 324,
        listRects: {
          yellow: { left: 24, top: 26, width: 544, height: 82 },
          peach: { left: 24, top: 120, width: 544, height: 82 },
          sage: { left: 24, top: 214, width: 544, height: 82 },
        },
        canvasTabCenter: { x: 472, y: 22 },
        listTabCenter: { x: 542, y: 22 },
        yellowFieldClickPoint: { x: 126, y: 130 },
        yellowStatusPillRect: { left: 496, top: 34, width: 60, height: 20 },
      },
    },
    {
      name: "768px md",
      input: {
        boardWidth: 458,
        boardHeight: 388,
        surfaceOffsetTop: 44,
        surfaceWidth: 458,
        surfaceHeight: 344,
        listRects: {
          yellow: { left: 20, top: 34, width: 418, height: 84 },
          peach: { left: 20, top: 130, width: 418, height: 84 },
          sage: { left: 20, top: 226, width: 418, height: 84 },
        },
        canvasTabCenter: { x: 340, y: 22 },
        listTabCenter: { x: 408, y: 22 },
        yellowFieldClickPoint: { x: 118, y: 140 },
        yellowStatusPillRect: { left: 368, top: 42, width: 60, height: 20 },
      },
    },
    {
      name: "1024px lg",
      input: {
        boardWidth: 650,
        boardHeight: 440,
        surfaceOffsetTop: 44,
        surfaceWidth: 650,
        surfaceHeight: 396,
        listRects: {
          yellow: { left: 35, top: 48, width: 580, height: 90 },
          peach: { left: 35, top: 152, width: 580, height: 90 },
          sage: { left: 35, top: 256, width: 580, height: 90 },
        },
        canvasTabCenter: { x: 526, y: 22 },
        listTabCenter: { x: 598, y: 22 },
        yellowFieldClickPoint: { x: 140, y: 162 },
        yellowStatusPillRect: { left: 540, top: 56, width: 62, height: 20 },
      },
    },
    {
      name: "1280px/1440px desktop",
      input: {
        boardWidth: 739,
        boardHeight: 440,
        surfaceOffsetTop: 44,
        surfaceWidth: 739,
        surfaceHeight: 396,
        listRects: {
          yellow: { left: 80, top: 48, width: 579, height: 90 },
          peach: { left: 80, top: 152, width: 579, height: 90 },
          sage: { left: 80, top: 256, width: 579, height: 90 },
        },
        canvasTabCenter: { x: 615, y: 22 },
        listTabCenter: { x: 687, y: 22 },
        yellowFieldClickPoint: { x: 184, y: 162 },
        yellowStatusPillRect: { left: 584, top: 56, width: 62, height: 20 },
      },
    },
  ];

  for (const { name, input } of cases) {
    const plan = planListViewChoreography(input);
    const { yellow, peach, sage } = plan.canvasRects;

    for (const id of LIST_NOTE_IDS) {
      const rect = plan.canvasRects[id];
      assert.ok(
        rect.left >= 0 &&
          rect.top >= 0 &&
          rect.left + rect.width <= input.surfaceWidth &&
          rect.top + rect.height <= input.surfaceHeight,
        `${name}: Canvas ${id} out of surface bounds: ${JSON.stringify(rect)}`
      );
      assert.ok(
        plan.listRects[id].width > rect.width,
        `${name}: List row ${id} should expand wider than Canvas card`
      );
    }

    assert.equal(rectsOverlap(yellow, peach, 4), false, `${name}: yellow overlaps peach`);
    assert.equal(rectsOverlap(yellow, sage, 4), false, `${name}: yellow overlaps sage`);
    assert.equal(rectsOverlap(peach, sage, 4), false, `${name}: peach overlaps sage`);

    const pill = input.yellowStatusPillRect;
    assert.ok(
      plan.statusPillPoint.x >= pill.left &&
        plan.statusPillPoint.x <= pill.left + pill.width &&
        plan.statusPillPoint.y >= input.surfaceOffsetTop + pill.top &&
        plan.statusPillPoint.y <= input.surfaceOffsetTop + pill.top + pill.height,
      `${name}: the cursor must click inside the status pill`
    );

    // Every pointer target stays strictly inside the board
    for (const [label, pt] of Object.entries({
      cursorRest: plan.cursorRest,
      listTabPoint: plan.listTabPoint,
      canvasTabPoint: plan.canvasTabPoint,
      fieldClickPoint: plan.fieldClickPoint,
      statusPillPoint: plan.statusPillPoint,
    })) {
      assert.ok(
        pt.x >= 0 && pt.x <= input.boardWidth && pt.y >= 0 && pt.y <= input.boardHeight,
        `${name}: ${label} out of board bounds: ${JSON.stringify(pt)}`
      );
    }
  }
});
