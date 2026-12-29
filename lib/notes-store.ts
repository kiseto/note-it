import {
  checklistsEqual,
  clampCoordinate,
  NOTE_DEFAULTS,
  type CreateNoteRequest,
  type NoteChecklistItem,
  type NoteColor,
  type NoteDTO,
  type NotePriority,
  type NoteStatus,
  type UpdateNoteRequest,
} from "./contracts/notes";
import { NotesStorageError, type NotesStorage } from "./contracts/notes-storage";
import { validateNotePatch } from "./contracts/notes-validation";
import { sanitizeValidationError } from "./note-error-messages";

export type NoteSyncStatus = "idle" | "saving" | "saved" | "error";
export type NoteDeleteStatus = "idle" | "deleting" | "error";
export type BoardStatus = "loading" | "ready" | "unavailable";

export type EditableField =
  | "title"
  | "content"
  | "color"
  | "status"
  | "priority"
  | "date"
  | "checklist"
  | "width"
  | "height"
  | "isMinimized"
  | "position";

export interface NoteErrorState {
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
  isNetworkError?: boolean;
}

export interface NoteRecord {
  note: NoteDTO;
  confirmed: NoteDTO | null;
  isPersisted: boolean;
  syncStatus: NoteSyncStatus;
  error: NoteErrorState | null;
  hasUnsavedChanges: boolean;
  deleteStatus: NoteDeleteStatus;
  deleteError: NoteErrorState | null;
}

export interface NotesWorkspaceSnapshot {
  boardStatus: BoardStatus;
  boardError: string | null;
  notes: NoteRecord[];
  activeNoteId: string | null;
}

interface InternalNoteState {
  note: NoteDTO;
  confirmed: NoteDTO | null;
  isPersisted: boolean;
  syncStatus: NoteSyncStatus;
  error: NoteErrorState | null;
  deleteStatus: NoteDeleteStatus;
  deleteError: NoteErrorState | null;
  inFlight: boolean;
  inFlightPatch: UpdateNoteRequest | null;
  pendingPatch: UpdateNoteRequest | null;
  fieldRevisions: Record<EditableField, number>;
  revision: number;
  createdEpoch: number;
  lastConfirmedEpoch: number;
  lastWriteActivityEpoch: number;
}

