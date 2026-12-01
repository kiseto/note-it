import {
  AlertCircle,
  Check,
  DatabaseBackup,
  FileJson,
  Loader2,
  RotateCw,
} from "lucide-react";

export { FreeformCanvasDemo } from "./freeform-canvas-demo";
export { ListViewDemo } from "./list-view-demo";

/**
 * Miniature product demonstrations for the landing page "What you can do" open
 * editorial showcase. FreeformCanvasDemo and ListViewDemo use GSAP Timelines in
 * their dedicated client modules; SaveFeedbackDemo and BackupRestoreDemo remain
 * pure SSR Server Components driven by scoped CSS keyframes under
 * FeatureDemoStage.
 */

export function SaveFeedbackDemo() {
  return (
    <div
      aria-hidden="true"
      data-demo-kind="save-feedback"
      className="flex h-56 w-full flex-col justify-between rounded-2xl border p-4 shadow-sm sm:h-60 sm:p-5"
      style={{
        backgroundColor: "var(--pub-surface)",
        borderColor: "var(--pub-border)",
      }}
    >
      {/* State 1: Saving (bounded active write cue before handoff) */}
      <div
        data-demo-save-step="saving"
        className="public-demo-save-saving relative flex items-center justify-between overflow-hidden rounded-xl border border-[var(--pub-border)] bg-[var(--pub-surface-elevated)] px-3.5 py-3"
      >
        <div className="flex items-center gap-2 text-xs font-medium text-[var(--pub-fg)]">
          <Loader2
            data-demo-save-spinner=""
            className="public-demo-save-spinner size-3.5 shrink-0 text-[var(--pub-muted)]"
          />
          <span>Saving…</span>
        </div>
        <span className="text-[10.5px] text-[var(--pub-muted)]">
          Writing changes
        </span>
        <span
          data-demo-save-bar=""
          className="public-demo-save-bar pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left bg-[var(--pub-fg)]/35 opacity-0"
        />
      </div>

      {/* State 2: Confirmed Saved (elevates once storage confirmation completes) */}
      <div
        data-demo-save-step="saved"
        className="public-demo-save-saved flex items-center justify-between rounded-xl border px-3.5 py-3"
        style={{
          backgroundColor: "var(--note-sage-bg)",
          borderColor: "var(--note-sage-border)",
          color: "var(--note-sage-ink)",
        }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Check
            data-demo-save-check=""
            className="public-demo-save-check size-3.5 shrink-0 text-emerald-800"
          />
          <span>Saved</span>
        </div>
        <span
          className="text-[10.5px] font-medium"
          style={{ color: "var(--note-sage-muted)" }}
        >
          Confirmed by storage
        </span>
      </div>

      {/* State 3: Static secondary example — failed write with explicit Try again */}
      <div
        data-demo-save-step="error"
        className="flex items-center justify-between gap-2 rounded-xl border px-3.5 py-3"
        style={{
          backgroundColor: "var(--note-peach-bg)",
          borderColor: "var(--note-peach-border)",
          color: "var(--note-peach-ink)",
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-red-950">
          <AlertCircle className="size-3.5 shrink-0 text-red-900" />
          <span className="truncate">Not saved</span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-950/20 bg-red-950/12 px-2 py-0.5 text-[10.5px] font-semibold text-red-950">
          <RotateCw className="size-2.5" />
          Try again
        </span>
      </div>
    </div>
  );
}

export function BackupRestoreDemo() {
  const stats = [
    { key: "in-backup", label: "In backup", value: "4", positive: false },
    { key: "to-add", label: "To add", value: "2", positive: true },
    { key: "already-saved", label: "Already saved", value: "2", positive: false },
    { key: "conflicts", label: "Conflicts", value: "0", positive: false },
  ] as const;

  return (
    <div
      aria-hidden="true"
      data-demo-kind="backup-restore"
      className="flex min-h-56 w-full flex-col justify-between gap-3.5 rounded-2xl border p-4 shadow-sm sm:h-60 sm:gap-0 sm:p-5"
      style={{
        backgroundColor: "var(--pub-surface)",
        borderColor: "var(--pub-border)",
      }}
    >
      {/* Step 1: JSON backup enters preview */}
      <div
        data-demo-backup-file=""
        className="public-demo-backup-file flex items-center justify-between gap-2 rounded-xl border border-[var(--pub-border)] bg-[var(--pub-surface-elevated)] px-3.5 py-2.5"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-black/12"
            style={{
              backgroundColor: "var(--note-lavender-bg)",
              color: "var(--note-lavender-ink)",
            }}
          >
            <FileJson className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-mono text-[11px] font-medium text-[var(--pub-fg)]">
              note-it-backup-2026-12-01.json
            </p>
            <p className="text-[10.5px] text-[var(--pub-muted)]">
              Committed notes only · v1 JSON
            </p>
          </div>
        </div>
        <span
          data-demo-backup-badge=""
          className="public-demo-backup-badge inline-flex shrink-0 rounded-full border border-[var(--pub-border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--pub-muted)] sm:px-2"
        >
          Preview
        </span>
      </div>

      {/* Step 2: Real 4-metric additive restore summary reveals in sequence */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.key}
            data-demo-backup-stat={stat.key}
            className={`public-demo-backup-stat ${
              stat.positive
                ? "public-demo-backup-stat-add border-[var(--pub-positive-border)]"
                : "border-[var(--pub-border)]"
            } rounded-xl border bg-[var(--pub-surface-elevated)] px-2.5 py-2.5`}
          >
            <p className="text-[10px] text-[var(--pub-muted)]">{stat.label}</p>
            <p
              className={`mt-0.5 text-sm font-semibold tabular-nums ${
                stat.positive
                  ? "text-[var(--pub-positive)]"
                  : "text-[var(--pub-fg)]"
              }`}
            >
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {/* Step 3: Preview leads into the atomic additive restore */}
      <div
        data-demo-backup-footer=""
        className="public-demo-backup-footer flex items-center justify-between gap-2 text-[11px] text-[var(--pub-muted)]"
      >
        <span className="inline-flex items-center gap-1.5">
          <DatabaseBackup className="size-3.5 shrink-0 text-[var(--pub-fg)]" />
          <span>Additive restore in one transaction</span>
        </span>
        <span className="hidden font-mono text-[10px] sm:inline">
          ≤ 16 MiB
        </span>
      </div>
    </div>
  );
}
