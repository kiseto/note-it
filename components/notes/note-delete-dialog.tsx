"use client";

import * as React from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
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

export interface NoteDeleteDialogProps {
  record: NoteRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmDelete: (id: string) => void;
}

export function NoteDeleteDialog({
  record,
  open,
  onOpenChange,
  onConfirmDelete,
}: NoteDeleteDialogProps) {
  if (!record) {
    return null;
  }

  const trimmedTitle = record.note.title.trim();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="workspace-scrollbar sm:max-w-md max-h-[calc(100dvh-2rem)] min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain border-border dark:border-white/12 bg-popover p-0"
        data-testid="delete-note-dialog"
      >
        <div className="grid min-w-0 gap-4 p-5">
          <DialogHeader className="min-w-0">
            <div className="flex min-w-0 items-center gap-2 pr-8">
              <span
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/15 text-destructive"
                aria-hidden="true"
              >
                <Trash2 className="size-4" />
              </span>
              <DialogTitle className="min-w-0 text-base font-semibold">
                Delete note permanently?
              </DialogTitle>
            </div>
            <DialogDescription className="min-w-0 text-xs leading-relaxed text-muted-foreground">
              This will permanently remove{" "}
              {trimmedTitle.length > 0 ? (
                <strong
                  data-testid="delete-note-title"
                  title={trimmedTitle}
                  className="inline-flex max-w-full align-bottom font-medium text-foreground"
                >
                  <span className="shrink-0">&quot;</span>
                  <span className="min-w-0 truncate">{trimmedTitle}</span>
                  <span className="shrink-0">&quot;</span>
                </strong>
              ) : (
                <strong
                  data-testid="delete-note-title"
                  className="font-medium text-foreground"
                >
                  Untitled note
                </strong>
              )}{" "}
              from storage and retire its ID. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>

          {record.hasUnsavedChanges && (
            <div
              role="status"
              className="flex min-w-0 items-start gap-2 rounded-lg border border-amber-600/25 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-300/25 dark:bg-amber-500/10 dark:text-amber-100"
            >
              <AlertTriangle
                className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-300"
                aria-hidden="true"
              />
              <span className="min-w-0">
                This note has unsaved changes. Confirming deletion will discard them
                once storage confirms the delete.
              </span>
            </div>
          )}

          <DialogFooter className="mt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                onOpenChange(false);
                onConfirmDelete(record.note.id);
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Delete permanently
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
