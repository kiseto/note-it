"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  applyThemePreferenceToDocument,
  getExplicitThemePreferenceServerSnapshot,
  getExplicitThemePreferenceSnapshot,
  resolvePublicTheme,
  subscribeThemePreference,
  writeExplicitThemePreference,
  type PublicThemePreference,
} from "@/lib/theme-preference";
import { cn } from "@/lib/utils";

export type { PublicThemePreference };

interface PublicThemeContextValue {
  theme: PublicThemePreference;
  setTheme: (theme: PublicThemePreference) => void;
}

const PublicThemeContext = React.createContext<PublicThemeContextValue | null>(
  null
);

export function PublicThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isLanding = pathname === "/";
  const explicitPreference = React.useSyncExternalStore(
    subscribeThemePreference,
    getExplicitThemePreferenceSnapshot,
    getExplicitThemePreferenceServerSnapshot
  );
  const theme = resolvePublicTheme(explicitPreference);

  React.useLayoutEffect(() => {
    applyThemePreferenceToDocument(getExplicitThemePreferenceSnapshot());
  }, [explicitPreference]);

  const setTheme = React.useCallback((next: PublicThemePreference) => {
    writeExplicitThemePreference(next === "system" ? null : next);
  }, []);

  const value = React.useMemo(() => ({ theme, setTheme }), [theme, setTheme]);

  return (
    <PublicThemeContext.Provider value={value}>
      <div
        className="public-site flex min-h-dvh flex-col"
        data-public-theme={theme}
        data-public-route={isLanding ? "landing" : undefined}
      >
        {children}
      </div>
    </PublicThemeContext.Provider>
  );
}

export function usePublicTheme() {
  const ctx = React.useContext(PublicThemeContext);
  if (!ctx) {
    throw new Error("usePublicTheme must be used inside PublicThemeProvider.");
  }
  return ctx;
}

const THEME_OPTIONS: ReadonlyArray<{
  value: PublicThemePreference;
  label: string;
  Icon: typeof Monitor;
}> = [
  { value: "system", label: "System theme", Icon: Monitor },
  { value: "light", label: "Light theme", Icon: Sun },
  { value: "dark", label: "Dark theme", Icon: Moon },
];

export function PublicThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = usePublicTheme();

  return (
    <div
      role="group"
      aria-label="Color theme"
      className={cn(
        "inline-flex items-center rounded-lg border p-0.5",
        className
      )}
      style={{
        borderColor: "var(--pub-border)",
        backgroundColor: "var(--pub-surface-subtle)",
      }}
    >
      {THEME_OPTIONS.map(({ value, label, Icon }) => {
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setTheme(value)}
            aria-label={label}
            aria-pressed={active}
            title={label}
            className={cn(
              "inline-flex size-7 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-[var(--pub-surface)] text-[var(--pub-fg)] shadow-xs"
                : "text-[var(--pub-muted)] hover:text-[var(--pub-fg)]"
            )}
          >
            <Icon className="size-3.5" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
