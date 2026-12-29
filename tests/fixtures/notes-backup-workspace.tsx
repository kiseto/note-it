"use client";

import * as React from "react";
import {
  checklistsEqual,
  isValidNoteDate,
  NOTE_COLORS,
  NOTE_DEFAULTS,
  NOTE_PRIORITIES,
  NOTE_STATUSES,
  type CreateNoteRequest,
  type NoteChecklistItem,
  type NoteColor,
  type NoteDTO,
  type NotePriority,
  type NoteStatus,
  type UpdateNoteRequest,
} from "@/lib/contracts/notes";
import {
  NOTES_BACKUP_FORMAT,
  NOTES_BACKUP_SUPPORTED_VERSIONS,
  NOTES_BACKUP_VERSION,
  NotesBackupError,
  type NotesBackupConflict,
  type NotesBackupErrorCode,
  type NotesBackupPreview,
  type NotesBackupRestoreResult,
  type NotesBackupService,
  type NotesBackupV4,
} from "@/lib/contracts/notes-backup";
import {
  noteHeight,
  noteWidth,
  storedChecklist,
} from "@/lib/contracts/notes-validation";
import {
  NotesStorageError,
  type NotesStorage,
  type NotesStorageErrorCode,
  type NotesStorageProvider,
} from "@/lib/contracts/notes-storage";
import { NotesApiError } from "@/lib/notes-client";
import { NoteWorkspace } from "@/components/notes/note-workspace";

interface PendingGate {
  id: number;
  kind: "preview" | "restore" | "export" | "delete" | "list" | "update" | "create";
  resolve: () => void;
}

export interface FixtureBackupControl {
  seedNotes: (notes: NoteDTO[]) => void;
  seedRetiredIds: (ids: string[]) => void;
  getStoredNotes: () => NoteDTO[];
  getRetiredIds: () => string[];
  removeStoredNoteRemotely: (id: string) => void;
  getPreviewCalls: () => Array<{ byteLength: number; text: string }>;
  getCompletedPreviewCount: () => number;
  getRestoreCalls: () => Array<{ byteLength: number; text: string }>;
  getExportCallCount: () => number;
  getDeleteCalls: () => string[];
  setFailNextCreate: (message: string | null) => void;
  setNextCreateError: (
    error: {
      code: NotesStorageErrorCode;
      message: string;
      fieldErrors?: Record<string, string[]>;
      isNetworkError?: boolean;
    } | null
  ) => void;
  setFailAfterCreateCommit: (message: string | null) => void;
  setFailNextUpdate: (message: string | null) => void;
  setNextUpdateError: (
    error: {
      code: NotesStorageErrorCode;
      message: string;
      fieldErrors?: Record<string, string[]>;
      isNetworkError?: boolean;
    } | null
  ) => void;
  setFailNextDelete: (message: string | null) => void;
  setFailAfterDeleteCommit: (message: string | null) => void;
  setFailNextList: (message: string | null) => void;
  setNextExportError: (code: NotesBackupErrorCode, message: string) => void;
  setNextPreviewError: (code: NotesBackupErrorCode, message: string) => void;
  setNextRestoreError: (code: NotesBackupErrorCode, message: string) => void;
  setNextRestoreConflict: (preview: NotesBackupPreview | null) => void;
  queuePreviewGate: () => number;
  queueRestoreGate: () => number;
  queueDeleteGate: () => number;
  queueListGate: () => number;
  queueUpdateGate: () => number;
  queueCreateGate: () => number;
  releaseGate: (gateId: number) => void;
  getWaitingGateIds: () => number[];
  getUrlLifecycle: () => { created: string[]; revoked: string[] };
  getRenderCount: () => number;
}

export interface FixtureInitOptions {
  holdInitialList?: boolean;
  failInitialList?: string;
  seedNotes?: NoteDTO[];
}

declare global {
  interface Window {
    fixtureBackupControl?: FixtureBackupControl;
    __fixtureInitOptions?: FixtureInitOptions;
  }
}

