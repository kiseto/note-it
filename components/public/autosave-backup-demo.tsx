"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import gsap from "gsap";
import {
  Check,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileJson,
  GripHorizontal,
  Loader2,
  RotateCw,
  Upload,
} from "lucide-react";
import { NoteStatusIcon } from "@/components/notes/note-status-icon";
import {
  NOTE_COLOR_THEMES,
  NOTE_STATUS_META,
} from "@/components/notes/note-theme";
import { WorkspaceBrandLogo } from "@/components/notes/workspace-brand-logo";
import { useFeatureDemoPlayback } from "./feature-demo-showcase";
import {
  AUTOSAVE_BACKUP_BEATS,
  AUTOSAVE_BACKUP_KEY_TIMES,
  AUTOSAVE_BACKUP_LOOP_DURATION_S,
  AUTOSAVE_NOTE_IDS,
  INITIAL_YELLOW_BODY,
  RESTORE_PREVIEW_COUNTS,
  SYNTHETIC_BACKUP_FILENAME,
  SYNTHETIC_BACKUP_SIZE_LABEL,
  SYNTHETIC_NOTES,
  getAutosaveBackupBeatAtTime,
  getTypedReminderAtProgress,
  planAutosaveBackupChoreography,
  type AutosaveCursorMode,
  type AutosaveNoteId,
  type BackupDialogView,
  type WorkspaceContextKind,
  type WorkspaceSaveIndicator,
} from "./autosave-backup-motion";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const RESTING_NOTE_SHADOW = "var(--note-shadow)";

interface AutosaveTimelineState {
  typingProgress: number;
  spinnerAngle: number;
  reloadProgress: number;
  reloadIconAngle: number;
  reloadDimOpacity: number;
  reloadNotesOpacity: number;
  reloadNotesY: number;
  workspaceSlideX: number;
  emptySlideX: number;
  emptyOpacity: number;
  contextBannerOpacity: number;
  dialogOpacity: number;
  dialogScale: number;
  dialogScrimOpacity: number;
  filePickerOpacity: number;
  filePickerScale: number;
  filePickerHighlight: number;
  downloadChipOpacity: number;
  downloadChipX: number;
  downloadChipY: number;
  downloadChipScale: number;
  restoreYellowProgress: number;
  restorePeachProgress: number;
  restoreSageProgress: number;
  dataResetOpacity: number;
  cursorX: number;
  cursorY: number;
  cursorOpacity: number;
  cursorScale: number;
  ringScale: number;
  ringOpacity: number;
}

/**
 * Prominent GSAP-choreographed Autosave & Backup demonstration for the landing
 * page "What you can do" editorial section. Renders a complete static SSR
 * composition at rest and drives a single 14.4s timeline showing inline edit ->
 * automatic Saving…/Saved -> simulated browser refresh preserving note data &
 * positions -> manual JSON export (Download started) -> contextual transition
 * to a separate empty fresh workspace -> Backup & restore preview (3/3/0/0) ->
 * Confirm restore animating the 3 original notes back to their original
 * coordinates -> seamless reset, strictly under FeatureDemoMotionProvider.
 */
