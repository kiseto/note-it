"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileJson,
  HardDrive,
  Info,
  Loader2,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Upload,
} from "lucide-react";
import {
  NOTES_BACKUP_MAX_BYTES,
  NotesBackupError,
  type NotesBackupService,
} from "@/lib/contracts/notes-backup";
import type { NoteDTO } from "@/lib/contracts/notes";
import type { NotesStorageProvider } from "@/lib/contracts/notes-storage";
import type { NoteRecord } from "@/lib/notes-store";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  BackupDownloadUrlRegistry,
  MAX_RENDERED_CONFLICTS,
  describeDownloadStarted,
  describePreviewOutcome,
  describeRestoreSuccess,
  formatBackupByteSize,
  formatBackupConflict,
  normalizeBackupError,
  pluralizeNotes,
  serializeBackupForDownload,
  summarizeBackupConflicts,
  type BackupExportState,
  type BackupRestoreState,
} from "./notes-backup-flow";

export interface BackupRestoreRefreshResult {
  ok: boolean;
  errorMessage: string | null;
}

export interface NotesBackupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provider: NotesStorageProvider;
  backupService: NotesBackupService;
  records: readonly NoteRecord[];
  onAfterRestore: () => Promise<BackupRestoreRefreshResult>;
  finalFocus?: React.ComponentProps<typeof DialogContent>["finalFocus"];
}

