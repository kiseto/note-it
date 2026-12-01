import {
  AlertCircle,
  Check,
  DatabaseBackup,
  FileJson,
  GripHorizontal,
  LayoutGrid,
  List,
  Loader2,
  RotateCw,
} from "lucide-react";

/**
 * Four accurate miniature product demonstrations for the landing page
 * "What you can do" open editorial showcase. Pure static/SSR-safe markup using
 * Note It!'s real workspace tokens, pastel palettes, status labels, save
 * states, and additive backup preview counters. Calm repeating internal
 * choreography is driven by scoped CSS keyframes gated on FeatureDemoStage
 * visibility, tab visibility, user Pause/Resume state, and
 * prefers-reduced-motion: no-preference.
 */

export function FreeformCanvasDemo() {
  return (
    <div
      aria-hidden="true"
      data-demo-kind="freeform-canvas"
      className="relative h-56 w-full overflow-hidden rounded-2xl border shadow-lg sm:h-60"
      style={{
        backgroundColor: "var(--pub-stage-bg)",
        borderColor: "var(--pub-stage-border)",
        backgroundImage:
          "radial-gradient(circle, rgba(255, 255, 255, 0.085) 1px, transparent 1px)",
        backgroundSize: "16px 16px",
      }}
    >
      {/* Yellow note — top-left, nudges gently into place */}
      <div
        data-demo-canvas-note="yellow"
        className="public-demo-canvas-yellow absolute top-3.5 left-3 w-[120px] rounded-lg border shadow-md sm:top-4 sm:left-5 sm:w-[162px]"
        style={{
          backgroundColor: "var(--note-yellow-bg)",
          borderColor: "var(--note-yellow-border)",
          color: "var(--note-yellow-ink)",
        }}
      >
        <div
          className="flex items-center justify-between rounded-t-[7px] border-b px-2 py-1"
          style={{
            backgroundColor: "var(--note-yellow-header)",
            borderColor: "var(--note-yellow-border)",
          }}
        >
          <GripHorizontal className="size-3 opacity-55" />
          <span className="inline-flex items-center gap-1 rounded-full border border-black/12 bg-black/8 px-1.5 py-px text-[9px] font-medium text-black/80">
            <span className="size-1 rounded-full bg-stone-700" />
            To do
          </span>
        </div>
        <div className="space-y-1 px-2 py-1.5">
          <p className="truncate text-[11px] font-semibold leading-tight">
            Sprint notes
          </p>
          <p
            className="line-clamp-2 text-[10px] leading-snug"
            style={{ color: "var(--note-yellow-muted)" }}
          >
            Draft checklist and pin open tasks.
          </p>
        </div>
      </div>

      {/* Peach note — foreground note lifted by its header and dragged across the board */}
      <div
        data-demo-canvas-note="peach"
        className="public-demo-canvas-peach absolute top-[74px] right-3 z-10 w-[126px] rounded-lg border shadow-lg ring-1 ring-white/35 sm:top-9 sm:right-5 sm:w-[172px] lg:right-6"
        style={{
          backgroundColor: "var(--note-peach-bg)",
          borderColor: "var(--note-peach-border)",
          color: "var(--note-peach-ink)",
        }}
      >
        <div
          className="flex items-center justify-between rounded-t-[7px] border-b px-2 py-1"
          style={{
            backgroundColor: "var(--note-peach-header)",
            borderColor: "var(--note-peach-border)",
          }}
        >
          <GripHorizontal
            data-demo-canvas-grip=""
            className="public-demo-canvas-grip size-3 opacity-55"
          />
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-950/20 bg-amber-950/12 px-1.5 py-px text-[9px] font-medium text-amber-950">
            <span className="size-1 rounded-full bg-amber-800" />
            In progress
          </span>
        </div>
        <div className="space-y-1 px-2 py-1.5">
          <p className="truncate text-[11px] font-semibold leading-tight">
            Shelf layout
          </p>
          <p
            className="line-clamp-2 text-[10px] leading-snug"
            style={{ color: "var(--note-peach-muted)" }}
          >
            Compare oak brackets and wall width.
          </p>
        </div>
      </div>

      {/* Sage note — anchored lower-left on tablet/desktop as spatial reference */}
      <div
        data-demo-canvas-note="sage"
        className="absolute bottom-10 left-5 hidden w-[156px] rounded-lg border shadow-md sm:block"
        style={{
          backgroundColor: "var(--note-sage-bg)",
          borderColor: "var(--note-sage-border)",
          color: "var(--note-sage-ink)",
        }}
      >
        <div
          className="flex items-center justify-between rounded-t-[7px] border-b px-2 py-1"
          style={{
            backgroundColor: "var(--note-sage-header)",
            borderColor: "var(--note-sage-border)",
          }}
        >
          <GripHorizontal className="size-3 opacity-55" />
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-950/20 bg-emerald-950/12 px-1.5 py-px text-[9px] font-medium text-emerald-950">
            <span className="size-1 rounded-full bg-emerald-800" />
            Done
          </span>
        </div>
        <div className="px-2 py-1.5">
          <p className="truncate text-[11px] font-semibold leading-tight line-through opacity-75">
            Order coffee beans
          </p>
        </div>
      </div>

      {/* Miniature bottom-left coordinate pill & bottom-right zoom pill */}
      <div
        className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-lg border border-white/12 px-2 py-0.5 font-mono text-[10px] tabular-nums text-white/85"
        style={{ backgroundColor: "var(--pub-stage-chrome)" }}
      >
        <span className="text-white/50">X</span>
        <span>2048</span>
        <span className="text-white/25">·</span>
        <span className="text-white/50">Y</span>
        <span>2048</span>
      </div>

      <div
        className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-lg border border-white/12 px-2 py-0.5 font-mono text-[10px] tabular-nums text-white/85"
        style={{ backgroundColor: "var(--pub-stage-chrome)" }}
      >
        <span>4096×4096</span>
        <span className="text-white/25">·</span>
        <span className="text-white">100%</span>
      </div>
    </div>
  );
}

