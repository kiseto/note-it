export const OFFSCREEN_ALERTS_STORAGE_KEY = "note-it:offscreen-note-alerts";

export interface PreferenceStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const offscreenAlertListeners = new Set<() => void>();
let fallbackOffscreenAlertsEnabled: boolean | null = null;
let offscreenStorageListenerCount = 0;
let boundOffscreenStorageHandler: ((event: StorageEvent) => void) | null = null;

function getDefaultStorage(): PreferenceStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Reads the persisted "Off-screen note alerts" preference.
 * Defaults to enabled (`true`) when unset, invalid, or storage is inaccessible.
 */
export function readOffscreenAlertsEnabled(
  storage: PreferenceStorageLike | null | undefined = getDefaultStorage()
): boolean {
  if (fallbackOffscreenAlertsEnabled !== null) return fallbackOffscreenAlertsEnabled;
  try {
    return storage?.getItem(OFFSCREEN_ALERTS_STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

export function writeOffscreenAlertsEnabled(
  enabled: boolean,
  storage: PreferenceStorageLike | null | undefined = getDefaultStorage()
): boolean {
  let persisted = false;
  if (storage) {
    try {
      storage.setItem(OFFSCREEN_ALERTS_STORAGE_KEY, enabled ? "1" : "0");
      persisted = true;
    } catch {
      persisted = false;
    }
  }

  fallbackOffscreenAlertsEnabled = persisted ? null : enabled;

  for (const listener of offscreenAlertListeners) {
    listener();
  }
  return persisted;
}

export function subscribeOffscreenAlertsEnabled(callback: () => void): () => void {
  offscreenAlertListeners.add(callback);

  if (typeof window !== "undefined") {
    offscreenStorageListenerCount += 1;
    if (offscreenStorageListenerCount === 1) {
      boundOffscreenStorageHandler = (event: StorageEvent) => {
        if (event.key === null || event.key === OFFSCREEN_ALERTS_STORAGE_KEY) {
          fallbackOffscreenAlertsEnabled = null;
          for (const listener of offscreenAlertListeners) {
            listener();
          }
        }
      };
      window.addEventListener("storage", boundOffscreenStorageHandler);
    }
  }

  return () => {
    offscreenAlertListeners.delete(callback);
    if (typeof window !== "undefined") {
      offscreenStorageListenerCount = Math.max(0, offscreenStorageListenerCount - 1);
      if (offscreenStorageListenerCount === 0 && boundOffscreenStorageHandler) {
        window.removeEventListener("storage", boundOffscreenStorageHandler);
        boundOffscreenStorageHandler = null;
      }
    }
  };
}

export function getOffscreenAlertsEnabledSnapshot(): boolean {
  return readOffscreenAlertsEnabled();
}

export function getOffscreenAlertsEnabledServerSnapshot(): boolean {
  return true;
}

/** Test-only helper to reset in-memory fallback between isolated unit cases. */
export function resetOffscreenAlertsFallbackForTests(): void {
  fallbackOffscreenAlertsEnabled = null;
}
