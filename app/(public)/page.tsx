import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowRight,
  BookOpen,
  DatabaseBackup,
  HardDrive,
  Server,
  ShieldAlert,
} from "lucide-react";
import { AnimatedContent } from "@/components/public/animated-content";
import { BlurText } from "@/components/public/blur-text";
import { DotGrid } from "@/components/public/dot-grid";
import {
  FeatureDemoMotionProvider,
  FeatureDemoMotionToggle,
  FeatureDemoStage,
} from "@/components/public/feature-demo-showcase";
import {
  BackupRestoreDemo,
  FreeformCanvasDemo,
  ListViewDemo,
  SaveFeedbackDemo,
} from "@/components/public/feature-demos";
import { Magnet } from "@/components/public/magnet";
import { NoteStack } from "@/components/public/note-stack";
import { ScrollReveal } from "@/components/public/scroll-reveal";
import { StickerPeel } from "@/components/public/sticker-peel";
import { WorkspaceShowcase } from "@/components/public/workspace-showcase";
import { cn } from "@/lib/utils";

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

interface FeatureShowcaseItem {
  id: string;
  label: string;
  title: string;
  description: string;
  swatch: string;
  visual: ReactNode;
}

const FEATURE_ITEMS: readonly FeatureShowcaseItem[] = [
  {
    id: "freeform-canvas",
    label: "Canvas view",
    title: "Freeform canvas",
    description:
      "Pan and zoom the board. Drag notes by the header or nudge them with arrow keys.",
    swatch: "#FAF0B8",
    visual: <FreeformCanvasDemo />,
  },
  {
    id: "list-view",
    label: "List view",
    title: "From scattered thoughts to a clear list",
    description:
      "Switch between a freeform canvas and an organized list without losing your notes or their original positions.",
    swatch: "#FAD8C4",
    visual: <ListViewDemo />,
  },
  {
    id: "save-feedback",
    label: "Honest persistence",
    title: "Autosave & save feedback",
    description:
      "Changes save as you work. See when a save completes and retry if it fails.",
    swatch: "#D5ECD7",
    visual: <SaveFeedbackDemo />,
  },
  {
    id: "backup-restore",
    label: "Portable JSON",
    title: "Backup & restore",
    description:
      "Export saved notes as JSON. Preview what a backup will add before restoring it.",
    swatch: "#E2DAF9",
    visual: <BackupRestoreDemo />,
  },
];

