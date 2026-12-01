/**
 * Pure geometry, typing cadence, state derivation, and timeline pacing helpers
 * for the landing page combined Autosave & Backup demonstration. Kept DOM- and
 * React-free so unit tests can directly verify timeline contiguity (13–15s),
 * progressive typing, autosave status progression, simulated browser reload,
 * export/download-started identity, separate fresh workspace transition,
 * restore preview counts (3/3/0/0), exact original coordinate restoration,
 * responsive non-overlap framing, and pointer containment.
 */

export const AUTOSAVE_BACKUP_LOOP_DURATION_S = 14.4;

export const AUTOSAVE_NOTE_IDS = ["yellow", "peach", "sage"] as const;
export type AutosaveNoteId = (typeof AUTOSAVE_NOTE_IDS)[number];

export const SYNTHETIC_BACKUP_FILENAME = "note-it-backup-2026-12-02.json";
export const SYNTHETIC_BACKUP_SIZE_LABEL = "1.2 KB";

export const INITIAL_YELLOW_BODY = "Pack notes";
export const TYPED_REMINDER_SUFFIX = " + call Alex";
export const FINAL_YELLOW_BODY = `${INITIAL_YELLOW_BODY}${TYPED_REMINDER_SUFFIX}`;

export const RESTORE_PREVIEW_COUNTS = {
  inBackup: 3,
  toAdd: 3,
  alreadySaved: 0,
  conflicts: 0,
} as const;

export const SYNTHETIC_NOTES = {
  yellow: {
    id: "yellow",
    title: "Sprint checklist",
    initialBody: INITIAL_YELLOW_BODY,
    finalBody: FINAL_YELLOW_BODY,
    status: "todo" as const,
    statusLabel: "To do",
  },
  peach: {
    id: "peach",
    title: "Studio layout",
    body: "Order desk lamp",
    status: "in_progress" as const,
    statusLabel: "In progress",
  },
  sage: {
    id: "sage",
    title: "Reading list",
    body: "Return library book",
    status: "done" as const,
    statusLabel: "Done",
  },
} as const;

export type AutosaveBackupPhase =
  | "static"
  | "canvas-rest"
  | "approach-note"
  | "focus-note"
  | "type-reminder"
  | "autosave-confirm"
  | "approach-reload"
  | "click-reload"
  | "browser-reload"
  | "approach-backup-export"
  | "click-backup-export"
  | "approach-download"
  | "click-download"
  | "switch-fresh-workspace"
  | "approach-backup-restore"
  | "click-backup-restore"
  | "approach-choose-file"
  | "select-backup-file"
  | "approach-confirm-restore"
  | "confirm-restore"
  | "restored-hold"
  | "reset-loop";

export type AutosaveCursorMode = "hidden" | "pointer" | "text";
export type WorkspaceSaveIndicator = "idle" | "saving" | "saved" | "restored";
export type WorkspaceContextKind = "current" | "fresh";
export type BackupDialogView =
  | "closed"
  | "export"
  | "export-started"
  | "restore-idle"
  | "restore-preview"
  | "restore-done";

export interface AutosaveBackupBeatWindow {
  phase: Exclude<AutosaveBackupPhase, "static">;
  start: number;
  end: number;
}

/**
 * Contiguous 14.4s single-timeline beats:
 * 3 canvas notes -> click editable text & type reminder -> Saving… -> Saved ->
 * simulated browser refresh preserving exact note data & coordinates ->
 * click workspace Backup -> Backup & restore dialog -> click Download backup ->
 * Download started + emerging JSON file -> contextual transition to separate
 * fresh empty workspace (0 notes, no deletion) -> reopen Backup & restore ->
 * Choose backup file -> select same JSON -> preview (3 / 3 / 0 / 0) ->
 * Confirm restore -> 3 notes animate back to original coordinates with reminder
 * & restored feedback -> brief hold -> seamless zero-jump loop reset.
 */
