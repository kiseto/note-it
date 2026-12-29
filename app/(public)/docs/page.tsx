import type { Metadata } from "next";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  DatabaseBackup,
  HardDrive,
  Info,
  Lock,
  ShieldAlert,
} from "lucide-react";
import { NOTE_LIMITS } from "@/lib/contracts/notes";
import {
  DocsMobileToc,
  DocsSidebarToc,
} from "@/components/public/docs-toc";
import { GITHUB_REPO_URL } from "@/components/public/site-links";

const DOCS_TITLE = "Documentation";
const DOCS_FULL_TITLE = "Documentation — Note It!";
const DOCS_DESCRIPTION =
  "Beginner-friendly guide to Note It!: getting started, creating and organizing sticky notes, Canvas and List views, exact keyboard and mobile controls, browser storage, JSON backups, and self-hosting with optional PostgreSQL.";

export const metadata: Metadata = {
  title: DOCS_TITLE,
  description: DOCS_DESCRIPTION,
  openGraph: {
    title: DOCS_FULL_TITLE,
    description: DOCS_DESCRIPTION,
    type: "article",
    siteName: "Note It!",
  },
  twitter: {
    card: "summary_large_image",
    title: DOCS_FULL_TITLE,
    description: DOCS_DESCRIPTION,
  },
};

function InlineCode({ children }: { children: React.ReactNode }) {
  return (
    <code
      className="rounded px-1.5 py-0.5 font-mono text-[0.85em] text-[var(--pub-fg)]"
      style={{ backgroundColor: "var(--pub-code-bg)" }}
    >
      {children}
    </code>
  );
}

function KeyCap({ children }: { children: React.ReactNode }) {
  return (
    <kbd
      className="inline-flex min-w-6 items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--pub-fg)] shadow-2xs"
      style={{
        backgroundColor: "var(--pub-surface-elevated)",
        borderColor: "var(--pub-border-strong)",
      }}
    >
      {children}
    </kbd>
  );
}

function Callout({
  title,
  tone = "info",
  children,
}: {
  title: string;
  tone?: "info" | "warning";
  children: React.ReactNode;
}) {
  const Icon = tone === "warning" ? ShieldAlert : Info;
  return (
    <div
      className="my-5 flex items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed"
      style={{
        backgroundColor: "var(--pub-surface)",
        borderColor:
          tone === "warning" ? "var(--pub-border-strong)" : "var(--pub-border)",
      }}
    >
      <Icon
        className="mt-0.5 size-4 shrink-0 text-[var(--pub-fg)]"
        aria-hidden="true"
      />
      <div className="min-w-0 space-y-1">
        <p className="font-medium text-[var(--pub-fg)]">{title}</p>
        <div className="text-[var(--pub-muted)]">{children}</div>
      </div>
    </div>
  );
}