export interface CreateNoteInput {
  id?: string;
  title?: string;
  content?: string;
  color?: NoteColor;
  status?: NoteStatus | null;
  priority?: NotePriority | null;
  date?: string | null;
  checklist?: NoteChecklistItem[];
  width?: number | null;
  height?: number | null;
  isMinimized?: boolean;
  x?: number;
  y?: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export const NOTE_CARD_WIDTH = 280;
export const NOTE_CARD_ESTIMATED_HEIGHT = 250;
export const NOTE_CARD_MINIMIZED_HEIGHT = 40;

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback RFC4122 v4 UUID for environments without crypto.randomUUID
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

function cloneChecklist(items: readonly NoteChecklistItem[]): NoteChecklistItem[] {
  return items.map((item) => ({
    id: item.id,
    text: item.text,
    checked: item.checked,
  }));
}

function cloneNote(note: NoteDTO): NoteDTO {
  return {
    ...note,
    checklist: cloneChecklist(note.checklist),
  };
}

function matchesConfirmedNote(current: NoteDTO, confirmed: NoteDTO | null): boolean {
  return confirmed !== null &&
    current.id === confirmed.id &&
    current.title === confirmed.title &&
    current.content === confirmed.content &&
    current.color === confirmed.color &&
    current.status === confirmed.status &&
    current.priority === confirmed.priority &&
    current.date === confirmed.date &&
    checklistsEqual(current.checklist, confirmed.checklist) &&
    current.width === confirmed.width &&
    current.height === confirmed.height &&
    current.isMinimized === confirmed.isMinimized &&
    current.x === confirmed.x &&
    current.y === confirmed.y &&
    current.zIndex === confirmed.zIndex &&
    current.createdAt === confirmed.createdAt &&
    current.updatedAt === confirmed.updatedAt;
}

function sortNotes(a: InternalNoteState, b: InternalNoteState): number {
  if (a.note.zIndex !== b.note.zIndex) {
    return a.note.zIndex - b.note.zIndex;
  }
  return a.note.id.localeCompare(b.note.id);
}

function mergePatches(
  base: UpdateNoteRequest | null,
  incoming: UpdateNoteRequest
): UpdateNoteRequest {
  const merged: Record<string, unknown> = { ...(base ?? {}) };
  if (base?.checklist !== undefined) {
    merged.checklist = cloneChecklist(base.checklist);
  }

  if (incoming.title !== undefined) merged.title = incoming.title;
  if (incoming.content !== undefined) merged.content = incoming.content;
  if (incoming.color !== undefined) merged.color = incoming.color;
  if (incoming.status !== undefined) merged.status = incoming.status;
  if (incoming.priority !== undefined) {
    merged.priority = incoming.priority;
  } else if (incoming.status === null && merged.priority !== undefined) {
    // Clearing task status also clears any queued priority so merged patches stay valid.
    merged.priority = null;
  }
  if (incoming.date !== undefined) merged.date = incoming.date;
  if (incoming.checklist !== undefined) {
    merged.checklist = cloneChecklist(incoming.checklist);
  }
  if (incoming.width !== undefined) merged.width = incoming.width;
  if (incoming.height !== undefined) merged.height = incoming.height;
  if (incoming.isMinimized !== undefined) merged.isMinimized = incoming.isMinimized;
  if (incoming.x !== undefined && incoming.y !== undefined) {
    merged.x = incoming.x;
    merged.y = incoming.y;
  }
  if (incoming.bringToFront) {
    merged.bringToFront = true;
  }

  return merged as UpdateNoteRequest;
}

function hasPatchFields(patch: UpdateNoteRequest | null): boolean {
  if (!patch) return false;
  return (
    patch.title !== undefined ||
    patch.content !== undefined ||
    patch.color !== undefined ||
    patch.status !== undefined ||
    patch.priority !== undefined ||
    patch.date !== undefined ||
    patch.checklist !== undefined ||
    patch.width !== undefined ||
    patch.height !== undefined ||
    patch.isMinimized !== undefined ||
    (patch.x !== undefined && patch.y !== undefined) ||
    patch.bringToFront === true
  );
}

function mergeOptionalPatches(
  base: UpdateNoteRequest | null,
  incoming: UpdateNoteRequest | null
): UpdateNoteRequest | null {
  if (!base && !incoming) return null;
  if (!base) return mergePatches(null, incoming!);
  if (!incoming) return mergePatches(null, base);
  return mergePatches(base, incoming);
}

function reconcilePatchAgainstServer(
  patch: UpdateNoteRequest | null,
  serverNote: NoteDTO
): UpdateNoteRequest | null {
  if (!patch) return null;
  const remaining: Record<string, unknown> = {};

  if (patch.title !== undefined && patch.title !== serverNote.title) {
    remaining.title = patch.title;
  }
  if (patch.content !== undefined && patch.content !== serverNote.content) {
    remaining.content = patch.content;
  }
  if (patch.color !== undefined && patch.color !== serverNote.color) {
    remaining.color = patch.color;
  }
  if (patch.status !== undefined && patch.status !== serverNote.status) {
    remaining.status = patch.status;
  }
  if (patch.priority !== undefined && patch.priority !== serverNote.priority) {
    remaining.priority = patch.priority;
  }
  if (patch.date !== undefined && patch.date !== serverNote.date) {
    remaining.date = patch.date;
  }
  if (
    patch.checklist !== undefined &&
    !checklistsEqual(patch.checklist, serverNote.checklist)
  ) {
    remaining.checklist = cloneChecklist(patch.checklist);
  }
  if (patch.width !== undefined && patch.width !== serverNote.width) {
    remaining.width = patch.width;
  }
  if (patch.height !== undefined && patch.height !== serverNote.height) {
    remaining.height = patch.height;
  }
  if (patch.isMinimized !== undefined && patch.isMinimized !== serverNote.isMinimized) {
    remaining.isMinimized = patch.isMinimized;
  }
  if (
    patch.x !== undefined &&
    patch.y !== undefined &&
    (patch.x !== serverNote.x || patch.y !== serverNote.y)
  ) {
    remaining.x = patch.x;
    remaining.y = patch.y;
  }
  if (patch.bringToFront === true) {
    remaining.bringToFront = true;
  }

  const candidate = remaining as UpdateNoteRequest;
  return hasPatchFields(candidate) ? candidate : null;
}

function applyOverlayToServerNote(
  serverNote: NoteDTO,
  overlay: UpdateNoteRequest | null,
  currentLocalZIndex: number
): NoteDTO {
  const merged: NoteDTO = cloneNote(serverNote);
  if (!overlay) return merged;

  if (overlay.title !== undefined) merged.title = overlay.title;
  if (overlay.content !== undefined) merged.content = overlay.content;
  if (overlay.color !== undefined) merged.color = overlay.color;
  if (overlay.status !== undefined) merged.status = overlay.status;
  if (overlay.priority !== undefined) {
    merged.priority = overlay.priority;
  } else if (overlay.status === null) {
    merged.priority = null;
  }
  if (overlay.date !== undefined) merged.date = overlay.date;
  if (overlay.checklist !== undefined) {
    merged.checklist = cloneChecklist(overlay.checklist);
  }
  if (overlay.width !== undefined) merged.width = overlay.width;
  if (overlay.height !== undefined) merged.height = overlay.height;
  if (overlay.isMinimized !== undefined) merged.isMinimized = overlay.isMinimized;
  if (overlay.x !== undefined && overlay.y !== undefined) {
    merged.x = overlay.x;
    merged.y = overlay.y;
  }
  if (overlay.bringToFront) {
    merged.zIndex = Math.max(serverNote.zIndex, currentLocalZIndex);
  }

  return merged;
}

function toNoteError(error: unknown): NoteErrorState {
  if (error instanceof NotesStorageError) {
    const isNetworkError =
      "isNetworkError" in error &&
      (error as { isNetworkError?: unknown }).isNetworkError === true;
    if (error.code === "VALIDATION_ERROR") {
      return sanitizeValidationError(error.fieldErrors);
    }
    return {
      code: error.code,
      message: error.message,
      fieldErrors: error.fieldErrors,
      ...(isNetworkError ? { isNetworkError: true } : {}),
    };
  }
  if (error instanceof Error) {
    return {
      code: "INTERNAL_ERROR",
      message: error.message || "Could not save your changes.",
    };
  }
  return {
    code: "INTERNAL_ERROR",
    message: "Could not save your changes.",
  };
}

function validatePatchFields(
  patch: UpdateNoteRequest | null,
  currentStatus?: NoteStatus | null
): { valid: true } | { valid: false; error: NoteErrorState } {
  if (!patch) return { valid: true };
  const draftFields: Record<string, unknown> = {};
  if (patch.title !== undefined) draftFields.title = patch.title;
  if (patch.content !== undefined) draftFields.content = patch.content;
  if (patch.color !== undefined) draftFields.color = patch.color;
  if (patch.status !== undefined) draftFields.status = patch.status;
  if (patch.priority !== undefined) draftFields.priority = patch.priority;
  if (patch.date !== undefined) draftFields.date = patch.date;
  if (patch.checklist !== undefined) draftFields.checklist = patch.checklist;
  if (patch.width !== undefined) draftFields.width = patch.width;
  if (patch.height !== undefined) draftFields.height = patch.height;
  if (patch.isMinimized !== undefined) draftFields.isMinimized = patch.isMinimized;
  if (patch.x !== undefined) draftFields.x = patch.x;
  if (patch.y !== undefined) draftFields.y = patch.y;

  // Enforce priority-requires-status locally when setting a non-null priority on a plain note.
  if (
    patch.priority !== undefined &&
    patch.priority !== null &&
    patch.status === undefined &&
    currentStatus === null
  ) {
    draftFields.status = null;
  }

  const result = validateNotePatch(draftFields);
  if (result.valid) return { valid: true };
  return {
    valid: false,
    error: sanitizeValidationError(result.fieldErrors, {
      title: typeof draftFields.title === "string" ? draftFields.title : undefined,
      content: typeof draftFields.content === "string" ? draftFields.content : undefined,
    }),
  };
}

function validateEntryWrite(
  entry: InternalNoteState
): { valid: true } | { valid: false; error: NoteErrorState } {
  if (!entry.isPersisted) {
    const result = validateNotePatch({
      title: entry.note.title,
      content: entry.note.content,
      color: entry.note.color,
      status: entry.note.status,
      priority: entry.note.priority,
      date: entry.note.date,
      checklist: entry.note.checklist,
      width: entry.note.width,
      height: entry.note.height,
      isMinimized: entry.note.isMinimized,
      x: entry.note.x,
      y: entry.note.y,
    });
    if (result.valid) return { valid: true };
    return {
      valid: false,
      error: sanitizeValidationError(result.fieldErrors, {
        title: entry.note.title,
        content: entry.note.content,
      }),
    };
  }

  return validatePatchFields(entry.pendingPatch, entry.note.status);
}

function isObsoleteValidationFailure(
  error: unknown,
  entry: InternalNoteState,
  sentRevisions: Record<EditableField, number>
): boolean {
  if (!(error instanceof NotesStorageError) || error.code !== "VALIDATION_ERROR") {
    return false;
  }

  const fields = Object.keys(error.fieldErrors ?? {});
  return fields.length > 0 && fields.every((field) => {
    switch (field) {
      case "title":
      case "content":
      case "color":
      case "status":
      case "date":
      case "checklist":
      case "width":
      case "height":
      case "isMinimized":
        return entry.fieldRevisions[field] > sentRevisions[field];
      case "priority":
        return (
          entry.fieldRevisions.priority > sentRevisions.priority ||
          entry.fieldRevisions.status > sentRevisions.status
        );
      case "x":
      case "y":
        return entry.fieldRevisions.position > sentRevisions.position;
      default:
        return false;
    }
  });
}

export function getCascadePosition(
  existingNotes: readonly NoteDTO[],
  viewport: ViewportSize
): { x: number; y: number } {
  const padding = 28;
  const stepX = 32;
  const stepY = 28;
  const usableWidth = Math.max(NOTE_CARD_WIDTH + padding, viewport.width - padding);
  const usableHeight = Math.max(NOTE_CARD_ESTIMATED_HEIGHT + padding, viewport.height - padding);
  const maxX = Math.max(padding, usableWidth - NOTE_CARD_WIDTH);
  const maxY = Math.max(padding, usableHeight - NOTE_CARD_ESTIMATED_HEIGHT);

  const index = existingNotes.length;
  const columns = Math.max(1, Math.floor((maxX - padding) / stepX) + 1);
  const rows = Math.max(1, Math.floor((maxY - padding) / stepY) + 1);

  const rawX = padding + ((index % columns) * stepX);
  const rawY = padding + ((Math.floor(index / columns) % rows) * stepY) + ((index % 4) * 10);

  return {
    x: clampCoordinate(Math.min(rawX, maxX)),
    y: clampCoordinate(Math.min(rawY, maxY)),
  };
}

export function getOffscreenNoteIds(
  notes: readonly NoteDTO[],
  viewport: ViewportSize,
  scroll: { left: number; top: number } = { left: 0, top: 0 }
): string[] {
  if (viewport.width <= 0 || viewport.height <= 0) {
    return [];
  }
  const viewLeft = scroll.left;
  const viewTop = scroll.top;
  const viewRight = scroll.left + viewport.width;
  const viewBottom = scroll.top + viewport.height;

  return notes
    .filter((note) => {
      const noteWidth = note.width ?? NOTE_CARD_WIDTH;
      const noteHeight = note.isMinimized
        ? NOTE_CARD_MINIMIZED_HEIGHT
        : (note.height ?? NOTE_CARD_ESTIMATED_HEIGHT);
      const noteRight = note.x + noteWidth;
      const noteBottom = note.y + noteHeight;
      const horizontallyOutside = noteRight < viewLeft + 48 || note.x > viewRight - 48;
      const verticallyOutside = noteBottom < viewTop + 48 || note.y > viewBottom - 48;
      return horizontallyOutside || verticallyOutside;
    })
    .map((note) => note.id);
}

export function computeReachablePosition(
  note: NoteDTO,
  viewport: ViewportSize
): { x: number; y: number } {
  const margin = 24;
  const noteWidth = note.width ?? NOTE_CARD_WIDTH;
  const noteHeight = note.isMinimized
    ? NOTE_CARD_MINIMIZED_HEIGHT
    : (note.height ?? NOTE_CARD_ESTIMATED_HEIGHT);
  const maxX = Math.max(margin, viewport.width - noteWidth - margin);
  const maxY = Math.max(margin, viewport.height - noteHeight - margin);
  return {
    x: clampCoordinate(Math.min(Math.max(note.x, margin), maxX)),
    y: clampCoordinate(Math.min(Math.max(note.y, margin), maxY)),
  };
}

export class NotesStore {
  private readonly storage: NotesStorage;
  private readonly idGenerator: () => string;
  private readonly onConfirmedDelete?: (id: string) => void;
  private boardStatus: BoardStatus = "loading";
  private boardError: string | null = null;
  private activeNoteId: string | null = null;
  private readonly entries = new Map<string, InternalNoteState>();
  private readonly retiredIds = new Set<string>();
  private readonly movedEpochs = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private snapshot: NotesWorkspaceSnapshot;
  private activeFlushPromises = new Map<string, Promise<void>>();
  private activeLoad: { id: number; promise: Promise<void> } | null = null;
  private writeEpoch = 0;
  private loadRequestSeq = 0;

