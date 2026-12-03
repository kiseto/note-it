"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/shared/brand-logo";
import { buttonVariants } from "@/components/ui/button";
import { PublicThemeToggle } from "./public-theme";
import { GITHUB_REPO_URL } from "./site-links";

export function PublicHeader() {
  const pathname = usePathname();
  const isLanding = pathname === "/";
  const isDocs = pathname === "/docs" || pathname?.startsWith("/docs/");

  return (
    <header
      className="sticky top-0 z-40 border-b backdrop-blur-md"
      style={{
        backgroundColor: "var(--pub-chrome)",
        borderColor: "var(--pub-border)",
      }}
    >
      <div className="mx-auto flex h-15 max-w-6xl items-center justify-between gap-1 px-3 sm:gap-2 sm:px-6">
        <Link
          href="/"
          aria-label="Note It! home"
          className="inline-flex shrink-0 items-center rounded-md py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLogo
            fit={isLanding ? "tight" : "default"}
            className={isLanding ? "h-[25px] sm:h-[33px]" : "h-6 sm:h-8"}
            imageClassName="public-logo opacity-95"
            priority
          />
        </Link>

        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-1 sm:gap-2"
        >
          <Link
            href="/docs"
            aria-current={isDocs ? "page" : undefined}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg px-1.5 text-sm sm:px-2.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isDocs
                ? "bg-[var(--pub-surface-elevated)] text-[var(--pub-fg)]"
                : "text-[var(--pub-muted)] hover:bg-[var(--pub-surface-subtle)] hover:text-[var(--pub-fg)]"
            )}
          >
            <span>Docs</span>
          </Link>

          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1 rounded-lg px-1.5 text-sm sm:px-2.5 font-medium text-[var(--pub-muted)] transition-colors hover:bg-[var(--pub-surface-subtle)] hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>GitHub</span>
            <ArrowUpRight className="hidden size-3.5 sm:block" aria-hidden="true" />
          </a>

          <PublicThemeToggle className="hidden sm:inline-flex" />

          {/* Plain anchor avoids any Next.js route prefetch of /workspace and its provider */}
          <a
            href="/workspace"
            className={buttonVariants({ className: "motion-reduce:transition-none" })}
          >
            <span className="sm:hidden">Workspace</span>
            <span className="hidden sm:inline">Open workspace</span>
            <ArrowRight className="hidden size-3.5 sm:block" aria-hidden="true" />
          </a>
        </nav>
      </div>
    </header>
  );
}