function SectionHeading({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  return (
    <h2
      id={id}
      className="scroll-mt-22 border-b pb-2.5 text-xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-2xl"
      style={{ borderColor: "var(--pub-border)" }}
    >
      {children}
    </h2>
  );
}

export default function DocsPage() {
  return (
    <main id="main-content" tabIndex={-1} className="flex-1">
      {/* Compact docs header */}
      <div
        className="public-dot-surface border-b"
        style={{ borderColor: "var(--pub-border)" }}
      >
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
          <p className="text-xs font-medium tracking-wide uppercase text-[var(--pub-muted)]">
            User Guide
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-4xl">
            Note It! Documentation
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--pub-muted)] sm:text-base">
            Everything you need to start using the sticky-note workspace, master
            keyboard and touch controls, back up your notes, or self-host an
            installation. For deeper technical setup, see the{" "}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[var(--pub-fg)] underline underline-offset-4 hover:opacity-80"
            >
              GitHub repository
            </a>
            .
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {/* Plain anchor prevents automatic prefetch of /workspace */}
            <a
              href="/workspace"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 text-sm font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Open workspace</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </a>
            <a
              href={`${GITHUB_REPO_URL}#local-setup`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border px-4 text-sm font-medium text-[var(--pub-fg)] transition-colors hover:bg-[var(--pub-surface-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{
                backgroundColor: "var(--pub-surface)",
                borderColor: "var(--pub-border-strong)",
              }}
            >
              <span>GitHub README</span>
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>

      {/* Main docs layout */}
      <div className="mx-auto flex max-w-6xl gap-12 px-4 py-10 sm:px-6 sm:py-14">
        <DocsSidebarToc />

        <article className="min-w-0 max-w-3xl flex-1 space-y-14 text-sm leading-relaxed text-[var(--pub-muted)] sm:text-[15px]">
          <DocsMobileToc />

          {/* 1. What Note It! is */}
          <section aria-labelledby="overview" className="space-y-4">
            <SectionHeading id="overview">What Note It! is</SectionHeading>
            <p>
              <strong className="font-medium text-[var(--pub-fg)]">
                Note It!
              </strong>{" "}
              is a desktop-inspired sticky-note task workspace. You can jot down
              notes, assign a status (<InlineCode>To do</InlineCode>,{" "}
              <InlineCode>In progress</InlineCode>, or{" "}
              <InlineCode>Done</InlineCode>), color-code them across four pastel
              surfaces, and arrange them freely on a charcoal canvas or read
              them in a stacked list.
            </p>
            <p>
              By default, Note It! saves directly in your browser using{" "}
              <strong className="font-medium text-[var(--pub-fg)]">
                IndexedDB
              </strong>
              —no sign-up, account, or database configuration needed. You can
              export saved notes as a portable JSON backup anytime, or opt into
              PostgreSQL when self-hosting.
            </p>

            <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-4">
              {[
                { name: "Yellow", bg: "#FAF0B8", border: "#DEC96A", ink: "#231E10" },
                { name: "Peach", bg: "#FAD8C4", border: "#DDA17F", ink: "#271913" },
                { name: "Sage", bg: "#D5ECD7", border: "#97C49D", ink: "#142417" },
                { name: "Lavender", bg: "#E2DAF9", border: "#B29FE3", ink: "#1C1729" },
              ].map((swatch) => (
                <div
                  key={swatch.name}
                  className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: swatch.bg,
                    borderColor: swatch.border,
                    color: swatch.ink,
                  }}
                >
                  <span
                    className="size-2.5 rounded-full border border-black/20"
                    style={{ backgroundColor: swatch.border }}
                    aria-hidden="true"
                  />
                  <span>{swatch.name}</span>
                </div>
              ))}
            </div>
          </section>

          {/* 2. Getting started */}
          <section aria-labelledby="getting-started" className="space-y-4">
            <SectionHeading id="getting-started">Getting started</SectionHeading>
            <ol className="list-decimal space-y-2.5 pl-5">
              <li>
                Open{" "}
                <a
                  href="/workspace"
                  className="font-medium text-[var(--pub-fg)] underline underline-offset-4 hover:opacity-80"
                >
                  /workspace
                </a>
                . On a fresh browser profile you will see{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  Your workspace is clear
                </strong>{" "}
                with buttons to create your first{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  New note
                </strong>{" "}
                or{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  Restore backup
                </strong>
                .
              </li>
              <li>
                Use the top workspace bar to create notes, switch between{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  Canvas
                </strong>{" "}
                and{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  List
                </strong>{" "}
                views, open{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  Backup
                </strong>{" "}
                (<InlineCode>Backup &amp; restore</InlineCode>), or click{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  Refresh
                </strong>{" "}
                to re-read storage.
              </li>
              <li>
                Watch the status indicator next to the note count in the header
                (and in each note&apos;s footer): it shows{" "}
                <InlineCode>Saving…</InlineCode> while writing,{" "}
                <InlineCode>Saved</InlineCode> only after storage confirms the
                write, and <InlineCode>Not saved</InlineCode> with a{" "}
                <InlineCode>Try again</InlineCode> button if a write fails.
              </li>
            </ol>
          </section>

          {/* 3. Creating, editing, organizing & deleting */}
          <section aria-labelledby="notes" className="space-y-5">
            <SectionHeading id="notes">
              Creating, editing, organizing &amp; deleting notes
            </SectionHeading>

            <div className="space-y-2">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Creating notes
              </h3>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  Click{" "}
                  <strong className="font-medium text-[var(--pub-fg)]">
                    New note
                  </strong>{" "}
                  in the header to create a note cycling through Yellow, Peach,
                  Sage, and Lavender.
                </li>
                <li>
                  On wider screens, click any of the four color dots in the
                  header (<InlineCode>New yellow note</InlineCode>,{" "}
                  <InlineCode>New peach note</InlineCode>,{" "}
                  <InlineCode>New sage note</InlineCode>,{" "}
                  <InlineCode>New lavender note</InlineCode>) to create a note
                  in that color directly.
                </li>
                <li>
                  In Canvas view, right-click empty space and choose{" "}
                  <strong className="font-medium text-[var(--pub-fg)]">
                    New note here
                  </strong>{" "}
                  to place a note at that spot. Notes created from the header
                  always spawn inside your visible viewport (even when created
                  while in List view).
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Editing inline &amp; in the Edit note dialog
              </h3>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Inline editing:
                  </strong>{" "}
                  Click straight into a note&apos;s title (
                  <InlineCode>Untitled note</InlineCode>, up to{" "}
                  {NOTE_LIMITS.titleLength} characters) or body (
                  <InlineCode>Jot down a task or thought…</InlineCode>, up to{" "}
                  {NOTE_LIMITS.contentLength.toLocaleString()} characters).
                  Typing never starts a drag. Text saves after a 450 ms pause
                  and flushes automatically when you leave the field, switch
                  views, or open the editor dialog.
                </li>
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Edit note dialog:
                  </strong>{" "}
                  Click the pencil icon (
                  <InlineCode>Edit details &amp; position</InlineCode>), choose{" "}
                  <InlineCode>Edit note</InlineCode> from the{" "}
                  <InlineCode>…</InlineCode> menu or context menu, or press{" "}
                  <KeyCap>Enter</KeyCap> / <KeyCap>Space</KeyCap> on the
                  note&apos;s grip button. You can edit text with live character
                  counters, manage checklist items, pick a color, status,
                  priority, or date, click{" "}
                  <InlineCode>Bring to front</InlineCode>, type exact{" "}
                  <InlineCode>X</InlineCode>/<InlineCode>Y</InlineCode>{" "}
                  coordinates (<InlineCode>0–4096</InlineCode>), nudge by 40 px,
                  click <InlineCode>Center</InlineCode>, or adjust{" "}
                  <InlineCode>Card size</InlineCode> (minimize/expand, set{" "}
                  <InlineCode>Width</InlineCode>{" "}
                  <InlineCode>
                    {NOTE_LIMITS.widthMin}–{NOTE_LIMITS.widthMax} px
                  </InlineCode>
                  , <InlineCode>Height</InlineCode>{" "}
                  <InlineCode>
                    {NOTE_LIMITS.heightMin}–{NOTE_LIMITS.heightMax} px
                  </InlineCode>
                  , or <InlineCode>Reset size</InlineCode>). Timestamps display
                  in Manila time (<InlineCode>Asia/Manila</InlineCode>).
                </li>
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Minimize, expand &amp; resize:
                  </strong>{" "}
                  Click the minimize button (<InlineCode>-</InlineCode>) in a
                  note&apos;s header (or choose{" "}
                  <InlineCode>Minimize note</InlineCode> in the{" "}
                  <InlineCode>…</InlineCode> menu, note context menu, or{" "}
                  <InlineCode>Edit note</InlineCode> dialog) to collapse a card
                  to a compact title bar in either Canvas or List view—minimized
                  notes remain draggable on the canvas and match search and
                  filters. Click the expand button (<InlineCode>□</InlineCode>)
                  to restore the card with its saved dimensions. In Canvas view,
                  drag the bottom-right corner handle of any expanded note to
                  resize it smoothly (double-click the handle or choose{" "}
                  <InlineCode>Reset size</InlineCode> to return to the default
                  280 px width and automatic height).
                </li>
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Checklists:
                  </strong>{" "}
                  Any note can combine plain body text, inline hashtags, and an
                  interactive checklist (up to{" "}
                  {NOTE_LIMITS.checklistMaxItems} items,{" "}
                  {NOTE_LIMITS.checklistItemLength} characters each). Add, edit,
                  reorder (drag or Up/Down controls), or remove items in{" "}
                  <InlineCode>Edit note</InlineCode>, and check or uncheck items
                  directly on the note card in one click. Checklist completion
                  stays completely independent from optional task{" "}
                  <InlineCode>Status</InlineCode>.
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Organizing color, status &amp; stacking
              </h3>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Status:
                  </strong>{" "}
                  Click the status pill in a note&apos;s header to cycle{" "}
                  <InlineCode>To do</InlineCode> →{" "}
                  <InlineCode>In progress</InlineCode> →{" "}
                  <InlineCode>Done</InlineCode> (marking a note{" "}
                  <InlineCode>Done</InlineCode> strikes through its title), or
                  pick a specific status from the <InlineCode>…</InlineCode>{" "}
                  menu, context menu, or editor dialog.
                </li>
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Color:
                  </strong>{" "}
                  Use the palette icon in the note header, the{" "}
                  <InlineCode>…</InlineCode> menu, the note context menu, or the
                  editor dialog.
                </li>
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Stacking &amp; centering:
                  </strong>{" "}
                  Dragging a note brings it to the front. You can also choose{" "}
                  <InlineCode>Bring to front</InlineCode> or{" "}
                  <InlineCode>Move to center</InlineCode> (moves the note to the
                  middle of the canvas around <InlineCode>2048, 2048</InlineCode>
                  ) from the <InlineCode>…</InlineCode> menu or context menu.
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Permanent deletion
              </h3>
              <p>
                Open a note&apos;s <InlineCode>…</InlineCode> (
                <InlineCode>More actions</InlineCode>) menu or right-click
                context menu and choose{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  Delete note…
                </strong>
                . A confirmation dialog (
                <InlineCode>Delete note permanently?</InlineCode>) warns you if
                the note has unsaved changes. Confirming with{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  Delete permanently
                </strong>{" "}
                removes all note fields and permanently retires that note&apos;s
                UUID in the current dataset—this cannot be undone.
              </p>
              <p>
                The workspace shows <InlineCode>Deleting…</InlineCode> and
                reports <InlineCode>Note deleted.</InlineCode> only after
                storage confirms removal. If deletion fails, your note and any
                queued edits remain intact with{" "}
                <InlineCode>Retry delete</InlineCode> and{" "}
                <InlineCode>Dismiss</InlineCode> actions.
              </p>
            </div>
          </section>

          {/* 4. Search, tags & filters */}
          <section aria-labelledby="search-and-filters" className="space-y-5">
            <SectionHeading id="search-and-filters">
              Search, tags &amp; filters
            </SectionHeading>
            <p>
              Use the search bar and{" "}
              <strong className="font-medium text-[var(--pub-fg)]">
                Filters
              </strong>{" "}
              panel in the top workspace bar to narrow your board in real time.
              Press <KeyCap>/</KeyCap> or{" "}
              <span className="inline-flex items-center gap-1">
                <KeyCap>Ctrl</KeyCap>/<KeyCap>Cmd</KeyCap>+<KeyCap>K</KeyCap>
              </span>{" "}
              outside text inputs to jump straight to search. Filtering runs
              completely client-side and never deletes notes or changes their
              saved canvas coordinates.
            </p>

            <div className="space-y-2">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Inline hashtags
              </h3>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  Type <InlineCode>#tag</InlineCode> at the start of a line,
                  after whitespace, or after <InlineCode>(</InlineCode> or{" "}
                  <InlineCode>[</InlineCode> in a note&apos;s body (starting
                  with a letter, up to 32 letters, numbers,{" "}
                  <InlineCode>_</InlineCode>, or <InlineCode>-</InlineCode>,
                  case-insensitive). As you type <InlineCode>#</InlineCode>,
                  existing workspace tags appear as quick suggestions you can
                  accept with <KeyCap>Enter</KeyCap>, <KeyCap>Tab</KeyCap>, or
                  click.
                </li>
                <li>
                  Hashtags inside inline code (<InlineCode>`#code`</InlineCode>
                  ), fenced code blocks (<InlineCode>```</InlineCode> or{" "}
                  <InlineCode>~~~</InlineCode>), URL fragments (
                  <InlineCode>https://example.com#anchor</InlineCode>),
                  mid-word hashes (<InlineCode>foo#bar</InlineCode>), pure
                  numeric tokens (<InlineCode>#123</InlineCode>), and 6- or
                  8-digit CSS hex colors (<InlineCode>#151619</InlineCode>,{" "}
                  <InlineCode>#aabbcc</InlineCode>,{" "}
                  <InlineCode>#ff00aa88</InlineCode>) are automatically ignored.
                </li>
                <li>
                  Extracted tags appear as clickable links on each note card.
                  Clicking any <InlineCode>#tag</InlineCode> chip toggles{" "}
                  <InlineCode>tag:#name</InlineCode> in the search bar
                  immediately.
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Search syntax &amp; operators
              </h3>
              <div
                className="overflow-x-auto rounded-xl border"
                style={{ borderColor: "var(--pub-border)" }}
              >
                <table className="w-full min-w-[460px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr
                      className="border-b"
                      style={{
                        backgroundColor: "var(--pub-surface)",
                        borderColor: "var(--pub-border)",
                      }}
                    >
                      <th className="px-4 py-2.5 font-semibold text-[var(--pub-fg)]">
                        Query
                      </th>
                      <th className="px-4 py-2.5 font-semibold text-[var(--pub-fg)]">
                        Matches
                      </th>
                    </tr>
                  </thead>
                  <tbody
                    className="divide-y"
                    style={{ borderColor: "var(--pub-border)" }}
                  >
                    {[
                      {
                        syntax: <InlineCode>keyword</InlineCode>,
                        meaning:
                          "Case-insensitive match in note title, body, checklist items, or extracted tags",
                      },
                      {
                        syntax: <InlineCode>&quot;exact phrase&quot;</InlineCode>,
                        meaning:
                          "Exact phrase match in note title, body, or checklist items",
                      },
                      {
                        syntax: <InlineCode>tag:#development</InlineCode>,
                        meaning:
                          "Notes containing that hashtag (tag:development also works)",
                      },
                      {
                        syntax: (
                          <span className="inline-flex flex-wrap gap-1">
                            <InlineCode>status:todo</InlineCode>{" "}
                            <InlineCode>status:in_progress</InlineCode>{" "}
                            <InlineCode>status:done</InlineCode>{" "}
                            <InlineCode>status:none</InlineCode>
                          </span>
                        ),
                        meaning:
                          "Notes with a specific task status, or plain notes with no status",
                      },
                      {
                        syntax: (
                          <span className="inline-flex flex-wrap gap-1">
                            <InlineCode>color:yellow</InlineCode>{" "}
                            <InlineCode>peach</InlineCode>{" "}
                            <InlineCode>sage</InlineCode>{" "}
                            <InlineCode>lavender</InlineCode>
                          </span>
                        ),
                        meaning: "Notes using one of the four pastel surfaces",
                      },
                      {
                        syntax: (
                          <span className="inline-flex flex-wrap gap-1">
                            <InlineCode>priority:high</InlineCode>{" "}
                            <InlineCode>medium</InlineCode>{" "}
                            <InlineCode>low</InlineCode>{" "}
                            <InlineCode>none</InlineCode>
                          </span>
                        ),
                        meaning:
                          "Task notes by priority, or notes with no priority set",
                      },
                      {
                        syntax: (
                          <span className="inline-flex flex-wrap gap-1">
                            <InlineCode>date:2026-12-06</InlineCode>{" "}
                            <InlineCode>date:2026-12-01..2026-12-31</InlineCode>{" "}
                            <InlineCode>date:none</InlineCode>
                          </span>
                        ),
                        meaning:
                          "Exact calendar date, inclusive date range, or notes without a date",
                      },
                    ].map((row, idx) => (
                      <tr
                        key={idx}
                        style={{ borderColor: "var(--pub-border)" }}
                      >
                        <td className="px-4 py-2.5 align-top">{row.syntax}</td>
                        <td className="px-4 py-2.5 align-top">{row.meaning}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Combining filters &amp; the Filters panel
              </h3>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    OR within a category, AND across categories:
                  </strong>{" "}
                  Multiple filters of the same kind widen results—for example,{" "}
                  <InlineCode>tag:#website tag:#dev</InlineCode> matches notes
                  with <InlineCode>#website</InlineCode> or{" "}
                  <InlineCode>#dev</InlineCode>. Combining different categories
                  or keywords narrows results—for example,{" "}
                  <InlineCode>
                    tag:#website priority:high &quot;landing page&quot;
                  </InlineCode>{" "}
                  requires all three.
                </li>
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Two-way Filters panel:
                  </strong>{" "}
                  Open the Filters button beside the search bar to browse{" "}
                  <InlineCode>Tags</InlineCode>, <InlineCode>Status</InlineCode>
                  , <InlineCode>Color</InlineCode>,{" "}
                  <InlineCode>Priority</InlineCode>, and{" "}
                  <InlineCode>Date</InlineCode> (including a visual calendar
                  range picker). Toggling checkboxes updates the search bar
                  while preserving any typed keywords or phrases, and typing
                  operators updates the panel checkboxes automatically.
                </li>
                <li>
                  Active filters persist when switching between Canvas and List
                  views, update the header counter to{" "}
                  <InlineCode>M of N notes</InlineCode>, scope off-screen alerts
                  to matching notes, and offer a one-click{" "}
                  <InlineCode>Clear all</InlineCode> button whenever no notes
                  match.
                </li>
              </ul>
            </div>
          </section>

          {/* 5. Canvas & List views */}
          <section aria-labelledby="canvas-and-list" className="space-y-4">
            <SectionHeading id="canvas-and-list">
              Canvas &amp; List views
            </SectionHeading>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div
                className="rounded-xl border p-4 space-y-2"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border)",
                }}
              >
                <h3 className="text-sm font-semibold text-[var(--pub-fg)]">
                  Canvas view
                </h3>
                <p className="text-xs leading-relaxed text-[var(--pub-muted)]">
                  Default on screens 768 px and wider. A finite{" "}
                  <strong className="font-medium text-[var(--pub-fg)]">
                    4096 × 4096
                  </strong>{" "}
                  world starting centered at{" "}
                  <InlineCode>(2048, 2048)</InlineCode> at{" "}
                  <InlineCode>100%</InlineCode> zoom. Your pan position and zoom
                  level are preserved across Canvas↔List switches and window
                  resizes.
                </p>
              </div>
              <div
                className="rounded-xl border p-4 space-y-2"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border)",
                }}
              >
                <h3 className="text-sm font-semibold text-[var(--pub-fg)]">
                  List view
                </h3>
                <p className="text-xs leading-relaxed text-[var(--pub-muted)]">
                  Automatic default on screens narrower than 768 px, and
                  toggleable anytime from the top bar. Displays notes in a
                  clean, vertically scrollable stack (1 column on phones, 2
                  columns on wider viewports) so reading and editing never
                  require precision dragging.
                </p>
              </div>
            </div>

            <Callout title="Finding off-screen notes">
              If any note sits outside your current Canvas viewport, a floating
              banner appears at the top with{" "}
              <strong className="font-medium text-[var(--pub-fg)]">
                Bring into view
              </strong>{" "}
              (repositions off-screen notes into your current view) and{" "}
              <strong className="font-medium text-[var(--pub-fg)]">
                Switch to list
              </strong>
              . Tabbing keyboard focus into an off-screen note also pans the
              camera to reveal it without changing the note&apos;s saved
              coordinates.
            </Callout>
          </section>

          {/* 5. Panning, zoom, coordinates & context menus */}
          <section aria-labelledby="navigation-and-menus" className="space-y-4">
            <SectionHeading id="navigation-and-menus">
              Panning, zoom, coordinates &amp; context menus
            </SectionHeading>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong className="font-medium text-[var(--pub-fg)]">
                  Panning the canvas:
                </strong>{" "}
                Click and drag empty canvas background (left or middle mouse
                button), scroll with a mouse wheel or trackpad, or drag empty
                canvas with one finger on touchscreens. Scrolling inside a
                note&apos;s scrollable text box scrolls the text instead of
                panning the board.
              </li>
              <li>
                <strong className="font-medium text-[var(--pub-fg)]">
                  Zooming (40% to 200%):
                </strong>{" "}
                Hold <KeyCap>Ctrl</KeyCap> or <KeyCap>Cmd</KeyCap> while
                scrolling (or pinch on trackpad) to zoom toward your cursor,
                pinch with two fingers on touchscreens, or use the floating
                bottom-right toolbar (<InlineCode>-</InlineCode>, percentage
                button to reset to <InlineCode>100%</InlineCode>,{" "}
                <InlineCode>+</InlineCode>, and{" "}
                <InlineCode>Recenter canvas</InlineCode> to return to{" "}
                <InlineCode>(2048, 2048)</InlineCode> at{" "}
                <InlineCode>100%</InlineCode>).
              </li>
              <li>
                <strong className="font-medium text-[var(--pub-fg)]">
                  Coordinate indicator:
                </strong>{" "}
                In Canvas mode, the bottom-left pill displays{" "}
                <InlineCode>X · Y</InlineCode> world coordinates (
                <InlineCode>0–4096</InlineCode>). On desktop it tracks your
                pointer; on touch devices or when your pointer leaves the canvas
                it displays the viewport center. It is hidden in List view.
              </li>
              <li>
                <strong className="font-medium text-[var(--pub-fg)]">
                  Canvas context menu:
                </strong>{" "}
                Right-click empty canvas (or press{" "}
                <KeyCap>Shift</KeyCap>+<KeyCap>F10</KeyCap> /{" "}
                <KeyCap>ContextMenu</KeyCap> while the canvas is focused) to
                access <InlineCode>New note here</InlineCode>,{" "}
                <InlineCode>Reset zoom (100%)</InlineCode>,{" "}
                <InlineCode>Recenter canvas</InlineCode>, and{" "}
                <InlineCode>Switch to list view</InlineCode>.
              </li>
              <li>
                <strong className="font-medium text-[var(--pub-fg)]">
                  Note context menu:
                </strong>{" "}
                Right-click a note header or frame (or press{" "}
                <KeyCap>Shift</KeyCap>+<KeyCap>F10</KeyCap> /{" "}
                <KeyCap>ContextMenu</KeyCap> on a focused non-text note control)
                for <InlineCode>Edit note</InlineCode>,{" "}
                <InlineCode>Minimize note</InlineCode> /{" "}
                <InlineCode>Expand note</InlineCode>,{" "}
                <InlineCode>Reset size</InlineCode> (when resized),{" "}
                <InlineCode>Bring to front</InlineCode>,{" "}
                <InlineCode>Move to center</InlineCode>,{" "}
                <InlineCode>Status</InlineCode>, <InlineCode>Color</InlineCode>,
                and <InlineCode>Delete note…</InlineCode>. Right-clicking inside
                a title or content input keeps your browser&apos;s native
                copy/paste menu.
              </li>
            </ul>
          </section>

          {/* 6. Exact keyboard & mobile controls */}
          <section aria-labelledby="controls" className="space-y-6">
            <SectionHeading id="controls">
              Keyboard &amp; mobile controls
            </SectionHeading>

            <div className="space-y-2.5">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Canvas viewport shortcuts (when the canvas area is focused)
              </h3>
              <div
                className="overflow-x-auto rounded-xl border"
                style={{ borderColor: "var(--pub-border)" }}
              >
                <table className="w-full min-w-[420px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr
                      className="border-b"
                      style={{
                        backgroundColor: "var(--pub-surface)",
                        borderColor: "var(--pub-border)",
                      }}
                    >
                      <th className="px-4 py-2.5 font-semibold text-[var(--pub-fg)]">
                        Keys
                      </th>
                      <th className="px-4 py-2.5 font-semibold text-[var(--pub-fg)]">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--pub-border)" }}>
                    {[
                      {
                        keys: <KeyCap>↑ ↓ ← →</KeyCap>,
                        action: "Pan canvas by 64 px",
                      },
                      {
                        keys: (
                          <span className="inline-flex items-center gap-1">
                            <KeyCap>Shift</KeyCap>+<KeyCap>↑ ↓ ← →</KeyCap>
                          </span>
                        ),
                        action: "Pan canvas faster (160 px per press)",
                      },
                      {
                        keys: (
                          <span className="inline-flex items-center gap-1">
                            <KeyCap>+</KeyCap> or <KeyCap>=</KeyCap>
                          </span>
                        ),
                        action: "Zoom in 25 percentage points (up to 200%)",
                      },
                      {
                        keys: (
                          <span className="inline-flex items-center gap-1">
                            <KeyCap>-</KeyCap> or <KeyCap>_</KeyCap>
                          </span>
                        ),
                        action: "Zoom out 25 percentage points (down to 40%)",
                      },
                      {
                        keys: <KeyCap>0</KeyCap>,
                        action: "Reset zoom to 100%",
                      },
                      {
                        keys: <KeyCap>Home</KeyCap>,
                        action: "Recenter canvas to (2048, 2048) at 100%",
                      },
                      {
                        keys: (
                          <span className="inline-flex items-center gap-1">
                            <KeyCap>Shift</KeyCap>+<KeyCap>F10</KeyCap> /{" "}
                            <KeyCap>ContextMenu</KeyCap>
                          </span>
                        ),
                        action: "Open canvas context menu at viewport center",
                      },
                    ].map((row, idx) => (
                      <tr
                        key={idx}
                        style={{ borderColor: "var(--pub-border)" }}
                      >
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {row.keys}
                        </td>
                        <td className="px-4 py-2.5">{row.action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Note grip shortcuts (when a note&apos;s grip button is focused)
              </h3>
              <div
                className="overflow-x-auto rounded-xl border"
                style={{ borderColor: "var(--pub-border)" }}
              >
                <table className="w-full min-w-[420px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr
                      className="border-b"
                      style={{
                        backgroundColor: "var(--pub-surface)",
                        borderColor: "var(--pub-border)",
                      }}
                    >
                      <th className="px-4 py-2.5 font-semibold text-[var(--pub-fg)]">
                        Keys
                      </th>
                      <th className="px-4 py-2.5 font-semibold text-[var(--pub-fg)]">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--pub-border)" }}>
                    {[
                      {
                        keys: <KeyCap>↑ ↓ ← →</KeyCap>,
                        action: "Nudge note 24 px in Canvas view",
                      },
                      {
                        keys: (
                          <span className="inline-flex items-center gap-1">
                            <KeyCap>Shift</KeyCap>+<KeyCap>↑ ↓ ← →</KeyCap>
                          </span>
                        ),
                        action: "Nudge note 80 px in Canvas view",
                      },
                      {
                        keys: <KeyCap>Home</KeyCap>,
                        action: "Move note to canvas center (2048, 2048)",
                      },
                      {
                        keys: (
                          <span className="inline-flex items-center gap-1">
                            <KeyCap>Enter</KeyCap> or <KeyCap>Space</KeyCap>
                          </span>
                        ),
                        action: "Open the Edit note dialog (Canvas & List)",
                      },
                      {
                        keys: (
                          <span className="inline-flex items-center gap-1">
                            <KeyCap>Shift</KeyCap>+<KeyCap>F10</KeyCap> /{" "}
                            <KeyCap>ContextMenu</KeyCap>
                          </span>
                        ),
                        action: "Open the note's context menu",
                      },
                    ].map((row, idx) => (
                      <tr
                        key={idx}
                        style={{ borderColor: "var(--pub-border)" }}
                      >
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {row.keys}
                        </td>
                        <td className="px-4 py-2.5">{row.action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Resize handle shortcuts (when a note&apos;s bottom-right resize
                handle is focused in Canvas view)
              </h3>
              <div
                className="overflow-x-auto rounded-xl border"
                style={{ borderColor: "var(--pub-border)" }}
              >
                <table className="w-full min-w-[420px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr
                      className="border-b"
                      style={{
                        backgroundColor: "var(--pub-surface)",
                        borderColor: "var(--pub-border)",
                      }}
                    >
                      <th className="px-4 py-2.5 font-semibold text-[var(--pub-fg)]">
                        Keys
                      </th>
                      <th className="px-4 py-2.5 font-semibold text-[var(--pub-fg)]">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--pub-border)" }}>
                    {[
                      {
                        keys: <KeyCap>↑ ↓ ← →</KeyCap>,
                        action: "Resize width or height by 20 px",
                      },
                      {
                        keys: (
                          <span className="inline-flex items-center gap-1">
                            <KeyCap>Shift</KeyCap>+<KeyCap>↑ ↓ ← →</KeyCap>
                          </span>
                        ),
                        action: "Resize width or height by 60 px",
                      },
                      {
                        keys: (
                          <span className="inline-flex items-center gap-1">
                            <KeyCap>0</KeyCap> or <KeyCap>Backspace</KeyCap>
                          </span>
                        ),
                        action: "Reset card size to auto-fit",
                      },
                      {
                        keys: <KeyCap>Escape</KeyCap>,
                        action: "Cancel an active drag resize without saving",
                      },
                    ].map((row, idx) => (
                      <tr
                        key={idx}
                        style={{ borderColor: "var(--pub-border)" }}
                      >
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {row.keys}
                        </td>
                        <td className="px-4 py-2.5">{row.action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Mobile &amp; touch controls
              </h3>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  Screens narrower than 768 px open in{" "}
                  <strong className="font-medium text-[var(--pub-fg)]">
                    List
                  </strong>{" "}
                  view automatically so you can scroll and edit comfortably with
                  one thumb. Tapping a note&apos;s grip button or pencil button
                  opens the <InlineCode>Edit note</InlineCode> dialog.
                </li>
                <li>
                  If you switch to{" "}
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Canvas
                  </strong>{" "}
                  on a phone or tablet: drag empty background with one finger to
                  pan, pinch with two fingers to zoom around the midpoint, and
                  drag a note&apos;s top header bar to reposition it.
                </li>
                <li>
                  Need precise placement on touchscreens? Open{" "}
                  <InlineCode>Edit note</InlineCode> to use the{" "}
                  <InlineCode>±40 px</InlineCode> arrow buttons, exact{" "}
                  <InlineCode>X</InlineCode>/<InlineCode>Y</InlineCode> inputs,
                  or <InlineCode>Center</InlineCode>.
                </li>
              </ul>
            </div>
          </section>

          {/* 7. Hidden notes */}
          <section aria-labelledby="hidden-notes" className="space-y-4">
            <SectionHeading id="hidden-notes">
              Hidden notes (separate password-protected canvas)
            </SectionHeading>
            <p>
              Click the{" "}
              <strong className="font-medium text-[var(--pub-fg)]">Lock</strong>{" "}
              button in the main workspace navbar (between the{" "}
              <InlineCode>Canvas | List</InlineCode> switcher and{" "}
              <InlineCode>Settings</InlineCode>) to set up or unlock{" "}
              <strong className="font-medium text-[var(--pub-fg)]">
                Hidden notes
              </strong>
              —a separate canvas for personal or private sticky notes.
            </p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div
                className="rounded-xl border p-4 space-y-2"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border)",
                }}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--pub-fg)]">
                  <Lock className="size-4" aria-hidden="true" />
                  <span>Setup, unlocking &amp; isolation</span>
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
                  <li>
                    <strong className="font-medium text-[var(--pub-fg)]">
                      First-time setup:
                    </strong>{" "}
                    Choose a password between 8 and 128 characters. Unlocked
                    encryption keys and decrypted hidden notes stay in tab
                    memory only—never in <InlineCode>localStorage</InlineCode>{" "}
                    or <InlineCode>sessionStorage</InlineCode>.
                  </li>
                  <li>
                    <strong className="font-medium text-[var(--pub-fg)]">
                      Complete workspace isolation:
                    </strong>{" "}
                    Hidden notes have their own canvas, camera, note count,
                    search bar (<InlineCode>Search hidden notes</InlineCode>),
                    filters, and tag suggestions. Main canvas search and counts
                    never include hidden notes.
                  </li>
                  <li>
                    <strong className="font-medium text-[var(--pub-fg)]">
                      Auto-lock &amp; return:
                    </strong>{" "}
                    Click <InlineCode>Lock and return</InlineCode> at any time.
                    Hidden notes also lock automatically after{" "}
                    <strong className="font-medium text-[var(--pub-fg)]">
                      15 minutes of inactivity
                    </strong>
                    , on page reload or tab close, or when another tab changes
                    the password or resets hidden notes.
                  </li>
                </ul>
              </div>

              <div
                className="rounded-xl border p-4 space-y-2"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border)",
                }}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--pub-fg)]">
                  <ArrowRight className="size-4" aria-hidden="true" />
                  <span>Moving notes &amp; Undo</span>
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
                  <li>
                    Open a note&apos;s <InlineCode>•••</InlineCode> menu or
                    right-click context menu and choose{" "}
                    <InlineCode>Move to Hidden notes…</InlineCode> (on Main) or{" "}
                    <InlineCode>Move to Main canvas…</InlineCode> (on Hidden).
                  </li>
                  <li>
                    Once Hidden notes are set up, you can move a note from Main
                    into Hidden{" "}
                    <strong className="font-medium text-[var(--pub-fg)]">
                      even while Hidden notes are locked
                    </strong>
                    —it is sealed locally with the vault&apos;s public key and
                    appears intact when you next unlock.
                  </li>
                  <li>
                    Moving a note shows a 6-second toast with an{" "}
                    <InlineCode>Undo</InlineCode> button so you can immediately
                    return it to its previous canvas with its original fields
                    intact.
                  </li>
                </ul>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Encryption, password changes &amp; reset
              </h3>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Client-side encryption:
                  </strong>{" "}
                  Hidden note fields (title, body, color, status, priority,
                  date, checklist, card size, minimized state, and coordinates)
                  are encrypted in your browser with{" "}
                  <InlineCode>AES-256-GCM</InlineCode> under a random vault key
                  wrapped with <InlineCode>PBKDF2-SHA256</InlineCode> (600,000
                  iterations), plus <InlineCode>RSA-OAEP-256</InlineCode>{" "}
                  public-key sealing for moves while locked.
                </li>
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Secure Context requirement:
                  </strong>{" "}
                  Because browser Web Crypto is required, Hidden notes work over{" "}
                  <InlineCode>HTTPS</InlineCode>,{" "}
                  <InlineCode>localhost</InlineCode>, and loopback addresses
                  such as <InlineCode>127.0.0.1</InlineCode> or{" "}
                  <InlineCode>[::1]</InlineCode>. Over plain HTTP on a LAN IP,
                  the dialog reports Hidden notes as unavailable.
                </li>
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Change password &amp; no-recovery reset:
                  </strong>{" "}
                  While unlocked, open Hidden{" "}
                  <InlineCode>Settings</InlineCode> to change your password or
                  reset hidden notes. There is{" "}
                  <strong className="font-medium text-[var(--pub-fg)]">
                    no password recovery
                  </strong>
                  —if you forget your password, use{" "}
                  <InlineCode>Forgot password? Reset hidden notes…</InlineCode>{" "}
                  and type <InlineCode>RESET</InlineCode> to permanently delete
                  all hidden notes and start fresh (main canvas notes stay
                  untouched).
                </li>
              </ul>
            </div>

            <Callout title="Honest security scope (especially with PostgreSQL)" tone="warning">
              Client-side encryption keeps hidden note contents unreadable at
              rest in IndexedDB or PostgreSQL without your password, and hides
              them from casual shoulder-surfing. However, in a self-hosted{" "}
              <InlineCode>NOTES_STORAGE=postgres</InlineCode> deployment without
              user accounts or network access control, anyone who can reach the
              app URL could still delete or reset encrypted rows, or copy
              encrypted vault metadata for offline password guessing. Use a
              strong password and protect hosted deployments with your own
              access control.
            </Callout>
          </section>

          {/* 8. Browser storage & offline limits */}
          <section aria-labelledby="storage-and-offline" className="space-y-4">
            <SectionHeading id="storage-and-offline">
              Browser storage (IndexedDB) &amp; offline limits
            </SectionHeading>
            <p>
              By default, Note It! stores your notes locally in your
              browser&apos;s{" "}
              <strong className="font-medium text-[var(--pub-fg)]">
                IndexedDB
              </strong>{" "}
              database (<InlineCode>note-it</InlineCode>). No account, API key,
              or server database is required.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong className="font-medium text-[var(--pub-fg)]">
                  Origin &amp; profile scope:
                </strong>{" "}
                Notes belong strictly to the current browser, user profile, and
                website address (origin—scheme, host, and port). Switching
                browsers, profiles, devices, using private/incognito windows, or
                clearing site data will not include those notes unless you
                download a backup first.
              </li>
              <li>
                <strong className="font-medium text-[var(--pub-fg)]">
                  Multiple tabs:
                </strong>{" "}
                Open tabs on the same origin automatically reconcile committed
                saves and confirmed permanent deletes.
              </li>
              <li>
                <strong className="font-medium text-[var(--pub-fg)]">
                  Offline behavior &amp; limits:
                </strong>{" "}
                Once <InlineCode>/workspace</InlineCode> is already open in a
                tab, you can continue creating, editing, moving, and deleting
                notes offline in IndexedDB. However,{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  opening or reloading the app while offline is not guaranteed
                </strong>
                —it depends on your browser and network connection.
              </li>
              <li>
                <strong className="font-medium text-[var(--pub-fg)]">
                  Schema protection:
                </strong>{" "}
                If an older version of Note It! encounters a newer local
                database version, it reports storage as unavailable instead of
                silently modifying or downgrading your data.
              </li>
            </ul>
          </section>

          {/* 8. JSON backup & atomic restore */}
          <section aria-labelledby="backup-and-restore" className="space-y-4">
            <SectionHeading id="backup-and-restore">
              JSON backup &amp; atomic restore
            </SectionHeading>
            <p>
              Click{" "}
              <strong className="font-medium text-[var(--pub-fg)]">
                Backup
              </strong>{" "}
              in the workspace header (or{" "}
              <strong className="font-medium text-[var(--pub-fg)]">
                Restore backup
              </strong>{" "}
              on an empty board) to open{" "}
              <InlineCode>Backup &amp; restore</InlineCode>. Both IndexedDB and
              PostgreSQL use the exact same versioned JSON format (
              <InlineCode>format: &quot;note-it-backup&quot;</InlineCode>,{" "}
              <InlineCode>version: 4</InlineCode>, with full restore
              compatibility for legacy <InlineCode>v1</InlineCode>,{" "}
              <InlineCode>v2</InlineCode>, and <InlineCode>v3</InlineCode>{" "}
              backups).
            </p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div
                className="rounded-xl border p-4 space-y-2"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border)",
                }}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--pub-fg)]">
                  <HardDrive className="size-4" aria-hidden="true" />
                  <span>Downloading a backup</span>
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
                  <li>
                    Includes{" "}
                    <strong className="font-medium text-[var(--pub-fg)]">
                      committed (saved) main-canvas notes only
                    </strong>
                    —<strong className="font-medium text-[var(--pub-fg)]">
                      hidden notes are excluded
                    </strong>{" "}
                    from <InlineCode>v4</InlineCode> backups. Unsaved edits are
                    excluded until saved, and permanently deleted notes are not
                    exported.
                  </li>
                  <li>
                    Downloads as plain-text JSON (
                    <InlineCode>note-it-backup-YYYY-MM-DD.json</InlineCode>).
                    Treat backup files carefully if they contain sensitive text.
                  </li>
                  <li>
                    Up to{" "}
                    <strong className="font-medium text-[var(--pub-fg)]">
                      16 MiB
                    </strong>{" "}
                    of UTF-8 JSON at the app boundary.
                  </li>
                </ul>
              </div>

              <div
                className="rounded-xl border p-4 space-y-2"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border)",
                }}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--pub-fg)]">
                  <DatabaseBackup className="size-4" aria-hidden="true" />
                  <span>Restoring safely</span>
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
                  <li>
                    Choosing a file runs a preview first showing{" "}
                    <InlineCode>In backup</InlineCode>,{" "}
                    <InlineCode>To add</InlineCode>,{" "}
                    <InlineCode>Already saved</InlineCode>, and{" "}
                    <InlineCode>Conflicts</InlineCode>.
                  </li>
                  <li>
                    <strong className="font-medium text-[var(--pub-fg)]">
                      Additive &amp; atomic:
                    </strong>{" "}
                    All new notes are added in a single provider transaction.
                    Identical saved notes stay untouched (safe to retry), and
                    existing notes are never overwritten.
                  </li>
                  <li>
                    Conflicts are checked again inside the write transaction.
                    When restoring to PostgreSQL, your host or reverse proxy may
                    impose a request size limit smaller than 16 MiB.
                  </li>
                </ul>
              </div>
            </div>

            <Callout title="What causes a restore conflict?" tone="warning">
              <p className="mb-2">
                If any conflict is found during preview or restore, the entire
                restore stops and{" "}
                <strong className="font-medium text-[var(--pub-fg)]">
                  no notes are changed
                </strong>
                :
              </p>
              <ul className="list-disc space-y-1.5 pl-4">
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    ID conflict:
                  </strong>{" "}
                  A note in the backup has the same UUID as an existing saved
                  note with different content/fields, or matches a UUID
                  permanently retired by a prior deletion in that dataset. (You
                  can still restore that backup into a fresh dataset where those
                  UUIDs are unused.)
                </li>
                <li>
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Stacking conflict:
                  </strong>{" "}
                  A note in the backup uses a stacking position (
                  <InlineCode>zIndex</InlineCode>) already occupied by another
                  saved note.
                </li>
              </ul>
            </Callout>
          </section>

          {/* 9. Self-hosting & optional PostgreSQL */}
          <section aria-labelledby="self-hosting" className="space-y-4">
            <SectionHeading id="self-hosting">
              Self-hosting &amp; optional PostgreSQL
            </SectionHeading>
            <p>
              You can run Note It! locally or host your own instance using{" "}
              <InlineCode>pnpm</InlineCode> (pinned in{" "}
              <InlineCode>package.json</InlineCode>). The production build
              fetches the Geist font from Google Fonts.
            </p>

            <div
              className="overflow-x-auto rounded-xl border p-4 font-mono text-xs leading-relaxed text-[var(--pub-fg)]"
              style={{
                backgroundColor: "var(--pub-surface)",
                borderColor: "var(--pub-border)",
              }}
            >
              <pre>{`pnpm install --frozen-lockfile
pnpm dev --hostname 127.0.0.1

# Or production build:
pnpm build
pnpm start --hostname 127.0.0.1`}</pre>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                Explicit PostgreSQL opt-in
              </h3>
              <p>
                When <InlineCode>NOTES_STORAGE</InlineCode> is unset or set to{" "}
                <InlineCode>indexeddb</InlineCode>, Note It! uses browser
                IndexedDB and PostgreSQL endpoints return{" "}
                <InlineCode>404</InlineCode> before touching any database.
                Unknown <InlineCode>NOTES_STORAGE</InlineCode> values fail
                explicitly as configuration errors.
              </p>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  Set <InlineCode>NOTES_STORAGE=postgres</InlineCode> and a
                  server-only <InlineCode>DATABASE_URL</InlineCode> when
                  starting the server.
                </li>
                <li>
                  Initialize the schema with{" "}
                  <InlineCode>pnpm exec drizzle-kit migrate</InlineCode> using a
                  separate direct{" "}
                  <InlineCode>DATABASE_URL_UNPOOLED</InlineCode>.
                </li>
                <li>
                  Each storage provider keeps its own dataset—switching
                  providers never automatically migrates notes or falls back to
                  the other provider. Use{" "}
                  <strong className="font-medium text-[var(--pub-fg)]">
                    Backup &amp; restore
                  </strong>{" "}
                  to move notes between IndexedDB and PostgreSQL.
                </li>
              </ul>
            </div>

            <Callout title="Important: No built-in access control" tone="warning">
              Note It! does not include user accounts, sign-in, or per-user
              permissions. If you deploy with{" "}
              <InlineCode>NOTES_STORAGE=postgres</InlineCode>, anyone who can
              reach your URL shares the same dataset unless you place your own
              access control in front of the app (such as network restrictions,
              reverse-proxy auth, or platform authentication).
            </Callout>

            <div className="flex flex-wrap gap-3 pt-1 text-sm font-medium">
              <a
                href={`${GITHUB_REPO_URL}#local-setup`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[var(--pub-fg)] underline underline-offset-4 hover:opacity-80"
              >
                <span>README: Local setup</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </a>
              <a
                href={`${GITHUB_REPO_URL}#optional-postgresql`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[var(--pub-fg)] underline underline-offset-4 hover:opacity-80"
              >
                <span>README: Optional PostgreSQL</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </a>
              <a
                href={`${GITHUB_REPO_URL}#backup-and-restore`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[var(--pub-fg)] underline underline-offset-4 hover:opacity-80"
              >
                <span>README: Backup and restore</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </a>
            </div>
          </section>

          {/* 10. FAQ & current limits */}
          <section aria-labelledby="faq" className="space-y-6">
            <SectionHeading id="faq">FAQ &amp; current limits</SectionHeading>

            <div
              className="grid grid-cols-2 gap-3 rounded-xl border p-4 sm:grid-cols-3"
              style={{
                backgroundColor: "var(--pub-surface)",
                borderColor: "var(--pub-border)",
              }}
            >
              {[
                { label: "Title limit", value: `${NOTE_LIMITS.titleLength} chars` },
                {
                  label: "Note body limit",
                  value: `${NOTE_LIMITS.contentLength.toLocaleString()} chars`,
                },
                { label: "Canvas size", value: "4096 × 4096" },
                { label: "Zoom range", value: "40% – 200%" },
                { label: "Backup limit", value: "16 MiB JSON" },
                { label: "Note colors", value: "4 pastels" },
              ].map((stat) => (
                <div key={stat.label} className="space-y-0.5">
                  <p className="text-[11px] uppercase tracking-wide text-[var(--pub-muted)]">
                    {stat.label}
                  </p>
                  <p className="text-sm font-semibold tabular-nums text-[var(--pub-fg)]">
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            <dl className="space-y-4">
              {[
                {
                  q: "Do my notes sync across devices automatically?",
                  a: "No. In the default IndexedDB mode, notes stay in the current browser profile and website origin. To move notes to another browser or device, download a JSON backup and restore it there.",
                },
                {
                  q: "Can I undo a permanent delete?",
                  a: "No. Permanent deletion removes all note fields and retires the note's UUID in that dataset. If you previously downloaded a backup, you can restore that backup into a fresh dataset where the UUID is not retired.",
                },
                {
                  q: "What if I close my tab while a note says Not saved?",
                  a: "While the tab stays open, unsaved edits remain in memory with a Try again button. Note It! does not currently persist uncommitted drafts across tab closes or reloads—wait for Saved before closing.",
                },
                {
                  q: "Can I create multiple boards, folders, or connectors?",
                  a: "Not currently. Note It! focuses on a single, distraction-free board with resizable and minimizable cards, inline checklists, hashtags, and real-time search/filtering. Snap-to-grid, connectors, multiple boards/folders, and built-in user accounts are outside the current release.",
                },
                {
                  q: "Why did an import fail even though my file is under 16 MiB?",
                  a: "Check whether the file contains invalid JSON, duplicate IDs or stacking numbers, or an unsupported format version. On a self-hosted PostgreSQL deployment, the hosting provider or proxy may also reject request bodies smaller than 16 MiB.",
                },
              ].map((item) => (
                <div
                  key={item.q}
                  className="rounded-xl border p-4 space-y-1.5"
                  style={{
                    backgroundColor: "var(--pub-surface)",
                    borderColor: "var(--pub-border)",
                  }}
                >
                  <dt className="flex items-start gap-2 text-sm font-semibold text-[var(--pub-fg)]">
                    <AlertTriangle
                      className="mt-0.5 size-3.5 shrink-0 opacity-65"
                      aria-hidden="true"
                    />
                    <span>{item.q}</span>
                  </dt>
                  <dd className="pl-5.5 text-sm leading-relaxed text-[var(--pub-muted)]">
                    {item.a}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </article>
      </div>
    </main>
  );
}