  constructor(
    storage: NotesStorage,
    options?: {
      generateId?: () => string;
      onConfirmedDelete?: (id: string) => void;
    }
  ) {
    this.storage = storage;
    this.idGenerator = options?.generateId ?? generateUuid;
    this.onConfirmedDelete = options?.onConfirmedDelete;
    this.snapshot = this.buildSnapshot();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): NotesWorkspaceSnapshot => {
    return this.snapshot;
  };

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }

  private buildSnapshot(): NotesWorkspaceSnapshot {
    const ordered = Array.from(this.entries.values())
      .sort(sortNotes)
      .map<NoteRecord>((entry) => ({
        note: entry.note,
        confirmed: entry.confirmed,
        isPersisted: entry.isPersisted,
        syncStatus: entry.syncStatus,
        error: entry.error,
        hasUnsavedChanges:
          !entry.isPersisted ||
          (entry.inFlight && entry.deleteStatus !== "deleting") ||
          hasPatchFields(entry.pendingPatch) ||
          entry.syncStatus === "error",
        deleteStatus: entry.deleteStatus,
        deleteError: entry.deleteError,
      }));

    return {
      boardStatus: this.boardStatus,
      boardError: this.boardError,
      notes: ordered,
      activeNoteId: this.activeNoteId,
    };
  }

