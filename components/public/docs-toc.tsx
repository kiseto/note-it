import { ListTree } from "lucide-react";

export interface DocsSectionLink {
  id: string;
  label: string;
}

export const DOCS_SECTIONS: readonly DocsSectionLink[] = [
  { id: "overview", label: "What Note It! is" },
  { id: "getting-started", label: "Getting started" },
  { id: "notes", label: "Creating, editing & deleting" },
  { id: "search-and-filters", label: "Search, tags & filters" },
  { id: "canvas-and-list", label: "Canvas & List views" },
  { id: "navigation-and-menus", label: "Pan, zoom & context menus" },
  { id: "controls", label: "Keyboard & mobile controls" },
  { id: "hidden-notes", label: "Hidden notes" },
  { id: "storage-and-offline", label: "Browser storage & offline" },
  { id: "backup-and-restore", label: "JSON backup & restore" },
  { id: "self-hosting", label: "Self-hosting & PostgreSQL" },
  { id: "faq", label: "FAQ & current limits" },
];

export function DocsSidebarToc() {
  return (
    <aside
      aria-label="Documentation sections"
      className="hidden lg:block lg:w-60 lg:shrink-0"
    >
      <div className="sticky top-22">
        <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase text-[var(--pub-muted)]">
          <ListTree className="size-3.5" aria-hidden="true" />
          <span>On this page</span>
        </p>
        <nav aria-label="On this page">
          <ul
            className="space-y-1 border-l pl-3"
            style={{ borderColor: "var(--pub-border)" }}
          >
            {DOCS_SECTIONS.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="block rounded-md px-2 py-1.5 text-sm text-[var(--pub-muted)] transition-colors hover:bg-[var(--pub-surface-subtle)] hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </aside>
  );
}

export function DocsMobileToc() {
  return (
    <details
      className="mb-8 rounded-xl border p-4 lg:hidden"
      style={{
        backgroundColor: "var(--pub-surface)",
        borderColor: "var(--pub-border)",
      }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded">
        <span className="inline-flex items-center gap-2">
          <ListTree className="size-4 text-[var(--pub-muted)]" aria-hidden="true" />
          <span>Jump to a section</span>
        </span>
        <span className="text-xs text-[var(--pub-muted)]">
          {DOCS_SECTIONS.length} topics
        </span>
      </summary>
      <nav aria-label="On this page" className="mt-3 pt-3 border-t" style={{ borderColor: "var(--pub-border)" }}>
        <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {DOCS_SECTIONS.map((section) => (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                className="block rounded-md px-2 py-1.5 text-sm text-[var(--pub-muted)] transition-colors hover:bg-[var(--pub-surface-subtle)] hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {section.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}