export function ListViewDemo() {
  // Ordered identically to NotesStore.sortNotes (zIndex ascending): existing
  // rows glide upward to make room while a newly created To do note appends.
  const rows = [
    {
      role: "existing-1",
      rowClass: "public-demo-list-row-existing-1",
      title: "Measure kitchen wall",
      status: "In progress",
      dotClass: "bg-amber-800",
      badgeClass: "border-amber-950/20 bg-amber-950/12 text-amber-950",
      bg: "var(--note-peach-bg)",
      border: "var(--note-peach-border)",
      ink: "var(--note-peach-ink)",
      done: false,
    },
    {
      role: "existing-2",
      rowClass: "public-demo-list-row-existing-2",
      title: "Return library books",
      status: "Done",
      dotClass: "bg-emerald-800",
      badgeClass: "border-emerald-950/20 bg-emerald-950/12 text-emerald-950",
      bg: "var(--note-sage-bg)",
      border: "var(--note-sage-border)",
      ink: "var(--note-sage-ink)",
      done: true,
    },
    {
      role: "entering",
      rowClass: "public-demo-list-row-entering",
      title: "Morning priorities",
      status: "To do",
      dotClass: "bg-stone-700",
      badgeClass: "border-black/12 bg-black/8 text-black/80",
      bg: "var(--note-yellow-bg)",
      border: "var(--note-yellow-border)",
      ink: "var(--note-yellow-ink)",
      done: false,
    },
  ] as const;

  return (
    <div
      aria-hidden="true"
      data-demo-kind="list-view"
      className="flex h-56 w-full flex-col justify-between overflow-hidden rounded-2xl border p-3.5 shadow-lg sm:h-60 sm:p-4"
      style={{
        backgroundColor: "var(--pub-stage-bg)",
        borderColor: "var(--pub-stage-border)",
      }}
    >
      {/* Mini view switcher chrome */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <span className="text-[10.5px] font-medium text-white/60">
          3 notes · Stacked
        </span>
        <div className="inline-flex items-center rounded-md border border-white/10 bg-black/30 p-0.5 text-[10px]">
          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-white/55">
            <LayoutGrid className="size-2.5" />
            Canvas
          </span>
          <span className="inline-flex items-center gap-1 rounded bg-white/15 px-1.5 py-0.5 font-medium text-white">
            <List className="size-2.5" />
            List
          </span>
        </div>
      </div>

      {/* Stacked pastel list rows */}
      <div className="flex flex-1 flex-col justify-center gap-2.5 pt-2">
        {rows.map((row) => (
          <div
            key={row.title}
            data-demo-list-row={row.role}
            className={`${row.rowClass} flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5`}
            style={{
              backgroundColor: row.bg,
              borderColor: row.border,
              color: row.ink,
            }}
          >
            <span
              className={`truncate text-xs font-semibold ${row.done ? "line-through opacity-75" : ""}`}
            >
              {row.title}
            </span>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9.5px] font-medium ${row.badgeClass}`}
            >
              <span className={`size-1.5 rounded-full ${row.dotClass}`} />
              {row.status}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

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