  private retireNote(id: string, options: { broadcast: boolean }): void {
    const key = id.toLowerCase();
    this.retiredIds.add(key);
    const existed = this.entries.delete(key);
    const activeChanged = this.activeNoteId === key;
    if (activeChanged) {
      this.activeNoteId = null;
    }
    if (existed || activeChanged) {
      this.emit();
    }
    if (options.broadcast) {
      this.onConfirmedDelete?.(key);
    }
  }

  reconcileConfirmedDelete(id: string): void {
    this.retireNote(id, { broadcast: false });
  }

  /**
   * Removes a note moved to the other canvas (Main <-> Hidden) without adding
   * its UUID to retiredIds so immediate Undo and later move-backs reconcile cleanly.
   */
  removeMovedNote(id: string): void {
    const key = id.toLowerCase();
    const epoch = ++this.writeEpoch;
    this.movedEpochs.set(key, epoch);
    const existed = this.entries.delete(key);
    const activeChanged = this.activeNoteId === key;
    if (activeChanged) {
      this.activeNoteId = null;
    }
    if (existed || activeChanged) {
      this.emit();
    }
  }

  private nextLocalZIndex(): number {
    let maxZ = 0;
    for (const entry of this.entries.values()) {
      if (entry.note.zIndex > maxZ) {
        maxZ = entry.note.zIndex;
      }
    }
    return maxZ + 1;
  }

  setActiveNote(id: string | null): void {
    const normalized = id === null ? null : id.toLowerCase();
    if (normalized !== null && (this.retiredIds.has(normalized) || !this.entries.has(normalized))) {
      return;
    }
    if (this.activeNoteId === normalized) return;
    this.activeNoteId = normalized;
    this.emit();
  }

  loadNotes({ background = false }: { background?: boolean } = {}): Promise<void> {
    const loadId = ++this.loadRequestSeq;
    const loadStartEpoch = this.writeEpoch;
    const inFlightIdsAtLoadStart = new Set<string>();
    const persistedIdsAtLoadStart = new Set<string>();
    for (const [id, entry] of this.entries.entries()) {
      if (entry.inFlight) {
        inFlightIdsAtLoadStart.add(id);
      }
      if (entry.isPersisted) {
        persistedIdsAtLoadStart.add(id);
      }
    }

    if (!background) {
      this.boardStatus = "loading";
      this.boardError = null;
      this.emit();
    }

    const currentPromise: Promise<void> = (async () => {
      try {
        const serverNotes = await this.storage.listNotes();
        if (loadId !== this.loadRequestSeq) {
          const latest = this.activeLoad;
          if (latest && latest.id !== loadId) {
            await latest.promise;
          }
          return;
        }

        const seenServerIds = new Set<string>();

        for (const rawDto of serverNotes) {
          const canonicalId = rawDto.id.toLowerCase();
          if (this.retiredIds.has(canonicalId)) {
            continue;
          }
          const movedEpoch = this.movedEpochs.get(canonicalId);
          if (movedEpoch !== undefined) {
            if (movedEpoch > loadStartEpoch) {
              continue;
            }
            this.movedEpochs.delete(canonicalId);
          }
          const dto = rawDto.id === canonicalId ? rawDto : { ...rawDto, id: canonicalId };
          seenServerIds.add(canonicalId);
          const existing = this.entries.get(canonicalId);

          if (!existing) {
            this.entries.set(canonicalId, {
              note: cloneNote(dto),
              confirmed: cloneNote(dto),
              isPersisted: true,
              syncStatus: "idle",
              error: null,
              deleteStatus: "idle",
              deleteError: null,
              inFlight: false,
              inFlightPatch: null,
              pendingPatch: null,
              fieldRevisions: {
                title: 0,
                content: 0,
                color: 0,
                status: 0,
                priority: 0,
                date: 0,
                checklist: 0,
                width: 0,
                height: 0,
                isMinimized: 0,
                position: 0,
              },
              revision: 0,
              createdEpoch: 0,
              lastConfirmedEpoch: 0,
              lastWriteActivityEpoch: 0,
            });
            continue;
          }

          // Preserve pending delete state while a deletion request is active
          if (existing.deleteStatus === "deleting") {
            existing.isPersisted = true;
            existing.confirmed = cloneNote(dto);
            continue;
          }

          // Ignore stale list data if a newer write acknowledgement happened after this GET began
          if (existing.lastConfirmedEpoch > loadStartEpoch) {
            continue;
          }

          const overlappedWrite =
            inFlightIdsAtLoadStart.has(canonicalId) ||
            existing.lastWriteActivityEpoch > loadStartEpoch;

          // Unconfirmed local draft whose UUID already exists on server (e.g. after ambiguous create)
          if (!existing.isPersisted) {
            if (existing.inFlight) {
              // Retain identity and let the in-flight POST finish and reconcile cleanly
              continue;
            }

            existing.isPersisted = true;
            existing.confirmed = cloneNote(dto);
            if (overlappedWrite) {
              existing.note = applyOverlayToServerNote(
                dto,
                existing.pendingPatch,
                existing.note.zIndex
              );
              if (!hasPatchFields(existing.pendingPatch)) {
                existing.syncStatus = "idle";
                existing.error = null;
              }
              continue;
            }

            const remainingPatch = reconcilePatchAgainstServer(existing.pendingPatch, dto);
            existing.pendingPatch = remainingPatch;
            existing.note = applyOverlayToServerNote(dto, remainingPatch, existing.note.zIndex);

            if (!hasPatchFields(remainingPatch)) {
              existing.syncStatus = "idle";
              existing.error = null;
            }
            continue;
          }

          // Existing server-backed note: retain object identity in-place
          if (existing.inFlight) {
            const combinedDirty = mergeOptionalPatches(
              existing.inFlightPatch,
              existing.pendingPatch
            );
            existing.confirmed = cloneNote(dto);
            existing.note = applyOverlayToServerNote(dto, combinedDirty, existing.note.zIndex);
            continue;
          }

          if (hasPatchFields(existing.pendingPatch) || existing.syncStatus === "error") {
            existing.confirmed = cloneNote(dto);
            if (overlappedWrite) {
              // GET overlapped an unacknowledged write; do not strip pendingPatch or clear
              // error/retry state because the snapshot may predate a committed server mutation.
              existing.note = applyOverlayToServerNote(
                dto,
                existing.pendingPatch,
                existing.note.zIndex
              );
              continue;
            }

            const remainingPatch = reconcilePatchAgainstServer(existing.pendingPatch, dto);
            existing.pendingPatch = remainingPatch;
            existing.note = applyOverlayToServerNote(dto, remainingPatch, existing.note.zIndex);

            if (!hasPatchFields(remainingPatch)) {
              existing.syncStatus = "idle";
              existing.error = null;
            }
            continue;
          }

          const keepSaved = background && existing.syncStatus === "saved" &&
            matchesConfirmedNote(dto, existing.confirmed);
          existing.note = cloneNote(dto);
          existing.confirmed = cloneNote(dto);
          existing.syncStatus = keepSaved ? "saved" : "idle";
          existing.error = null;
        }

        // Remove persisted notes absent from a fresh read (superseding dirty/failed states),
        // while preserving unconfirmed local drafts and notes created/confirmed after GET started.
        for (const [id, existing] of Array.from(this.entries.entries())) {
          if (seenServerIds.has(id)) {
            continue;
          }
          if (this.retiredIds.has(id)) {
            this.entries.delete(id);
            if (this.activeNoteId === id) {
              this.activeNoteId = null;
            }
            continue;
          }

          const wasPersistedAtLoadStart = persistedIdsAtLoadStart.has(id);
          const shouldPreserve =
            !existing.isPersisted ||
            !wasPersistedAtLoadStart ||
            existing.createdEpoch > loadStartEpoch ||
            existing.lastConfirmedEpoch > loadStartEpoch;

          if (!shouldPreserve) {
            this.entries.delete(id);
            if (this.activeNoteId === id) {
              this.activeNoteId = null;
            }
          }
        }

        this.boardStatus = "ready";
        this.boardError = null;
        this.emit();
      } catch (error) {
        if (loadId !== this.loadRequestSeq) {
          const latest = this.activeLoad;
          if (latest && latest.id !== loadId) {
            await latest.promise;
          }
          return;
        }
        const err = toNoteError(error);
        this.boardStatus = "unavailable";
        this.boardError = err.message;
        this.emit();
      } finally {
        if (this.activeLoad?.id === loadId) {
          this.activeLoad = null;
        }
      }
    })();

    this.activeLoad = { id: loadId, promise: currentPromise };
    return currentPromise;
  }

