import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowRight,
  BookOpen,
  DatabaseBackup,
  HardDrive,
  Server,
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
  AutosaveBackupDemo,
  FreeformCanvasDemo,
  ListViewDemo,
} from "@/components/public/feature-demos";
import { InkLoop, InkUnderline, ListInkMark } from "@/components/public/ink-underline";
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
  heading: ReactNode;
  headingClassName?: string;
  description: string;
  visual: ReactNode;
}

const FEATURE_ITEMS: readonly FeatureShowcaseItem[] = [
  {
    id: "freeform-canvas",
    heading: (
      <>
        <span className="relative mr-[0.06em] inline-block origin-bottom-left -rotate-[1.5deg] pr-0.5 font-medium italic tracking-[-0.015em]">
          Freeform
          <InkUnderline
            variant="flow"
            className="-bottom-1.5 -left-0.5 h-[0.36em] w-[calc(100%+0.25rem)]"
          />
        </span>{" "}
        <span className="inline-block font-semibold not-italic tracking-[-0.025em]">
          canvas
        </span>
      </>
    ),
    headingClassName: "leading-[1.18]",
    description:
      "Arrange ideas anywhere on the board. Pan, zoom, drag notes by the header, or nudge them with arrow keys.",
    visual: <FreeformCanvasDemo />,
  },
  {
    id: "list-view",
    heading: (
      <span className="inline-flex items-center gap-3 leading-none">
        <ListInkMark className="h-[0.74em] w-[0.86em] translate-y-[0.03em]" />
        <span className="inline-flex items-baseline gap-[0.26em]">
          <span className="font-semibold tracking-[-0.025em]">List</span>{" "}
          <span className="font-normal tracking-[-0.01em] text-[var(--pub-muted)]">
            view
          </span>
        </span>
      </span>
    ),
    headingClassName: "leading-[1.16]",
    description:
      "Switch to a tidy stack whenever you want focus—your canvas layout stays right where you left it.",
    visual: <ListViewDemo />,
  },
  {
    id: "autosave-backup",
    heading: (
      <>
        <span className="block font-medium tracking-[-0.02em] text-[var(--pub-muted)]">
          Your thoughts.
        </span>{" "}
        <span className="mt-0.5 inline-block font-bold tracking-[-0.03em] text-[var(--pub-fg)]">
          <span className="relative inline-block">
            Your data.
            <InkUnderline
              variant="accent"
              className="-bottom-2 -left-0.5 h-[0.42em] w-[calc(100%+0.25rem)]"
            />
          </span>
        </span>
      </>
    ),
    headingClassName: "leading-[1.15]",
    description:
      "Your notes save as you work. Export a portable JSON backup and restore it whenever you need it.",
    visual: <AutosaveBackupDemo />,
  },
];

