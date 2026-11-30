import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { GITHUB_REPO_URL } from "./site-links";
import { PublicThemeToggle } from "./public-theme";

export function PublicFooter() {
  return (
    <footer
      className="mt-auto border-t"
      style={{ borderColor: "var(--pub-border)" }}
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              aria-label="Note It! home"
              className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Image
                src="/note_it_logo.png"
                alt="Note It!"
                width={2170}
                height={725}
                className="public-logo h-6 w-auto select-none object-contain opacity-90"
              />
            </Link>
            <div className="flex items-center gap-1" aria-hidden="true">
              <span className="size-2 rounded-full bg-[#FAF0B8] ring-1 ring-black/15" />
              <span className="size-2 rounded-full bg-[#FAD8C4] ring-1 ring-black/15" />
              <span className="size-2 rounded-full bg-[#D5ECD7] ring-1 ring-black/15" />
              <span className="size-2 rounded-full bg-[#E2DAF9] ring-1 ring-black/15" />
            </div>
          </div>
          <p className="text-xs text-[var(--pub-muted)]">
            Local-first sticky-note workspace. Saved in your browser by default.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[var(--pub-muted)]">
          {/* Plain anchor prevents Next.js from prefetching /workspace */}
          <a
            href="/workspace"
            className="transition-colors hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            Workspace
          </a>
          <Link
            href="/docs"
            className="transition-colors hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            Docs
          </Link>
          <a
            href={`${GITHUB_REPO_URL}#local-setup`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 transition-colors hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            <span>Local setup</span>
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </a>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 transition-colors hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            <span>GitHub</span>
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </a>
          <PublicThemeToggle className="sm:hidden" />
        </div>
      </div>
    </footer>
  );
}
