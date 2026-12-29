import { noteId } from "./contracts/notes-validation";

export interface ConfirmedDeleteChannel {
  publishDelete(id: string): void;
  subscribeDelete(onDelete: (id: string) => void): () => void;
}

interface ConfirmedDeleteMessage {
  type: "note-deleted";
  id: string;
  senderId: string;
  ts: number;
}

function makeSenderId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function parseConfirmedDeleteMessage(
  raw: unknown,
  ownSenderId: string
): string | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<ConfirmedDeleteMessage>;
  if (candidate.type !== "note-deleted") return null;
  if (typeof candidate.senderId === "string" && candidate.senderId === ownSenderId) {
    return null;
  }
  const parsedId = noteId.safeParse(candidate.id);
  return parsedId.success ? parsedId.data.toLowerCase() : null;
}

/**
 * Same-origin confirmed deletion channel using BroadcastChannel with a
 * localStorage storage-event fallback when BroadcastChannel is unavailable.
 */
export function createBrowserDeleteChannel(scope: string): ConfirmedDeleteChannel {
  const channelName = `note-it:confirmed-delete:${scope}`;
  const storageKey = `note-it:confirmed-delete-event:${scope}`;
  const senderId = makeSenderId();

  return {
    publishDelete(id: string): void {
      const parsedId = noteId.safeParse(id);
      if (!parsedId.success) return;

      const payload: ConfirmedDeleteMessage = {
        type: "note-deleted",
        id: parsedId.data.toLowerCase(),
        senderId,
        ts: Date.now(),
      };

      if (typeof BroadcastChannel === "function") {
        try {
          const channel = new BroadcastChannel(channelName);
          channel.postMessage(payload);
          channel.close();
          return;
        } catch {
          // Fall through to storage event fallback if BroadcastChannel is blocked
        }
      }

      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(payload));
          window.localStorage.removeItem(storageKey);
        } catch {
          // Ignore storage restrictions in private/sandboxed browsing modes
        }
      }
    },

    subscribeDelete(onDelete: (id: string) => void): () => void {
      const cleanups: Array<() => void> = [];

      if (typeof BroadcastChannel === "function") {
        try {
          const channel = new BroadcastChannel(channelName);
          const handleMessage = (event: MessageEvent) => {
            const deletedId = parseConfirmedDeleteMessage(event.data, senderId);
            if (deletedId) {
              onDelete(deletedId);
            }
          };
          channel.addEventListener("message", handleMessage);
          cleanups.push(() => {
            channel.removeEventListener("message", handleMessage);
            channel.close();
          });
        } catch {
          // Ignore and rely on storage event fallback below
        }
      }

      if (cleanups.length === 0 && typeof window !== "undefined") {
        const handleStorage = (event: StorageEvent) => {
          if (event.key !== storageKey || !event.newValue) return;
          try {
            const parsed: unknown = JSON.parse(event.newValue);
            const deletedId = parseConfirmedDeleteMessage(parsed, senderId);
            if (deletedId) {
              onDelete(deletedId);
            }
          } catch {
            // Ignore malformed storage events
          }
        };
        window.addEventListener("storage", handleStorage);
        cleanups.push(() => {
          window.removeEventListener("storage", handleStorage);
        });
      }

      return () => {
        for (const cleanup of cleanups) {
          cleanup();
        }
      };
    },
  };
}

export type HiddenVaultMoveDirection = "to-hidden" | "to-main";

export type HiddenVaultEvent =
  | { type: "vault-changed"; keyVersion: number; vaultId?: string }
  | { type: "vault-reset" }
  | { type: "note-moved"; id: string; direction: HiddenVaultMoveDirection }
  | { type: "notes-reconcile" };

export interface HiddenVaultChannel {
  publishVaultChanged(keyVersion: number, vaultId?: string): void;
  publishVaultReset(): void;
  publishNoteMoved(id: string, direction: HiddenVaultMoveDirection): void;
  publishReconcile(): void;
  subscribe(onEvent: (event: HiddenVaultEvent) => void): () => void;
}

type HiddenVaultWireMessage =
  | { type: "vault-changed"; keyVersion: number; vaultId?: string; senderId: string; ts: number }
  | { type: "vault-reset"; senderId: string; ts: number }
  | {
      type: "note-moved";
      id: string;
      direction: HiddenVaultMoveDirection;
      senderId: string;
      ts: number;
    }
  | { type: "notes-reconcile"; senderId: string; ts: number };