export default function LandingPage() {
  return (
    <FeatureDemoMotionProvider>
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

          <div className="relative mx-auto max-w-6xl px-4 pt-8 pb-18 sm:px-6 sm:pt-11 sm:pb-24">
            <div className="mx-auto max-w-2xl text-center">
              <div className="mb-3 flex justify-center sm:mb-4">
                <Image
                  src="/note-it-favicon.svg"
                  alt=""
                  aria-hidden="true"
                  width={120}
                  height={100}
                  loading="eager"
                  unoptimized
                  data-hero-icon=""
                  className="public-logo h-10 w-12 select-none opacity-95 sm:h-[52px] sm:w-[62px]"
                />
              </div>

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

            <div className="mt-10 sm:mt-14">
              <WorkspaceShowcase />
            </div>
          </div>
        </section>

        {/* 2. Open editorial showcase with three accurate product demonstrations */}
        <section
          aria-labelledby="features-heading"
          className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 lg:py-28"
        >
          <h2
            id="features-heading"
            className="text-balance text-3xl tracking-[-0.025em] text-[var(--pub-fg)] sm:text-4xl lg:text-[2.625rem] lg:leading-[1.12]"
          >
            <span className="font-normal text-[var(--pub-fg)]/80">
              What you{" "}
            </span>
            <span className="relative ml-[0.12em] inline-block whitespace-nowrap font-semibold text-[var(--pub-fg)]">
              can do
              <InkLoop className="-top-[0.20em] -left-[0.30em] h-[calc(100%+0.44em)] w-[calc(100%+0.66em)]" />
            </span>
          </h2>

          <div
            id="feature-showcase-demos"
            data-feature-showcase=""
            className="mt-10 space-y-16 sm:mt-14 sm:space-y-24"
          >
            {FEATURE_ITEMS.map((item, index) => {
              const isReversed = index % 2 === 1;
              return (
                <AnimatedContent key={item.id}>
                  <article
                    data-feature-item={item.id}
                    className={cn(
                      "grid grid-cols-1 items-center gap-6 md:gap-8 lg:gap-12",
                      isReversed
                        ? "md:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]"
                        : "md:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:grid-cols-[minmax(0,3fr)_minmax(0,7fr)]"
                    )}
                  >
                    <div
                      data-feature-copy=""
                      className={cn(
                        "space-y-4",
                        isReversed && "md:order-2"
                      )}
                    >
                      <h3
                        className={cn(
                          "text-balance text-[1.625rem] text-[var(--pub-fg)] sm:text-[1.875rem] lg:text-[2.125rem]",
                          item.headingClassName
                        )}
                      >
                        {item.heading}
                      </h3>

                      <p
                        data-feature-description=""
                        className="max-w-sm text-sm leading-relaxed text-[var(--pub-muted)] sm:text-base"
                      >
                        {item.description}
                      </p>
                    </div>

                    <div
                      data-feature-visual=""
                      className={cn(
                        "public-feature-visual",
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
        </section>

        {/* 3. Prominent Editorial Stack Showcase */}
        <section aria-labelledby="stack-heading">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 lg:py-28">
            <AnimatedContent>
              <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-16">
                <div className="space-y-5 lg:col-span-5">
                  <h2 id="stack-heading" className="text-balance">
                    <span className="block text-4xl font-bold leading-[1.04] tracking-[-0.035em] text-[var(--pub-fg)] sm:text-5xl lg:text-[3.5rem]">
                      Big ideas.
                    </span>{" "}
                    <span className="mt-1.5 block text-xl font-normal leading-[1.25] tracking-[-0.01em] text-[var(--pub-muted)] sm:mt-2 sm:text-2xl lg:text-[1.625rem]">
                      Little notes.
                    </span>
                  </h2>
                  <p className="max-w-md text-base leading-relaxed text-[var(--pub-muted)]">
                    A quick checklist, a weekend errand, or a half-formed thought.
                    Flip through the stack with a swipe, click, or arrow keys.
                  </p>
                </div>

                <div className="flex justify-center lg:col-span-7 lg:justify-end">
                  <NoteStack />
                </div>
              </div>
            </AnimatedContent>
          </div>
        </section>

        {/* 4. Local-First & Ownership with React Bits ScrollReveal */}
        <section aria-labelledby="ownership-heading">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-28">
            <div className="max-w-3xl">
              <ScrollReveal id="ownership-heading">
                Your notes stay in your browser by default.
              </ScrollReveal>
            </div>

            <div
              data-ownership-grid=""
              className="mt-10 grid grid-cols-1 gap-4 md:mt-12 md:grid-cols-3 md:gap-5"
            >
              <article
                data-ownership-card="browser-storage"
                className="flex h-full flex-col justify-between gap-6 rounded-2xl border p-5 sm:p-6"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border)",
                }}
              >
                <div>
                  <span
                    className="inline-flex size-9 items-center justify-center rounded-xl border"
                    style={{
                      backgroundColor: "var(--pub-accent-yellow-bg)",
                      borderColor: "var(--pub-accent-yellow-border)",
                      color: "var(--pub-accent-yellow-ink)",
                    }}
                    aria-hidden="true"
                  >
                    <HardDrive className="size-4" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold tracking-tight text-[var(--pub-fg)]">
                    Browser storage by default
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--pub-muted)]">
                    Start writing right away—notes save locally in this browser
                    with no account. Clearing site data removes them and
                    browsers can evict local storage, so keep a backup of
                    anything important.
                  </p>
                </div>
                <Link
                  href="/docs#storage-and-offline"
                  className="inline-flex w-fit items-center gap-1 rounded text-sm font-medium text-[var(--pub-fg)] underline underline-offset-4 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Storage &amp; offline limits</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </article>

              <article
                data-ownership-card="json-backups"
                className="flex h-full flex-col justify-between gap-6 rounded-2xl border p-5 sm:p-6"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border)",
                }}
              >
                <div>
                  <span
                    className="inline-flex size-9 items-center justify-center rounded-xl border"
                    style={{
                      backgroundColor: "var(--pub-accent-sage-bg)",
                      borderColor: "var(--pub-accent-sage-border)",
                      color: "var(--pub-accent-sage-ink)",
                    }}
                    aria-hidden="true"
                  >
                    <DatabaseBackup className="size-4" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold tracking-tight text-[var(--pub-fg)]">
                    Portable JSON backups
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--pub-muted)]">
                    Export saved notes as a plain JSON file anytime and restore
                    them without overwriting existing notes. There is no
                    automatic cloud backup or sync—your files stay in your
                    hands.
                  </p>
                </div>
                <Link
                  href="/docs#backup-and-restore"
                  className="inline-flex w-fit items-center gap-1 rounded text-sm font-medium text-[var(--pub-fg)] underline underline-offset-4 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Backup &amp; restore</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </article>

              <article
                data-ownership-card="self-hosting"
                className="flex h-full flex-col justify-between gap-6 rounded-2xl border p-5 sm:p-6"
                style={{
                  backgroundColor: "var(--pub-surface)",
                  borderColor: "var(--pub-border)",
                }}
              >
                <div>
                  <span
                    className="inline-flex size-9 items-center justify-center rounded-xl border"
                    style={{
                      backgroundColor: "var(--pub-accent-lavender-bg)",
                      borderColor: "var(--pub-accent-lavender-border)",
                      color: "var(--pub-accent-lavender-ink)",
                    }}
                    aria-hidden="true"
                  >
                    <Server className="size-4" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold tracking-tight text-[var(--pub-fg)]">
                    Optional self-hosting
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--pub-muted)]">
                    Run your own instance with optional PostgreSQL when you want
                    server storage. Because there is no built-in login, keep it
                    private or add access controls before exposing shared data.
                  </p>
                </div>
                <Link
                  href="/docs#self-hosting"
                  className="inline-flex w-fit items-center gap-1 rounded text-sm font-medium text-[var(--pub-fg)] underline underline-offset-4 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Self-hosting guide</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </article>
            </div>
          </div>
        </section>

        {/* 5. Closing Section with React Bits StickerPeel & Magnet CTA */}
        <section aria-labelledby="closing-heading">
          <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:px-6 sm:py-24">
            <div
              data-sticker-stage=""
              className="relative mx-auto h-56 w-full max-w-md overflow-x-clip sm:h-60"
            >
              <StickerPeel
                imageSrc="/note-it-sticker.svg"
                width={192}
                rotate={-5}
                peelDirection={32}
                peelBackHoverPct={24}
                peelBackActivePct={38}
                curlRadius={11}
                finish="matte"
                backColor="#e8deb6"
                lightingIntensity={0.42}
                shadowIntensity={0.32}
                intro={false}
              />
            </div>

            <h2
              id="closing-heading"
              className="mt-3 text-balance text-3xl font-semibold tracking-tight text-[var(--pub-fg)] sm:text-4xl lg:text-5xl"
            >
              Something on your mind?
            </h2>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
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

        <div
          data-feature-motion-controls=""
          className="mx-auto flex max-w-6xl justify-start px-4 motion-safe:min-h-9 motion-safe:pb-4 sm:justify-end sm:px-6 sm:motion-safe:pb-5"
        >
          <FeatureDemoMotionToggle controlsId="feature-showcase-demos" />
        </div>
      </main>
    </FeatureDemoMotionProvider>
  );
}