function cloneChecklist(items: readonly NoteChecklistItem[] | undefined): NoteChecklistItem[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => ({
    id: item.id.toLowerCase(),
    text: item.text,
    checked: item.checked,
  }));
}

function sameNote(a: NoteDTO, b: NoteDTO): boolean {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.content === b.content &&
    a.color === b.color &&
    a.status === b.status &&
    a.priority === b.priority &&
    a.date === b.date &&
    checklistsEqual(a.checklist, b.checklist) &&
    a.width === b.width &&
    a.height === b.height &&
    a.isMinimized === b.isMinimized &&
    a.x === b.x &&
    a.y === b.y &&
    a.zIndex === b.zIndex &&
    a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt
  );
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

function parseFixtureBackup(bytes: ArrayBuffer): NotesBackupV4 {
  let parsed: unknown;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    parsed = JSON.parse(text);
  } catch {
    throw new NotesBackupError("INVALID_BACKUP", "File is not valid UTF-8 JSON.");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new NotesBackupError("INVALID_BACKUP", "Backup root must be a JSON object.");
  }

  const record = parsed as Record<string, unknown>;
  if (record.format !== NOTES_BACKUP_FORMAT) {
    throw new NotesBackupError("INVALID_BACKUP", "File is not a Note It! backup.");
  }
  const version = record.version;
  if (
    typeof version !== "number" ||
    !(NOTES_BACKUP_SUPPORTED_VERSIONS as readonly number[]).includes(version)
  ) {
    throw new NotesBackupError(
      "UNSUPPORTED_VERSION",
      `Backup version ${String(record.version)} is not supported.`
    );
  }
  if (!Array.isArray(record.notes)) {
    throw new NotesBackupError("INVALID_BACKUP", "Backup notes must be an array.");
  }

  const seenIds = new Set<string>();
  const seenZ = new Set<number>();
  const notes: NoteDTO[] = [];
  for (const item of record.notes) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new NotesBackupError("INVALID_BACKUP", "Backup contains an invalid note entry.");
    }
    const raw = item as Record<string, unknown>;
    if (
      typeof raw.id !== "string" ||
      typeof raw.title !== "string" ||
      typeof raw.content !== "string" ||
      !isOneOf<NoteColor>(NOTE_COLORS, raw.color) ||
      typeof raw.x !== "number" ||
      typeof raw.y !== "number" ||
      typeof raw.zIndex !== "number" ||
      typeof raw.createdAt !== "string" ||
      typeof raw.updatedAt !== "string"
    ) {
      throw new NotesBackupError("INVALID_BACKUP", "Backup note is missing required fields.");
    }

    let status: NoteStatus | null;
    let priority: NotePriority | null;
    let date: string | null;
    let checklist: NoteChecklistItem[] = [];
    let width: number | null = null;
    let height: number | null = null;
    let isMinimized = false;

    if (version === 1) {
      if (!isOneOf<NoteStatus>(NOTE_STATUSES, raw.status)) {
        throw new NotesBackupError("INVALID_BACKUP", "Backup v1 note has invalid status.");
      }
      status = raw.status;
      priority = null;
      date = null;
    } else {
      if (raw.status !== null && !isOneOf<NoteStatus>(NOTE_STATUSES, raw.status)) {
        throw new NotesBackupError("INVALID_BACKUP", "Backup note has invalid status.");
      }
      if (raw.priority !== null && !isOneOf<NotePriority>(NOTE_PRIORITIES, raw.priority)) {
        throw new NotesBackupError("INVALID_BACKUP", "Backup note has invalid priority.");
      }
      if (raw.date !== null && (typeof raw.date !== "string" || !isValidNoteDate(raw.date))) {
        throw new NotesBackupError("INVALID_BACKUP", "Backup note has invalid date.");
      }
      status = raw.status;
      priority = raw.priority;
      date = raw.date;
      if (status === null && priority !== null) {
        throw new NotesBackupError(
          "INVALID_BACKUP",
          "Backup note cannot have priority without a task status."
        );
      }
      if (version >= 3) {
        const parsedChecklist = storedChecklist.safeParse(raw.checklist);
        if (!parsedChecklist.success) {
          throw new NotesBackupError(
            "INVALID_BACKUP",
            "Backup note has an invalid checklist."
          );
        }
        checklist = cloneChecklist(parsedChecklist.data);
      }
      if (version >= 4) {
        if (raw.width !== null) {
          const parsedWidth = noteWidth.safeParse(raw.width);
          if (!parsedWidth.success) {
            throw new NotesBackupError(
              "INVALID_BACKUP",
              "Backup note has an invalid width."
            );
          }
          width = parsedWidth.data;
        }
        if (raw.height !== null) {
          const parsedHeight = noteHeight.safeParse(raw.height);
          if (!parsedHeight.success) {
            throw new NotesBackupError(
              "INVALID_BACKUP",
              "Backup note has an invalid height."
            );
          }
          height = parsedHeight.data;
        }
        if (typeof raw.isMinimized !== "boolean") {
          throw new NotesBackupError(
            "INVALID_BACKUP",
            "Backup note has an invalid minimized state."
          );
        }
        isMinimized = raw.isMinimized;
      }
    }

    const canonicalId = raw.id.toLowerCase();
    if (seenIds.has(canonicalId)) {
      throw new NotesBackupError("DUPLICATE_ID", `Duplicate note ID ${canonicalId} in backup.`);
    }
    if (seenZ.has(raw.zIndex)) {
      throw new NotesBackupError(
        "DUPLICATE_STACKING",
        `Duplicate stacking position ${raw.zIndex} in backup.`
      );
    }
    seenIds.add(canonicalId);
    seenZ.add(raw.zIndex);
    notes.push({
      id: canonicalId,
      title: raw.title,
      content: raw.content,
      color: raw.color,
      status,
      priority,
      date,
      checklist,
      width,
      height,
      isMinimized,
      x: raw.x,
      y: raw.y,
      zIndex: raw.zIndex,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    });
  }

  return {
    format: NOTES_BACKUP_FORMAT,
    version: NOTES_BACKUP_VERSION,
    notes,
  };
}

