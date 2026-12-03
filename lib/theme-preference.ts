export const THEME_PREFERENCE_STORAGE_KEY = "note-it:theme";

export type ExplicitThemePreference = "light" | "dark";
export type PublicThemePreference = "system" | ExplicitThemePreference;

export interface ThemeStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Inline script executed in <head> before React hydration to apply any saved
 * explicit theme preference on <html> before first paint while preserving
 * static prerendering under Next.js Cache Components.
 */
export const THEME_PREHYDRATION_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_PREFERENCE_STORAGE_KEY}");var d=document.documentElement;if(t==="light"){d.dataset.themePreference="light";d.dataset.workspaceTheme="light";d.classList.remove("dark")}else if(t==="dark"){d.dataset.themePreference="dark";d.dataset.workspaceTheme="dark";d.classList.add("dark")}else{d.removeAttribute("data-theme-preference");d.dataset.workspaceTheme="dark";d.classList.add("dark")}}catch(e){}})()`;

const listeners = new Set<() => void>();
let fallbackPreference: ExplicitThemePreference | null = null;
let hasFallbackWrite = false;
let storageListenerCount = 0;
let boundStorageHandler: ((event: StorageEvent) => void) | null = null;

function getDefaultStorage(): ThemeStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function parseExplicitThemePreference(
  raw: string | null | undefined
): ExplicitThemePreference | null {
  if (raw === "light" || raw === "dark") {
    return raw;
  }
  return null;
}

export function resolveWorkspaceTheme(
  explicit: ExplicitThemePreference | null
): ExplicitThemePreference {
  return explicit ?? "dark";
}

export function resolvePublicTheme(
  explicit: ExplicitThemePreference | null
): PublicThemePreference {
  return explicit ?? "system";
}

export function readExplicitThemePreference(
  storage: ThemeStorageLike | null | undefined = getDefaultStorage()
): ExplicitThemePreference | null {
  if (hasFallbackWrite) return fallbackPreference;
  try {
    return parseExplicitThemePreference(storage?.getItem(THEME_PREFERENCE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function applyThemePreferenceToDocument(
  explicit: ExplicitThemePreference | null,
  doc: Pick<Document, "documentElement"> | null | undefined = typeof document !== "undefined"
    ? document
    : null
): void {
  const root = doc?.documentElement;
  if (!root) return;

  const workspaceTheme = resolveWorkspaceTheme(explicit);
  if (explicit === null) {
    root.removeAttribute("data-theme-preference");
  } else {
    root.dataset.themePreference = explicit;
  }
  root.dataset.workspaceTheme = workspaceTheme;

  if (workspaceTheme === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

export function writeExplicitThemePreference(
  next: ExplicitThemePreference | null,
  storage: ThemeStorageLike | null | undefined = getDefaultStorage(),
  doc: Pick<Document, "documentElement"> | null | undefined = typeof document !== "undefined"
    ? document
    : null
): boolean {
  let persisted = false;
  if (storage) {
    try {
      if (next === null) {
        storage.removeItem(THEME_PREFERENCE_STORAGE_KEY);
      } else {
        storage.setItem(THEME_PREFERENCE_STORAGE_KEY, next);
      }
      persisted = true;
    } catch {
      persisted = false;
    }
  }

  fallbackPreference = next;
  hasFallbackWrite = !persisted;

  applyThemePreferenceToDocument(next, doc);

  for (const listener of listeners) {
    listener();
  }

  return persisted;
}

export function subscribeThemePreference(callback: () => void): () => void {
  listeners.add(callback);

  if (typeof window !== "undefined") {
    storageListenerCount += 1;
    if (storageListenerCount === 1) {
      boundStorageHandler = (event: StorageEvent) => {
        if (event.key === null || event.key === THEME_PREFERENCE_STORAGE_KEY) {
          hasFallbackWrite = false;
          const current = readExplicitThemePreference();
          applyThemePreferenceToDocument(current);
          for (const listener of listeners) {
            listener();
          }
        }
      };
      window.addEventListener("storage", boundStorageHandler);
    }
  }

  return () => {
    listeners.delete(callback);
    if (typeof window !== "undefined") {
      storageListenerCount = Math.max(0, storageListenerCount - 1);
      if (storageListenerCount === 0 && boundStorageHandler) {
        window.removeEventListener("storage", boundStorageHandler);
        boundStorageHandler = null;
      }
    }
  };
}

export function getExplicitThemePreferenceSnapshot(): ExplicitThemePreference | null {
  return readExplicitThemePreference();
}

export function getExplicitThemePreferenceServerSnapshot(): ExplicitThemePreference | null {
  return null;
}

/** Test-only helper to reset in-memory fallback between isolated unit cases. */
export function resetThemePreferenceFallbackForTests(): void {
  fallbackPreference = null;
  hasFallbackWrite = false;
}
