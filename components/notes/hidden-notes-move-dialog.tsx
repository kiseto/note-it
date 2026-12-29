"use client";

import * as React from "react";
import { AlertTriangle, Loader2, Lock, LockOpen } from "lucide-react";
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

export interface HiddenNotesMoveDialogProps {
  record: NoteRecord | null;
  direction: "to-hidden" | "to-main";
  open: boolean;
  hasInlineValidationError?: boolean;
  isMoving: boolean;
  errorMessage: string | null;
  onOpenChange: (open: boolean) => void;
  onConfirmMove: (id: string) => void;
}

export function HiddenNotesMoveDialog({
  record,
  direction,
  open,
  hasInlineValidationError = false,
  isMoving,
  errorMessage,
  onOpenChange,
  onConfirmMove,
}: HiddenNotesMoveDialogProps) {
  if (!record) {
    return null;
  }

  const trimmedTitle = record.note.title.trim();
  const isToHidden = direction === "to-hidden";
  const hasValidationError =
    hasInlineValidationError ||
    (record.syncStatus === "error" && record.error?.code === "VALIDATION_ERROR");

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isMoving) return;
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={!isMoving}
        className="workspace-scrollbar sm:max-w-md max-h-[calc(100dvh-2rem)] min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain gap-0 border-border dark:border-white/12 bg-popover p-0"
        data-testid="hidden-move-dialog"
        data-move-direction={direction}
      >
        <div className="grid min-w-0 gap-4 p-5">
          <DialogHeader className="min-w-0 gap-2">
            <DialogTitle className="min-w-0 pr-6 text-lg font-semibold tracking-tight">
              {isToHidden ? "Move to Hidden notes?" : "Move to Main canvas?"}
            </DialogTitle>
            <DialogDescription className="min-w-0 text-sm leading-relaxed text-muted-foreground">
              {trimmedTitle.length > 0 ? (
                <strong
                  data-testid="move-note-title"
                  title={trimmedTitle}
                  className="inline-flex max-w-full align-bottom font-medium text-foreground"
                >
                  <span className="shrink-0">&ldquo;</span>
                  <span className="min-w-0 truncate">{trimmedTitle}</span>
                  <span className="shrink-0">&rdquo;</span>
                </strong>
              ) : (
                <strong
                  data-testid="move-note-title"
                  className="font-medium text-foreground"
                >
                  &ldquo;Untitled note&rdquo;
                </strong>
              )}{" "}
              {isToHidden
                ? "will leave this canvas and its search results."
                : "will return to your main workspace and its search results."}
            </DialogDescription>
          </DialogHeader>

          {hasValidationError && (
            <div
              role="alert"
              data-testid="hidden-move-validation-warning"
              className="flex min-w-0 items-start gap-2 rounded-lg border border-amber-600/25 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-950 dark:border-amber-300/25 dark:bg-amber-500/10 dark:text-amber-100"
            >
              <AlertTriangle
                className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-300"
                aria-hidden="true"
              />
              <span className="min-w-0">
                This note has unsaved validation errors. Fix the highlighted
                fields before moving it.
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              data-testid="hidden-move-error"
              className="flex min-w-0 items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive"
            >
              <AlertTriangle
                className="mt-0.5 size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">{errorMessage}</span>
            </div>
          )}
        </div>

        <DialogFooter className="mx-0 mb-0 bg-muted/60">
          <Button
            type="button"
            variant="outline"
            disabled={isMoving}
            onClick={() => handleOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={
              isMoving ||
              hasValidationError ||
              record.deleteStatus === "deleting"
            }
            data-testid="hidden-move-confirm"
            onClick={() => onConfirmMove(record.note.id)}
            className="border border-black/15 bg-[#FAF0B8] text-[#1A1A1A] hover:bg-[#F3E59D] focus-visible:ring-ring dark:border-transparent"
          >
            {isMoving ? (
              <>
                <Loader2
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                Moving…
              </>
            ) : isToHidden ? (
              <>
                <Lock className="size-3.5" aria-hidden="true" />
                Move note
              </>
            ) : (
              <>
                <LockOpen className="size-3.5" aria-hidden="true" />
                Move note
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