export function AutosaveBackupDemo() {
  const { motionAllowed, playback, started } =
    useFeatureDemoPlayback("autosave-backup");

  const boardRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const notesLayerRef = useRef<HTMLDivElement | null>(null);
  const reloadBtnRef = useRef<HTMLSpanElement | null>(null);
  const reloadIconRef = useRef<SVGSVGElement | null>(null);
  const reloadProgressRef = useRef<HTMLSpanElement | null>(null);
  const browserAddressRef = useRef<HTMLSpanElement | null>(null);
  const workspaceBadgeRef = useRef<HTMLSpanElement | null>(null);

  const noteCountLabelRef = useRef<HTMLSpanElement | null>(null);
  const saveStatusPillRef = useRef<HTMLSpanElement | null>(null);
  const saveSpinnerWrapRef = useRef<HTMLSpanElement | null>(null);
  const saveCheckIconRef = useRef<SVGSVGElement | null>(null);
  const saveRestoredIconRef = useRef<SVGSVGElement | null>(null);
  const saveStatusTextRef = useRef<HTMLSpanElement | null>(null);
  const backupBtnRef = useRef<HTMLSpanElement | null>(null);

  const yellowRef = useRef<HTMLDivElement | null>(null);
  const peachRef = useRef<HTMLDivElement | null>(null);
  const sageRef = useRef<HTMLDivElement | null>(null);
  const yellowEditableRef = useRef<HTMLDivElement | null>(null);
  const yellowBodyTextRef = useRef<HTMLSpanElement | null>(null);
  const caretRef = useRef<HTMLSpanElement | null>(null);

  const reloadWashRef = useRef<HTMLDivElement | null>(null);
  const emptyWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const contextBannerRef = useRef<HTMLDivElement | null>(null);
  const staticBackupPillRef = useRef<HTMLDivElement | null>(null);
  const downloadTrayAnchorRef = useRef<HTMLDivElement | null>(null);
  const downloadFileChipRef = useRef<HTMLDivElement | null>(null);

  const dialogScrimRef = useRef<HTMLDivElement | null>(null);
  const dialogPanelRef = useRef<HTMLDivElement | null>(null);
  const dialogSavedCountRef = useRef<HTMLSpanElement | null>(null);
  const dialogMainLayerRef = useRef<HTMLDivElement | null>(null);
  const dialogPreviewLayerRef = useRef<HTMLDivElement | null>(null);
  const downloadBtnRef = useRef<HTMLSpanElement | null>(null);
  const downloadStartedRowRef = useRef<HTMLDivElement | null>(null);
  const chooseFileBtnRef = useRef<HTMLSpanElement | null>(null);
  const confirmRestoreBtnRef = useRef<HTMLSpanElement | null>(null);
  const previewStatusTextRef = useRef<HTMLSpanElement | null>(null);
  const previewDoneIconRef = useRef<SVGSVGElement | null>(null);

  const filePickerRef = useRef<HTMLDivElement | null>(null);
  const filePickerRowRef = useRef<HTMLDivElement | null>(null);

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
    const notesLayer = notesLayerRef.current;
    const reloadBtn = reloadBtnRef.current;
    const reloadIcon = reloadIconRef.current;
    const reloadProgress = reloadProgressRef.current;
    const browserAddress = browserAddressRef.current;
    const workspaceBadge = workspaceBadgeRef.current;
    const noteCountLabel = noteCountLabelRef.current;
    const saveStatusPill = saveStatusPillRef.current;
    const saveSpinnerWrap = saveSpinnerWrapRef.current;
    const saveCheckIcon = saveCheckIconRef.current;
    const saveRestoredIcon = saveRestoredIconRef.current;
    const saveStatusText = saveStatusTextRef.current;
    const backupBtn = backupBtnRef.current;
    const yellow = yellowRef.current;
    const peach = peachRef.current;
    const sage = sageRef.current;
    const yellowEditable = yellowEditableRef.current;
    const yellowBodyText = yellowBodyTextRef.current;
    const caret = caretRef.current;
    const reloadWash = reloadWashRef.current;
    const emptyWorkspace = emptyWorkspaceRef.current;
    const contextBanner = contextBannerRef.current;
    const staticBackupPill = staticBackupPillRef.current;
    const downloadTrayAnchor = downloadTrayAnchorRef.current;
    const downloadFileChip = downloadFileChipRef.current;
    const dialogScrim = dialogScrimRef.current;
    const dialogPanel = dialogPanelRef.current;
    const dialogSavedCount = dialogSavedCountRef.current;
    const dialogMainLayer = dialogMainLayerRef.current;
    const dialogPreviewLayer = dialogPreviewLayerRef.current;
    const downloadBtn = downloadBtnRef.current;
    const downloadStartedRow = downloadStartedRowRef.current;
    const chooseFileBtn = chooseFileBtnRef.current;
    const confirmRestoreBtn = confirmRestoreBtnRef.current;
    const previewStatusText = previewStatusTextRef.current;
    const previewDoneIcon = previewDoneIconRef.current;
    const filePicker = filePickerRef.current;
    const filePickerRow = filePickerRowRef.current;
    const cursor = cursorRef.current;
    const cursorVisual = cursorVisualRef.current;
    const pointerGlyph = pointerGlyphRef.current;
    const textGlyph = textGlyphRef.current;
    const pressRing = pressRingRef.current;

    if (
      !board ||
      !surface ||
      !notesLayer ||
      !reloadBtn ||
      !reloadIcon ||
      !reloadProgress ||
      !browserAddress ||
      !workspaceBadge ||
      !noteCountLabel ||
      !saveStatusPill ||
      !saveSpinnerWrap ||
      !saveCheckIcon ||
      !saveRestoredIcon ||
      !saveStatusText ||
      !backupBtn ||
      !yellow ||
      !peach ||
      !sage ||
      !yellowEditable ||
      !yellowBodyText ||
      !caret ||
      !reloadWash ||
      !emptyWorkspace ||
      !contextBanner ||
      !staticBackupPill ||
      !downloadTrayAnchor ||
      !downloadFileChip ||
      !dialogScrim ||
      !dialogPanel ||
      !dialogSavedCount ||
      !dialogMainLayer ||
      !dialogPreviewLayer ||
      !downloadBtn ||
      !downloadStartedRow ||
      !chooseFileBtn ||
      !confirmRestoreBtn ||
      !previewStatusText ||
      !previewDoneIcon ||
      !filePicker ||
      !filePickerRow ||
      !cursor ||
      !cursorVisual ||
      !pointerGlyph ||
      !textGlyph ||
      !pressRing
    ) {
      return;
    }

    const noteEls: Record<AutosaveNoteId, HTMLDivElement> = {
      yellow,
      peach,
      sage,
    };

    let lastSaveStatus: WorkspaceSaveIndicator | null = null;
    let lastWorkspaceContext: WorkspaceContextKind | null = null;
    let lastNoteCount: 0 | 3 | null = null;
    let lastDialogView: BackupDialogView | null = null;
    let lastFieldFocused: boolean | null = null;
    let lastBodyText = INITIAL_YELLOW_BODY;
    let lastCursorMode: AutosaveCursorMode = "hidden";

    const applySaveStatus = (status: WorkspaceSaveIndicator) => {
      if (status === lastSaveStatus) return;
      lastSaveStatus = status;
      board.dataset.demoSaveStatus = status;
      saveStatusPill.dataset.demoSaveStatus = status;

      if (status === "idle") {
        saveStatusPill.style.opacity = "0";
        saveSpinnerWrap.style.display = "none";
        saveCheckIcon.style.display = "none";
        saveRestoredIcon.style.display = "none";
        saveStatusText.textContent = "";
        return;
      }

      saveStatusPill.style.opacity = "1";
      if (status === "saving") {
        saveStatusPill.style.color = "rgba(255, 255, 255, 0.78)";
        saveSpinnerWrap.style.display = "inline-flex";
        saveCheckIcon.style.display = "none";
        saveRestoredIcon.style.display = "none";
        saveStatusText.textContent = "Saving…";
      } else if (status === "saved") {
        saveStatusPill.style.color = "#6ee7b7";
        saveSpinnerWrap.style.display = "none";
        saveCheckIcon.style.display = "block";
        saveRestoredIcon.style.display = "none";
        saveStatusText.textContent = "Saved";
      } else {
        saveStatusPill.style.color = "#6ee7b7";
        saveSpinnerWrap.style.display = "none";
        saveCheckIcon.style.display = "none";
        saveRestoredIcon.style.display = "block";
        saveStatusText.textContent = "Restored 3 notes";
      }
    };

    const applyWorkspaceContext = (context: WorkspaceContextKind) => {
      if (context === lastWorkspaceContext) return;
      lastWorkspaceContext = context;
      board.dataset.demoWorkspaceContext = context;
      if (context === "fresh") {
        workspaceBadge.textContent = "Fresh workspace";
        workspaceBadge.style.backgroundColor = "rgba(250, 240, 184, 0.14)";
        workspaceBadge.style.borderColor = "rgba(250, 240, 184, 0.34)";
        workspaceBadge.style.color = "#FAF0B8";
        browserAddress.textContent = "new-browser / workspace";
      } else {
        workspaceBadge.textContent = "Workspace";
        workspaceBadge.style.backgroundColor = "rgba(255, 255, 255, 0.06)";
        workspaceBadge.style.borderColor = "rgba(255, 255, 255, 0.12)";
        workspaceBadge.style.color = "rgba(255, 255, 255, 0.72)";
        browserAddress.textContent = "note-it / workspace";
      }
    };

    const applyNoteCount = (count: 0 | 3) => {
      if (count === lastNoteCount) return;
      lastNoteCount = count;
      board.dataset.demoNoteCount = String(count);
      noteCountLabel.textContent = `${count} notes`;
      dialogSavedCount.textContent =
        count === 0 ? "0 saved notes" : "3 saved notes";
    };

    const applyDialogView = (view: BackupDialogView) => {
      if (view === lastDialogView) return;
      lastDialogView = view;
      board.dataset.demoDialogView = view;
      dialogPanel.dataset.demoDialogView = view;

      const isPreview = view === "restore-preview" || view === "restore-done";
      dialogMainLayer.style.opacity = isPreview ? "0" : "1";
      dialogMainLayer.style.visibility = isPreview ? "hidden" : "visible";
      dialogPreviewLayer.style.opacity = isPreview ? "1" : "0";
      dialogPreviewLayer.style.visibility = isPreview ? "visible" : "hidden";

      const showDownloadStarted = view === "export-started";
      downloadStartedRow.style.opacity = showDownloadStarted ? "1" : "0";
      downloadStartedRow.style.visibility = showDownloadStarted
        ? "visible"
        : "hidden";

      if (view === "restore-done") {
        previewDoneIcon.style.display = "block";
        previewStatusText.textContent = "Backup restored · 3 notes";
        previewStatusText.style.color = "#6ee7b7";
        confirmRestoreBtn.style.opacity = "0.65";
      } else {
        previewDoneIcon.style.display = "none";
        previewStatusText.textContent = "Ready to add 3 notes";
        previewStatusText.style.color = "rgba(255, 255, 255, 0.72)";
        confirmRestoreBtn.style.opacity = "1";
      }
    };

    const applyFieldFocus = (focused: boolean) => {
      if (focused === lastFieldFocused) return;
      lastFieldFocused = focused;
      board.dataset.demoFieldFocused = focused ? "true" : "false";
      yellowEditable.style.boxShadow = focused
        ? "0 0 0 1.5px rgba(28, 25, 23, 0.36)"
        : "";
      yellowEditable.style.backgroundColor = focused
        ? "rgba(28, 25, 23, 0.06)"
        : "";
    };

    const applyBodyText = (text: string) => {
      if (text === lastBodyText) return;
      lastBodyText = text;
      yellowBodyText.textContent = text;
    };

    const setCursorGlyph = (mode: AutosaveCursorMode) => {
      if (mode === lastCursorMode) return;
      lastCursorMode = mode;
      cursor.dataset.demoCursorMode = mode;
      pointerGlyph.style.display = mode === "pointer" ? "block" : "none";
      textGlyph.style.display = mode === "text" ? "block" : "none";
    };

    const clearNoteInlineGeometry = () => {
      for (const id of AUTOSAVE_NOTE_IDS) {
        const el = noteEls[id];
        el.style.left = "";
        el.style.top = "";
        el.style.right = "";
        el.style.bottom = "";
        el.style.width = "";
        el.style.height = "";
        el.style.transform = "";
        el.style.opacity = "";
      }
    };

    const resetToStatic = (stateLabel: "static" | "paused" = "static") => {
      clearNoteInlineGeometry();
      notesLayer.style.transform = "";
      notesLayer.style.opacity = "";
      notesLayer.style.visibility = "";
      reloadProgress.style.transform = "scaleX(0)";
      reloadProgress.style.opacity = "0";
      reloadIcon.style.transform = "";
      reloadWash.style.opacity = "0";

      emptyWorkspace.style.opacity = "0";
      emptyWorkspace.style.visibility = "hidden";
      emptyWorkspace.style.transform = "";
      contextBanner.style.opacity = "0";
      contextBanner.style.visibility = "hidden";

      staticBackupPill.style.opacity = "";
      staticBackupPill.style.visibility = "";

      downloadFileChip.style.opacity = "0";
      downloadFileChip.style.visibility = "hidden";
      downloadFileChip.style.transform = "";

      dialogScrim.style.opacity = "0";
      dialogScrim.style.visibility = "hidden";
      dialogPanel.style.opacity = "0";
      dialogPanel.style.visibility = "hidden";
      dialogPanel.style.transform = "";

      filePicker.style.opacity = "0";
      filePicker.style.visibility = "hidden";
      filePicker.style.transform = "";
      filePickerRow.style.backgroundColor = "";
      filePickerRow.style.borderColor = "";

      lastSaveStatus = null;
      applySaveStatus("saved");
      lastWorkspaceContext = null;
      applyWorkspaceContext("current");
      lastNoteCount = null;
      applyNoteCount(3);
      lastDialogView = null;
      applyDialogView("closed");
      lastFieldFocused = null;
      applyFieldFocus(false);
      applyBodyText(INITIAL_YELLOW_BODY);
      yellowBodyText.style.opacity = "";
      caret.style.opacity = "0";
      saveSpinnerWrap.style.transform = "";

      cursor.style.opacity = "0";
      cursor.style.transform = "";
      cursorVisual.style.transform = "";
      pressRing.style.opacity = "0";
      pressRing.style.transform = "";
      setCursorGlyph("hidden");
      cursor.dataset.demoCursorX = "0";
      cursor.dataset.demoCursorY = "0";

      board.dataset.demoAutosaveState = stateLabel;
      board.dataset.demoPhase = "static";
      board.dataset.demoTime = "0.000";
      board.dataset.demoCycle = "0";
      board.dataset.demoFilePicker = "hidden";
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
      if (boardWidth < 180 || surfaceWidth < 180 || surfaceHeight < 140) return;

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

      // Normalize transient transforms before measuring exact DOM hotspot centers
      notesLayer.style.transform = "";
      dialogPanel.style.transform = "";
      filePicker.style.transform = "";
      downloadFileChip.style.transform = "";
      applyBodyText(INITIAL_YELLOW_BODY);

      const boardRect = board.getBoundingClientRect();
      const surfaceRect = surface.getBoundingClientRect();
      const surfaceOffsetTop = surfaceRect.top - boardRect.top;

      const centerInBoard = (el: Element) => {
        const r = el.getBoundingClientRect();
        return {
          x: r.left - boardRect.left + r.width * 0.5,
          y: r.top - boardRect.top + r.height * 0.5,
        };
      };

      const trayRect = downloadTrayAnchor.getBoundingClientRect();
      const chipWidth = downloadFileChip.offsetWidth || 168;
      const chipHeight = downloadFileChip.offsetHeight || 24;

      const plan = planAutosaveBackupChoreography({
        boardWidth,
        boardHeight,
        surfaceOffsetTop,
        surfaceWidth,
        surfaceHeight,
        reloadButtonPoint: centerInBoard(reloadBtn),
        backupButtonPoint: centerInBoard(backupBtn),
        downloadButtonPoint: centerInBoard(downloadBtn),
        chooseFileButtonPoint: centerInBoard(chooseFileBtn),
        filePickerRowPoint: centerInBoard(filePickerRow),
        confirmRestoreButtonPoint: centerInBoard(confirmRestoreBtn),
        downloadTrayPoint: {
          x: trayRect.left - boardRect.left,
          y: trayRect.top - boardRect.top,
        },
      });

      // Apply computed non-overlapping canvas coordinates to measure Yellow's exact editable text end
      for (const id of AUTOSAVE_NOTE_IDS) {
        const el = noteEls[id];
        const rect = plan.noteRects[id];
        el.style.left = `${rect.left}px`;
        el.style.top = `${rect.top}px`;
        el.style.right = "auto";
        el.style.bottom = "auto";
        el.style.width = `${rect.width}px`;
        el.style.height = `${rect.height}px`;
        el.style.transform = "";
      }

      const yellowTextRect = yellowBodyText.getBoundingClientRect();
      const yellowEditRect = yellowEditable.getBoundingClientRect();
      const fieldClickPoint = {
        x: Math.round(
          Math.min(
            yellowTextRect.right - boardRect.left + 3,
            yellowEditRect.right - boardRect.left - 8
          )
        ),
        y: Math.round(
          yellowEditRect.top - boardRect.top + yellowEditRect.height * 0.5
        ),
      };

      const downloadStartChipX = Math.max(
        8,
        Math.min(
          boardWidth - chipWidth - 8,
          plan.downloadButtonPoint.x - chipWidth * 0.5
        )
      );
      const downloadStartChipY = Math.max(
        surfaceOffsetTop + 6,
        Math.min(
          boardHeight - chipHeight - 8,
          plan.downloadButtonPoint.y - chipHeight * 0.5
        )
      );
      const downloadTrayChipX = Math.max(
        8,
        Math.min(boardWidth - chipWidth - 8, plan.downloadTrayPoint.x)
      );
      const downloadTrayChipY = Math.max(
        surfaceOffsetTop + 6,
        Math.min(boardHeight - chipHeight - 6, plan.downloadTrayPoint.y)
      );

      const state: AutosaveTimelineState = {
        typingProgress: 0,
        spinnerAngle: 0,
        reloadProgress: 0,
        reloadIconAngle: 0,
        reloadDimOpacity: 0,
        reloadNotesOpacity: 1,
        reloadNotesY: 0,
        workspaceSlideX: 0,
        emptySlideX: surfaceWidth,
        emptyOpacity: 0,
        contextBannerOpacity: 0,
        dialogOpacity: 0,
        dialogScale: 0.96,
        dialogScrimOpacity: 0,
        filePickerOpacity: 0,
        filePickerScale: 0.96,
        filePickerHighlight: 0,
        downloadChipOpacity: 0,
        downloadChipX: downloadStartChipX,
        downloadChipY: downloadStartChipY,
        downloadChipScale: 0.86,
        restoreYellowProgress: 1,
        restorePeachProgress: 1,
        restoreSageProgress: 1,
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
        const beat = getAutosaveBackupBeatAtTime(t);

        // Hide static SSR backup pill once live playback renders
        staticBackupPill.style.opacity = "0";
        staticBackupPill.style.visibility = "hidden";

        // 1. Browser bar, reload progress, workspace context & note count
        applyWorkspaceContext(beat.workspaceContext);
        applyNoteCount(beat.noteCount);
        applySaveStatus(beat.saveStatus);

        saveSpinnerWrap.style.transform =
          beat.saveStatus === "saving"
            ? `rotate(${state.spinnerAngle.toFixed(1)}deg)`
            : "";

        reloadProgress.style.opacity =
          state.reloadProgress > 0.005 && state.reloadProgress < 0.995
            ? "0.9"
            : "0";
        reloadProgress.style.transform = `scaleX(${state.reloadProgress.toFixed(3)})`;
        reloadIcon.style.transform =
          state.reloadIconAngle > 0.1
            ? `rotate(${state.reloadIconAngle.toFixed(1)}deg)`
            : "";
        reloadWash.style.opacity = state.reloadDimOpacity.toFixed(3);

        // 2. Canvas notes layer: exact original coordinates, reload fade, contextual slide, & restore entrance
        const restoreByNote: Record<AutosaveNoteId, number> = {
          yellow: state.restoreYellowProgress,
          peach: state.restorePeachProgress,
          sage: state.restoreSageProgress,
        };

        const notesLayerVisible =
          beat.notesPresent ||
          (t >= AUTOSAVE_BACKUP_KEY_TIMES.exportDialogClose &&
            t < AUTOSAVE_BACKUP_KEY_TIMES.exportDialogClose + 0.82);
        notesLayer.style.visibility = notesLayerVisible ? "visible" : "hidden";
        notesLayer.style.opacity = notesLayerVisible
          ? state.reloadNotesOpacity.toFixed(3)
          : "0";
        notesLayer.style.transform = `translate3d(${state.workspaceSlideX.toFixed(2)}px, ${state.reloadNotesY.toFixed(2)}px, 0)`;

        for (const id of AUTOSAVE_NOTE_IDS) {
          const el = noteEls[id];
          const rect = plan.noteRects[id];
          el.style.left = `${rect.left}px`;
          el.style.top = `${rect.top}px`;
          el.style.right = "auto";
          el.style.bottom = "auto";
          el.style.width = `${rect.width}px`;
          el.style.height = `${rect.height}px`;

          const rp = restoreByNote[id];
          if (rp >= 0.999) {
            el.style.transform = "translate3d(0px, 0px, 0) scale(1)";
            el.style.opacity = "1";
          } else {
            const noteCenterX = rect.left + rect.width * 0.5;
            const noteCenterY = rect.top + rect.height * 0.5;
            const dx = (plan.restoreOriginPoint.x - noteCenterX) * (1 - rp);
            const dy = (plan.restoreOriginPoint.y - noteCenterY) * (1 - rp);
            const scale = 0.44 + 0.56 * rp;
            el.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
            el.style.opacity = Math.min(1, rp * 1.35).toFixed(3);
          }
        }

        // 3. Yellow note inline edit focus, typing cadence & blinking caret
        applyFieldFocus(beat.fieldFocused);
        const bodyText = beat.editedTextActive
          ? getTypedReminderAtProgress(state.typingProgress)
          : INITIAL_YELLOW_BODY;
        applyBodyText(bodyText);
        yellowBodyText.style.opacity = state.dataResetOpacity.toFixed(3);

        if (beat.caretVisible) {
          const isTypingActive = beat.phase === "type-reminder";
          const blinkOn = isTypingActive || Math.floor(t * 2.6) % 2 === 0;
          caret.style.opacity = blinkOn ? "1" : "0.18";
        } else {
          caret.style.opacity = "0";
        }

        // 4. Separate fresh empty workspace layer & contextual transition banner
        emptyWorkspace.style.opacity = state.emptyOpacity.toFixed(3);
        emptyWorkspace.style.visibility =
          state.emptyOpacity > 0.01 ? "visible" : "hidden";
        emptyWorkspace.style.transform = `translate3d(${state.emptySlideX.toFixed(2)}px, 0, 0)`;

        contextBanner.style.opacity = state.contextBannerOpacity.toFixed(3);
        contextBanner.style.visibility =
          state.contextBannerOpacity > 0.01 ? "visible" : "hidden";

        // 5. Simulated Backup & restore dialog
        applyDialogView(beat.dialogView);
        dialogScrim.style.opacity = state.dialogScrimOpacity.toFixed(3);
        dialogScrim.style.visibility =
          state.dialogScrimOpacity > 0.01 ? "visible" : "hidden";
        dialogPanel.style.opacity = state.dialogOpacity.toFixed(3);
        dialogPanel.style.visibility =
          state.dialogOpacity > 0.01 ? "visible" : "hidden";
        dialogPanel.style.transform = `scale(${state.dialogScale.toFixed(3)})`;

        // 6. Compact simulated file picker (for selecting same exported JSON)
        filePicker.style.opacity = state.filePickerOpacity.toFixed(3);
        filePicker.style.visibility =
          state.filePickerOpacity > 0.01 ? "visible" : "hidden";
        filePicker.style.transform = `scale(${state.filePickerScale.toFixed(3)})`;
        filePickerRow.style.backgroundColor =
          state.filePickerHighlight > 0.35
            ? "rgba(250, 240, 184, 0.14)"
            : "rgba(255, 255, 255, 0.04)";
        filePickerRow.style.borderColor =
          state.filePickerHighlight > 0.35
            ? "rgba(250, 240, 184, 0.44)"
            : "rgba(255, 255, 255, 0.1)";
        board.dataset.demoFilePicker = beat.filePickerVisible
          ? "visible"
          : "hidden";

        // 7. Emerging exported JSON file chip (persists cleanly into download tray)
        downloadFileChip.style.opacity = state.downloadChipOpacity.toFixed(3);
        downloadFileChip.style.visibility =
          state.downloadChipOpacity > 0.01 ? "visible" : "hidden";
        downloadFileChip.style.transform = `translate3d(${state.downloadChipX.toFixed(2)}px, ${state.downloadChipY.toFixed(2)}px, 0) scale(${state.downloadChipScale.toFixed(3)})`;

        // 8. Decorative simulated cursor & tactile press feedback
        if (showCursor) {
          cursor.style.opacity = state.cursorOpacity.toFixed(3);
          cursor.style.transform = `translate3d(${state.cursorX.toFixed(2)}px, ${state.cursorY.toFixed(2)}px, 0)`;
          cursorVisual.style.transform = `scale(${state.cursorScale.toFixed(3)})`;
          setCursorGlyph(beat.cursorMode);
          cursor.dataset.demoCursorX = state.cursorX.toFixed(1);
          cursor.dataset.demoCursorY = state.cursorY.toFixed(1);

          pressRing.style.opacity = state.ringOpacity.toFixed(3);
          pressRing.style.transform = `translate(-50%, -50%) scale(${state.ringScale.toFixed(3)})`;
        } else {
          cursor.style.opacity = "0";
          pressRing.style.opacity = "0";
          setCursorGlyph("hidden");
        }

        // 9. Frame metadata synced 1:1 with rendered DOM
        board.dataset.demoPhase = showCursor ? beat.phase : "canvas-rest";
        board.dataset.demoTime = t.toFixed(3);
        board.dataset.demoCycle = String(
          Math.floor(tl.totalTime() / AUTOSAVE_BACKUP_LOOP_DURATION_S)
        );
      };

      const beat = Object.fromEntries(
        AUTOSAVE_BACKUP_BEATS.map((entry) => [entry.phase, entry])
      ) as Record<
        (typeof AUTOSAVE_BACKUP_BEATS)[number]["phase"],
        (typeof AUTOSAVE_BACKUP_BEATS)[number]
      >;
      const K = AUTOSAVE_BACKUP_KEY_TIMES;

      const addClickPulse = (tl: gsap.core.Timeline, at: number) => {
        tl.to(
          state,
          { cursorScale: 0.85, duration: 0.09, ease: "power2.out" },
          at
        );
        tl.to(
          state,
          { cursorScale: 1, duration: 0.14, ease: "power2.out" },
          at + 0.09
        );
        tl.fromTo(
          state,
          { ringScale: 0.35, ringOpacity: 0.84 },
          {
            ringScale: 1.62,
            ringOpacity: 0,
            duration: 0.3,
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

        // Anchor exact total duration at AUTOSAVE_BACKUP_LOOP_DURATION_S (14.4s)
        tl.to(
          state,
          { cursorOpacity: 1, duration: 0.01 },
          AUTOSAVE_BACKUP_LOOP_DURATION_S - 0.01
        );

        // Beat 2: Cursor glides to Yellow's editable text
        tl.to(
          state,
          {
            cursorX: fieldClickPoint.x,
            cursorY: fieldClickPoint.y,
            duration: beat["approach-note"].end - beat["approach-note"].start,
            ease: "power2.inOut",
          },
          beat["approach-note"].start
        );

        // Beat 3: Click editable note text -> focus ring + caret
        addClickPulse(tl, beat["focus-note"].start);

        // Beat 4: Type " + call Alex" & spin Saving… indicator automatically
        tl.to(
          state,
          {
            typingProgress: 1,
            duration: beat["type-reminder"].end - beat["type-reminder"].start,
            ease: "none",
          },
          beat["type-reminder"].start
        );
        tl.to(
          state,
          {
            cursorX: Math.min(boardWidth - 20, fieldClickPoint.x + 22),
            cursorY: Math.min(boardHeight - 20, fieldClickPoint.y + 18),
            duration: 0.34,
            ease: "power2.out",
          },
          beat["type-reminder"].start + 0.08
        );
        tl.fromTo(
          state,
          { spinnerAngle: 0 },
          {
            spinnerAngle: 540,
            duration: K.savedConfirmed - K.savingStart,
            ease: "none",
            immediateRender: false,
          },
          K.savingStart
        );

        // Beat 6: Cursor glides to simulated Browser Reload icon in top browser bar
        tl.to(
          state,
          {
            cursorX: plan.reloadButtonPoint.x,
            cursorY: plan.reloadButtonPoint.y,
            duration:
              beat["approach-reload"].end - beat["approach-reload"].start,
            ease: "power2.inOut",
          },
          beat["approach-reload"].start
        );

        // Beat 7: Click Browser Reload
        addClickPulse(tl, beat["click-reload"].start);

        // Beat 8: Simulated browser refresh (no real page reload; exact data + coords preserved)
        tl.fromTo(
          state,
          { reloadProgress: 0, reloadIconAngle: 0 },
          {
            reloadProgress: 1,
            reloadIconAngle: 360,
            duration: K.reloadDone - K.reloadStart,
            ease: "power1.inOut",
            immediateRender: false,
          },
          K.reloadStart
        );
        tl.to(
          state,
          {
            reloadDimOpacity: 0.62,
            reloadNotesOpacity: 0.14,
            reloadNotesY: 5,
            duration: 0.24,
            ease: "power2.in",
          },
          K.reloadStart
        );
        tl.to(
          state,
          {
            reloadDimOpacity: 0,
            reloadNotesOpacity: 1,
            reloadNotesY: 0,
            duration: 0.32,
            ease: "power2.out",
          },
          K.reloadMidpoint
        );

        // Beat 9: Cursor glides to workspace Backup control
        tl.to(
          state,
          {
            cursorX: plan.backupButtonPoint.x,
            cursorY: plan.backupButtonPoint.y,
            duration:
              beat["approach-backup-export"].end -
              beat["approach-backup-export"].start,
            ease: "power2.inOut",
          },
          beat["approach-backup-export"].start
        );

        // Beat 10: Click Backup -> open simulated Backup & restore dialog
        addClickPulse(tl, beat["click-backup-export"].start);
        tl.to(
          state,
          {
            dialogScrimOpacity: 1,
            dialogOpacity: 1,
            dialogScale: 1,
            duration: 0.22,
            ease: "power2.out",
          },
          K.exportDialogOpen
        );

        // Beat 11: Cursor moves to Download backup button
        tl.to(
          state,
          {
            cursorX: plan.downloadButtonPoint.x,
            cursorY: plan.downloadButtonPoint.y,
            duration:
              beat["approach-download"].end - beat["approach-download"].start,
            ease: "power2.inOut",
          },
          beat["approach-download"].start
        );

        // Beat 12: Click Download backup -> Download started + same JSON file emerges to tray
        addClickPulse(tl, beat["click-download"].start);
        tl.fromTo(
          state,
          {
            downloadChipOpacity: 0,
            downloadChipX: downloadStartChipX,
            downloadChipY: downloadStartChipY,
            downloadChipScale: 0.84,
          },
          {
            downloadChipOpacity: 1,
            downloadChipX: downloadStartChipX,
            downloadChipY: Math.max(
              surfaceOffsetTop + 6,
              downloadStartChipY - 12
            ),
            downloadChipScale: 1.02,
            duration: 0.24,
            ease: "power2.out",
            immediateRender: false,
          },
          K.downloadStarted
        );
        tl.to(
          state,
          {
            downloadChipX: downloadTrayChipX,
            downloadChipY: downloadTrayChipY,
            downloadChipScale: 1,
            duration: 0.52,
            ease: "power3.inOut",
          },
          K.downloadStarted + 0.28
        );

        // Beat 13: Close dialog & contextual horizontal slide to separate fresh empty workspace
        tl.to(
          state,
          {
            dialogScrimOpacity: 0,
            dialogOpacity: 0,
            dialogScale: 0.96,
            duration: 0.2,
            ease: "power2.in",
          },
          K.exportDialogClose
        );
        tl.to(
          state,
          {
            contextBannerOpacity: 1,
            duration: 0.2,
            ease: "power2.out",
          },
          K.exportDialogClose + 0.16
        );
        tl.to(
          state,
          {
            workspaceSlideX: -surfaceWidth,
            duration: 0.56,
            ease: "power3.inOut",
          },
          K.exportDialogClose + 0.2
        );
        tl.fromTo(
          state,
          { emptySlideX: surfaceWidth, emptyOpacity: 0 },
          {
            emptySlideX: 0,
            emptyOpacity: 1,
            duration: 0.56,
            ease: "power3.inOut",
            immediateRender: false,
          },
          K.exportDialogClose + 0.24
        );
        // Reset notes layer slide position silently while empty workspace is active
        tl.set(
          state,
          {
            workspaceSlideX: 0,
            restoreYellowProgress: 0,
            restorePeachProgress: 0,
            restoreSageProgress: 0,
          },
          K.exportDialogClose + 0.86
        );
        tl.to(
          state,
          {
            contextBannerOpacity: 0,
            duration: 0.22,
            ease: "power2.in",
          },
          beat["switch-fresh-workspace"].end - 0.24
        );

        // Beat 14: Cursor glides to Backup button in the separate fresh workspace
        tl.to(
          state,
          {
            cursorX: plan.backupButtonPoint.x,
            cursorY: plan.backupButtonPoint.y,
            duration:
              beat["approach-backup-restore"].end -
              beat["approach-backup-restore"].start,
            ease: "power2.inOut",
          },
          beat["approach-backup-restore"].start
        );

        // Beat 15: Click Backup -> reopen Backup & restore dialog in fresh workspace
        addClickPulse(tl, beat["click-backup-restore"].start);
        tl.to(
          state,
          {
            dialogScrimOpacity: 1,
            dialogOpacity: 1,
            dialogScale: 1,
            duration: 0.22,
            ease: "power2.out",
          },
          K.restoreDialogOpen
        );

        // Beat 16: Cursor moves to Choose backup file button
        tl.to(
          state,
          {
            cursorX: plan.chooseFileButtonPoint.x,
            cursorY: plan.chooseFileButtonPoint.y,
            duration:
              beat["approach-choose-file"].end -
              beat["approach-choose-file"].start,
            ease: "power2.inOut",
          },
          beat["approach-choose-file"].start
        );

        // Beat 17: Click Choose backup file -> simulated file picker selects same exported JSON -> preview 3/3/0/0
        addClickPulse(tl, beat["select-backup-file"].start);
        tl.fromTo(
          state,
          { filePickerOpacity: 0, filePickerScale: 0.94, filePickerHighlight: 0 },
          {
            filePickerOpacity: 1,
            filePickerScale: 1,
            duration: 0.18,
            ease: "power2.out",
            immediateRender: false,
          },
          K.filePickerOpen
        );
        tl.to(
          state,
          {
            cursorX: plan.filePickerRowPoint.x,
            cursorY: plan.filePickerRowPoint.y,
            filePickerHighlight: 1,
            duration: 0.32,
            ease: "power2.inOut",
          },
          K.filePickerOpen + 0.04
        );
        addClickPulse(tl, K.filePickerClick);
        tl.to(
          state,
          {
            filePickerOpacity: 0,
            filePickerScale: 0.96,
            filePickerHighlight: 0,
            duration: 0.14,
            ease: "power2.in",
          },
          K.filePickerClick + 0.08
        );

        // Beat 18: Readable preview pause while cursor glides to Confirm restore
        tl.to(
          state,
          {
            cursorX: plan.confirmRestoreButtonPoint.x,
            cursorY: plan.confirmRestoreButtonPoint.y,
            duration:
              beat["approach-confirm-restore"].end -
              beat["approach-confirm-restore"].start,
            ease: "power2.inOut",
          },
          beat["approach-confirm-restore"].start
        );

        // Beat 19: Click Confirm restore -> restored feedback + 3 original notes animate back to original positions
        addClickPulse(tl, K.confirmRestoreClick);
        tl.to(
          state,
          {
            dialogScrimOpacity: 0,
            dialogOpacity: 0,
            dialogScale: 0.96,
            downloadChipOpacity: 0,
            emptyOpacity: 0,
            duration: 0.2,
            ease: "power2.inOut",
          },
          K.restoreDialogClose
        );
        tl.to(
          state,
          {
            restoreYellowProgress: 1,
            duration: 0.38,
            ease: "power3.out",
          },
          K.restoreDialogClose + 0.02
        );
        tl.to(
          state,
          {
            restorePeachProgress: 1,
            duration: 0.38,
            ease: "power3.out",
          },
          K.restoreDialogClose + 0.07
        );
        tl.to(
          state,
          {
            restoreSageProgress: 1,
            duration: 0.38,
            ease: "power3.out",
          },
          K.restoreDialogClose + 0.12
        );

        // Beat 20: Brief readable hold while cursor drifts calmly back to rest
        tl.to(
          state,
          {
            cursorX: plan.cursorRest.x,
            cursorY: plan.cursorRest.y,
            duration: 0.65,
            ease: "power2.inOut",
          },
          beat["restored-hold"].start + 0.12
        );

        // Beat 21: Zero-layout-jump synthetic data reset & seamless loop wrap
        tl.to(
          state,
          {
            dataResetOpacity: 0.14,
            duration: K.resetDataSwap - beat["reset-loop"].start,
            ease: "power2.in",
          },
          beat["reset-loop"].start
        );
        tl.set(
          state,
          {
            typingProgress: 0,
            reloadProgress: 0,
            reloadIconAngle: 0,
            emptySlideX: surfaceWidth,
          },
          K.resetDataSwap
        );
        tl.to(
          state,
          {
            dataResetOpacity: 1,
            duration: beat["reset-loop"].end - K.resetDataSwap,
            ease: "power2.out",
          },
          K.resetDataSwap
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
          board.dataset.demoAutosaveState = "running";
          renderFrame(tl, true);
          tl.play();
        } else if (playbackRef.current === "paused") {
          tl.pause();
          board.dataset.demoAutosaveState = "paused";
          if (startedRef.current) {
            renderFrame(tl, true);
          } else {
            // Sit cleanly at t=0 offscreen so entering view has zero snap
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
      board.dataset.demoAutosaveState = "running";
      syncFrameRef.current?.(true);
      tl.play();
    } else if (playback === "paused") {
      tl.pause();
      board.dataset.demoAutosaveState = "paused";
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
  const todoMeta = NOTE_STATUS_META.todo;
  const inProgressMeta = NOTE_STATUS_META.in_progress;
  const doneMeta = NOTE_STATUS_META.done;

  return (
    <div
      ref={boardRef}
      aria-hidden="true"
      data-demo-kind="autosave-backup"
      data-demo-autosave-state="static"
      data-demo-phase="static"
      data-demo-time="0.000"
      data-demo-cycle="0"
      data-demo-save-status="saved"
      data-demo-workspace-context="current"
      data-demo-note-count="3"
      data-demo-dialog-view="closed"
      data-demo-field-focused="false"
      data-demo-file-picker="hidden"
      data-demo-backup-file={SYNTHETIC_BACKUP_FILENAME}
      className="relative flex h-[310px] w-full flex-col overflow-hidden rounded-2xl border ring-1 ring-inset ring-white/[0.07] select-none sm:h-[368px] md:h-[388px] lg:h-[440px]"
      style={{
        backgroundColor: "var(--pub-stage-bg)",
        borderColor: "var(--pub-stage-border)",
        boxShadow: "var(--pub-stage-shadow)",
      }}
    >
      {/* 1. Simulated browser bar (distinct from workspace chrome; reload is purely decorative) */}
      <div
        data-demo-browser-bar=""
        className="relative z-20 flex h-[26px] shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#111215] px-2.5 sm:h-[28px] sm:px-3"
      >
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <div className="flex shrink-0 items-center gap-1">
            <span className="size-1.5 rounded-full bg-white/22" />
            <span className="size-1.5 rounded-full bg-white/16" />
            <span className="size-1.5 rounded-full bg-white/16" />
          </div>
          <span
            ref={reloadBtnRef}
            data-demo-browser-reload=""
            className="inline-flex size-[18px] shrink-0 items-center justify-center rounded border border-white/10 bg-white/[0.05] text-white/75"
          >
            <RotateCw ref={reloadIconRef} className="size-2.5" />
          </span>
          <span
            ref={browserAddressRef}
            data-demo-browser-address=""
            className="truncate rounded border border-white/8 bg-black/35 px-1.5 py-px font-mono text-[9px] text-white/60 sm:px-2 sm:text-[9.5px]"
          >
            note-it / workspace
          </span>
        </div>

        <span
          ref={workspaceBadgeRef}
          data-demo-workspace-badge=""
          className="shrink-0 whitespace-nowrap rounded-full border border-white/12 bg-white/[0.06] px-1.5 py-px text-[8.5px] font-medium text-white/72 sm:px-2 sm:text-[9.5px]"
        >
          Workspace
        </span>

        {/* Simulated browser load progress hairline */}
        <span
          ref={reloadProgressRef}
          data-demo-reload-progress=""
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] origin-left bg-white/75 opacity-0"
          style={{ transform: "scaleX(0)" }}
        />
      </div>

      {/* 2. Workspace top bar (mirrors NoteCanvas header: note count, SaveStatus, Backup control) */}
      <div
        data-demo-workspace-header=""
        className="relative z-20 flex h-8 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-2.5 sm:h-9 sm:px-3.5"
        style={{ backgroundColor: "var(--pub-stage-chrome)" }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <WorkspaceBrandLogo
            className="h-[18px] sm:h-5"
            imageClassName="invert opacity-95 pointer-events-none"
          />
          <span
            aria-hidden="true"
            data-demo-navbar-divider=""
            className="h-3.5 w-px shrink-0 bg-white/14"
          />
          <span
            ref={noteCountLabelRef}
            data-demo-note-count-label=""
            className="shrink-0 text-[10px] font-medium text-white/68 sm:text-[11px]"
          >
            3 notes
          </span>
          <span
            ref={saveStatusPillRef}
            data-demo-save-status-pill=""
            data-demo-save-status="saved"
            className="inline-flex min-w-0 items-center gap-1 truncate text-[10px] font-medium text-emerald-300 sm:text-[11px]"
          >
            <span
              ref={saveSpinnerWrapRef}
              data-demo-save-spinner=""
              className="shrink-0 items-center justify-center"
              style={{ display: "none" }}
            >
              <Loader2 className="size-3" />
            </span>
            <Check
              ref={saveCheckIconRef}
              data-demo-save-check=""
              className="size-3 shrink-0"
            />
            <CheckCircle2
              ref={saveRestoredIconRef}
              data-demo-save-restored-icon=""
              className="size-3 shrink-0"
              style={{ display: "none" }}
            />
            <span ref={saveStatusTextRef} className="truncate">
              Saved
            </span>
          </span>
        </div>

        <span
          ref={backupBtnRef}
          data-demo-backup-btn=""
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/16 bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-white/90 sm:px-2.5 sm:py-1 sm:text-[11px]"
        >
          <DatabaseBackup className="size-3 shrink-0" />
          <span>Backup</span>
        </span>
      </div>

      {/* 3. Canvas stage surface */}
      <div
        ref={surfaceRef}
        data-demo-autosave-surface=""
        className="relative flex-1 overflow-hidden"
      >
        {/* 24px dot lattice & subtle monochrome depth vignette */}
        <div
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

        {/* Contextual transition pill for introducing separate fresh workspace */}
        <div
          ref={contextBannerRef}
          data-demo-workspace-banner=""
          className="pointer-events-none absolute top-2.5 left-1/2 z-[15] -translate-x-1/2 whitespace-nowrap rounded-full border border-[#FAF0B8]/30 bg-[#1c1e23]/95 px-2.5 py-0.5 text-[9.5px] font-medium text-[#FAF0B8] opacity-0 shadow-md sm:text-[10.5px]"
          style={{ visibility: "hidden" }}
        >
          Separate fresh workspace · 0 notes
        </div>

        {/* Original 3 synthetic notes layer (exact same DOM nodes across edit, reload, and restore) */}
        <div
          ref={notesLayerRef}
          data-demo-autosave-notes=""
          className="absolute inset-0 will-change-transform"
        >
          {/* Note 1: Yellow — focal note edited inline & autosaved */}
          <div
            ref={yellowRef}
            data-demo-autosave-note="yellow"
            data-note-color="yellow"
            data-note-status="todo"
            className="absolute top-2.5 left-2.5 z-10 flex w-[130px] flex-col overflow-hidden rounded-xl border will-change-transform sm:top-4 sm:left-6 sm:w-[174px] md:top-4 md:left-4 md:w-[172px] lg:top-6 lg:left-9 lg:w-[206px]"
            style={{
              backgroundColor: yellowTheme.bgVar,
              borderColor: yellowTheme.borderVar,
              color: yellowTheme.inkVar,
              boxShadow: RESTING_NOTE_SHADOW,
            }}
          >
            <div
              className="flex shrink-0 items-center justify-between gap-1 rounded-t-[11px] border-b px-2 py-1 sm:px-2.5 sm:py-1.5"
              style={{
                backgroundColor: yellowTheme.headerVar,
                borderColor: yellowTheme.borderVar,
              }}
            >
              <GripHorizontal className="size-3 shrink-0 opacity-55 sm:size-3.5" />
              <span
                className="inline-flex shrink-0 items-center gap-1 text-[9px] font-medium sm:text-[9.5px]"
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
            <div className="flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-2 py-1.5 sm:px-2.5 sm:py-2">
              <p className="truncate text-[11px] font-semibold leading-tight sm:text-[12.5px]">
                {SYNTHETIC_NOTES.yellow.title}
              </p>
              <div
                ref={yellowEditableRef}
                data-demo-autosave-editable=""
                className="-mx-1 rounded px-1 py-0.5"
              >
                <p
                  className="line-clamp-2 text-[9.5px] leading-snug sm:text-[11px]"
                  style={{ color: yellowTheme.mutedVar }}
                >
                  <span ref={yellowBodyTextRef} data-demo-autosave-body-text="">
                    {INITIAL_YELLOW_BODY}
                  </span>
                  <span
                    ref={caretRef}
                    data-demo-autosave-caret=""
                    className="ml-px inline-block h-[9.5px] w-[1.5px] align-[-1.5px] bg-current opacity-0 sm:h-[11px]"
                  />
                </p>
              </div>
            </div>
          </div>

          {/* Note 2: Peach — In progress note */}
          <div
            ref={peachRef}
            data-demo-autosave-note="peach"
            data-note-color="peach"
            data-note-status="in_progress"
            className="absolute top-5 right-2.5 z-10 flex w-[130px] flex-col overflow-hidden rounded-xl border will-change-transform sm:top-7 sm:right-6 sm:w-[174px] md:top-8 md:right-4 md:w-[172px] lg:top-11 lg:right-9 lg:w-[206px]"
            style={{
              backgroundColor: peachTheme.bgVar,
              borderColor: peachTheme.borderVar,
              color: peachTheme.inkVar,
              boxShadow: RESTING_NOTE_SHADOW,
            }}
          >
            <div
              className="flex shrink-0 items-center justify-between gap-1 rounded-t-[11px] border-b px-2 py-1 sm:px-2.5 sm:py-1.5"
              style={{
                backgroundColor: peachTheme.headerVar,
                borderColor: peachTheme.borderVar,
              }}
            >
              <GripHorizontal className="size-3 shrink-0 opacity-55 sm:size-3.5" />
              <span
                className="inline-flex shrink-0 items-center gap-1 text-[9px] font-medium sm:text-[9.5px]"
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
            <div className="flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-2 py-1.5 sm:px-2.5 sm:py-2">
              <p className="truncate text-[11px] font-semibold leading-tight sm:text-[12.5px]">
                {SYNTHETIC_NOTES.peach.title}
              </p>
              <p
                className="line-clamp-2 text-[9.5px] leading-snug sm:text-[11px]"
                style={{ color: peachTheme.mutedVar }}
              >
                {SYNTHETIC_NOTES.peach.body}
              </p>
            </div>
          </div>

          {/* Note 3: Sage — Done note */}
          <div
            ref={sageRef}
            data-demo-autosave-note="sage"
            data-note-color="sage"
            data-note-status="done"
            className="absolute bottom-9 left-5 z-10 flex w-[142px] flex-col overflow-hidden rounded-xl border will-change-transform sm:bottom-11 sm:left-[26%] sm:w-[180px] md:bottom-11 md:left-[22%] md:w-[178px] lg:bottom-13 lg:left-[28%] lg:w-[206px]"
            style={{
              backgroundColor: sageTheme.bgVar,
              borderColor: sageTheme.borderVar,
              color: sageTheme.inkVar,
              boxShadow: RESTING_NOTE_SHADOW,
            }}
          >
            <div
              className="flex shrink-0 items-center justify-between gap-1 rounded-t-[11px] border-b px-2 py-1 sm:px-2.5 sm:py-1.5"
              style={{
                backgroundColor: sageTheme.headerVar,
                borderColor: sageTheme.borderVar,
              }}
            >
              <GripHorizontal className="size-3 shrink-0 opacity-55 sm:size-3.5" />
              <span
                className="inline-flex shrink-0 items-center gap-1 text-[9px] font-medium sm:text-[9.5px]"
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
            <div className="flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-2 py-1.5 sm:px-2.5 sm:py-2">
              <p className="truncate text-[11px] font-semibold leading-tight line-through opacity-75 sm:text-[12.5px]">
                {SYNTHETIC_NOTES.sage.title}
              </p>
              <p
                className="line-clamp-2 text-[9.5px] leading-snug sm:text-[11px]"
                style={{ color: sageTheme.mutedVar }}
              >
                {SYNTHETIC_NOTES.sage.body}
              </p>
            </div>
          </div>
        </div>

        {/* Simulated browser reload shimmer layer */}
        <div
          ref={reloadWashRef}
          data-demo-reload-wash=""
          className="pointer-events-none absolute inset-0 z-[12] bg-[#151619] opacity-0"
        />

        {/* Separate fresh empty workspace layer (mirrors NoteCanvas empty state; zero notes, no deletion) */}
        <div
          ref={emptyWorkspaceRef}
          data-demo-empty-workspace=""
          className="pointer-events-none absolute inset-0 z-[14] flex flex-col items-center justify-center gap-2.5 px-4 text-center opacity-0 will-change-transform"
          style={{ visibility: "hidden" }}
        >
          <div className="relative flex items-center justify-center">
            <div className="size-9 -rotate-6 rounded-lg border border-[#DEC96A] bg-[#FAF0B8] shadow sm:size-11" />
            <div className="-ml-4 size-9 rotate-6 rounded-lg border border-[#97C49D] bg-[#D5ECD7] shadow sm:-ml-5 sm:size-11" />
          </div>
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-white sm:text-sm">
              Your workspace is clear
            </p>
            <p className="text-[10px] text-white/60 sm:text-[11px]">
              Fresh browser · 0 saved notes
            </p>
          </div>
        </div>

        {/* Static SSR / no-JS / reduced-motion bottom portable backup cue */}
        <div
          ref={staticBackupPillRef}
          data-demo-static-backup-pill=""
          className="pointer-events-none absolute bottom-2 left-2.5 z-[15] flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-lg border border-white/12 bg-[#1c1e23]/92 px-2 py-1 text-[9.5px] text-white/75 shadow-sm sm:bottom-2.5 sm:left-3.5 sm:px-2.5 sm:text-[10.5px]"
        >
          <FileJson className="size-3 shrink-0 text-[#FAF0B8]" />
          <span className="truncate font-mono text-white/90">
            {SYNTHETIC_BACKUP_FILENAME}
          </span>
          <span className="hidden shrink-0 text-white/55 sm:inline">
            · Portable JSON
          </span>
        </div>

        {/* Invisible anchor defining exact resting slot for the animated download file chip */}
        <div
          ref={downloadTrayAnchorRef}
          className="pointer-events-none absolute bottom-2 left-2.5 h-6 w-[184px] sm:bottom-2.5 sm:left-3.5"
        />
      </div>

      {/* 4. Simulated Backup & restore dialog overlay (strictly contained inside stage) */}
      <div className="pointer-events-none absolute inset-x-0 top-[26px] bottom-0 z-[25] flex items-center justify-center p-2 sm:top-[28px] sm:p-4">
        <div
          ref={dialogScrimRef}
          data-demo-dialog-scrim=""
          className="absolute inset-0 bg-black/58 opacity-0"
          style={{ visibility: "hidden" }}
        />

        <div
          ref={dialogPanelRef}
          data-demo-backup-dialog=""
          data-demo-dialog-view="closed"
          className="relative z-10 w-full max-w-[272px] overflow-hidden rounded-xl border border-white/15 bg-[#1c1e23] opacity-0 shadow-2xl will-change-transform sm:max-w-[376px]"
          style={{ visibility: "hidden" }}
        >
          {/* Authentic Note It! pastel accent bar from NotesBackupDialog */}
          <div className="h-1 w-full bg-gradient-to-r from-[#FAF0B8] via-[#FAD8C4] to-[#D5ECD7]" />

          {/* Dialog header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-2.5 py-2 sm:px-3.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-md border border-white/12 bg-white/[0.06] text-white sm:size-6">
                <DatabaseBackup className="size-3 sm:size-3.5" />
              </span>
              <span className="truncate text-[11px] font-semibold text-white sm:text-xs">
                Backup &amp; restore
              </span>
            </div>
            <span
              ref={dialogSavedCountRef}
              data-demo-dialog-saved-count=""
              className="shrink-0 text-[9.5px] text-white/60 sm:text-[10px]"
            >
              3 saved notes
            </span>
          </div>

          {/* Stacked dialog body layers (both kept mounted for deterministic hotspot measurement) */}
          <div className="grid min-w-0 p-2.5 sm:p-3">
            {/* Layer A: Download backup + Choose backup file */}
            <div
              ref={dialogMainLayerRef}
              data-demo-dialog-main=""
              className="[grid-area:1/1] flex min-w-0 flex-col justify-between gap-2"
            >
              {/* Export section */}
              <div className="min-w-0 rounded-lg border border-white/10 bg-black/28 p-2 sm:p-2.5">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-medium text-white sm:text-[11px]">
                      Saved notes
                    </p>
                    <p className="truncate text-[9px] text-white/58 sm:text-[10px]">
                      Portable JSON copy
                    </p>
                  </div>
                  <span
                    ref={downloadBtnRef}
                    data-demo-download-btn=""
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-white/18 bg-white/[0.08] px-2 py-1 text-[9.5px] font-medium text-white sm:px-2.5 sm:text-[10.5px]"
                  >
                    <Download className="size-2.5 shrink-0 sm:size-3" />
                    <span>Download backup</span>
                  </span>
                </div>

                <div
                  ref={downloadStartedRowRef}
                  data-demo-download-started=""
                  className="mt-1.5 flex min-w-0 items-center gap-1.5 rounded-md border border-emerald-400/30 bg-emerald-500/12 px-2 py-1 text-[9px] text-emerald-200 opacity-0 sm:text-[10px]"
                  style={{ visibility: "hidden" }}
                >
                  <CheckCircle2 className="size-3 shrink-0 text-emerald-400" />
                  <span className="min-w-0 truncate">
                    Download started ·{" "}
                    <span className="font-mono">
                      {SYNTHETIC_BACKUP_FILENAME}
                    </span>
                  </span>
                </div>
              </div>

              {/* Restore section */}
              <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/28 p-2 sm:p-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[10px] font-medium text-white sm:text-[11px]">
                    Restore
                  </p>
                  <p className="truncate text-[9px] text-white/58 sm:text-[10px]">
                    Preview before adding
                  </p>
                </div>
                <span
                  ref={chooseFileBtnRef}
                  data-demo-choose-file-btn=""
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-white/12 bg-white/12 px-2 py-1 text-[9.5px] font-medium text-white sm:px-2.5 sm:text-[10.5px]"
                >
                  <Upload className="size-2.5 shrink-0 sm:size-3" />
                  <span>Choose backup file</span>
                </span>
              </div>
            </div>

            {/* Layer B: Restore preview (In backup 3, To add 3, Already saved 0, Conflicts 0) */}
            <div
              ref={dialogPreviewLayerRef}
              data-demo-dialog-preview=""
              className="[grid-area:1/1] flex min-w-0 flex-col justify-between gap-2 opacity-0"
              style={{ visibility: "hidden" }}
            >
              <div className="flex min-w-0 items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[9.5px] sm:text-[10.5px]">
                <FileJson className="size-3.5 shrink-0 text-[#FAF0B8]" />
                <span
                  data-demo-preview-filename=""
                  className="min-w-0 truncate font-mono font-medium text-white"
                >
                  {SYNTHETIC_BACKUP_FILENAME}
                </span>
                <span className="shrink-0 text-white/58">
                  · {SYNTHETIC_BACKUP_SIZE_LABEL}
                </span>
              </div>

              <div className="grid min-w-0 grid-cols-2 gap-1.5 sm:grid-cols-4">
                <div
                  data-demo-preview-stat="in-backup"
                  className="min-w-0 rounded-md border border-white/10 bg-black/30 px-2 py-1.5"
                >
                  <p className="truncate text-[8.5px] text-white/60 sm:text-[9.5px]">
                    In backup
                  </p>
                  <p className="text-xs font-semibold tabular-nums text-white sm:text-sm">
                    {RESTORE_PREVIEW_COUNTS.inBackup}
                  </p>
                </div>
                <div
                  data-demo-preview-stat="to-add"
                  className="min-w-0 rounded-md border border-emerald-400/32 bg-emerald-500/[0.08] px-2 py-1.5"
                >
                  <p className="truncate text-[8.5px] text-white/65 sm:text-[9.5px]">
                    To add
                  </p>
                  <p className="text-xs font-semibold tabular-nums text-emerald-300 sm:text-sm">
                    {RESTORE_PREVIEW_COUNTS.toAdd}
                  </p>
                </div>
                <div
                  data-demo-preview-stat="already-saved"
                  className="min-w-0 rounded-md border border-white/10 bg-black/30 px-2 py-1.5"
                >
                  <p className="truncate text-[8.5px] text-white/60 sm:text-[9.5px]">
                    Already saved
                  </p>
                  <p className="text-xs font-semibold tabular-nums text-white sm:text-sm">
                    {RESTORE_PREVIEW_COUNTS.alreadySaved}
                  </p>
                </div>
                <div
                  data-demo-preview-stat="conflicts"
                  className="min-w-0 rounded-md border border-white/10 bg-black/30 px-2 py-1.5"
                >
                  <p className="truncate text-[8.5px] text-white/60 sm:text-[9.5px]">
                    Conflicts
                  </p>
                  <p className="text-xs font-semibold tabular-nums text-white sm:text-sm">
                    {RESTORE_PREVIEW_COUNTS.conflicts}
                  </p>
                </div>
              </div>

              <div className="flex min-w-0 items-center justify-between gap-2 pt-0.5">
                <div className="flex min-w-0 items-center gap-1 text-[9.5px] sm:text-[10px]">
                  <CheckCircle2
                    ref={previewDoneIconRef}
                    className="size-3 shrink-0 text-emerald-400"
                    style={{ display: "none" }}
                  />
                  <span
                    ref={previewStatusTextRef}
                    data-demo-preview-status=""
                    className="truncate text-white/72"
                  >
                    Ready to add 3 notes
                  </span>
                </div>
                <span
                  ref={confirmRestoreBtnRef}
                  data-demo-confirm-restore-btn=""
                  className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-[#FAF0B8] px-2.5 py-1 text-[9.5px] font-semibold text-[#1c1a12] shadow-sm sm:text-[10.5px]"
                >
                  Confirm restore
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Simulated compact file chooser sheet (presentation only; never touches OS/disk) */}
        <div
          ref={filePickerRef}
          data-demo-file-picker=""
          className="absolute z-20 w-[236px] rounded-lg border border-white/20 bg-[#252830] p-2 opacity-0 shadow-2xl will-change-transform sm:w-[272px] sm:p-2.5"
          style={{ visibility: "hidden" }}
        >
          <div className="mb-1.5 flex items-center justify-between text-[9px] font-medium text-white/60 sm:text-[9.5px]">
            <span>Select backup file</span>
            <span className="text-white/45">Downloads</span>
          </div>
          <div
            ref={filePickerRowRef}
            data-demo-file-picker-row=""
            data-backup-filename={SYNTHETIC_BACKUP_FILENAME}
            className="flex items-center justify-between gap-1.5 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1.5"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <FileJson className="size-3.5 shrink-0 text-[#FAF0B8]" />
              <span className="truncate font-mono text-[9.5px] font-medium text-white sm:text-[10px]">
                {SYNTHETIC_BACKUP_FILENAME}
              </span>
            </div>
            <span className="shrink-0 text-[9px] text-white/58">
              {SYNTHETIC_BACKUP_SIZE_LABEL}
            </span>
          </div>
        </div>
      </div>

      {/* 5. Animated exported JSON file chip (emerges from Download backup into download tray) */}
      <div
        ref={downloadFileChipRef}
        data-demo-download-file=""
        data-backup-filename={SYNTHETIC_BACKUP_FILENAME}
        className="pointer-events-none absolute top-0 left-0 z-30 flex items-center gap-1.5 rounded-lg border border-[#FAF0B8]/35 bg-[#1e2027]/96 px-2 py-1 text-[9.5px] text-white opacity-0 shadow-lg will-change-transform sm:px-2.5 sm:text-[10px]"
        style={{ visibility: "hidden" }}
      >
        <FileJson className="size-3 shrink-0 text-[#FAF0B8]" />
        <span className="font-mono font-medium">
          {SYNTHETIC_BACKUP_FILENAME}
        </span>
      </div>

      {/* Top specular rim matching FreeformCanvasDemo & ListViewDemo */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[35] h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />

      {/* 6. Decorative simulated cursor overlay (pointer-events-none; never replaces user cursor) */}
      <div
        ref={cursorRef}
        data-demo-autosave-cursor=""
        data-demo-cursor-mode="hidden"
        data-demo-cursor-x="0"
        data-demo-cursor-y="0"
        className="pointer-events-none absolute top-0 left-0 z-40 opacity-0 will-change-transform"
      >
        <span
          ref={pressRingRef}
          data-demo-autosave-press-ring=""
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