function analyzeFixturePreview(
  stored: ReadonlyMap<string, NoteDTO>,
  retired: ReadonlySet<string>,
  backup: NotesBackupV4
): { preview: NotesBackupPreview; toInsert: NoteDTO[] } {
  const storedByZ = new Map<number, NoteDTO>();
  for (const note of stored.values()) {
    storedByZ.set(note.zIndex, note);
  }

  let added = 0;
  let unchanged = 0;
  const conflicts: NotesBackupConflict[] = [];
  const toInsert: NoteDTO[] = [];

  for (const incoming of backup.notes) {
    if (retired.has(incoming.id)) {
      conflicts.push({ type: "id", id: incoming.id });
      continue;
    }

    const existingById = stored.get(incoming.id);
    if (existingById) {
      if (sameNote(existingById, incoming)) {
        unchanged += 1;
      } else {
        conflicts.push({ type: "id", id: incoming.id });
      }
      continue;
    }

    const existingByZ = storedByZ.get(incoming.zIndex);
    if (existingByZ) {
      conflicts.push({
        type: "stacking",
        id: incoming.id,
        zIndex: incoming.zIndex,
        existingId: existingByZ.id,
      });
      continue;
    }

    added += 1;
    toInsert.push(incoming);
  }

  return {
    preview: {
      total: backup.notes.length,
      added,
      unchanged,
      conflicts,
    },
    toInsert,
  };
}

