export const CREATION_TOOLBAR_STORAGE_KEY = "note-it:creation-toolbar-collapsed";

export const CREATION_TOOLBAR_EXPAND_DURATION_S = 0.3;
export const CREATION_TOOLBAR_COLLAPSE_DURATION_S = 0.28;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Reads the persisted collapsed state for the workspace creation toolbar.
 * Defaults to expanded (`false`) when unset, invalid, or storage is inaccessible.
 */
export function readCreationToolbarCollapsed(
  storage: StorageLike | null | undefined = getDefaultStorage()
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(CREATION_TOOLBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

const toolbarListeners = new Set<() => void>();

export function subscribeCreationToolbarCollapsed(callback: () => void): () => void {
  toolbarListeners.add(callback);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CREATION_TOOLBAR_STORAGE_KEY) {
      callback();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    toolbarListeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function getCreationToolbarCollapsedSnapshot(): boolean {
  return readCreationToolbarCollapsed();
}

export function getCreationToolbarCollapsedServerSnapshot(): boolean {
  return false;
}

/**
 * Persists the collapsed state for the workspace creation toolbar and notifies
 * local subscribers. Fails silently when storage is unavailable.
 */
export function writeCreationToolbarCollapsed(
  collapsed: boolean,
  storage: StorageLike | null | undefined = getDefaultStorage()
): boolean {
  let persisted = false;
  if (storage) {
    try {
      storage.setItem(CREATION_TOOLBAR_STORAGE_KEY, collapsed ? "1" : "0");
      persisted = true;
    } catch {
      persisted = false;
    }
  }
  for (const listener of toolbarListeners) {
    listener();
  }
  return persisted;
}

const INTERACTIVE_CHROME_SELECTOR =
  'a, button, input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="menu"], [role="menuitem"], [role="dialog"]';

/**
 * Returns true only for non-interactive chrome surfaces inside the workspace
 * navbar or floating creation toolbar, preserving native browser context menus
 * on links, buttons, text fields, menus, and dialogs.
 */
export function shouldSuppressChromeContextMenu(
  target: EventTarget | null
): boolean {
  if (!target || typeof target !== "object") return false;
  const maybeEl = target as {
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  if (maybeEl.isContentEditable) return false;
  if (typeof maybeEl.closest !== "function") return false;
  return !maybeEl.closest(INTERACTIVE_CHROME_SELECTOR);
}
