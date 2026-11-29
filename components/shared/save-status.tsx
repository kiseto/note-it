"use client";

import { AlertCircle, Check, Loader2, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NoteSyncStatus } from "@/lib/notes-store";

export interface SaveStatusProps {
  status: NoteSyncStatus;
  errorMessage?: string | null;
  onRetry?: () => void;
  tone?: "note" | "surface";
  className?: string;
}

export function SaveStatus({
  status,
  errorMessage,
  onRetry,
  tone = "note",
  className,
}: SaveStatusProps) {
  const isNote = tone === "note";

  if (status === "idle") {
    return null;
  }

  if (status === "saving") {
    return (
      <span
        role="status"
        aria-live="polite"
        className={cn(
          "inline-flex items-center gap-1 text-[11px] font-medium",
          isNote ? "text-black/65" : "text-muted-foreground",
          className
        )}
      >
        <Loader2
          className="size-3 shrink-0 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        <span>Saving…</span>
      </span>
    );
  }

  if (status === "saved") {
    return (
      <span
        role="status"
        aria-live="polite"
        className={cn(
          "inline-flex items-center gap-1 text-[11px] font-medium",
          isNote ? "text-emerald-950/75" : "text-emerald-400",
          className
        )}
      >
        <Check className="size-3" aria-hidden="true" />
        <span>Saved</span>
      </span>
    );
  }

  return (
    <span
      role="alert"
      aria-live="assertive"
      className={cn(
        "inline-flex items-center gap-1.5 text-[11px] font-medium",
        isNote ? "text-red-900" : "text-red-400",
        className
      )}
    >
      <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate max-w-[140px]" title={errorMessage ?? "Not saved"}>
        Not saved
      </span>
      {onRetry && (
        <button
          type="button"
          data-clickable="true"
          onClick={(e) => {
            e.stopPropagation();
            onRetry();
          }}
          className={cn(
            "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2",
            isNote
              ? "bg-red-950/12 text-red-950 hover:bg-red-950/18 focus-visible:ring-red-900/50"
              : "bg-red-500/15 text-red-200 hover:bg-red-500/25 focus-visible:ring-red-400"
          )}
        >
          <RotateCw className="size-2.5" aria-hidden="true" />
          <span>Try again</span>
        </button>
      )}
    </span>
  );
}