function parseHiddenVaultMessage(
  raw: unknown,
  ownSenderId: string
): HiddenVaultEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<HiddenVaultWireMessage>;
  if (typeof candidate.senderId === "string" && candidate.senderId === ownSenderId) {
    return null;
  }

  if (candidate.type === "vault-changed") {
    const keyVersion = (candidate as { keyVersion?: unknown }).keyVersion;
    const rawVaultId = (candidate as { vaultId?: unknown }).vaultId;
    const parsedVaultId = typeof rawVaultId === "string" ? noteId.safeParse(rawVaultId) : null;
    if (typeof keyVersion === "number" && Number.isInteger(keyVersion) && keyVersion >= 1) {
      return {
        type: "vault-changed",
        keyVersion,
        ...(parsedVaultId?.success ? { vaultId: parsedVaultId.data.toLowerCase() } : {}),
      };
    }
    return null;
  }

  if (candidate.type === "vault-reset") {
    return { type: "vault-reset" };
  }

  if (candidate.type === "notes-reconcile") {
    return { type: "notes-reconcile" };
  }

  if (candidate.type === "note-moved") {
    const parsedId = noteId.safeParse((candidate as { id?: unknown }).id);
    const direction = (candidate as { direction?: unknown }).direction;
    if (
      parsedId.success &&
      (direction === "to-hidden" || direction === "to-main")
    ) {
      return {
        type: "note-moved",
        id: parsedId.data.toLowerCase(),
        direction,
      };
    }
    return null;
  }

  return null;
}

/**
 * Same-origin channel for Hidden notes vault changes, resets, and Main <-> Hidden moves,
 * using BroadcastChannel with a localStorage storage-event fallback.
 */
export function createBrowserHiddenVaultChannel(scope: string): HiddenVaultChannel {
  const channelName = `note-it:hidden-vault:${scope}`;
  const storageKey = `note-it:hidden-vault-event:${scope}`;
  const senderId = makeSenderId();

  function publish(payload: HiddenVaultWireMessage): void {
    if (typeof BroadcastChannel === "function") {
      try {
        const channel = new BroadcastChannel(channelName);
        channel.postMessage(payload);
        channel.close();
        return;
      } catch {
        // Fall through to storage event fallback if BroadcastChannel is blocked
      }
    }

    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(payload));
        window.localStorage.removeItem(storageKey);
      } catch {
        // Ignore storage restrictions in private/sandboxed browsing modes
      }
    }
  }

  return {
    publishVaultChanged(keyVersion: number, vaultId?: string): void {
      if (!Number.isInteger(keyVersion) || keyVersion < 1) return;
      const parsedVaultId = vaultId ? noteId.safeParse(vaultId) : null;
      publish({
        type: "vault-changed",
        keyVersion,
        ...(parsedVaultId?.success ? { vaultId: parsedVaultId.data.toLowerCase() } : {}),
        senderId,
        ts: Date.now(),
      });
    },

    publishVaultReset(): void {
      publish({
        type: "vault-reset",
        senderId,
        ts: Date.now(),
      });
    },

    publishNoteMoved(id: string, direction: HiddenVaultMoveDirection): void {
      const parsedId = noteId.safeParse(id);
      if (!parsedId.success) return;
      publish({
        type: "note-moved",
        id: parsedId.data.toLowerCase(),
        direction,
        senderId,
        ts: Date.now(),
      });
    },

    publishReconcile(): void {
      publish({
        type: "notes-reconcile",
        senderId,
        ts: Date.now(),
      });
    },

    subscribe(onEvent: (event: HiddenVaultEvent) => void): () => void {
      const cleanups: Array<() => void> = [];

      if (typeof BroadcastChannel === "function") {
        try {
          const channel = new BroadcastChannel(channelName);
          const handleMessage = (event: MessageEvent) => {
            const parsed = parseHiddenVaultMessage(event.data, senderId);
            if (parsed) {
              onEvent(parsed);
            }
          };
          channel.addEventListener("message", handleMessage);
          cleanups.push(() => {
            channel.removeEventListener("message", handleMessage);
            channel.close();
          });
        } catch {
          // Ignore and rely on storage event fallback below
        }
      }

      if (cleanups.length === 0 && typeof window !== "undefined") {
        const handleStorage = (event: StorageEvent) => {
          if (event.key !== storageKey || !event.newValue) return;
          try {
            const parsedRaw: unknown = JSON.parse(event.newValue);
            const parsed = parseHiddenVaultMessage(parsedRaw, senderId);
            if (parsed) {
              onEvent(parsed);
            }
          } catch {
            // Ignore malformed storage events
          }
        };
        window.addEventListener("storage", handleStorage);
        cleanups.push(() => {
          window.removeEventListener("storage", handleStorage);
        });
      }

      return () => {
        for (const cleanup of cleanups) {
          cleanup();
        }
      };
    },
  };
}