function createFixtureHarness() {
  const initOptions =
    typeof window !== "undefined" ? window.__fixtureInitOptions : undefined;
  const stored = new Map<string, NoteDTO>();
  const retired = new Set<string>();
  let nextZ = 1;
  if (initOptions?.seedNotes) {
    for (const note of initOptions.seedNotes) {
      const id = note.id.toLowerCase();
      stored.set(id, {
        ...note,
        id,
        priority: note.priority ?? null,
        date: note.date ?? null,
        checklist: cloneChecklist(note.checklist),
        width: note.width ?? NOTE_DEFAULTS.width,
        height: note.height ?? NOTE_DEFAULTS.height,
        isMinimized: note.isMinimized ?? NOTE_DEFAULTS.isMinimized,
      });
      nextZ = Math.max(nextZ, note.zIndex + 1);
    }
  }
  let failNextCreate: string | null = null;
  let nextCreateError: {
    code: NotesStorageErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
    isNetworkError?: boolean;
  } | null = null;
  let failAfterCreateCommit: string | null = null;
  let failNextUpdate: string | null = null;
  let nextUpdateError: {
    code: NotesStorageErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
    isNetworkError?: boolean;
  } | null = null;
  let failNextDelete: string | null = null;
  let failAfterDeleteCommit: string | null = null;
  let failNextList: string | null = initOptions?.failInitialList ?? null;
  let nextExportError: { code: NotesBackupErrorCode; message: string } | null = null;
  let nextPreviewError: { code: NotesBackupErrorCode; message: string } | null = null;
  let nextRestoreError: { code: NotesBackupErrorCode; message: string } | null = null;
  let nextRestoreConflict: NotesBackupPreview | null = null;

  const previewCalls: Array<{ byteLength: number; text: string }> = [];
  let completedPreviewCount = 0;
  const restoreCalls: Array<{ byteLength: number; text: string }> = [];
  let exportCallCount = 0;
  const deleteCalls: string[] = [];

  let gateSeq = 0;
  const queuedPreviewGateIds: number[] = [];
  const queuedRestoreGateIds: number[] = [];
  const queuedDeleteGateIds: number[] = [];
  const queuedListGateIds: number[] = [];
  const queuedUpdateGateIds: number[] = [];
  const queuedCreateGateIds: number[] = [];
  if (initOptions?.holdInitialList) {
    queuedListGateIds.push(++gateSeq);
  }
  const waitingGates = new Map<number, PendingGate>();

  const urlLifecycle = {
    created: [] as string[],
    revoked: [] as string[],
  };
  let renderCount = 0;

  function sortedNotes(): NoteDTO[] {
    return Array.from(stored.values())
      .map((n) => ({ ...n, checklist: cloneChecklist(n.checklist) }))
      .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
  }

  function waitOnGate(id: number, kind: PendingGate["kind"]): Promise<void> {
    return new Promise<void>((resolve) => {
      waitingGates.set(id, { id, kind, resolve });
    });
  }

  const storage: NotesStorage = {
    async listNotes() {
      const snapshot = sortedNotes();
      const gateId = queuedListGateIds.shift();
      if (gateId !== undefined) {
        await waitOnGate(gateId, "list");
      }
      if (failNextList) {
        const message = failNextList;
        failNextList = null;
        throw new NotesStorageError(message, "STORAGE_UNAVAILABLE");
      }
      return snapshot;
    },
    async createNote(payload: CreateNoteRequest) {
      const gateId = queuedCreateGateIds.shift();
      if (gateId !== undefined) {
        await waitOnGate(gateId, "create");
      }
      if (nextCreateError) {
        const err = nextCreateError;
        nextCreateError = null;
        if (err.isNetworkError) {
          throw new NotesApiError({
            status: 0,
            code: "DATABASE_UNAVAILABLE",
            message: err.message,
            fieldErrors: err.fieldErrors,
            isNetworkError: true,
          });
        }
        throw new NotesStorageError(err.message, err.code, err.fieldErrors);
      }
      if (failNextCreate) {
        const message = failNextCreate;
        failNextCreate = null;
        throw new NotesStorageError(message, "STORAGE_UNAVAILABLE");
      }
      const id = payload.id.toLowerCase();
      if (retired.has(id)) {
        throw new NotesStorageError("Note was permanently deleted.", "NOTE_DELETED");
      }
      const existing = stored.get(id);
      if (existing) return { ...existing, checklist: cloneChecklist(existing.checklist) };
      const now = new Date().toISOString();
      const created: NoteDTO = {
        id,
        title: payload.title ?? NOTE_DEFAULTS.title,
        content: payload.content ?? NOTE_DEFAULTS.content,
        color: payload.color ?? NOTE_DEFAULTS.color,
        status: payload.status !== undefined ? payload.status : NOTE_DEFAULTS.status,
        priority: payload.priority !== undefined ? payload.priority : NOTE_DEFAULTS.priority,
        date: payload.date !== undefined ? payload.date : NOTE_DEFAULTS.date,
        checklist: cloneChecklist(payload.checklist),
        width: payload.width !== undefined ? payload.width : NOTE_DEFAULTS.width,
        height: payload.height !== undefined ? payload.height : NOTE_DEFAULTS.height,
        isMinimized:
          payload.isMinimized !== undefined
            ? payload.isMinimized
            : NOTE_DEFAULTS.isMinimized,
        x: payload.x ?? NOTE_DEFAULTS.x,
        y: payload.y ?? NOTE_DEFAULTS.y,
        zIndex: nextZ++,
        createdAt: now,
        updatedAt: now,
      };
      stored.set(id, created);
      if (failAfterCreateCommit) {
        const message = failAfterCreateCommit;
        failAfterCreateCommit = null;
        throw new NotesStorageError(message, "STORAGE_UNAVAILABLE");
      }
      return { ...created, checklist: cloneChecklist(created.checklist) };
    },
    async updateNote(id: string, payload: UpdateNoteRequest) {
      const gateId = queuedUpdateGateIds.shift();
      if (gateId !== undefined) {
        await waitOnGate(gateId, "update");
      }
      if (nextUpdateError) {
        const err = nextUpdateError;
        nextUpdateError = null;
        if (err.isNetworkError) {
          throw new NotesApiError({
            status: 0,
            code: "DATABASE_UNAVAILABLE",
            message: err.message,
            fieldErrors: err.fieldErrors,
            isNetworkError: true,
          });
        }
        throw new NotesStorageError(err.message, err.code, err.fieldErrors);
      }
      if (failNextUpdate) {
        const message = failNextUpdate;
        failNextUpdate = null;
        throw new NotesStorageError(message, "STORAGE_UNAVAILABLE");
      }
      const key = id.toLowerCase();
      if (retired.has(key)) {
        throw new NotesStorageError("Note was permanently deleted.", "NOTE_DELETED");
      }
      const existing = stored.get(key);
      if (!existing) {
        throw new NotesStorageError("Note not found", "NOT_FOUND");
      }
      const nextStatus =
        payload.status !== undefined ? payload.status : existing.status;
      const nextPriority =
        payload.priority !== undefined
          ? payload.priority
          : nextStatus === null
            ? null
            : existing.priority;
      const nextDate =
        payload.date !== undefined ? payload.date : existing.date;
      const nextChecklist =
        payload.checklist !== undefined
          ? cloneChecklist(payload.checklist)
          : cloneChecklist(existing.checklist);
      const updated: NoteDTO = {
        ...existing,
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.content !== undefined ? { content: payload.content } : {}),
        ...(payload.color !== undefined ? { color: payload.color } : {}),
        status: nextStatus,
        priority: nextPriority,
        date: nextDate,
        checklist: nextChecklist,
        ...(payload.width !== undefined ? { width: payload.width } : {}),
        ...(payload.height !== undefined ? { height: payload.height } : {}),
        ...(payload.isMinimized !== undefined
          ? { isMinimized: payload.isMinimized }
          : {}),
        ...(payload.x !== undefined && payload.y !== undefined
          ? { x: payload.x, y: payload.y }
          : {}),
        ...(payload.bringToFront ? { zIndex: nextZ++ } : {}),
        updatedAt: new Date().toISOString(),
      };
      stored.set(key, updated);
      return { ...updated, checklist: cloneChecklist(updated.checklist) };
    },
    async deleteNote(id: string) {
      const key = id.toLowerCase();
      deleteCalls.push(key);
      const gateId = queuedDeleteGateIds.shift();
      if (gateId !== undefined) {
        await waitOnGate(gateId, "delete");
      }
      if (failNextDelete) {
        const message = failNextDelete;
        failNextDelete = null;
        throw new NotesStorageError(message, "STORAGE_UNAVAILABLE");
      }
      stored.delete(key);
      retired.add(key);
      if (failAfterDeleteCommit) {
        const message = failAfterDeleteCommit;
        failAfterDeleteCommit = null;
        throw new NotesStorageError(message, "STORAGE_UNAVAILABLE");
      }
    },
  };

  const backupService: NotesBackupService = {
    async exportBackup() {
      exportCallCount += 1;
      if (nextExportError) {
        const err = nextExportError;
        nextExportError = null;
        throw new NotesBackupError(err.code, err.message);
      }
      return {
        format: NOTES_BACKUP_FORMAT,
        version: NOTES_BACKUP_VERSION,
        notes: sortedNotes(),
      };
    },
    async previewBackup(bytes: ArrayBuffer) {
      const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      previewCalls.push({ byteLength: bytes.byteLength, text });

      const gateId = queuedPreviewGateIds.shift();
      if (gateId !== undefined) {
        await waitOnGate(gateId, "preview");
      }

      try {
        if (nextPreviewError) {
          const err = nextPreviewError;
          nextPreviewError = null;
          throw new NotesBackupError(err.code, err.message);
        }

        const parsed = parseFixtureBackup(bytes);
        return analyzeFixturePreview(stored, retired, parsed).preview;
      } finally {
        completedPreviewCount += 1;
      }
    },
    async restoreBackup(bytes: ArrayBuffer): Promise<NotesBackupRestoreResult> {
      const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      restoreCalls.push({ byteLength: bytes.byteLength, text });

      const gateId = queuedRestoreGateIds.shift();
      if (gateId !== undefined) {
        await waitOnGate(gateId, "restore");
      }

      if (nextRestoreError) {
        const err = nextRestoreError;
        nextRestoreError = null;
        throw new NotesBackupError(err.code, err.message);
      }

      if (nextRestoreConflict) {
        const conflictPreview = nextRestoreConflict;
        nextRestoreConflict = null;
        return { status: "conflict", preview: conflictPreview };
      }

      const parsed = parseFixtureBackup(bytes);
      const { preview, toInsert } = analyzeFixturePreview(stored, retired, parsed);
      if (preview.conflicts.length > 0) {
        return { status: "conflict", preview };
      }

      for (const note of toInsert) {
        stored.set(note.id, { ...note, checklist: cloneChecklist(note.checklist) });
        nextZ = Math.max(nextZ, note.zIndex + 1);
      }
      return {
        status: "restored",
        added: preview.added,
        unchanged: preview.unchanged,
      };
    },
  };

  const control: FixtureBackupControl = {
    seedNotes(notes) {
      stored.clear();
      nextZ = 1;
      for (const note of notes) {
        const id = note.id.toLowerCase();
        retired.delete(id);
        stored.set(id, {
          ...note,
          id,
          priority: note.priority ?? null,
          date: note.date ?? null,
          checklist: cloneChecklist(note.checklist),
          width: note.width ?? NOTE_DEFAULTS.width,
          height: note.height ?? NOTE_DEFAULTS.height,
          isMinimized: note.isMinimized ?? NOTE_DEFAULTS.isMinimized,
        });
        nextZ = Math.max(nextZ, note.zIndex + 1);
      }
    },
    seedRetiredIds(ids) {
      for (const id of ids) {
        const key = id.toLowerCase();
        stored.delete(key);
        retired.add(key);
      }
    },
    getStoredNotes: () => sortedNotes(),
    getRetiredIds: () => Array.from(retired),
    removeStoredNoteRemotely(id) {
      const key = id.toLowerCase();
      stored.delete(key);
      retired.add(key);
    },
    getPreviewCalls: () => previewCalls.slice(),
    getCompletedPreviewCount: () => completedPreviewCount,
    getRestoreCalls: () => restoreCalls.slice(),
    getExportCallCount: () => exportCallCount,
    getDeleteCalls: () => deleteCalls.slice(),
    setFailNextCreate: (message) => {
      failNextCreate = message;
    },
    setNextCreateError: (error) => {
      nextCreateError = error;
    },
    setFailAfterCreateCommit: (message) => {
      failAfterCreateCommit = message;
    },
    setFailNextUpdate: (message) => {
      failNextUpdate = message;
    },
    setNextUpdateError: (error) => {
      nextUpdateError = error;
    },
    setFailNextDelete: (message) => {
      failNextDelete = message;
    },
    setFailAfterDeleteCommit: (message) => {
      failAfterDeleteCommit = message;
    },
    setFailNextList: (message) => {
      failNextList = message;
    },
    setNextExportError: (code, message) => {
      nextExportError = { code, message };
    },
    setNextPreviewError: (code, message) => {
      nextPreviewError = { code, message };
    },
    setNextRestoreError: (code, message) => {
      nextRestoreError = { code, message };
    },
    setNextRestoreConflict: (preview) => {
      nextRestoreConflict = preview;
    },
    queuePreviewGate: () => {
      const id = ++gateSeq;
      queuedPreviewGateIds.push(id);
      return id;
    },
    queueRestoreGate: () => {
      const id = ++gateSeq;
      queuedRestoreGateIds.push(id);
      return id;
    },
    queueDeleteGate: () => {
      const id = ++gateSeq;
      queuedDeleteGateIds.push(id);
      return id;
    },
    queueListGate: () => {
      const id = ++gateSeq;
      queuedListGateIds.push(id);
      return id;
    },
    queueUpdateGate: () => {
      const id = ++gateSeq;
      queuedUpdateGateIds.push(id);
      return id;
    },
    queueCreateGate: () => {
      const id = ++gateSeq;
      queuedCreateGateIds.push(id);
      return id;
    },
    releaseGate: (gateId) => {
      const gate = waitingGates.get(gateId);
      if (gate) {
        waitingGates.delete(gateId);
        gate.resolve();
      }
    },
    getWaitingGateIds: () => Array.from(waitingGates.keys()),
    getUrlLifecycle: () => ({
      created: urlLifecycle.created.slice(),
      revoked: urlLifecycle.revoked.slice(),
    }),
    getRenderCount: () => renderCount,
  };

  return {
    storage,
    backupService,
    control,
    urlLifecycle,
    recordRender: () => {
      renderCount += 1;
    },
  };
}

export default function BackupWorkspaceFixture() {
  const [provider] = React.useState<NotesStorageProvider>(() => {
    if (typeof window === "undefined") return "indexeddb";
    const param = new URLSearchParams(window.location.search).get("provider");
    return param === "postgres" ? "postgres" : "indexeddb";
  });

  const [harness] = React.useState(createFixtureHarness);

  React.useEffect(() => {
    const origCreate = URL.createObjectURL.bind(URL);
    const origRevoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (obj: Blob | MediaSource) => {
      const url = origCreate(obj);
      harness.urlLifecycle.created.push(url);
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      harness.urlLifecycle.revoked.push(url);
      origRevoke(url);
    };
    window.fixtureBackupControl = harness.control;
    return () => {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
      delete window.fixtureBackupControl;
    };
  }, [harness]);

  return (
    <React.Profiler
      id="note-workspace-fixture"
      onRender={() => {
        harness.recordRender();
      }}
    >
      <NoteWorkspace
        provider={provider}
        storage={harness.storage}
        backupService={harness.backupService}
      />
    </React.Profiler>
  );
}