export default function LandingPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      data-landing-page=""
      className="flex-1"
    >
      {/* 1. Hero & Interactive Showcase (continuous dotted backdrop + hero-confined DotGrid) */}
      <section
        data-landing-hero=""
        className="relative overflow-clip"
      >
        <div
          aria-hidden="true"
          data-landing-hero-dots=""
          className="public-landing-hero-dots pointer-events-none absolute inset-0"
        />
        <DotGrid />

        <div className="relative mx-auto max-w-6xl px-4 pt-14 pb-20 sm:px-6 sm:pt-20 sm:pb-28">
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

      {/* 2. Open editorial showcase with four accurate product demonstrations */}
      <section
        aria-labelledby="features-heading"
        className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-28"
      >
        <FeatureDemoMotionProvider>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2
              id="features-heading"
              className="text-balance text-2xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-3xl lg:text-4xl"
            >
              What you can do
            </h2>
            <FeatureDemoMotionToggle controlsId="feature-showcase-demos" />
          </div>

          <div
            id="feature-showcase-demos"
            data-feature-showcase=""
            className="mt-12 space-y-16 sm:mt-16 sm:space-y-24"
          >
            {FEATURE_ITEMS.map((item, index) => {
              const isReversed = index % 2 === 1;
              const isCanvasFeature = item.id === "freeform-canvas";
              const isListFeature = item.id === "list-view";
              const isProminentFeature = isCanvasFeature || isListFeature;
              return (
                <AnimatedContent key={item.id}>
                  <article
                    data-feature-item={item.id}
                    className={cn(
                      "grid grid-cols-1 items-center",
                      isCanvasFeature
                        ? "gap-6 md:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] md:gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,7fr)] lg:gap-12"
                        : isListFeature
                          ? "gap-6 md:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] md:gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)] lg:gap-12"
                          : "gap-7 md:grid-cols-12 md:gap-12 lg:gap-16"
                    )}
                  >
                    <div
                      data-feature-copy=""
                      className={cn(
                        "space-y-3",
                        !isProminentFeature && "md:col-span-5",
                        isReversed && "md:order-2"
                      )}
                    >
                      <div className="inline-flex items-center gap-2 text-xs font-medium tracking-wide uppercase text-[var(--pub-muted)]">
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 rounded-full border border-black/20"
                          style={{ backgroundColor: item.swatch }}
                        />
                        <span>{item.label}</span>
                      </div>

                      <h3 className="text-balance text-xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-2xl">
                        {item.title}
                      </h3>

                      <p
                        data-feature-description=""
                        className={cn(
                          "text-sm leading-relaxed text-[var(--pub-muted)] sm:text-base",
                          isProminentFeature ? "max-w-sm" : "max-w-md"
                        )}
                      >
                        {item.description}
                      </p>
                    </div>

                    <div
                      data-feature-visual=""
                      className={cn(
                        "public-feature-visual",
                        !isProminentFeature && "md:col-span-7",
                        isReversed && "md:order-1"
                      )}
                    >
                      <FeatureDemoStage id={item.id}>
                        {item.visual}
                      </FeatureDemoStage>
                    </div>
                  </article>
                </AnimatedContent>
              );
            })}
          </div>
        </FeatureDemoMotionProvider>
      </section>

      {/* 3. Prominent Editorial Stack Showcase */}
      <section aria-labelledby="stack-heading">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-28">
          <AnimatedContent>
            <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
              <div className="space-y-5 lg:col-span-5">
                <h2
                  id="stack-heading"
                  className="text-balance text-3xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-4xl lg:text-[2.75rem] lg:leading-[1.08]"
                >
                  Big ideas.
                  <br />
                  Little notes.
                </h2>
                <p className="max-w-md text-base leading-relaxed text-[var(--pub-muted)]">
                  A project checklist, a weekend errand, or an idea to come back
                  to. Swipe, click, or use arrow keys to flip through the deck.
                </p>
              </div>

              <div className="flex justify-center lg:col-span-7 lg:justify-end">
                <NoteStack />
              </div>
            </div>
          </AnimatedContent>
        </div>
      </section>

      {/* 4. Simplified Local-First & Ownership with React Bits ScrollReveal */}
      <section aria-labelledby="ownership-heading">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-28">
          <div className="max-w-3xl space-y-4">
            <p className="text-xs font-medium tracking-wide uppercase text-[var(--pub-muted)]">
              Local-first &amp; ownership
            </p>
            <ScrollReveal id="ownership-heading">
              Your notes stay in your browser by default.
            </ScrollReveal>
          </div>

          <div
            data-ownership-grid=""
            className="mt-12 grid grid-cols-1 gap-8 md:mt-14 md:grid-cols-3 md:gap-10"
          >
            <div className="flex flex-col justify-between gap-5">
              <div className="space-y-2.5">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--pub-fg)]">
                  <HardDrive
                    className="size-4 text-[var(--pub-muted)]"
                    aria-hidden="true"
                  />
                  <h3>Browser storage by default</h3>
                </div>
                <p className="text-sm leading-relaxed text-[var(--pub-muted)]">
                  Saves in IndexedDB inside your current browser profile and
                  website origin—no account or database setup. An open workspace
                  keeps saving offline; opening or reloading offline depends on
                  your browser and network.
                </p>
              </div>
              <Link
                href="/docs#storage-and-offline"
                className="inline-flex w-fit items-center gap-1 rounded text-sm font-medium text-[var(--pub-fg)] underline underline-offset-4 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Storage &amp; offline limits</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="flex flex-col justify-between gap-5">
              <div className="space-y-2.5">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--pub-fg)]">
                  <DatabaseBackup
                    className="size-4 text-[var(--pub-muted)]"
                    aria-hidden="true"
                  />
                  <h3>Portable JSON backups</h3>
                </div>
                <p className="text-sm leading-relaxed text-[var(--pub-muted)]">
                  Download committed notes as plain JSON before clearing site
                  data or switching browsers and devices. Restores preview first
                  and add records atomically without overwriting existing notes.
                </p>
              </div>
              <Link
                href="/docs#backup-and-restore"
                className="inline-flex w-fit items-center gap-1 rounded text-sm font-medium text-[var(--pub-fg)] underline underline-offset-4 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Backup &amp; restore</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="flex flex-col justify-between gap-5">
              <div className="space-y-2.5">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--pub-fg)]">
                  <Server
                    className="size-4 text-[var(--pub-muted)]"
                    aria-hidden="true"
                  />
                  <h3>Optional self-hosting</h3>
                </div>
                <p className="text-sm leading-relaxed text-[var(--pub-muted)]">
                  Opt into PostgreSQL when running your own instance. Each
                  storage provider keeps its own dataset, and JSON backups
                  transfer notes between IndexedDB and PostgreSQL.
                </p>
              </div>
              <Link
                href="/docs#self-hosting"
                className="inline-flex w-fit items-center gap-1 rounded text-sm font-medium text-[var(--pub-fg)] underline underline-offset-4 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Self-hosting guide</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div
            className="mt-10 flex items-start gap-3 rounded-xl border px-4 py-3.5 text-sm leading-relaxed text-[var(--pub-muted)]"
            style={{
              backgroundColor: "var(--pub-surface)",
              borderColor: "var(--pub-border)",
            }}
          >
            <ShieldAlert
              className="mt-0.5 size-4 shrink-0 text-[var(--pub-fg)]"
              aria-hidden="true"
            />
            <p>
              <strong className="font-medium text-[var(--pub-fg)]">
                No built-in access control:
              </strong>{" "}
              A PostgreSQL workspace is shared with anyone who can reach it.
              Restrict access to the workspace and API before storing real
              notes.{" "}
              <Link
                href="/docs#self-hosting"
                className="rounded font-medium text-[var(--pub-fg)] underline underline-offset-4 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Self-hosting details
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      {/* 5. Closing Section with React Bits StickerPeel & Magnet CTA */}
      <section aria-labelledby="closing-heading">
        <div className="mx-auto max-w-4xl px-4 py-20 text-center sm:px-6 sm:py-28">
          <div
            data-sticker-stage=""
            className="relative mx-auto h-48 w-full max-w-md overflow-x-clip sm:h-52"
          >
            <StickerPeel
              imageSrc="/note-it-sticker.svg"
              width={144}
              rotate={-5}
              peelDirection={32}
              peelBackHoverPct={24}
              peelBackActivePct={38}
              curlRadius={11}
              finish="matte"
              backColor="#e8deb6"
              lightingIntensity={0.42}
              shadowIntensity={0.5}
              intro={false}
            />
          </div>

          <h2
            id="closing-heading"
            className="mt-4 text-balance text-3xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-4xl lg:text-5xl"
          >
            Something on your mind?
          </h2>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Magnet
              padding={64}
              magnetStrength={3.5}
              maxOffset={10}
              scale={1.015}
            >
              {/* Plain anchor avoids any automatic Next.js prefetch of /workspace */}
              <a
                href="/workspace"
                data-closing-cta=""
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-6 text-sm font-medium text-[var(--primary-foreground)] shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--pub-bg)]"
              >
                <span>Open workspace</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </a>
            </Magnet>
          </div>
        </div>
      </section>
    </main>
  );
}