export function NotesBackupDialog({
  open,
  onOpenChange,
  provider,
  backupService,
  records,
  onAfterRestore,
  finalFocus,
}: NotesBackupDialogProps) {
  const [exportState, setExportState] = React.useState<BackupExportState>({
    phase: "idle",
  });
  const [restoreState, setRestoreState] = React.useState<BackupRestoreState>({
    phase: "idle",
  });

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const chooseFileButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const flowSeqRef = React.useRef(0);
  const exportSeqRef = React.useRef(0);
  const isMountedRef = React.useRef(true);
  const [downloadRegistry] = React.useState(
    () =>
      new BackupDownloadUrlRegistry({
        createObjectURL: (blob) => URL.createObjectURL(blob),
        revokeObjectURL: (url) => URL.revokeObjectURL(url),
      })
  );

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      flowSeqRef.current += 1;
      exportSeqRef.current += 1;
      downloadRegistry.revokeAll();
    };
  }, [downloadRegistry]);

  const isRestoring = restoreState.phase === "restoring";
  const isExporting = exportState.phase === "exporting";

  const savedCount = React.useMemo(
    () => records.filter((record) => record.confirmed !== null).length,
    [records]
  );

  const unsavedCount = React.useMemo(
    () => records.filter((record) => record.hasUnsavedChanges).length,
    [records]
  );

  const existingNotesById = React.useMemo(() => {
    const map = new Map<string, NoteDTO>();
    for (const record of records) {
      const target = record.confirmed ?? record.note;
      map.set(target.id.toLowerCase(), target);
    }
    return map;
  }, [records]);

  const clearFileInput = React.useCallback(() => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const resetDialogState = React.useCallback(() => {
    flowSeqRef.current += 1;
    exportSeqRef.current += 1;
    clearFileInput();
    setExportState({ phase: "idle" });
    setRestoreState({ phase: "idle" });
  }, [clearFileInput]);

  const handleDialogOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && isRestoring) {
        return;
      }
      if (!nextOpen) {
        resetDialogState();
      }
      onOpenChange(nextOpen);
    },
    [isRestoring, onOpenChange, resetDialogState]
  );

  const handleCancelRestore = React.useCallback(() => {
    if (isRestoring) return;
    flowSeqRef.current += 1;
    clearFileInput();
    chooseFileButtonRef.current?.focus({ preventScroll: true });
    setRestoreState({ phase: "idle" });
  }, [clearFileInput, isRestoring]);

  const handleOpenFilePicker = React.useCallback(() => {
    if (isRestoring || isExporting) return;
    clearFileInput();
    fileInputRef.current?.click();
  }, [clearFileInput, isExporting, isRestoring]);

  const runPreview = React.useCallback(
    async (fileName: string, fileSize: number, bytes: ArrayBuffer, seq: number) => {
      setRestoreState({
        phase: "previewing",
        fileName,
        fileSize,
      });

      try {
        const preview = await backupService.previewBackup(bytes);
        if (seq !== flowSeqRef.current || !isMountedRef.current) {
          return;
        }

        if (preview.conflicts.length > 0) {
          setRestoreState({
            phase: "conflict",
            source: "preview",
            fileName,
            fileSize,
            bytes,
            preview,
          });
          return;
        }

        setRestoreState({
          phase: "preview_ready",
          fileName,
          fileSize,
          bytes,
          preview,
        });
      } catch (error) {
        if (seq !== flowSeqRef.current || !isMountedRef.current) {
          return;
        }
        setRestoreState({
          phase: "error",
          stage: "preview",
          fileName,
          fileSize,
          bytes,
          preview: null,
          error: normalizeBackupError(error, "preview"),
        });
      }
    },
    [backupService]
  );

  const handleFileChange = React.useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // Reset immediately so reselecting the same file always triggers onChange
      event.target.value = "";
      if (!file || isRestoring || isExporting) return;

      const seq = ++flowSeqRef.current;
      const fileName = file.name || "backup.json";
      const fileSize = file.size;

      if (fileSize > NOTES_BACKUP_MAX_BYTES) {
        setRestoreState({
          phase: "error",
          stage: "read",
          fileName,
          fileSize,
          bytes: null,
          preview: null,
          error: normalizeBackupError(
            new NotesBackupError(
              "BACKUP_TOO_LARGE",
              `Backup file is ${formatBackupByteSize(fileSize)}. Maximum supported size is 16 MiB.`
            ),
            "read"
          ),
        });
        return;
      }

      setRestoreState({
        phase: "previewing",
        fileName,
        fileSize,
      });

      let bytes: ArrayBuffer;
      try {
        bytes = await file.arrayBuffer();
      } catch (error) {
        if (seq !== flowSeqRef.current || !isMountedRef.current) {
          return;
        }
        setRestoreState({
          phase: "error",
          stage: "read",
          fileName,
          fileSize,
          bytes: null,
          preview: null,
          error: normalizeBackupError(
            new NotesBackupError(
              "INVALID_BACKUP",
              error instanceof Error && error.message
                ? `Could not read "${fileName}": ${error.message}`
                : `Could not read "${fileName}".`
            ),
            "read"
          ),
        });
        return;
      }

      if (seq !== flowSeqRef.current || !isMountedRef.current) {
        return;
      }

      await runPreview(fileName, bytes.byteLength, bytes, seq);
    },
    [isExporting, isRestoring, runPreview]
  );

  const handleRecheckPreview = React.useCallback(() => {
    if (isRestoring || isExporting) return;
    if (
      restoreState.phase !== "conflict" &&
      restoreState.phase !== "error"
    ) {
      return;
    }
    if (!restoreState.bytes || !restoreState.fileName) return;

    const seq = ++flowSeqRef.current;
    void runPreview(
      restoreState.fileName,
      restoreState.fileSize ?? restoreState.bytes.byteLength,
      restoreState.bytes,
      seq
    );
  }, [isExporting, isRestoring, restoreState, runPreview]);

  const handleConfirmRestore = React.useCallback(async () => {
    if (isRestoring || isExporting) return;
    if (
      restoreState.phase !== "preview_ready" &&
      !(restoreState.phase === "error" && restoreState.stage === "restore" && restoreState.bytes && restoreState.preview)
    ) {
      return;
    }

    const { fileName, fileSize, bytes, preview } =
      restoreState.phase === "preview_ready"
        ? restoreState
        : {
            fileName: restoreState.fileName ?? "backup.json",
            fileSize: restoreState.fileSize ?? restoreState.bytes!.byteLength,
            bytes: restoreState.bytes!,
            preview: restoreState.preview!,
          };

    const seq = ++flowSeqRef.current;
    setRestoreState({
      phase: "restoring",
      fileName,
      fileSize,
      bytes,
      preview,
    });

    try {
      const result = await backupService.restoreBackup(bytes);

      if (result.status === "conflict") {
        if (seq !== flowSeqRef.current || !isMountedRef.current) {
          return;
        }
        setRestoreState({
          phase: "conflict",
          source: "restore_recheck",
          fileName,
          fileSize,
          bytes,
          preview: result.preview,
        });
        return;
      }

      // Always reconcile NotesStore after a committed restore, even if unmounted
      const refresh = await onAfterRestore();
      if (seq !== flowSeqRef.current || !isMountedRef.current) {
        return;
      }

      setRestoreState({
        phase: "restored",
        fileName,
        added: result.added,
        unchanged: result.unchanged,
        refreshError: refresh.ok
          ? null
          : (refresh.errorMessage ?? "Could not refresh the workspace."),
        isRefreshing: false,
      });
    } catch (error) {
      if (seq !== flowSeqRef.current || !isMountedRef.current) {
        return;
      }
      setRestoreState({
        phase: "error",
        stage: "restore",
        fileName,
        fileSize,
        bytes,
        preview,
        error: normalizeBackupError(error, "restore"),
      });
    }
  }, [backupService, isExporting, isRestoring, onAfterRestore, restoreState]);

  const handleRetryPostRestoreRefresh = React.useCallback(async () => {
    if (restoreState.phase !== "restored" || restoreState.isRefreshing) return;
    const seq = flowSeqRef.current;
    setRestoreState((prev) =>
      prev.phase === "restored" ? { ...prev, isRefreshing: true } : prev
    );
    const refresh = await onAfterRestore();
    if (seq !== flowSeqRef.current || !isMountedRef.current) return;
    setRestoreState((prev) =>
      prev.phase === "restored"
        ? {
            ...prev,
            isRefreshing: false,
            refreshError: refresh.ok
              ? null
              : (refresh.errorMessage ?? "Could not refresh the workspace."),
          }
        : prev
    );
  }, [onAfterRestore, restoreState]);

  const handleDownloadBackup = React.useCallback(async () => {
    if (isExporting || isRestoring) return;
    const seq = ++exportSeqRef.current;
    setExportState({ phase: "exporting" });

    try {
      const backup = await backupService.exportBackup();
      if (seq !== exportSeqRef.current || !isMountedRef.current) {
        return;
      }

      const serializedResult = serializeBackupForDownload(backup, {
        maxBytes: NOTES_BACKUP_MAX_BYTES,
      });
      if (!serializedResult.ok) {
        throw new NotesBackupError(serializedResult.code, serializedResult.message);
      }
      const serialized = serializedResult.download;
      const blob = new Blob([serialized.json], { type: "application/json" });
      if (
        typeof URL === "undefined" ||
        typeof URL.createObjectURL !== "function" ||
        typeof URL.revokeObjectURL !== "function"
      ) {
        throw new NotesBackupError(
          "INTERNAL_ERROR",
          "Browser file download is unavailable in this environment."
        );
      }

      const url = downloadRegistry.createAndScheduleRevoke(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = serialized.filename;
      anchor.rel = "noopener";
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
      }

      if (seq !== exportSeqRef.current || !isMountedRef.current) {
        return;
      }

      setExportState({
        phase: "success",
        noteCount: serialized.noteCount,
        filename: serialized.filename,
        byteLength: serialized.byteLength,
      });
    } catch (error) {
      if (seq !== exportSeqRef.current || !isMountedRef.current) {
        return;
      }
      setExportState({
        phase: "error",
        error: normalizeBackupError(error, "export"),
      });
    }
  }, [backupService, downloadRegistry, isExporting, isRestoring]);

  const conflictSummary =
    restoreState.phase === "conflict"
      ? summarizeBackupConflicts(restoreState.preview.conflicts)
      : null;

  const renderedConflicts = React.useMemo(() => {
    if (restoreState.phase !== "conflict") return [];
    return restoreState.preview.conflicts
      .slice(0, MAX_RENDERED_CONFLICTS)
      .map((conflict) => formatBackupConflict(conflict, existingNotesById));
  }, [existingNotesById, restoreState]);

  const hiddenConflictCount =
    restoreState.phase === "conflict"
      ? Math.max(0, restoreState.preview.conflicts.length - MAX_RENDERED_CONFLICTS)
      : 0;

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        showCloseButton={!isRestoring}
        finalFocus={finalFocus}
        className="workspace-scrollbar sm:max-w-lg max-h-[calc(100dvh-2rem)] min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain border-border dark:border-white/12 bg-popover p-0"
      >
        <div
          className="h-1.5 w-full bg-gradient-to-r from-[#FAF0B8] via-[#FAD8C4] to-[#D5ECD7]"
          aria-hidden="true"
        />

        <div className="grid min-w-0 gap-4 p-4 sm:p-5">
          <DialogHeader className="min-w-0">
            <div className="flex items-center gap-2 pr-8">
              <span
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/60 text-foreground dark:border-white/12 dark:bg-white/6"
                aria-hidden="true"
              >
                <DatabaseBackup className="size-4" />
              </span>
              <DialogTitle className="text-base font-semibold">
                Backup &amp; restore
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
              Download a JSON copy of your saved notes or restore notes from a
              previous Note It! backup.
            </DialogDescription>
          </DialogHeader>

          {/* Storage scope and saved-notes notice */}
          <section
            aria-label="Storage scope"
            className="rounded-lg border border-border bg-muted/45 p-3 text-xs leading-relaxed text-muted-foreground dark:border-white/10 dark:bg-white/[0.03]"
          >
            <div className="flex items-start gap-2.5">
              {provider === "indexeddb" ? (
                <HardDrive
                  className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-[#FAF0B8]"
                  aria-hidden="true"
                />
              ) : (
                <Info
                  className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-[#FAF0B8]"
                  aria-hidden="true"
                />
              )}
              <div className="grid gap-1.5 min-w-0">
                {provider === "indexeddb" ? (
                  <p className="text-foreground/90">
                    Notes are stored locally in{" "}
                    <strong className="font-medium text-foreground">
                      this browser profile on this website address (origin)
                    </strong>
                    . Clearing browser site data or switching browsers, profiles,
                    or devices will not include them unless you download a
                    backup.
                  </p>
                ) : (
                  <p className="text-foreground/90">
                    Notes are stored in this workspace&apos;s configured
                    database. Backups use the same versioned JSON format across
                    storage modes.
                  </p>
                )}
                <p>
                  Backups cover{" "}
                  <strong className="font-medium text-foreground">
                    saved main-canvas notes only
                  </strong>{" "}
                  and{" "}
                  <strong className="font-medium text-foreground">
                    exclude hidden notes
                  </strong>
                  . They are saved as plain JSON text, and unsaved edits are not
                  included until saved.
                </p>
              </div>
            </div>
          </section>

          {/* Contextual unsaved edits notice */}
          {unsavedCount > 0 && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-2 rounded-lg border border-amber-600/25 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-300/25 dark:bg-amber-500/10 dark:text-amber-100"
            >
              <AlertTriangle
                className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-300"
                aria-hidden="true"
              />
              <p className="min-w-0">
                {unsavedCount === 1
                  ? "1 note has unsaved changes. Downloaded backups only include saved notes; restoring will keep your unsaved edits and retry states."
                  : `${unsavedCount} notes have unsaved changes. Downloaded backups only include saved notes; restoring will keep your unsaved edits and retry states.`}
              </p>
            </div>
          )}

          {/* Section 1: Download / Export */}
          <section
            aria-labelledby="backup-download-heading"
            className="grid min-w-0 gap-3 rounded-lg border border-border bg-muted/45 p-3.5 dark:border-white/10 dark:bg-black/20"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="grid gap-0.5 min-w-0">
                <h3
                  id="backup-download-heading"
                  className="text-sm font-medium text-foreground"
                >
                  Download backup
                </h3>
                <p className="text-xs text-muted-foreground">
                  {savedCount === 1
                    ? "1 saved note currently on this board"
                    : `${savedCount} saved notes currently on this board`}{" "}
                  · JSON up to 16 MiB
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="default"
                onClick={() => void handleDownloadBackup()}
                disabled={isExporting || isRestoring}
                aria-busy={isExporting}
                className="w-full sm:w-auto shrink-0"
              >
                {isExporting ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                    <span>Preparing backup…</span>
                  </>
                ) : (
                  <>
                    <Download className="size-4" aria-hidden="true" />
                    <span>Download backup</span>
                  </>
                )}
              </Button>
            </div>

            {exportState.phase === "success" && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-start gap-2 rounded-md border border-emerald-600/25 bg-emerald-50 px-3 py-2 text-xs text-emerald-950 dark:border-emerald-400/25 dark:bg-emerald-500/10 dark:text-emerald-200"
              >
                <CheckCircle2
                  className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words">
                  {describeDownloadStarted(
                    exportState.noteCount,
                    exportState.filename
                  )}{" "}
                  ({formatBackupByteSize(exportState.byteLength)})
                </span>
              </div>
            )}

            {exportState.phase === "error" && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex flex-col gap-2 rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs text-red-800 dark:border-destructive/40 dark:text-red-200 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="grid gap-0.5 min-w-0">
                  <p className="font-medium text-red-900 dark:text-red-100">
                    {exportState.error.title}
                  </p>
                  <p className="break-words">{exportState.error.message}</p>
                </div>
                {exportState.error.canRetry && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => void handleDownloadBackup()}
                    disabled={isRestoring}
                    className="w-full sm:w-auto shrink-0"
                  >
                    <RotateCw className="size-3" aria-hidden="true" />
                    Try again
                  </Button>
                )}
              </div>
            )}
          </section>

          {/* Section 2: Restore / Import */}
          <section
            aria-labelledby="backup-restore-heading"
            className="grid min-w-0 gap-3 rounded-lg border border-border bg-muted/45 p-3.5 dark:border-white/10 dark:bg-black/20"
          >
            <div className="grid gap-0.5">
              <h3
                id="backup-restore-heading"
                className="text-sm font-medium text-foreground"
              >
                Restore from backup
              </h3>
              <p className="text-xs text-muted-foreground">
                Preview a Note It! JSON file before adding notes. Existing saved
                notes are never overwritten.
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              tabIndex={-1}
              aria-label="Select backup JSON file"
              onChange={(event) => void handleFileChange(event)}
              disabled={isRestoring || isExporting}
              className="sr-only"
              data-testid="backup-file-input"
            />

            <div>
              <Button
                ref={chooseFileButtonRef}
                type="button"
                variant="secondary"
                onClick={handleOpenFilePicker}
                disabled={isExporting || isRestoring}
                className="w-full sm:w-auto"
              >
                <Upload className="size-4" aria-hidden="true" />
                {restoreState.phase === "idle" ? "Choose backup file" : "Choose another file"}
              </Button>
            </div>

            {/* Phase: previewing */}
            {restoreState.phase === "previewing" && (
              <div
                role="status"
                aria-live="polite"
                aria-busy="true"
                className="grid gap-3 rounded-md border border-border bg-background/70 p-3 dark:border-white/10 dark:bg-white/[0.03]"
              >
                <div className="flex items-center gap-2 text-xs text-foreground">
                  <Loader2
                    className="size-4 shrink-0 animate-spin motion-reduce:animate-none text-amber-700 dark:text-[#FAF0B8]"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 break-all">
                    Checking <strong className="font-medium">{restoreState.fileName}</strong>{" "}
                    ({formatBackupByteSize(restoreState.fileSize)})…
                  </span>
                </div>
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleCancelRestore}
                    className="w-full sm:w-auto"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {/* Phase: preview_ready */}
            {restoreState.phase === "preview_ready" && (
              <div
                className="grid gap-3 rounded-md border border-border bg-background/70 p-3 dark:border-white/12 dark:bg-white/[0.03]"
                data-testid="backup-preview-panel"
              >
                <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
                  <FileJson className="size-4 shrink-0 text-amber-700 dark:text-[#FAF0B8]" aria-hidden="true" />
                  <span className="truncate font-medium text-foreground" title={restoreState.fileName}>
                    {restoreState.fileName}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    · {formatBackupByteSize(restoreState.fileSize)}
                  </span>
                </div>

                <dl
                  aria-label="Backup preview summary"
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                >
                  <PreviewStat label="In backup" value={restoreState.preview.total} />
                  <PreviewStat
                    label="To add"
                    value={restoreState.preview.added}
                    tone={restoreState.preview.added > 0 ? "positive" : "neutral"}
                  />
                  <PreviewStat
                    label="Already saved"
                    value={restoreState.preview.unchanged}
                  />
                  <PreviewStat label="Conflicts" value={0} />
                </dl>

                <p
                  role="status"
                  aria-live="polite"
                  className="text-xs leading-relaxed text-foreground/90"
                >
                  {describePreviewOutcome(restoreState.preview)}
                </p>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleCancelRestore}
                    className="w-full sm:w-auto"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleConfirmRestore()}
                    disabled={isExporting}
                    className="w-full sm:w-auto"
                  >
                    Confirm restore
                  </Button>
                </div>
              </div>
            )}

            {/* Phase: conflict (from preview or rechecked during restore) */}
            {restoreState.phase === "conflict" && conflictSummary && (
              <div
                className="grid min-w-0 gap-3 rounded-md border border-destructive/35 bg-destructive/10 p-3 dark:border-destructive/40"
                data-testid="backup-conflict-panel"
              >
                <div className="flex items-center gap-2 text-xs text-red-800 dark:text-red-200/90 min-w-0">
                  <FileJson className="size-4 shrink-0 text-red-600 dark:text-red-300" aria-hidden="true" />
                  <span className="truncate font-medium text-red-950 dark:text-red-100" title={restoreState.fileName}>
                    {restoreState.fileName}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    · {formatBackupByteSize(restoreState.fileSize)}
                  </span>
                </div>

                <div
                  role="alert"
                  aria-live="assertive"
                  className="flex items-start gap-2 text-xs text-red-950 dark:text-red-100"
                >
                  <ShieldAlert
                    className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-300"
                    aria-hidden="true"
                  />
                  <div className="grid gap-1 min-w-0">
                    <p className="font-semibold">
                      {restoreState.source === "restore_recheck"
                        ? "Restore cancelled — workspace changed"
                        : "Restore blocked — conflicts found"}
                    </p>
                    <p className="leading-relaxed text-red-800 dark:text-red-200">
                      {restoreState.source === "restore_recheck"
                        ? "Your saved notes changed since the preview, so no notes were added or modified. Review the updated conflicts below."
                        : "Restore was refused to protect existing saved notes, permanently reserved IDs from deleted notes, and stacking order. No notes were added or modified."}
                    </p>
                  </div>
                </div>

                <dl
                  aria-label="Conflict preview summary"
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                >
                  <PreviewStat label="In backup" value={restoreState.preview.total} />
                  <PreviewStat label="Eligible to add" value={restoreState.preview.added} />
                  <PreviewStat label="Already saved" value={restoreState.preview.unchanged} />
                  <PreviewStat
                    label="Conflicts"
                    value={conflictSummary.total}
                    tone="danger"
                  />
                </dl>

                <div className="grid gap-1.5">
                  <p className="text-xs font-medium text-red-950 dark:text-red-100">
                    {conflictSummary.total}{" "}
                    {conflictSummary.total === 1 ? "conflict" : "conflicts"}
                    {" ("}
                    {[
                      conflictSummary.idCount > 0
                        ? `${conflictSummary.idCount} ID`
                        : null,
                      conflictSummary.stackingCount > 0
                        ? `${conflictSummary.stackingCount} stacking`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    {")"}
                  </p>
                  <ScrollArea
                    className="max-h-44 rounded-md"
                    viewportClassName="pr-2.5"
                    data-testid="backup-conflicts-scroll-area"
                  >
                    <ul
                      aria-label="Backup conflicts"
                      className="grid gap-1.5 text-xs"
                    >
                      {renderedConflicts.map((item) => (
                        <li
                          key={item.key}
                          className="rounded-md border border-red-600/20 bg-white/80 p-2 text-red-950 dark:border-red-400/20 dark:bg-black/30 dark:text-red-100"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex rounded bg-red-600/12 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-900 dark:bg-red-500/25 dark:text-red-100">
                              {item.badge}
                            </span>
                            <span className="min-w-0 break-words">
                              {item.summary}
                            </span>
                          </div>
                          <div className="mt-1 grid gap-0.5 font-mono text-[11px] text-red-900/80 dark:text-red-200/80">
                            {item.details.map((detail) => (
                              <span key={detail} className="break-all">
                                {detail}
                              </span>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </ScrollArea>
                  {hiddenConflictCount > 0 && (
                    <p className="text-[11px] text-red-800/80 dark:text-red-200/80">
                      And {hiddenConflictCount} more{" "}
                      {hiddenConflictCount === 1 ? "conflict" : "conflicts"}.
                    </p>
                  )}
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleCancelRestore}
                    className="w-full sm:w-auto"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleRecheckPreview}
                    disabled={isExporting}
                    className="w-full sm:w-auto"
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    Recheck file
                  </Button>
                </div>
              </div>
            )}

            {/* Phase: restoring */}
            {restoreState.phase === "restoring" && (
              <div
                role="status"
                aria-live="polite"
                aria-busy="true"
                className="grid gap-1.5 rounded-md border border-border bg-background/70 p-3 text-xs dark:border-white/12 dark:bg-white/[0.03]"
              >
                <div className="flex items-center gap-2 font-medium text-foreground">
                  <Loader2
                    className="size-4 shrink-0 animate-spin motion-reduce:animate-none text-amber-700 dark:text-[#FAF0B8]"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 break-all">
                    {restoreState.preview.added > 0
                      ? `Restoring ${pluralizeNotes(restoreState.preview.added)} from ${restoreState.fileName}…`
                      : `Verifying and restoring ${restoreState.fileName}…`}
                  </span>
                </div>
                <p className="text-muted-foreground">
                  Rechecking conflicts and writing saved notes atomically. Keep
                  this dialog open until restore finishes.
                </p>
              </div>
            )}

            {/* Phase: error */}
            {restoreState.phase === "error" && (
              <div
                className="grid gap-3 rounded-md border border-destructive/35 bg-destructive/10 p-3 dark:border-destructive/40"
                data-testid="backup-error-panel"
              >
                {restoreState.fileName && (
                  <div className="flex items-center gap-2 text-xs text-red-800 dark:text-red-200/90 min-w-0">
                    <FileJson className="size-4 shrink-0 text-red-600 dark:text-red-300" aria-hidden="true" />
                    <span className="truncate font-medium text-red-950 dark:text-red-100" title={restoreState.fileName}>
                      {restoreState.fileName}
                    </span>
                    {restoreState.fileSize !== null && (
                      <span className="shrink-0 tabular-nums">
                        · {formatBackupByteSize(restoreState.fileSize)}
                      </span>
                    )}
                  </div>
                )}

                <div
                  role="alert"
                  aria-live="assertive"
                  className="flex items-start gap-2 text-xs text-red-950 dark:text-red-100"
                >
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-300"
                    aria-hidden="true"
                  />
                  <div className="grid gap-1 min-w-0">
                    <p className="font-semibold">{restoreState.error.title}</p>
                    <p className="leading-relaxed text-red-800 dark:text-red-200 break-words">
                      {restoreState.error.message}
                    </p>
                    <p className="text-red-800/80 dark:text-red-200/80">
                      No notes were added or modified.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleCancelRestore}
                    className="w-full sm:w-auto"
                  >
                    Cancel
                  </Button>
                  {restoreState.error.canRetry && restoreState.bytes && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={
                        restoreState.stage === "restore" && restoreState.preview
                          ? () => void handleConfirmRestore()
                          : handleRecheckPreview
                      }
                      disabled={isExporting}
                      className="w-full sm:w-auto"
                    >
                      <RotateCw className="size-3.5" aria-hidden="true" />
                      Try again
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Phase: restored */}
            {restoreState.phase === "restored" && (
              <div
                className="grid gap-3 rounded-md border border-emerald-600/25 bg-emerald-50 p-3 dark:border-emerald-400/25 dark:bg-emerald-500/10"
                data-testid="backup-restored-panel"
              >
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-start gap-2 text-xs text-emerald-950 dark:text-emerald-100"
                >
                  <CheckCircle2
                    className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <div className="grid gap-1 min-w-0">
                    <p className="font-semibold">Backup restored</p>
                    <p className="leading-relaxed text-emerald-800 dark:text-emerald-200">
                      {describeRestoreSuccess(
                        restoreState.added,
                        restoreState.unchanged
                      )}
                    </p>
                  </div>
                </div>

                {restoreState.refreshError && (
                  <div
                    role="alert"
                    aria-live="assertive"
                    className="flex flex-col gap-2 rounded-md border border-amber-600/30 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-300/30 dark:bg-amber-500/15 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="min-w-0 break-words">
                      Notes were saved to storage, but refreshing the workspace
                      failed: {restoreState.refreshError}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => void handleRetryPostRestoreRefresh()}
                      disabled={restoreState.isRefreshing}
                      className="w-full sm:w-auto shrink-0"
                    >
                      <RefreshCw
                        className={
                          restoreState.isRefreshing
                            ? "size-3 animate-spin motion-reduce:animate-none"
                            : "size-3"
                        }
                        aria-hidden="true"
                      />
                      Refresh workspace
                    </Button>
                  </div>
                )}

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleDialogOpenChange(false)}
                    className="w-full sm:w-auto"
                  >
                    Done
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>

        <DialogFooter className="mx-0 mb-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleDialogOpenChange(false)}
            disabled={isRestoring}
            className="w-full sm:w-auto"
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface PreviewStatProps {
  label: string;
  value: number;
  tone?: "neutral" | "positive" | "danger";
}

function PreviewStat({ label, value, tone = "neutral" }: PreviewStatProps) {
  const valueClass =
    tone === "positive"
      ? "text-emerald-700 dark:text-emerald-300"
      : tone === "danger"
        ? "text-red-700 dark:text-red-300"
        : "text-foreground";

  return (
    <div className="rounded-md border border-border bg-background/80 px-2.5 py-2 dark:border-white/10 dark:bg-black/25">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 text-base font-semibold tabular-nums ${valueClass}`}>
        {value}
      </dd>
    </div>
  );
}
