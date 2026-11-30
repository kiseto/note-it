import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  DatabaseBackup,
  HardDrive,
  Keyboard,
  LayoutGrid,
  Server,
  ShieldAlert,
} from "lucide-react";
import { AnimatedContent } from "@/components/public/animated-content";
import { BlurText } from "@/components/public/blur-text";
import { DotGrid } from "@/components/public/dot-grid";
import { NoteStack } from "@/components/public/note-stack";
import { GITHUB_REPO_URL } from "@/components/public/site-links";
import {
  SpotlightCard,
  type SpotlightTone,
} from "@/components/public/spotlight-card";
import { WorkspaceShowcase } from "@/components/public/workspace-showcase";

const LANDING_TITLE = "Note It! — Local-First Sticky-Note Workspace";
const LANDING_DESCRIPTION =
  "A calm, desktop-inspired sticky-note workspace for capturing, editing, and arranging tasks on a freeform canvas. Saves locally in your browser by default with portable JSON backups and optional PostgreSQL.";
const HERO_HEADING = "A calm sticky-note canvas that stays on your device.";

export const metadata: Metadata = {
  title: {
    absolute: LANDING_TITLE,
  },
  description: LANDING_DESCRIPTION,
  openGraph: {
    title: LANDING_TITLE,
    description: LANDING_DESCRIPTION,
    type: "website",
    siteName: "Note It!",
  },
  twitter: {
    card: "summary_large_image",
    title: LANDING_TITLE,
    description: LANDING_DESCRIPTION,
  },
};

const FEATURE_HIGHLIGHTS: ReadonlyArray<{
  title: string;
  description: string;
  tone: SpotlightTone;
  swatch: string;
  ink: string;
  Icon: typeof LayoutGrid;
}> = [
  {
    title: "Freeform canvas & list views",
    description:
      "Arrange notes on a canvas you can pan and zoom, or switch to List for a compact view.",
    tone: "yellow",
    swatch: "#FAF0B8",
    ink: "#231E10",
    Icon: LayoutGrid,
  },
  {
    title: "Desktop-first, keyboard & touch ready",
    description:
      "Drag notes by the header, nudge them with arrow keys, or use the note editor to set a position.",
    tone: "peach",
    swatch: "#FAD8C4",
    ink: "#271913",
    Icon: Keyboard,
  },
  {
    title: "Save feedback and delete confirmation",
    description:
      "See when changes are saved, retry failed saves, and confirm before permanently deleting a note.",
    tone: "sage",
    swatch: "#D5ECD7",
    ink: "#142417",
    Icon: CheckCircle2,
  },
  {
    title: "Portable JSON backup & restore",
    description:
      "Download your saved notes as JSON. Preview a backup before restoring it alongside existing notes.",
    tone: "lavender",
    swatch: "#E2DAF9",
    ink: "#1C1729",
    Icon: DatabaseBackup,
  },
];

