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