export const AUTOSAVE_BACKUP_BEATS: readonly AutosaveBackupBeatWindow[] = [
  { phase: "canvas-rest", start: 0.0, end: 0.4 },
  { phase: "approach-note", start: 0.4, end: 0.95 },
  { phase: "focus-note", start: 0.95, end: 1.2 },
  { phase: "type-reminder", start: 1.2, end: 2.35 },
  { phase: "autosave-confirm", start: 2.35, end: 3.15 },
  { phase: "approach-reload", start: 3.15, end: 3.7 },
  { phase: "click-reload", start: 3.7, end: 3.95 },
  { phase: "browser-reload", start: 3.95, end: 4.95 },
  { phase: "approach-backup-export", start: 4.95, end: 5.45 },
  { phase: "click-backup-export", start: 5.45, end: 5.7 },
  { phase: "approach-download", start: 5.7, end: 6.15 },
  { phase: "click-download", start: 6.15, end: 7.35 },
  { phase: "switch-fresh-workspace", start: 7.35, end: 8.55 },
  { phase: "approach-backup-restore", start: 8.55, end: 9.05 },
  { phase: "click-backup-restore", start: 9.05, end: 9.3 },
  { phase: "approach-choose-file", start: 9.3, end: 9.75 },
  { phase: "select-backup-file", start: 9.75, end: 10.95 },
  { phase: "approach-confirm-restore", start: 10.95, end: 11.55 },
  { phase: "confirm-restore", start: 11.55, end: 12.6 },
  { phase: "restored-hold", start: 12.6, end: 13.65 },
  { phase: "reset-loop", start: 13.65, end: AUTOSAVE_BACKUP_LOOP_DURATION_S },
] as const;

export const AUTOSAVE_BACKUP_KEY_TIMES = {
  fieldFocused: 1.04,
  savingStart: 1.32,
  savedConfirmed: 2.6,
  reloadStart: 3.95,
  reloadMidpoint: 4.35,
  reloadDone: 4.72,
  exportDialogOpen: 5.56,
  downloadStarted: 6.26,
  exportDialogClose: 7.35,
  freshWorkspaceSwap: 7.82,
  restoreDialogOpen: 9.16,
  filePickerOpen: 9.86,
  filePickerClick: 10.28,
  restorePreviewReady: 10.42,
  confirmRestoreClick: 11.55,
  restoreConfirmed: 11.66,
  restoreDialogClose: 11.96,
  notesRestoredSettled: 12.52,
  resetDataSwap: 14.02,
} as const;

/**
 * Monotonic normalized keystroke timings for " + call Alex" (12 characters),
 * creating a natural typing cadence across spaces and word starts.
 */
