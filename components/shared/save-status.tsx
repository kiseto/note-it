"use client";

import * as React from "react";
import { CheckCheck, Info, Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NoteSyncStatus } from "@/lib/notes-store";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export interface SaveStatusProps {
  status: NoteSyncStatus;
  errorMessage?: string | null;
  errorInfoLabel?: string;
  onRetry?: () => void;
  tone?: "note" | "surface";
  className?: string;
}

const DEFAULT_ERROR_EXPLANATION = "Could not save your changes. Retry in a moment.";

export function SaveStatus({
  status,
  errorMessage,
  errorInfoLabel = "Why saving failed",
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
        data-save-status="saving"
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium",
          isNote ? "text-current opacity-85" : "text-muted-foreground",
          className
        )}
      >
        <Loader2
          className="size-3 shrink-0 animate-spin opacity-85 motion-reduce:animate-none"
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
        data-save-status="saved"
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium",
          isNote ? "text-current opacity-85" : "text-muted-foreground",
          className
        )}
      >
        <CheckCheck className="size-3 shrink-0 opacity-85" aria-hidden="true" />
        <span>Saved</span>
      </span>
    );
  }

  return (
    <SaveErrorStatus
      errorMessage={errorMessage}
      errorInfoLabel={errorInfoLabel}
      onRetry={onRetry}
      isNote={isNote}
      className={className}
    />
  );
}

interface SaveErrorStatusProps {
  errorMessage?: string | null;
  errorInfoLabel: string;
  onRetry?: () => void;
  isNote: boolean;
  className?: string;
}

function SaveErrorStatus({
  errorMessage,
  errorInfoLabel,
  onRetry,
  isNote,
  className,
}: SaveErrorStatusProps) {
  const descriptionId = React.useId();
  const [tooltipOpen, setTooltipOpen] = React.useState(false);
  const [pinnedOpen, setPinnedOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const popupRef = React.useRef<HTMLDivElement | null>(null);
  const pointerDownOnTriggerRef = React.useRef(false);

  React.useEffect(() => {
    if (!pinnedOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        (triggerRef.current?.contains(target) || popupRef.current?.contains(target))
      ) {
        return;
      }
      setPinnedOpen(false);
      setTooltipOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPinnedOpen(false);
        setTooltipOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, { capture: true });
    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, { capture: true });
      document.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [pinnedOpen]);

  const explanation =
    typeof errorMessage === "string" && errorMessage.trim().length > 0
      ? errorMessage.trim()
      : DEFAULT_ERROR_EXPLANATION;

  return (
    <span
      role="alert"
      aria-live="assertive"
      data-save-status="error"
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium",
        isNote ? "text-[#8C2626]" : "text-[var(--save-error-fg)]",
        className
      )}
    >
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        <span>Not saved</span>
        <span id={descriptionId} className="sr-only">{explanation}</span>
        <Tooltip
          open={tooltipOpen}
          onOpenChange={(nextOpen, details) => {
            if (details.reason === "escape-key") {
              setPinnedOpen(false);
              setTooltipOpen(false);
              return;
            }
            if (!nextOpen && pinnedOpen) {
              return;
            }
            setTooltipOpen(nextOpen);
          }}
        >
          <TooltipTrigger
            ref={triggerRef}
            type="button"
            closeOnClick={false}
            data-clickable="true"
            data-testid="save-error-info-trigger"
            aria-label={errorInfoLabel}
            aria-describedby={descriptionId}
            aria-expanded={tooltipOpen}
            onPointerDown={(e) => {
              e.stopPropagation();
              pointerDownOnTriggerRef.current = true;
            }}
            onPointerUp={() => {
              pointerDownOnTriggerRef.current = false;
            }}
            onFocus={() => {
              if (!pointerDownOnTriggerRef.current) {
                setTooltipOpen(true);
              }
            }}
            onBlur={() => {
              pointerDownOnTriggerRef.current = false;
              if (!pinnedOpen) {
                setTooltipOpen(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setPinnedOpen(false);
                setTooltipOpen(false);
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              pointerDownOnTriggerRef.current = false;
              setPinnedOpen((prev) => {
                const next = !prev;
                setTooltipOpen(next);
                return next;
              });
            }}
            className={cn(
              "inline-flex size-4 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2",
              isNote
                ? "text-[#8C2626]/85 hover:bg-black/8 hover:text-[#741D1D] focus-visible:ring-[#8C2626]/45"
                : "text-[var(--save-error-fg)]/85 hover:bg-[var(--save-error-hover-bg)] hover:text-[var(--save-error-fg)] focus-visible:ring-ring"
            )}
          >
            <Info className="size-3 shrink-0" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent
            ref={popupRef}
            role="tooltip"
            side={isNote ? "top" : "bottom"}
            align={isNote ? "start" : "center"}
            sideOffset={6}
            data-testid="save-error-tooltip"
            className="max-w-[260px] text-left leading-snug"
          >
            {explanation}
          </TooltipContent>
        </Tooltip>
      </span>
      {onRetry && (
        <button
          type="button"
          data-clickable="true"
          onPointerDown={(e) => {
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            onRetry();
          }}
          className={cn(
            "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border bg-transparent px-1.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2",
            isNote
              ? "border-[#8C2626]/32 text-[#7F2121] hover:bg-[#8C2626]/10 focus-visible:ring-[#8C2626]/45"
              : "border-[var(--save-error-border)] text-[var(--save-error-fg)] hover:bg-[var(--save-error-hover-bg)] focus-visible:ring-ring"
          )}
        >
          <RefreshCw className="size-2.5 shrink-0" aria-hidden="true" />
          <span>Retry</span>
        </button>
      )}
    </span>
  );
}