export default function LandingPage() {
  return (
    <main id="main-content" tabIndex={-1} className="flex-1">
      {/* Hero & Interactive Showcase */}
      <section className="public-dot-surface relative border-b" style={{ borderColor: "var(--pub-border)" }}>
        <DotGrid />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-32"
          style={{
            background:
              "linear-gradient(to bottom, transparent, var(--pub-bg))",
          }}
        />

        <div className="relative mx-auto max-w-6xl px-4 pt-14 pb-16 sm:px-6 sm:pt-20 sm:pb-24">
          <div className="mx-auto max-w-2xl text-center">
            <h1 className="text-balance text-3xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-5xl sm:leading-[1.1]">
              <span className="sr-only">{HERO_HEADING}</span>
              <BlurText text={HERO_HEADING} />
            </h1>

            <p className="mx-auto mt-5 max-w-xl text-pretty text-base leading-relaxed text-[var(--pub-muted)] sm:text-lg">
              Capture tasks, ideas, and quick reminders on a freeform desktop
              board or stacked mobile list. Saved in your browser by default—no
              account required.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {/* Plain anchor ensures no automatic prefetch of /workspace */}
              <a
                href="/workspace"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 text-sm font-medium text-[var(--primary-foreground)] shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--pub-bg)]"
              >
                <span>Open workspace</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </a>

              <Link
                href="/docs"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-5 text-sm font-medium text-[var(--pub-fg)] transition-colors hover:bg-[var(--pub-surface-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border-strong)",
                }}
              >
                <BookOpen className="size-4" aria-hidden="true" />
                <span>Read the docs</span>
              </Link>
            </div>

          </div>

          <div className="mt-12 sm:mt-16">
            <WorkspaceShowcase />
          </div>
        </div>
      </section>

      {/* Feature Highlights */}
      <section
        aria-labelledby="features-heading"
        className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24"
      >
        <AnimatedContent>
          <h2
            id="features-heading"
            className="text-2xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-3xl"
          >
            What you can do
          </h2>

          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2">
            {FEATURE_HIGHLIGHTS.map(
              ({ title, description, tone, swatch, ink, Icon }) => (
                <SpotlightCard key={title} tone={tone} className="h-full">
                  <div className="flex flex-col gap-4">
                    <div
                      className="inline-flex size-10 items-center justify-center rounded-xl border border-black/12 shadow-xs"
                      style={{ backgroundColor: swatch, color: ink }}
                      aria-hidden="true"
                    >
                      <Icon className="size-5" />
                    </div>
                    <div className="space-y-1.5">
                      <h3 className="text-base font-semibold tracking-tight text-[var(--pub-fg)]">
                        {title}
                      </h3>
                      <p className="text-sm leading-relaxed text-[var(--pub-spotlight-copy)]">
                        {description}
                      </p>
                    </div>
                  </div>
                </SpotlightCard>
              )
            )}
          </div>

          <div className="mt-10 grid items-center gap-6 rounded-2xl border border-[var(--pub-border)] bg-[var(--pub-surface-subtle)] p-4 sm:grid-cols-2 sm:gap-8 sm:p-8">
            <div className="max-w-sm space-y-2">
              <h3 className="text-lg font-semibold tracking-tight text-[var(--pub-fg)]">Make it a note</h3>
              <p className="text-sm leading-relaxed text-[var(--pub-muted)]">
                A project checklist, a quick reminder, or an idea to come back to.
                Flip through a few examples.
              </p>
            </div>
            <NoteStack />
          </div>
        </AnimatedContent>
      </section>

      {/* Local-first & Ownership */}
      <section
        aria-labelledby="ownership-heading"
        className="border-t"
        style={{ borderColor: "var(--pub-border)" }}
      >
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-wide uppercase text-[var(--pub-muted)]">
              Local-first &amp; ownership
            </p>
            <h2
              id="ownership-heading"
              className="mt-2 text-2xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-3xl"
            >
              Keep notes in your browser, or self-host on PostgreSQL.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[var(--pub-muted)] sm:text-base">
              Note It! keeps storage explicit and predictable. There are no
              hidden cloud sync layers, and you can export your saved notes as
              plain JSON at any time.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div
              className="flex flex-col justify-between gap-6 rounded-2xl border p-6"
              style={{
                backgroundColor: "var(--pub-surface)",
                borderColor: "var(--pub-border)",
              }}
            >
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <span
                    className="inline-flex size-9 items-center justify-center rounded-xl border border-black/12 bg-[#FAF0B8] text-[#231E10]"
                    aria-hidden="true"
                  >
                    <HardDrive className="size-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                      Browser storage by default
                    </h3>
                    <p className="text-xs text-[var(--pub-muted)]">
                      IndexedDB · Zero setup
                    </p>
                  </div>
                </div>

                <ul className="space-y-2.5 text-sm leading-relaxed text-[var(--pub-muted)]">
                  <li>
                    Saves directly in your current browser profile and website
                    address (origin)—no account or database required.
                  </li>
                  <li>
                    Open tabs on the same origin reconcile committed saves and
                    deletes automatically. An open workspace can keep saving
                    while offline; reloading offline depends on browser and
                    network.
                  </li>
                  <li>
                    Download a JSON backup before clearing site data or moving
                    between browsers and devices.
                  </li>
                </ul>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2 text-sm font-medium">
                <Link
                  href="/docs#storage-and-offline"
                  className="inline-flex items-center gap-1 text-[var(--pub-fg)] underline underline-offset-4 hover:opacity-80"
                >
                  <span>Storage &amp; offline limits</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
                <Link
                  href="/docs#backup-and-restore"
                  className="inline-flex items-center gap-1 text-[var(--pub-muted)] hover:text-[var(--pub-fg)]"
                >
                  <span>Backup &amp; restore</span>
                </Link>
              </div>
            </div>

            <div
              className="flex flex-col justify-between gap-6 rounded-2xl border p-6"
              style={{
                backgroundColor: "var(--pub-surface)",
                borderColor: "var(--pub-border)",
              }}
            >
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <span
                    className="inline-flex size-9 items-center justify-center rounded-xl border border-black/12 bg-[#D5ECD7] text-[#142417]"
                    aria-hidden="true"
                  >
                    <Server className="size-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                      Explicit PostgreSQL opt-in
                    </h3>
                    <p className="text-xs text-[var(--pub-muted)]">
                      Self-hosting · Drizzle ORM
                    </p>
                  </div>
                </div>

                <ul className="space-y-2.5 text-sm leading-relaxed text-[var(--pub-muted)]">
                  <li>
                    Set{" "}
                    <code
                      className="rounded px-1.5 py-0.5 font-mono text-xs text-[var(--pub-fg)]"
                      style={{ backgroundColor: "var(--pub-code-bg)" }}
                    >
                      NOTES_STORAGE=postgres
                    </code>{" "}
                    with a server-only{" "}
                    <code
                      className="rounded px-1.5 py-0.5 font-mono text-xs text-[var(--pub-fg)]"
                      style={{ backgroundColor: "var(--pub-code-bg)" }}
                    >
                      DATABASE_URL
                    </code>{" "}
                    and run migrations with{" "}
                    <code
                      className="rounded px-1.5 py-0.5 font-mono text-xs text-[var(--pub-fg)]"
                      style={{ backgroundColor: "var(--pub-code-bg)" }}
                    >
                      DATABASE_URL_UNPOOLED
                    </code>
                    .
                  </li>
                  <li>
                    Each storage provider keeps its own dataset without automatic
                    fallback. Transfer notes between IndexedDB and PostgreSQL
                    using the shared v1 JSON backup format.
                  </li>
                </ul>

                <div
                  className="flex items-start gap-2.5 rounded-xl border p-3 text-xs leading-relaxed text-[var(--pub-muted)]"
                  style={{
                    backgroundColor: "var(--pub-surface-subtle)",
                    borderColor: "var(--pub-border)",
                  }}
                >
                  <ShieldAlert
                    className="mt-0.5 size-4 shrink-0 text-[var(--pub-fg)]"
                    aria-hidden="true"
                  />
                  <span>
                    <strong className="font-medium text-[var(--pub-fg)]">
                      No built-in access control:
                    </strong>{" "}
                    Note It! has no user accounts. A hosted PostgreSQL
                    installation without your own authentication layer is shared
                    by anyone who can reach it.
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2 text-sm font-medium">
                <Link
                  href="/docs#self-hosting"
                  className="inline-flex items-center gap-1 text-[var(--pub-fg)] underline underline-offset-4 hover:opacity-80"
                >
                  <span>Self-hosting guide</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
                <a
                  href={`${GITHUB_REPO_URL}#optional-postgresql`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--pub-muted)] hover:text-[var(--pub-fg)]"
                >
                  <span>README PostgreSQL setup</span>
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

    </main>
  );
}