const TYPING_CHAR_THRESHOLDS: readonly number[] = [
  0.05, // " "
  0.14, // "+"
  0.22, // " "
  0.32, // "c"
  0.4, // "a"
  0.48, // "l"
  0.56, // "l"
  0.64, // " "
  0.74, // "A"
  0.82, // "l"
  0.9, // "e"
  0.96, // "x"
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

export interface AutosaveBackupGeometryInput {
  boardWidth: number;
  boardHeight: number;
  surfaceOffsetTop: number;
  surfaceWidth: number;
  surfaceHeight: number;
  reloadButtonPoint: Point2D;
  backupButtonPoint: Point2D;
  downloadButtonPoint: Point2D;
  chooseFileButtonPoint: Point2D;
  filePickerRowPoint: Point2D;
  confirmRestoreButtonPoint: Point2D;
  downloadTrayPoint: Point2D;
}

export interface AutosaveBackupChoreographyPlan {
  noteRects: Record<AutosaveNoteId, Rect2D>;
  restoreOriginPoint: Point2D;
  cursorRest: Point2D;
  reloadButtonPoint: Point2D;
  backupButtonPoint: Point2D;
  downloadButtonPoint: Point2D;
  chooseFileButtonPoint: Point2D;
  filePickerRowPoint: Point2D;
  confirmRestoreButtonPoint: Point2D;
  downloadTrayPoint: Point2D;
}

export interface AutosaveBackupBeatSnapshot {
  phase: Exclude<AutosaveBackupPhase, "static">;
  cursorMode: Exclude<AutosaveCursorMode, "hidden">;
  fieldFocused: boolean;
  caretVisible: boolean;
  editedTextActive: boolean;
  saveStatus: WorkspaceSaveIndicator;
  workspaceContext: WorkspaceContextKind;
  noteCount: 0 | 3;
  dialogView: BackupDialogView;
  filePickerVisible: boolean;
  downloadChipVisible: boolean;
  emptyStateVisible: boolean;
  notesPresent: boolean;
  reloadingActive: boolean;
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
 * Resolves the typed Yellow note body string for a normalized progress value
 * in `[0, 1]` during the reminder typing beat.
 */
export function getTypedReminderAtProgress(progress: number): string {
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
  return `${INITIAL_YELLOW_BODY}${TYPED_REMINDER_SUFFIX.slice(0, count)}`;
}

/**
 * Deterministically resolves the active phase, cursor glyph, field focus/caret,
 * autosave status, workspace context, dialog mode, file picker, and note presence
 * for any timestamp in `[0, AUTOSAVE_BACKUP_LOOP_DURATION_S]`.
 */
export function getAutosaveBackupBeatAtTime(
  timeSeconds: number
): AutosaveBackupBeatSnapshot {
  const wrapped =
    ((timeSeconds % AUTOSAVE_BACKUP_LOOP_DURATION_S) +
      AUTOSAVE_BACKUP_LOOP_DURATION_S) %
    AUTOSAVE_BACKUP_LOOP_DURATION_S;

  let phase: Exclude<AutosaveBackupPhase, "static"> = "reset-loop";
  for (const beat of AUTOSAVE_BACKUP_BEATS) {
    if (wrapped >= beat.start && wrapped < beat.end) {
      phase = beat.phase;
      break;
    }
  }

  const K = AUTOSAVE_BACKUP_KEY_TIMES;

  const cursorMode: Exclude<AutosaveCursorMode, "hidden"> =
    wrapped >= 0.78 && wrapped < 2.42 ? "text" : "pointer";

  const fieldFocused = wrapped >= K.fieldFocused && wrapped < 2.35;
  const caretVisible = fieldFocused;
  const editedTextActive = wrapped < K.resetDataSwap;

  const workspaceContext: WorkspaceContextKind =
    wrapped >= K.freshWorkspaceSwap && wrapped < K.resetDataSwap
      ? "fresh"
      : "current";

  const emptyStateVisible =
    wrapped >= K.freshWorkspaceSwap && wrapped < K.restoreDialogClose;

  const notesPresent = !emptyStateVisible;
  const noteCount: 0 | 3 = notesPresent ? 3 : 0;

  let saveStatus: WorkspaceSaveIndicator = "idle";
  if (wrapped >= K.savingStart && wrapped < K.savedConfirmed) {
    saveStatus = "saving";
  } else if (wrapped >= K.savedConfirmed && wrapped < K.freshWorkspaceSwap) {
    saveStatus = "saved";
  } else if (wrapped >= K.restoreDialogClose && wrapped < K.resetDataSwap) {
    saveStatus = "restored";
  }

  let dialogView: BackupDialogView = "closed";
  if (wrapped >= K.exportDialogOpen && wrapped < K.downloadStarted) {
    dialogView = "export";
  } else if (wrapped >= K.downloadStarted && wrapped < K.exportDialogClose) {
    dialogView = "export-started";
  } else if (
    wrapped >= K.restoreDialogOpen &&
    wrapped < K.restorePreviewReady
  ) {
    dialogView = "restore-idle";
  } else if (
    wrapped >= K.restorePreviewReady &&
    wrapped < K.restoreConfirmed
  ) {
    dialogView = "restore-preview";
  } else if (
    wrapped >= K.restoreConfirmed &&
    wrapped < K.restoreDialogClose
  ) {
    dialogView = "restore-done";
  }

  const filePickerVisible =
    wrapped >= K.filePickerOpen && wrapped < K.restorePreviewReady;

  const downloadChipVisible =
    wrapped >= K.downloadStarted && wrapped < K.restoreDialogClose;

  const reloadingActive =
    wrapped >= K.reloadStart && wrapped < K.reloadDone;

  return {
    phase,
    cursorMode,
    fieldFocused,
    caretVisible,
    editedTextActive,
    saveStatus,
    workspaceContext,
    noteCount,
    dialogView,
    filePickerVisible,
    downloadChipVisible,
    emptyStateVisible,
    notesPresent,
    reloadingActive,
  };
}

/**
 * Computes responsive, guaranteed collision-free canvas coordinates for the 3
 * synthetic notes strictly inside the canvas surface with bottom clearance for
 * the download/status tray across 320px through 1440px viewports.
 */
export function computeCanvasNoteRects(
  surfaceWidth: number,
  surfaceHeight: number
): Record<AutosaveNoteId, Rect2D> {
  const isNarrow = surfaceWidth < 380;
  const isMedium = surfaceWidth >= 380 && surfaceWidth < 560;

  if (isNarrow) {
    const padX = 10;
    const padY = 10;
    const bottomReserve = 30;
    const colGap = 8;
    const availH = Math.max(180, surfaceHeight - padY - bottomReserve);
    const cardW = Math.floor(
      clamp((surfaceWidth - padX * 2 - colGap) / 2, 120, 162)
    );
    const yellowH = Math.round(clamp(availH * 0.44, 88, 102));
    const peachH = Math.round(clamp(availH * 0.41, 82, 96));
    const sageH = Math.round(clamp(availH * 0.39, 78, 92));

    const yellowLeft = padX;
    const yellowTop = padY;
    const peachLeft = surfaceWidth - padX - cardW;
    const maxPeachTop = Math.max(
      padY + 6,
      surfaceHeight - bottomReserve - sageH - 10 - peachH
    );
    const peachTop = Math.round(clamp(padY + 10, padY + 6, maxPeachTop));
    const sageMinTop = Math.max(yellowTop + yellowH, peachTop + peachH) + 10;
    const sageMaxTop = surfaceHeight - bottomReserve - sageH;
    const sageTop = Math.round(
      clamp(sageMaxTop - 4, Math.min(sageMinTop, sageMaxTop), sageMaxTop)
    );
    const sageW = Math.min(surfaceWidth - padX * 2, Math.max(cardW, 138));
    const sageLeft = Math.round(
      clamp(padX + 14, padX, surfaceWidth - padX - sageW)
    );

    return {
      yellow: { left: yellowLeft, top: yellowTop, width: cardW, height: yellowH },
      peach: { left: peachLeft, top: peachTop, width: cardW, height: peachH },
      sage: { left: sageLeft, top: sageTop, width: sageW, height: sageH },
    };
  }

  if (isMedium) {
    const padX = 16;
    const padY = 14;
    const bottomReserve = 34;
    const gap = 12;
    const availH = Math.max(220, surfaceHeight - padY - bottomReserve);
    const cardW = Math.floor(clamp(surfaceWidth * 0.4, 158, 198));
    const yellowH = Math.round(clamp(availH * 0.39, 96, 114));
    const peachH = Math.round(clamp(availH * 0.36, 90, 108));
    const sageH = Math.round(clamp(availH * 0.34, 84, 100));

    const yellowLeft = padX;
    const yellowTop = padY + 4;
    const peachLeft = Math.max(
      yellowLeft + cardW + gap,
      surfaceWidth - padX - cardW
    );
    const maxPeachTop = Math.max(
      padY + 12,
      surfaceHeight - bottomReserve - sageH - gap - peachH
    );
    const peachTop = Math.round(
      clamp(padY + 24, padY + 12, maxPeachTop)
    );
    const sageMinTop = Math.max(yellowTop + yellowH, peachTop + peachH) + gap;
    const sageMaxTop = surfaceHeight - bottomReserve - sageH;
    const sageTop = Math.round(
      clamp(
        surfaceHeight * 0.56,
        Math.min(sageMinTop, sageMaxTop),
        sageMaxTop
      )
    );
    const sageLeft = Math.round(
      clamp(surfaceWidth * 0.2, padX + 12, surfaceWidth - padX - cardW)
    );

    return {
      yellow: { left: yellowLeft, top: yellowTop, width: cardW, height: yellowH },
      peach: { left: peachLeft, top: peachTop, width: cardW, height: peachH },
      sage: { left: sageLeft, top: sageTop, width: cardW, height: sageH },
    };
  }

  // Wide desktop / sm+ (>= 560px surface)
  const padX = 24;
  const padY = 16;
  const bottomReserve = 36;
  const gap = 16;
  const availH = Math.max(240, surfaceHeight - padY - bottomReserve);
  const cardW = Math.floor(clamp(surfaceWidth * 0.295, 174, 214));
  const yellowH = Math.round(clamp(availH * 0.36, 98, 118));
  const peachH = Math.round(clamp(availH * 0.34, 92, 112));
  const sageH = Math.round(clamp(availH * 0.32, 86, 104));

  const yellowLeft = Math.round(
    clamp(surfaceWidth * 0.055, padX, surfaceWidth - padX - cardW)
  );
  const yellowTop = Math.round(clamp(surfaceHeight * 0.075, padY, 36));
  const peachLeft = Math.round(
    clamp(
      surfaceWidth * 0.64,
      yellowLeft + cardW + gap,
      surfaceWidth - padX - cardW
    )
  );
  const maxPeachTop = Math.max(
    padY + 12,
    surfaceHeight - bottomReserve - sageH - gap - peachH
  );
  const peachTop = Math.round(
    clamp(surfaceHeight * 0.145, padY + 12, Math.min(64, maxPeachTop))
  );
  const sageMinTop = Math.max(yellowTop + yellowH, peachTop + peachH) + gap;
  const sageMaxTop = surfaceHeight - bottomReserve - sageH;
  const sageTop = Math.round(
    clamp(
      surfaceHeight * 0.56,
      Math.min(sageMinTop, sageMaxTop),
      sageMaxTop
    )
  );
  const sageLeft = Math.round(
    clamp(surfaceWidth * 0.27, padX + 20, surfaceWidth - padX - cardW)
  );

  return {
    yellow: { left: yellowLeft, top: yellowTop, width: cardW, height: yellowH },
    peach: { left: peachLeft, top: peachTop, width: cardW, height: peachH },
    sage: { left: sageLeft, top: sageTop, width: cardW, height: sageH },
  };
}

/**
 * Plans bounded, stage-contained pointer targets and canvas geometry from the
 * measured DOM layout of the Autosave & Backup stage.
 */
export function planAutosaveBackupChoreography(
  input: AutosaveBackupGeometryInput
): AutosaveBackupChoreographyPlan {
  const {
    boardWidth,
    boardHeight,
    surfaceOffsetTop,
    surfaceWidth,
    surfaceHeight,
  } = input;

  const clampPoint = (pt: Point2D, minY = 6): Point2D => ({
    x: Math.round(clamp(pt.x, 8, boardWidth - 8)),
    y: Math.round(clamp(pt.y, minY, boardHeight - 8)),
  });

  const noteRects = computeCanvasNoteRects(surfaceWidth, surfaceHeight);

  const restoreOriginPoint: Point2D = {
    x: Math.round(surfaceWidth * 0.5),
    y: Math.round(surfaceHeight * 0.46),
  };

  const cursorRest: Point2D = {
    x: Math.round(clamp(boardWidth * 0.72, 28, boardWidth - 26)),
    y: Math.round(
      clamp(boardHeight * 0.78, surfaceOffsetTop + 28, boardHeight - 24)
    ),
  };

  return {
    noteRects,
    restoreOriginPoint,
    cursorRest,
    reloadButtonPoint: clampPoint(input.reloadButtonPoint, 4),
    backupButtonPoint: clampPoint(input.backupButtonPoint, 4),
    downloadButtonPoint: clampPoint(input.downloadButtonPoint, surfaceOffsetTop),
    chooseFileButtonPoint: clampPoint(
      input.chooseFileButtonPoint,
      surfaceOffsetTop
    ),
    filePickerRowPoint: clampPoint(input.filePickerRowPoint, surfaceOffsetTop),
    confirmRestoreButtonPoint: clampPoint(
      input.confirmRestoreButtonPoint,
      surfaceOffsetTop
    ),
    downloadTrayPoint: clampPoint(input.downloadTrayPoint, surfaceOffsetTop),
  };
}