  createNote(input: CreateNoteInput = {}): string {
    const id = (input.id ?? this.idGenerator()).toLowerCase();
    if (this.retiredIds.has(id)) {
      return id;
    }
    this.movedEpochs.delete(id);
    const x = clampCoordinate(input.x ?? NOTE_DEFAULTS.x);
    const y = clampCoordinate(input.y ?? NOTE_DEFAULTS.y);
    const nowIso = new Date().toISOString();

    const draft: NoteDTO = {
      id,
      title: input.title ?? NOTE_DEFAULTS.title,
      content: input.content ?? NOTE_DEFAULTS.content,
      color: input.color ?? NOTE_DEFAULTS.color,
      status: input.status !== undefined ? input.status : NOTE_DEFAULTS.status,
      priority: input.priority !== undefined ? input.priority : NOTE_DEFAULTS.priority,
      date: input.date !== undefined ? input.date : NOTE_DEFAULTS.date,
      checklist: input.checklist !== undefined ? cloneChecklist(input.checklist) : [],
      width: input.width !== undefined ? input.width : NOTE_DEFAULTS.width,
      height: input.height !== undefined ? input.height : NOTE_DEFAULTS.height,
      isMinimized: input.isMinimized !== undefined ? input.isMinimized : NOTE_DEFAULTS.isMinimized,
      x,
      y,
      zIndex: this.nextLocalZIndex(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const validation = validateNotePatch({
      title: draft.title,
      content: draft.content,
      color: draft.color,
      status: draft.status,
      priority: draft.priority,
      date: draft.date,
      checklist: draft.checklist,
      width: draft.width,
      height: draft.height,
      isMinimized: draft.isMinimized,
      x: draft.x,
      y: draft.y,
    });

    const createdEpoch = ++this.writeEpoch;
    const entry: InternalNoteState = {
      note: draft,
      confirmed: null,
      isPersisted: false,
      syncStatus: validation.valid ? "saving" : "error",
      error: validation.valid
        ? null
        : sanitizeValidationError(validation.fieldErrors, {
            title: draft.title,
            content: draft.content,
          }),
      deleteStatus: "idle",
      deleteError: null,
      inFlight: false,
      inFlightPatch: null,
      pendingPatch: null,
      fieldRevisions: {
        title: 0,
        content: 0,
        color: 0,
        status: 0,
        priority: 0,
        date: 0,
        checklist: 0,
        width: 0,
        height: 0,
        isMinimized: 0,
        position: 0,
      },
      revision: 0,
      createdEpoch,
      lastConfirmedEpoch: 0,
      lastWriteActivityEpoch: createdEpoch,
    };

    this.entries.set(id, entry);
    this.activeNoteId = id;
    if (this.boardStatus !== "ready") {
      this.boardStatus = "ready";
      this.boardError = null;
    }
    this.emit();

    if (validation.valid) {
      void this.flushNote(id);
    }

    return id;
  }

  updateNote(id: string, patch: UpdateNoteRequest): void {
    const key = id.toLowerCase();
    if (this.retiredIds.has(key)) return;
    const entry = this.entries.get(key);
    if (!entry || entry.deleteStatus === "deleting") return;

    const normalizedPatch: UpdateNoteRequest = {
      ...patch,
      ...(patch.checklist !== undefined
        ? { checklist: cloneChecklist(patch.checklist) }
        : {}),
    };
    if (normalizedPatch.x !== undefined || normalizedPatch.y !== undefined) {
      const nextX = clampCoordinate(normalizedPatch.x ?? entry.note.x);
      const nextY = clampCoordinate(normalizedPatch.y ?? entry.note.y);
      normalizedPatch.x = nextX;
      normalizedPatch.y = nextY;
    }

    // Removing task status automatically clears priority unless the caller
    // explicitly sent a priority value (in which case validation handles it).
    if (
      normalizedPatch.status === null &&
      normalizedPatch.priority === undefined &&
      (entry.note.priority !== null ||
        (entry.confirmed !== null && entry.confirmed.priority !== null) ||
        entry.pendingPatch?.priority !== undefined ||
        entry.inFlightPatch?.priority !== undefined)
    ) {
      normalizedPatch.priority = null;
    }

    // Apply optimistic local state immediately so typing & dragging feel instant
    const nextNote: NoteDTO = cloneNote(entry.note);
    if (normalizedPatch.title !== undefined) {
      nextNote.title = normalizedPatch.title;
      entry.revision += 1;
      entry.fieldRevisions.title = entry.revision;
    }
    if (normalizedPatch.content !== undefined) {
      nextNote.content = normalizedPatch.content;
      entry.revision += 1;
      entry.fieldRevisions.content = entry.revision;
    }
    if (normalizedPatch.color !== undefined) {
      nextNote.color = normalizedPatch.color;
      entry.revision += 1;
      entry.fieldRevisions.color = entry.revision;
    }
    if (normalizedPatch.status !== undefined) {
      nextNote.status = normalizedPatch.status;
      entry.revision += 1;
      entry.fieldRevisions.status = entry.revision;
    }
    if (normalizedPatch.priority !== undefined) {
      nextNote.priority = normalizedPatch.priority;
      entry.revision += 1;
      entry.fieldRevisions.priority = entry.revision;
    } else if (normalizedPatch.status === null && nextNote.priority !== null) {
      nextNote.priority = null;
      entry.revision += 1;
      entry.fieldRevisions.priority = entry.revision;
    }
    if (normalizedPatch.date !== undefined) {
      nextNote.date = normalizedPatch.date;
      entry.revision += 1;
      entry.fieldRevisions.date = entry.revision;
    }
    if (normalizedPatch.checklist !== undefined) {
      nextNote.checklist = cloneChecklist(normalizedPatch.checklist);
      entry.revision += 1;
      entry.fieldRevisions.checklist = entry.revision;
    }
    if (normalizedPatch.width !== undefined) {
      nextNote.width = normalizedPatch.width;
      entry.revision += 1;
      entry.fieldRevisions.width = entry.revision;
    }
    if (normalizedPatch.height !== undefined) {
      nextNote.height = normalizedPatch.height;
      entry.revision += 1;
      entry.fieldRevisions.height = entry.revision;
    }
    if (normalizedPatch.isMinimized !== undefined) {
      nextNote.isMinimized = normalizedPatch.isMinimized;
      entry.revision += 1;
      entry.fieldRevisions.isMinimized = entry.revision;
    }
    if (normalizedPatch.x !== undefined && normalizedPatch.y !== undefined) {
      nextNote.x = normalizedPatch.x;
      nextNote.y = normalizedPatch.y;
      entry.revision += 1;
      entry.fieldRevisions.position = entry.revision;
    }
    if (normalizedPatch.bringToFront) {
      nextNote.zIndex = this.nextLocalZIndex();
      this.activeNoteId = key;
    }

    entry.note = nextNote;
    entry.lastWriteActivityEpoch = ++this.writeEpoch;

    // Always track outstanding field intent, including before create confirmation
    // so same-UUID POST replays can reconcile and serialize a follow-up PATCH.
    entry.pendingPatch = mergePatches(entry.pendingPatch, normalizedPatch);

    // Validate only the fields that will actually be written (full create payload for
    // unpersisted drafts, or pendingPatch fields only for persisted notes so untouched
    // legacy over-limit fields never block unrelated edits).
    const validation = validateEntryWrite(entry);

    if (!validation.valid) {
      entry.syncStatus = "error";
      entry.error = validation.error;
      this.emit();
      return;
    }

    entry.error = null;
    entry.syncStatus = "saving";
    this.emit();

    void this.flushNote(key);
  }

  moveNote(
    id: string,
    x: number,
    y: number,
    options: { bringToFront?: boolean } = {}
  ): void {
    const key = id.toLowerCase();
    if (this.retiredIds.has(key)) return;
    const clampedX = clampCoordinate(x);
    const clampedY = clampCoordinate(y);
    const entry = this.entries.get(key);
    if (!entry || entry.deleteStatus === "deleting") return;

    const positionChanged = entry.note.x !== clampedX || entry.note.y !== clampedY;
    const shouldBringToFront = options.bringToFront === true;

    if (!positionChanged && !shouldBringToFront) {
      return;
    }

    const patch: UpdateNoteRequest = positionChanged
      ? {
          x: clampedX,
          y: clampedY,
          ...(shouldBringToFront ? { bringToFront: true } : {}),
        }
      : { bringToFront: true };

    this.updateNote(key, patch);
  }

  bringToFront(id: string): void {
    const key = id.toLowerCase();
    if (this.retiredIds.has(key)) return;
    const entry = this.entries.get(key);
    if (!entry || entry.deleteStatus === "deleting") return;
    this.activeNoteId = key;

    let isAlreadyTop = true;
    for (const other of this.entries.values()) {
      if (other.note.id !== key && other.note.zIndex >= entry.note.zIndex) {
        isAlreadyTop = false;
        break;
      }
    }

    if (isAlreadyTop) {
      this.emit();
      return;
    }

    this.updateNote(key, { bringToFront: true });
  }

  retryNote(id: string): void {
    const key = id.toLowerCase();
    if (this.retiredIds.has(key)) return;
    const entry = this.entries.get(key);
    if (
      !entry ||
      entry.deleteStatus === "deleting" ||
      entry.inFlight ||
      (entry.isPersisted && !hasPatchFields(entry.pendingPatch))
    ) {
      return;
    }

    const validation = validateEntryWrite(entry);

    if (!validation.valid) {
      entry.syncStatus = "error";
      entry.error = validation.error;
      this.emit();
      return;
    }

    entry.error = null;
    entry.syncStatus = "saving";
    entry.lastWriteActivityEpoch = ++this.writeEpoch;
    this.emit();
    void this.flushNote(key);
  }

  deleteNote(id: string): Promise<boolean> {
    const key = id.toLowerCase();
    if (this.retiredIds.has(key)) {
      return Promise.resolve(true);
    }
    const entry = this.entries.get(key);
    if (!entry) {
      return Promise.resolve(false);
    }

    if (entry.deleteStatus !== "deleting") {
      entry.deleteStatus = "deleting";
      entry.deleteError = null;
      entry.lastWriteActivityEpoch = ++this.writeEpoch;
      this.emit();
    }

    return this.flushNote(key).then(() => this.retiredIds.has(key));
  }

  retryDeleteNote(id: string): Promise<boolean> {
    const key = id.toLowerCase();
    if (this.retiredIds.has(key)) {
      return Promise.resolve(true);
    }
    const entry = this.entries.get(key);
    if (!entry || entry.deleteStatus !== "error") {
      return Promise.resolve(false);
    }
    return this.deleteNote(key);
  }

  dismissDeleteError(id: string): void {
    const key = id.toLowerCase();
    const entry = this.entries.get(key);
    if (!entry || entry.deleteStatus !== "error") return;
    entry.deleteStatus = "idle";
    entry.deleteError = null;
    this.emit();
  }

  waitForNote(id: string): Promise<void> {
    return this.activeFlushPromises.get(id.toLowerCase()) ?? Promise.resolve();
  }

  async waitForAll(): Promise<void> {
    while (this.activeFlushPromises.size > 0) {
      await Promise.all(Array.from(this.activeFlushPromises.values()));
    }
  }

  private flushNote(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return Promise.resolve();
    if (entry.inFlight) {
      return this.activeFlushPromises.get(id) ?? Promise.resolve();
    }

    const run = this.runSerialFlush(id).finally(() => {
      if (this.activeFlushPromises.get(id) === run) {
        this.activeFlushPromises.delete(id);
      }
    });
    this.activeFlushPromises.set(id, run);
    return run;
  }

  private async runSerialFlush(id: string): Promise<void> {
    while (true) {
      const entry = this.entries.get(id);
      if (!entry || this.retiredIds.has(id)) return;

      // Case 0: Permanent deletion supersedes pending edits, validation errors, and retries.
      if (entry.deleteStatus === "deleting") {
        entry.inFlight = true;
        entry.inFlightPatch = null;
        this.emit();

        try {
          await this.storage.deleteNote(id);
          entry.inFlight = false;
          if (this.retiredIds.has(id) || this.entries.get(id) !== entry) {
            return;
          }
          this.retireNote(id, { broadcast: true });
          return;
        } catch (error) {
          entry.inFlight = false;
          if (this.retiredIds.has(id) || this.entries.get(id) !== entry) {
            return;
          }
          if (error instanceof NotesStorageError && error.code === "NOTE_DELETED") {
            this.retireNote(id, { broadcast: true });
            return;
          }
          entry.deleteStatus = "error";
          entry.deleteError = toNoteError(error);
          if (entry.syncStatus === "saving") {
            entry.syncStatus = "error";
            entry.error = {
              code: "SAVE_PAUSED",
              message: "Pending changes were paused during deletion. Try saving again.",
            };
          }
          entry.lastWriteActivityEpoch = ++this.writeEpoch;
          this.emit();
          return;
        }
      }

      // Re-validate only the write scope before sending anything
      const validation = validateEntryWrite(entry);
      if (!validation.valid) {
        entry.inFlight = false;
        entry.syncStatus = "error";
        entry.error = validation.error;
        this.emit();
        return;
      }

      // Case 1: Initial creation (or create retry using the exact same UUID)
      if (!entry.isPersisted) {
        const createPayload: CreateNoteRequest = {
          id: entry.note.id,
          title: entry.note.title,
          content: entry.note.content,
          color: entry.note.color,
          status: entry.note.status,
          priority: entry.note.priority,
          date: entry.note.date,
          checklist: cloneChecklist(entry.note.checklist),
          width: entry.note.width,
          height: entry.note.height,
          isMinimized: entry.note.isMinimized,
          x: clampCoordinate(entry.note.x),
          y: clampCoordinate(entry.note.y),
        };
        const sentRevisions = { ...entry.fieldRevisions };

        entry.inFlight = true;
        entry.inFlightPatch = null;
        entry.syncStatus = "saving";
        entry.error = null;
        this.emit();

        try {
          const confirmed = await this.storage.createNote(createPayload);
          entry.inFlight = false;
          if (this.retiredIds.has(id) || this.entries.get(id) !== entry) {
            return;
          }
          entry.isPersisted = true;
          entry.confirmed = cloneNote(confirmed);
          entry.lastConfirmedEpoch = ++this.writeEpoch;
          entry.lastWriteActivityEpoch = entry.lastConfirmedEpoch;

          // Reconcile any outstanding local field intent against server confirmation.
          // Only fields the user actually modified after initial creation are kept
          // when they differ from the server state (plus queued bringToFront intent),
          // so unrelated server changes are never overwritten by stale defaults.
          const remainingPatch = reconcilePatchAgainstServer(entry.pendingPatch, confirmed);
          entry.pendingPatch = remainingPatch;
          entry.note = applyOverlayToServerNote(
            confirmed,
            remainingPatch,
            entry.note.zIndex
          );

          const hasMoreEdits = hasPatchFields(remainingPatch);
          if (hasMoreEdits) {
            const nextValidation = validatePatchFields(remainingPatch, entry.note.status);
            if (!nextValidation.valid) {
              entry.syncStatus = "error";
              entry.error = nextValidation.error;
            } else {
              entry.syncStatus = "saving";
              entry.error = null;
            }
          } else {
            entry.syncStatus = "saved";
            entry.error = null;
          }

          if ((entry.deleteStatus as NoteDeleteStatus) === "deleting") {
            continue;
          }
          this.emit();
          if (hasMoreEdits && entry.syncStatus === "saving") continue;
          return;
        } catch (error) {
          entry.inFlight = false;
          if (this.retiredIds.has(id) || this.entries.get(id) !== entry) {
            return;
          }
          if (error instanceof NotesStorageError && error.code === "NOTE_DELETED") {
            this.retireNote(id, { broadcast: true });
            return;
          }
          entry.lastWriteActivityEpoch = ++this.writeEpoch;
          if ((entry.deleteStatus as NoteDeleteStatus) === "deleting") {
            continue;
          }

          const currentValidation = validateEntryWrite(entry);
          if (isObsoleteValidationFailure(error, entry, sentRevisions)) {
            if (currentValidation.valid) {
              entry.syncStatus = "saving";
              entry.error = null;
              continue;
            }
            entry.syncStatus = "error";
            entry.error = currentValidation.error;
            this.emit();
            return;
          }

          entry.syncStatus = "error";
          entry.error = !currentValidation.valid
            ? currentValidation.error
            : toNoteError(error);
          this.emit();
          return;
        }
      }

      // Case 2: Serialized PATCH for an existing note
      if (!hasPatchFields(entry.pendingPatch)) {
        entry.inFlight = false;
        entry.inFlightPatch = null;
        return;
      }

      const payload = entry.pendingPatch!;
      entry.pendingPatch = null;
      entry.inFlightPatch = payload;
      const sentRevisions = { ...entry.fieldRevisions };

      entry.inFlight = true;
      entry.syncStatus = "saving";
      entry.error = null;
      this.emit();

      try {
        const confirmed = await this.storage.updateNote(id, payload);
        entry.inFlight = false;
        entry.inFlightPatch = null;
        if (this.retiredIds.has(id) || this.entries.get(id) !== entry) {
          return;
        }
        entry.confirmed = cloneNote(confirmed);
        entry.lastConfirmedEpoch = ++this.writeEpoch;
        entry.lastWriteActivityEpoch = entry.lastConfirmedEpoch;

        // Preserve any newer local field edits that happened while this PATCH was in flight
        const merged: NoteDTO = cloneNote(confirmed);

        if (entry.fieldRevisions.title !== sentRevisions.title) {
          merged.title = entry.note.title;
        }
        if (entry.fieldRevisions.content !== sentRevisions.content) {
          merged.content = entry.note.content;
        }
        if (entry.fieldRevisions.color !== sentRevisions.color) {
          merged.color = entry.note.color;
        }
        if (entry.fieldRevisions.status !== sentRevisions.status) {
          merged.status = entry.note.status;
          if (merged.status === null && entry.fieldRevisions.priority === sentRevisions.priority) {
            merged.priority = null;
          }
        }
        if (entry.fieldRevisions.priority !== sentRevisions.priority) {
          merged.priority = entry.note.priority;
        }
        if (entry.fieldRevisions.date !== sentRevisions.date) {
          merged.date = entry.note.date;
        }
        if (entry.fieldRevisions.checklist !== sentRevisions.checklist) {
          merged.checklist = cloneChecklist(entry.note.checklist);
        }
        if (entry.fieldRevisions.width !== sentRevisions.width) {
          merged.width = entry.note.width;
        }
        if (entry.fieldRevisions.height !== sentRevisions.height) {
          merged.height = entry.note.height;
        }
        if (entry.fieldRevisions.isMinimized !== sentRevisions.isMinimized) {
          merged.isMinimized = entry.note.isMinimized;
        }
        if (entry.fieldRevisions.position !== sentRevisions.position) {
          merged.x = entry.note.x;
          merged.y = entry.note.y;
        }
        const pendingAfterAwait = entry.pendingPatch as UpdateNoteRequest | null;
        if (pendingAfterAwait?.bringToFront) {
          merged.zIndex = Math.max(confirmed.zIndex, entry.note.zIndex);
        }

        entry.note = merged;

        const hasMoreEdits = hasPatchFields(pendingAfterAwait);
        if (hasMoreEdits) {
          const nextValidation = validatePatchFields(pendingAfterAwait, entry.note.status);
          if (!nextValidation.valid) {
            entry.syncStatus = "error";
            entry.error = nextValidation.error;
          } else {
            entry.syncStatus = "saving";
            entry.error = null;
          }
        } else {
          entry.syncStatus = "saved";
          entry.error = null;
        }

        if ((entry.deleteStatus as NoteDeleteStatus) === "deleting") {
          continue;
        }
        this.emit();
        if (hasMoreEdits && entry.syncStatus === "saving") continue;
        return;
      } catch (error) {
        entry.inFlight = false;
        entry.inFlightPatch = null;
        if (this.retiredIds.has(id) || this.entries.get(id) !== entry) {
          return;
        }
        if (error instanceof NotesStorageError && error.code === "NOTE_DELETED") {
          this.retireNote(id, { broadcast: true });
          return;
        }
        // Retain failed fields underneath any newer pending edits so retry never loses edits
        entry.pendingPatch = mergePatches(payload, entry.pendingPatch ?? {});
        entry.lastWriteActivityEpoch = ++this.writeEpoch;
        if ((entry.deleteStatus as NoteDeleteStatus) === "deleting") {
          continue;
        }

        const currentValidation = validateEntryWrite(entry);
        if (isObsoleteValidationFailure(error, entry, sentRevisions)) {
          if (currentValidation.valid) {
            entry.syncStatus = "saving";
            entry.error = null;
            continue;
          }
          entry.syncStatus = "error";
          entry.error = currentValidation.error;
          this.emit();
          return;
        }

        entry.syncStatus = "error";
        entry.error = !currentValidation.valid
          ? currentValidation.error
          : toNoteError(error);
        this.emit();
        return;
      }
    }
  }
}
