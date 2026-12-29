import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clampCoordinate,
  NOTE_DEFAULTS,
  NOTE_ERROR_CODES,
  NOTE_LIMITS,
  type CreateNoteRequest,
  type NoteDTO,
  type UpdateNoteRequest,
} from "./contracts/notes";
import {
  NotesApiError,
  createHttpNotesApi,
  formatCalendarDate,
  getTodayManilaDate,
} from "./notes-client";
import { NotesStorageError, type NotesStorage } from "./contracts/notes-storage";
import {
  NotesStore,
  computeReachablePosition,
  getCascadePosition,
  getOffscreenNoteIds,
} from "./notes-store";

interface MockRequestLog {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  id?: string;
  payload?: unknown;
}

class ContractMockBackend implements NotesStorage {
  readonly notes = new Map<string, NoteDTO>();
  readonly retiredIds = new Set<string>();
  readonly requests: MockRequestLog[] = [];
  private zCounter = 1;
  private failNextCreate: NotesApiError | null = null;
  private failAfterCreateCommit: NotesApiError | null = null;
  private failNextUpdate: NotesApiError | null = null;
  private failAfterUpdateCommit: NotesApiError | null = null;
  private failNextDelete: NotesApiError | null = null;
  private failAfterDeleteCommit: NotesApiError | null = null;
  private failNextList: NotesApiError | null = null;
  private createGate: (() => Promise<void>) | null = null;
  private updateGate: (() => Promise<void>) | null = null;
  private deleteGate: (() => Promise<void>) | null = null;
  private listGate: (() => Promise<void>) | null = null;

  seed(note: NoteDTO): void {
    const key = note.id.toLowerCase();
    this.retiredIds.delete(key);
    this.notes.set(key, {
      ...note,
      id: key,
      checklist: note.checklist.map((item) => ({ ...item })),
    });
    this.zCounter = Math.max(this.zCounter, note.zIndex + 1);
  }

  removeRemotely(id: string): void {
    const key = id.toLowerCase();
    this.notes.delete(key);
    this.retiredIds.add(key);
  }

  setFailNextList(error: NotesApiError | null): void {
    this.failNextList = error;
  }

  setFailNextCreate(error: NotesApiError | null): void {
    this.failNextCreate = error;
  }

  setFailAfterCreateCommit(error: NotesApiError | null): void {
    this.failAfterCreateCommit = error;
  }

  setFailNextUpdate(error: NotesApiError | null): void {
    this.failNextUpdate = error;
  }

  setFailAfterUpdateCommit(error: NotesApiError | null): void {
    this.failAfterUpdateCommit = error;
  }

  setFailNextDelete(error: NotesApiError | null): void {
    this.failNextDelete = error;
  }

  setFailAfterDeleteCommit(error: NotesApiError | null): void {
    this.failAfterDeleteCommit = error;
  }

  setCreateGate(gate: (() => Promise<void>) | null): void {
    this.createGate = gate;
  }

  setUpdateGate(gate: (() => Promise<void>) | null): void {
    this.updateGate = gate;
  }

  setDeleteGate(gate: (() => Promise<void>) | null): void {
    this.deleteGate = gate;
  }

  setListGate(gate: (() => Promise<void>) | null): void {
    this.listGate = gate;
  }

  async listNotes(): Promise<NoteDTO[]> {
    this.requests.push({ method: "GET" });
    const snapshot = Array.from(this.notes.values())
      .map((n) => ({ ...n, checklist: n.checklist.map((item) => ({ ...item })) }))
      .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
    if (this.listGate) {
      const gate = this.listGate;
      this.listGate = null;
      await gate();
    }
    if (this.failNextList) {
      const err = this.failNextList;
      this.failNextList = null;
      throw err;
    }
    return snapshot;
  }

  async createNote(payload: CreateNoteRequest): Promise<NoteDTO> {
    const key = payload.id.toLowerCase();
    this.requests.push({ method: "POST", id: key, payload });
    if (this.createGate) {
      const gate = this.createGate;
      this.createGate = null;
      await gate();
    }
    if (this.failNextCreate) {
      const err = this.failNextCreate;
      this.failNextCreate = null;
      throw err;
    }
    if (this.retiredIds.has(key)) {
      throw new NotesApiError({
        status: 410,
        code: NOTE_ERROR_CODES.NOTE_DELETED,
        message: "Note was permanently deleted",
      });
    }
    const existing = this.notes.get(key);
    if (existing) {
      return { ...existing };
    }
    const now = new Date().toISOString();
    const created: NoteDTO = {
      id: key,
      title: payload.title ?? NOTE_DEFAULTS.title,
      content: payload.content ?? NOTE_DEFAULTS.content,
      color: payload.color ?? NOTE_DEFAULTS.color,
      status: payload.status !== undefined ? payload.status : NOTE_DEFAULTS.status,
      priority: payload.priority !== undefined ? payload.priority : NOTE_DEFAULTS.priority,
      date: payload.date !== undefined ? payload.date : NOTE_DEFAULTS.date,
      checklist: payload.checklist ? payload.checklist.map((item) => ({ ...item })) : [],
      width: payload.width !== undefined ? payload.width : NOTE_DEFAULTS.width,
      height: payload.height !== undefined ? payload.height : NOTE_DEFAULTS.height,
      isMinimized:
        payload.isMinimized !== undefined
          ? payload.isMinimized
          : NOTE_DEFAULTS.isMinimized,
      x: payload.x ?? NOTE_DEFAULTS.x,
      y: payload.y ?? NOTE_DEFAULTS.y,
      zIndex: this.zCounter++,
      createdAt: now,
      updatedAt: now,
    };
    this.notes.set(created.id, created);
    if (this.failAfterCreateCommit) {
      const err = this.failAfterCreateCommit;
      this.failAfterCreateCommit = null;
      throw err;
    }
    return { ...created, checklist: created.checklist.map((item) => ({ ...item })) };
  }

  async updateNote(id: string, payload: UpdateNoteRequest): Promise<NoteDTO> {
    const key = id.toLowerCase();
    this.requests.push({ method: "PATCH", id: key, payload });
    if (this.updateGate) {
      const gate = this.updateGate;
      this.updateGate = null;
      await gate();
    }
    if (this.failNextUpdate) {
      const err = this.failNextUpdate;
      this.failNextUpdate = null;
      throw err;
    }
    if (this.retiredIds.has(key)) {
      throw new NotesApiError({
        status: 410,
        code: NOTE_ERROR_CODES.NOTE_DELETED,
        message: "Note was permanently deleted",
      });
    }
    const existing = this.notes.get(key);
    if (!existing) {
      throw new NotesApiError({
        status: 404,
        code: NOTE_ERROR_CODES.NOT_FOUND,
        message: "Note not found",
      });
    }
    const nextStatus = payload.status !== undefined ? payload.status : existing.status;
    const nextPriority =
      payload.priority !== undefined
        ? payload.priority
        : nextStatus === null
          ? null
          : existing.priority;
    const nextDate = payload.date !== undefined ? payload.date : existing.date;
    const nextChecklist =
      payload.checklist !== undefined
        ? payload.checklist.map((item) => ({ ...item }))
        : existing.checklist.map((item) => ({ ...item }));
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
      ...(payload.bringToFront ? { zIndex: this.zCounter++ } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.notes.set(key, updated);
    if (this.failAfterUpdateCommit) {
      const err = this.failAfterUpdateCommit;
      this.failAfterUpdateCommit = null;
      throw err;
    }
    return { ...updated, checklist: updated.checklist.map((item) => ({ ...item })) };
  }

  async deleteNote(id: string): Promise<void> {
    const key = id.toLowerCase();
    this.requests.push({ method: "DELETE", id: key });
    if (this.deleteGate) {
      const gate = this.deleteGate;
      this.deleteGate = null;
      await gate();
    }
    if (this.failNextDelete) {
      const err = this.failNextDelete;
      this.failNextDelete = null;
      throw err;
    }
    this.notes.delete(key);
    this.retiredIds.add(key);
    if (this.failAfterDeleteCommit) {
      const err = this.failAfterDeleteCommit;
      this.failAfterDeleteCommit = null;
      throw err;
    }
  }
}

describe("createHttpNotesApi (same-origin fetch adapter)", () => {
  it("uses same-origin /api/notes endpoints with no-store and parses responses", async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const sampleNote: NoteDTO = {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Groceries",
      content: "Milk and coffee",
      color: "yellow",
      status: "todo",
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 40,
      y: 60,
      zIndex: 1,
      createdAt: "2026-11-24T09:00:00.000Z",
      updatedAt: "2026-11-24T09:00:00.000Z",
    };

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? String(init.body) : undefined });
      assert.equal(init?.cache, "no-store");

      if (method === "GET") {
        return new Response(JSON.stringify({ data: [sampleNote] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (method === "POST") {
        return new Response(JSON.stringify({ data: sampleNote }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({ data: { ...sampleNote, title: "Updated" } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const api = createHttpNotesApi(fakeFetch);
    const list = await api.listNotes();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, sampleNote.id);

    const created = await api.createNote({ id: sampleNote.id, title: "Groceries" });
    assert.equal(created.title, "Groceries");

    const updated = await api.updateNote(sampleNote.id, { title: "Updated" });
    assert.equal(updated.title, "Updated");

    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url}`),
      [
        "GET /api/notes",
        "POST /api/notes",
        `PATCH /api/notes/${sampleNote.id}`,
      ]
    );
  });

  it("surfaces contract error codes, fieldErrors, and network failures truthfully", async () => {
    const validationFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid title",
            fieldErrors: { title: ["Too long"] },
          },
        }),
        { status: 422, headers: { "Content-Type": "application/json" } }
      );

    const api = createHttpNotesApi(validationFetch);
    await assert.rejects(
      () => api.updateNote("id-1", { title: "x" }),
      (err: unknown) => {
        assert.ok(err instanceof NotesApiError);
        assert.equal(err.code, NOTE_ERROR_CODES.VALIDATION_ERROR);
        assert.deepEqual(err.fieldErrors, { title: ["Too long"] });
        return true;
      }
    );

    const offlineApi = createHttpNotesApi(async () => {
      throw new TypeError("Failed to fetch");
    });
    await assert.rejects(
      () => offlineApi.listNotes(),
      (err: unknown) => {
        assert.ok(err instanceof NotesApiError);
        assert.equal(err.code, "STORAGE_UNAVAILABLE");
        assert.equal(err.isNetworkError, true);
        return true;
      }
    );
  });
});

describe("NotesStore lifecycle, drag-end saves, retries, and stale writes", () => {
  it("supports create, edit (title/content/color/status), move, and refresh persistence", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend, {
      generateId: () => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });

    await store.loadNotes();
    assert.equal(store.getSnapshot().boardStatus, "ready");
    assert.equal(store.getSnapshot().notes.length, 0);

    const id = store.createNote({ color: "sage", x: 50, y: 80 });
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saving");
    await store.waitForAll();

    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
    assert.equal(store.getSnapshot().notes[0].note.color, "sage");

    store.updateNote(id, {
      title: "Launch checklist",
      content: "Verify drag-end persistence",
      color: "lavender",
      status: "in_progress",
    });
    await store.waitForAll();

    const afterEdit = store.getSnapshot().notes[0];
    assert.equal(afterEdit.syncStatus, "saved");
    assert.equal(afterEdit.note.title, "Launch checklist");
    assert.equal(afterEdit.note.color, "lavender");
    assert.equal(afterEdit.note.status, "in_progress");

    // Drag-end move: exactly ONE PATCH request
    const patchesBeforeMove = backend.requests.filter((r) => r.method === "PATCH").length;
    store.moveNote(id, 320.6, 510.2, { bringToFront: true });
    await store.waitForAll();
    const patchesAfterMove = backend.requests.filter((r) => r.method === "PATCH");
    assert.equal(patchesAfterMove.length - patchesBeforeMove, 1);
    assert.deepEqual(patchesAfterMove[patchesAfterMove.length - 1].payload, {
      x: 321,
      y: 510,
      bringToFront: true,
    });

    // Simulate full page refresh with a fresh store instance
    const refreshedStore = new NotesStore(backend);
    await refreshedStore.loadNotes();
    const loaded = refreshedStore.getSnapshot().notes;
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].note.id, id);
    assert.equal(loaded[0].note.title, "Launch checklist");
    assert.equal(loaded[0].note.color, "lavender");
    assert.equal(loaded[0].note.status, "in_progress");
    assert.equal(loaded[0].note.x, 321);
    assert.equal(loaded[0].note.y, 510);
  });

  it("retries failed create with the exact same UUID and preserves edits", async () => {
    const backend = new ContractMockBackend();
    backend.setFailNextCreate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Database unavailable",
      })
    );

    const store = new NotesStore(backend, {
      generateId: () => "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    });
    await store.loadNotes();

    const id = store.createNote({ title: "Draft note", x: 40, y: 40 });
    await store.waitForAll();

    const failed = store.getSnapshot().notes[0];
    assert.equal(failed.syncStatus, "error");
    assert.equal(failed.isPersisted, false);
    assert.equal(failed.note.title, "Draft note");

    // Retry reuses the exact same UUID
    store.retryNote(id);
    await store.waitForAll();

    const recovered = store.getSnapshot().notes[0];
    assert.equal(recovered.syncStatus, "saved");
    assert.equal(recovered.isPersisted, true);

    const postRequests = backend.requests.filter((r) => r.method === "POST");
    assert.equal(postRequests.length, 2);
    assert.equal(postRequests[0].id, id);
    assert.equal(postRequests[1].id, id);
  });

  it("retains failed PATCH edits for retry and does not lose newer changes", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend, {
      generateId: () => "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    });
    await store.loadNotes();

    const id = store.createNote({ title: "Initial", x: 10, y: 10 });
    await store.waitForAll();

    backend.setFailNextUpdate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Temporary failure",
      })
    );

    store.updateNote(id, { title: "Unsaved edit", status: "done" });
    await store.waitForAll();

    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(store.getSnapshot().notes[0].hasUnsavedChanges, true);

    store.retryNote(id);
    await store.waitForAll();

    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
    assert.equal(store.getSnapshot().notes[0].note.title, "Unsaved edit");
    assert.equal(store.getSnapshot().notes[0].note.status, "done");
  });

  it("preserves newer local edits when an earlier PATCH response arrives (stale write protection)", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend, {
      generateId: () => "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    });
    await store.loadNotes();

    const id = store.createNote({ title: "v0", x: 20, y: 20 });
    await store.waitForAll();

    let releaseFirstPatch!: () => void;
    const firstPatchStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releaseFirstPatch = release;
            resolve();
          })
      );
    });

    // Fire PATCH #1 ("v1") and wait until it is in-flight
    store.updateNote(id, { title: "v1" });
    await firstPatchStarted;

    // While PATCH #1 is in-flight, user types "v2"
    store.updateNote(id, { title: "v2" });
    assert.equal(store.getSnapshot().notes[0].note.title, "v2");
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saving");

    // Release PATCH #1 ("v1") — must NOT overwrite "v2" and must flush "v2" next
    releaseFirstPatch();
    await store.waitForAll();

    const finalRecord = store.getSnapshot().notes[0];
    assert.equal(finalRecord.syncStatus, "saved");
    assert.equal(finalRecord.note.title, "v2");
    assert.equal(backend.notes.get(id)?.title, "v2");

    const patches = backend.requests.filter((r) => r.method === "PATCH");
    assert.equal(patches.length, 2);
    assert.deepEqual(patches[0].payload, { title: "v1" });
    assert.deepEqual(patches[1].payload, { title: "v2" });
  });

  it("blocks invalid field lengths client-side without sending invalid PATCH requests", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend, {
      generateId: () => "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    });
    await store.loadNotes();

    const id = store.createNote({ title: "Short", x: 12, y: 12 });
    await store.waitForAll();

    const tooLongTitle = "a".repeat(NOTE_LIMITS.titleLength + 1);
    store.updateNote(id, { title: tooLongTitle });
    await store.waitForAll();

    const record = store.getSnapshot().notes[0];
    assert.equal(record.syncStatus, "error");
    assert.equal(record.error?.code, NOTE_ERROR_CODES.VALIDATION_ERROR);
    assert.equal(backend.requests.filter((r) => r.method === "PATCH").length, 0);
  });

  it("surfaces unavailable board state on initial load failure and recovers on retry", async () => {
    const backend = new ContractMockBackend();
    backend.setFailNextList(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Service offline",
      })
    );

    const store = new NotesStore(backend);
    await store.loadNotes();
    assert.equal(store.getSnapshot().boardStatus, "unavailable");
    assert.equal(store.getSnapshot().boardError, "Service offline");

    await store.loadNotes();
    assert.equal(store.getSnapshot().boardStatus, "ready");
    assert.equal(store.getSnapshot().boardError, null);
  });

  it("clamps coordinates and computes reachable positions for narrow screens", () => {
    assert.equal(clampCoordinate(-50), 0);
    assert.equal(clampCoordinate(5000), 4096);
    assert.equal(clampCoordinate(123.7), 124);

    const farNote: NoteDTO = {
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      title: "Far away",
      content: "",
      color: "peach",
      status: "todo",
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 2400,
      y: 1800,
      zIndex: 1,
      createdAt: "2026-11-24T09:00:00.000Z",
      updatedAt: "2026-11-24T09:00:00.000Z",
    };

    const offscreen = getOffscreenNoteIds([farNote], { width: 390, height: 700 });
    assert.deepEqual(offscreen, [farNote.id]);

    const reachable = computeReachablePosition(farNote, { width: 390, height: 700 });
    assert.ok(reachable.x >= 0 && reachable.x <= 390);
    assert.ok(reachable.y >= 0 && reachable.y <= 700);

    const cascade = getCascadePosition([farNote], { width: 1200, height: 720 });
    assert.ok(cascade.x >= 0 && cascade.x <= 4096);
    assert.ok(cascade.y >= 0 && cascade.y <= 4096);
  });

  it("reconciles same-UUID create replay after lost response, serializes follow-up PATCH, and preserves newer edits without overwriting unrelated server fields", async () => {
    const backend = new ContractMockBackend();
    backend.setFailAfterCreateCommit(
      new NotesApiError({
        status: 0,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Connection lost after commit",
        isNetworkError: true,
      })
    );

    const store = new NotesStore(backend, {
      generateId: () => "11111111-2222-4333-8444-555555555555",
    });
    await store.loadNotes();

    const id = store.createNote({ title: "Original", color: "yellow", x: 50, y: 80 });
    await store.waitForAll();

    // Server committed original note, but client lost the response
    assert.equal(backend.notes.get(id)?.title, "Original");
    assert.equal(store.getSnapshot().notes[0].isPersisted, false);
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");

    // Simulate unrelated server-side changes on fields the user did not edit locally
    const serverRow = backend.notes.get(id)!;
    backend.notes.set(id, {
      ...serverRow,
      color: "lavender",
      content: "Updated on server",
    });

    // Hold the replay POST so we can also edit while replay is in flight
    let releaseReplay!: () => void;
    const replayStarted = new Promise<void>((resolve) => {
      backend.setCreateGate(
        () =>
          new Promise<void>((release) => {
            releaseReplay = release;
            resolve();
          })
      );
    });

    // Hold the follow-up PATCH so we can edit while PATCH is in flight
    let releaseFirstPatch!: () => void;
    const firstPatchStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releaseFirstPatch = release;
            resolve();
          })
      );
    });

    // User edits title and moves note with bringToFront before replay completes
    store.updateNote(id, { title: "Edited before replay", x: 200, y: 300, bringToFront: true });
    await replayStarted;

    // User edits title again while replay POST is in flight
    store.updateNote(id, { title: "Edited during replay" });

    // Release replay POST — returns persisted original ("Original", "lavender", "Updated on server", 50, 80)
    releaseReplay();
    await firstPatchStarted;

    // After replay resolves and while follow-up PATCH is in flight:
    // must NOT say "saved", must preserve local edits AND unrelated server fields
    const midRecord = store.getSnapshot().notes[0];
    assert.equal(midRecord.isPersisted, true);
    assert.equal(midRecord.syncStatus, "saving");
    assert.equal(midRecord.hasUnsavedChanges, true);
    assert.equal(midRecord.note.title, "Edited during replay");
    assert.equal(midRecord.note.x, 200);
    assert.equal(midRecord.note.y, 300);
    assert.equal(midRecord.note.color, "lavender");
    assert.equal(midRecord.note.content, "Updated on server");

    // Edit status while follow-up PATCH is in flight
    store.updateNote(id, { status: "done" });

    releaseFirstPatch();
    await store.waitForAll();

    const finalRecord = store.getSnapshot().notes[0];
    assert.equal(finalRecord.syncStatus, "saved");
    assert.equal(finalRecord.hasUnsavedChanges, false);
    assert.equal(finalRecord.note.title, "Edited during replay");
    assert.equal(finalRecord.note.status, "done");
    assert.equal(finalRecord.note.x, 200);
    assert.equal(finalRecord.note.y, 300);
    assert.equal(finalRecord.note.color, "lavender");
    assert.equal(finalRecord.note.content, "Updated on server");

    const patches = backend.requests.filter((r) => r.method === "PATCH");
    assert.equal(patches.length, 2);
    assert.deepEqual(patches[0].payload, {
      title: "Edited during replay",
      x: 200,
      y: 300,
      bringToFront: true,
    });
    assert.deepEqual(patches[1].payload, { status: "done" });

    assert.equal(backend.notes.get(id)?.color, "lavender");
    assert.equal(backend.notes.get(id)?.content, "Updated on server");
    assert.equal(backend.notes.get(id)?.title, "Edited during replay");
    assert.equal(backend.notes.get(id)?.status, "done");
  });

  it("retains follow-up PATCH failure for retry after same-UUID create replay", async () => {
    const backend = new ContractMockBackend();
    backend.setFailAfterCreateCommit(
      new NotesApiError({
        status: 0,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Lost response",
        isNetworkError: true,
      })
    );

    const store = new NotesStore(backend, {
      generateId: () => "11111111-3333-4444-8555-666666666666",
    });
    await store.loadNotes();

    const id = store.createNote({ title: "Original", x: 10, y: 20 });
    await store.waitForAll();

    backend.setFailNextUpdate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Follow-up PATCH failed",
      })
    );

    store.updateNote(id, { title: "Must persist on retry" });
    await store.waitForAll();

    const failedRecord = store.getSnapshot().notes[0];
    assert.equal(failedRecord.isPersisted, true);
    assert.equal(failedRecord.syncStatus, "error");
    assert.equal(failedRecord.hasUnsavedChanges, true);
    assert.equal(failedRecord.note.title, "Must persist on retry");
    assert.equal(backend.notes.get(id)?.title, "Original");

    const postsBeforeRetry = backend.requests.filter((r) => r.method === "POST").length;
    store.retryNote(id);
    await store.waitForAll();

    const recovered = store.getSnapshot().notes[0];
    assert.equal(recovered.syncStatus, "saved");
    assert.equal(recovered.note.title, "Must persist on retry");
    assert.equal(backend.notes.get(id)?.title, "Must persist on retry");
    assert.equal(
      backend.requests.filter((r) => r.method === "POST").length,
      postsBeforeRetry
    );
  });

  it("preserves failed PATCH dirty fields and retry state across workspace Refresh", async () => {
    const backend = new ContractMockBackend();
    const existingId = "22222222-1111-4111-8111-111111111111";
    const otherId = "22222222-2222-4222-8222-222222222222";
    backend.seed({
      id: existingId,
      title: "Server title",
      content: "Server body",
      color: "yellow",
      status: "todo",
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 40,
      y: 60,
      zIndex: 1,
      createdAt: "2026-11-24T09:00:00.000Z",
      updatedAt: "2026-11-24T09:00:00.000Z",
    });

    const store = new NotesStore(backend);
    await store.loadNotes();

    backend.setFailNextUpdate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Temporary write failure",
      })
    );

    store.updateNote(existingId, { title: "Unsaved local title", status: "done" });
    await store.waitForAll();

    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(store.getSnapshot().notes[0].hasUnsavedChanges, true);

    // Server receives an unrelated update and another note before user clicks Refresh
    const serverRow = backend.notes.get(existingId)!;
    backend.notes.set(existingId, { ...serverRow, color: "peach" });
    backend.seed({
      id: otherId,
      title: "New server note",
      content: "",
      color: "sage",
      status: "todo",
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 120,
      y: 120,
      zIndex: 2,
      createdAt: "2026-11-24T09:05:00.000Z",
      updatedAt: "2026-11-24T09:05:00.000Z",
    });

    await store.loadNotes();

    const refreshedNote = store.getSnapshot().notes.find((r) => r.note.id === existingId)!;
    assert.equal(store.getSnapshot().notes.length, 2);
    assert.equal(refreshedNote.syncStatus, "error");
    assert.equal(refreshedNote.error?.code, "STORAGE_UNAVAILABLE");
    assert.equal(refreshedNote.hasUnsavedChanges, true);
    assert.equal(refreshedNote.note.title, "Unsaved local title");
    assert.equal(refreshedNote.note.status, "done");
    assert.equal(refreshedNote.note.color, "peach");

    // Retry still sends the preserved dirty fields and succeeds
    store.retryNote(existingId);
    await store.waitForAll();

    const retriedNote = store.getSnapshot().notes.find((r) => r.note.id === existingId)!;
    assert.equal(retriedNote.syncStatus, "saved");
    assert.equal(retriedNote.hasUnsavedChanges, false);
    assert.equal(retriedNote.note.title, "Unsaved local title");
    assert.equal(retriedNote.note.status, "done");
    assert.equal(retriedNote.note.color, "peach");
    assert.equal(backend.notes.get(existingId)?.title, "Unsaved local title");
    assert.equal(backend.notes.get(existingId)?.status, "done");
  });

  it("reconciles same-ID unconfirmed draft returned by GET after ambiguous create", async () => {
    const backend = new ContractMockBackend();
    backend.setFailAfterCreateCommit(
      new NotesApiError({
        status: 0,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Lost create response",
        isNetworkError: true,
      })
    );

    const store = new NotesStore(backend, {
      generateId: () => "33333333-1111-4111-8111-111111111111",
    });
    await store.loadNotes();

    const id = store.createNote({ title: "Original draft", color: "yellow", x: 30, y: 40 });
    await store.waitForAll();

    // User edits draft while still offline (replay fails too)
    backend.setFailNextCreate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Still offline",
      })
    );
    store.updateNote(id, { title: "Edited while unconfirmed" });
    await store.waitForAll();

    assert.equal(store.getSnapshot().notes[0].isPersisted, false);
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");

    // Server also has an unrelated color change; user clicks Refresh
    const serverRow = backend.notes.get(id)!;
    backend.notes.set(id, { ...serverRow, color: "sage" });

    await store.loadNotes();

    const afterRefresh = store.getSnapshot().notes[0];
    assert.equal(afterRefresh.isPersisted, true);
    assert.equal(afterRefresh.syncStatus, "error");
    assert.equal(afterRefresh.hasUnsavedChanges, true);
    assert.equal(afterRefresh.note.title, "Edited while unconfirmed");
    assert.equal(afterRefresh.note.color, "sage");

    const postsBeforeRetry = backend.requests.filter((r) => r.method === "POST").length;
    store.retryNote(id);
    await store.waitForAll();

    const afterRetry = store.getSnapshot().notes[0];
    assert.equal(afterRetry.syncStatus, "saved");
    assert.equal(afterRetry.note.title, "Edited while unconfirmed");
    assert.equal(afterRetry.note.color, "sage");
    assert.equal(backend.notes.get(id)?.title, "Edited while unconfirmed");
    assert.equal(
      backend.requests.filter((r) => r.method === "POST").length,
      postsBeforeRetry
    );
  });

  it("handles GET resolving while a PATCH is in-flight and after a newer write acknowledgement", async () => {
    const backend = new ContractMockBackend();
    const noteId = "44444444-1111-4111-8111-111111111111";
    const createdId = "44444444-2222-4222-8222-222222222222";
    backend.seed({
      id: noteId,
      title: "v1",
      content: "Initial body",
      color: "yellow",
      status: "todo",
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 20,
      y: 20,
      zIndex: 1,
      createdAt: "2026-11-24T09:00:00.000Z",
      updatedAt: "2026-11-24T09:00:00.000Z",
    });

    const store = new NotesStore(backend, {
      generateId: () => createdId,
    });
    await store.loadNotes();

    // Part A: GET resolves WHILE a PATCH is in-flight
    let releasePatch!: () => void;
    const patchStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releasePatch = release;
            resolve();
          })
      );
    });

    store.updateNote(noteId, { title: "v2" });
    await patchStarted;

    // Server has stale title ("v1") but updated color ("peach") while PATCH is still running
    const row = backend.notes.get(noteId)!;
    backend.notes.set(noteId, { ...row, color: "peach" });

    await store.loadNotes();

    const duringPatch = store.getSnapshot().notes.find((r) => r.note.id === noteId)!;
    assert.equal(duringPatch.syncStatus, "saving");
    assert.equal(duringPatch.hasUnsavedChanges, true);
    assert.equal(duringPatch.note.title, "v2");
    assert.equal(duringPatch.note.color, "peach");

    releasePatch();
    await store.waitForAll();

    const afterPatch = store.getSnapshot().notes.find((r) => r.note.id === noteId)!;
    assert.equal(afterPatch.syncStatus, "saved");
    assert.equal(afterPatch.note.title, "v2");
    assert.equal(afterPatch.note.color, "peach");
    assert.equal(backend.notes.get(noteId)?.title, "v2");

    // Part B: GET starts BEFORE writes, and resolves AFTER a newer PATCH and POST are acknowledged
    let releaseStaleList!: () => void;
    const staleListStarted = new Promise<void>((resolve) => {
      backend.setListGate(
        () =>
          new Promise<void>((release) => {
            releaseStaleList = release;
            resolve();
          })
      );
    });

    const staleLoadPromise = store.loadNotes();
    await staleListStarted;

    // Complete a PATCH on noteId and a POST for createdId while the stale GET is paused
    store.updateNote(noteId, { title: "v3" });
    const newId = store.createNote({ title: "Created during GET", x: 100, y: 100 });
    await store.waitForAll();

    // Now release the stale GET (which captured only noteId with title "v2")
    releaseStaleList();
    await staleLoadPromise;

    const finalNotes = store.getSnapshot().notes;
    const finalExisting = finalNotes.find((r) => r.note.id === noteId)!;
    const finalCreated = finalNotes.find((r) => r.note.id === newId)!;
    assert.equal(finalExisting.note.title, "v3");
    assert.equal(finalExisting.syncStatus, "saved");
    assert.ok(finalCreated);
    assert.equal(finalCreated.note.title, "Created during GET");
    assert.equal(finalCreated.syncStatus, "saved");
  });

  it("preserves pending edit back to A and retry state when GET begun before an ambiguous PATCH returns stale A", async () => {
    const backend = new ContractMockBackend();
    const noteId = "55555555-1111-4111-8111-111111111111";
    backend.seed({
      id: noteId,
      title: "A",
      content: "Original body",
      color: "yellow",
      status: "todo",
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 20,
      y: 20,
      zIndex: 1,
      createdAt: "2026-11-24T09:00:00.000Z",
      updatedAt: "2026-11-24T09:00:00.000Z",
    });

    const store = new NotesStore(backend);
    await store.loadNotes();

    // Unrelated server-side color update before Refresh GET captures snapshot with title "A"
    backend.notes.set(noteId, {
      ...backend.notes.get(noteId)!,
      color: "peach",
    });

    let releaseList!: () => void;
    const listStarted = new Promise<void>((resolve) => {
      backend.setListGate(
        () =>
          new Promise<void>((release) => {
            releaseList = release;
            resolve();
          })
      );
    });

    // 1. GET Refresh begins and captures { title: "A", color: "peach" }
    const refreshPromise = store.loadNotes();
    await listStarted;

    // 2. PATCH commits "B" on server and loses response, while local edit back to "A" is queued
    let releasePatchB!: () => void;
    const patchBStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releasePatchB = release;
            resolve();
          })
      );
    });
    backend.setFailAfterUpdateCommit(
      new NotesApiError({
        status: 0,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Connection lost after PATCH commit",
        isNetworkError: true,
      })
    );

    store.updateNote(noteId, { title: "B" });
    await patchBStarted;

    // User edits back to "A" while PATCH B is in flight
    store.updateNote(noteId, { title: "A" });

    // PATCH B commits "B" on server, then fails with lost response
    releasePatchB();
    await store.waitForAll();

    assert.equal(backend.notes.get(noteId)?.title, "B");
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(store.getSnapshot().notes[0].hasUnsavedChanges, true);
    assert.equal(store.getSnapshot().notes[0].note.title, "A");

    // 3. Older GET returns stale "A" (plus unrelated color "peach") after failed PATCH
    releaseList();
    await refreshPromise;

    const afterStaleGet = store.getSnapshot().notes.find((r) => r.note.id === noteId)!;
    assert.equal(afterStaleGet.syncStatus, "error");
    assert.equal(afterStaleGet.error?.code, "STORAGE_UNAVAILABLE");
    assert.equal(afterStaleGet.hasUnsavedChanges, true);
    assert.equal(afterStaleGet.note.title, "A");
    assert.equal(afterStaleGet.note.color, "peach");
    assert.equal(backend.notes.get(noteId)?.title, "B");

    // 4. Retry sends PATCH { title: "A" } and server + reloaded view confirm "A"
    const patchesBeforeRetry = backend.requests.filter((r) => r.method === "PATCH").length;
    store.retryNote(noteId);
    await store.waitForAll();

    const patches = backend.requests.filter((r) => r.method === "PATCH");
    assert.equal(patches.length, patchesBeforeRetry + 1);
    assert.deepEqual(patches[patches.length - 1].payload, { title: "A" });

    const afterRetry = store.getSnapshot().notes.find((r) => r.note.id === noteId)!;
    assert.equal(afterRetry.syncStatus, "saved");
    assert.equal(afterRetry.hasUnsavedChanges, false);
    assert.equal(afterRetry.note.title, "A");
    assert.equal(afterRetry.note.color, "peach");
    assert.equal(backend.notes.get(noteId)?.title, "A");
    assert.equal(backend.notes.get(noteId)?.color, "peach");

    const reloadedStore = new NotesStore(backend);
    await reloadedStore.loadNotes();
    const reloadedNote = reloadedStore.getSnapshot().notes.find((r) => r.note.id === noteId)!;
    assert.equal(reloadedNote.note.title, "A");
    assert.equal(reloadedNote.note.color, "peach");
  });

  it("preserves pending edit back to A and retry state when GET begun during an in-flight ambiguous PATCH returns stale A", async () => {
    const backend = new ContractMockBackend();
    const noteId = "66666666-1111-4111-8111-111111111111";
    backend.seed({
      id: noteId,
      title: "A",
      content: "Original body",
      color: "yellow",
      status: "todo",
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 20,
      y: 20,
      zIndex: 1,
      createdAt: "2026-11-24T09:00:00.000Z",
      updatedAt: "2026-11-24T09:00:00.000Z",
    });

    const store = new NotesStore(backend);
    await store.loadNotes();

    // 1. Start PATCH B (in flight) and queue local edit back to "A" BEFORE Refresh GET starts
    let releasePatchB!: () => void;
    const patchBStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releasePatchB = release;
            resolve();
          })
      );
    });
    backend.setFailAfterUpdateCommit(
      new NotesApiError({
        status: 0,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Connection lost after PATCH commit",
        isNetworkError: true,
      })
    );

    store.updateNote(noteId, { title: "B" });
    await patchBStarted;
    store.updateNote(noteId, { title: "A" });

    // Unrelated server-side color update before Refresh GET captures snapshot with title "A"
    backend.notes.set(noteId, {
      ...backend.notes.get(noteId)!,
      color: "lavender",
    });

    let releaseList!: () => void;
    const listStarted = new Promise<void>((resolve) => {
      backend.setListGate(
        () =>
          new Promise<void>((release) => {
            releaseList = release;
            resolve();
          })
      );
    });

    // 2. GET Refresh starts WHILE PATCH B is already in flight (and local edit A is already queued)
    const refreshPromise = store.loadNotes();
    await listStarted;

    // 3. PATCH B commits "B" on server and loses response
    releasePatchB();
    await store.waitForAll();

    assert.equal(backend.notes.get(noteId)?.title, "B");
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(store.getSnapshot().notes[0].hasUnsavedChanges, true);

    // 4. Overlapping GET returns stale "A" (plus unrelated color "lavender")
    releaseList();
    await refreshPromise;

    const afterOverlappingGet = store.getSnapshot().notes.find((r) => r.note.id === noteId)!;
    assert.equal(afterOverlappingGet.syncStatus, "error");
    assert.equal(afterOverlappingGet.error?.code, "STORAGE_UNAVAILABLE");
    assert.equal(afterOverlappingGet.hasUnsavedChanges, true);
    assert.equal(afterOverlappingGet.note.title, "A");
    assert.equal(afterOverlappingGet.note.color, "lavender");
    assert.equal(backend.notes.get(noteId)?.title, "B");

    // 5. Retry sends PATCH { title: "A" } and server + reloaded view confirm "A"
    const patchesBeforeRetry = backend.requests.filter((r) => r.method === "PATCH").length;
    store.retryNote(noteId);
    await store.waitForAll();

    const patches = backend.requests.filter((r) => r.method === "PATCH");
    assert.equal(patches.length, patchesBeforeRetry + 1);
    assert.deepEqual(patches[patches.length - 1].payload, { title: "A" });

    const afterRetry = store.getSnapshot().notes.find((r) => r.note.id === noteId)!;
    assert.equal(afterRetry.syncStatus, "saved");
    assert.equal(afterRetry.hasUnsavedChanges, false);
    assert.equal(afterRetry.note.title, "A");
    assert.equal(afterRetry.note.color, "lavender");
    assert.equal(backend.notes.get(noteId)?.title, "A");
    assert.equal(backend.notes.get(noteId)?.color, "lavender");

    const reloadedStore = new NotesStore(backend);
    await reloadedStore.loadNotes();
    const reloadedNote = reloadedStore.getSnapshot().notes.find((r) => r.note.id === noteId)!;
    assert.equal(reloadedNote.note.title, "A");
    assert.equal(reloadedNote.note.color, "lavender");
  });
});

describe("storage boundary regressions", () => {
  const note: NoteDTO = {
    ...NOTE_DEFAULTS,
    id: "11111111-1111-4111-8111-111111111111",
    title: "Confirmed",
    zIndex: 1,
    createdAt: "2026-11-24T09:00:00.000Z",
    updatedAt: "2026-11-24T09:00:00.000Z",
  };

  it("keeps confirmed notes when a success response contains an invalid list", async () => {
    let response: unknown = { data: [note] };
    const store = new NotesStore(createHttpNotesApi(async () => Response.json(response)));
    await store.loadNotes();

    for (const malformed of [{}, { data: [note, { ...note, x: null }] }, { data: [note, note] }]) {
      response = malformed;
      await store.loadNotes();
      assert.equal(store.getSnapshot().boardStatus, "unavailable");
      assert.deepEqual(store.getSnapshot().notes.map((record) => record.note), [note]);
    }

    response = { data: [] };
    await store.loadNotes();
    assert.equal(store.getSnapshot().boardStatus, "ready");
    assert.deepEqual(store.getSnapshot().notes, []);
  });

  it("retains an unconfirmed edit for retry on a malformed or mismatched PATCH response", async () => {
    const edited = { ...note, title: "Changed" };
    let response: unknown = {};
    const store = new NotesStore(createHttpNotesApi(async (_url, init) =>
      Response.json(init?.method === "GET" ? { data: [note] } : response)
    ));
    await store.loadNotes();
    store.updateNote(note.id, { title: edited.title });
    await store.waitForAll();

    for (const next of [{ data: { ...edited, id: "22222222-2222-4222-8222-222222222222" } }, { data: edited }]) {
      const [failed] = store.getSnapshot().notes;
      assert.equal(failed.syncStatus, "error");
      assert.deepEqual(failed.confirmed, note);
      assert.deepEqual(failed.note, edited);
      assert.equal(failed.hasUnsavedChanges, true);
      response = next;
      store.retryNote(note.id);
      await store.waitForAll();
    }

    const [saved] = store.getSnapshot().notes;
    assert.equal(saved.syncStatus, "saved");
    assert.deepEqual(saved.confirmed, edited);
    assert.equal(saved.hasUnsavedChanges, false);
  });

  it("rejects an invalid create confirmation and accepts PostgreSQL's lowercase UUID", async () => {
    const lowerCase = { ...note, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
    let response: unknown = { data: { ...lowerCase, updatedAt: "bad date" } };
    const api = createHttpNotesApi(async () => Response.json(response, { status: 201 }));
    const payload = { id: lowerCase.id.toUpperCase() };
    await assert.rejects(() => api.createNote(payload), { code: "INTERNAL_ERROR" });

    response = { data: lowerCase };
    assert.deepEqual(await api.createNote(payload), lowerCase);
  });

  it("leaves a clean retry alone, including after refresh confirms an ambiguous write", async () => {
    const backend = new ContractMockBackend();
    backend.seed(note);
    const store = new NotesStore(backend);
    await store.loadNotes();

    store.retryNote(note.id);
    assert.equal(store.getSnapshot().notes[0].syncStatus, "idle");
    assert.equal(backend.requests.length, 1);

    backend.setFailAfterUpdateCommit(new NotesApiError({
      code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
      status: 503,
      message: "Lost response",
    }));
    store.updateNote(note.id, { title: "Committed" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    await store.loadNotes();

    store.retryNote(note.id);
    assert.equal(store.getSnapshot().notes[0].syncStatus, "idle");
    assert.equal(store.getSnapshot().notes[0].confirmed?.title, "Committed");
    assert.deepEqual(backend.requests.map(({ method }) => method), ["GET", "PATCH", "GET"]);
  });

  it("keeps an unchanged save visible during background reconciliation", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend);
    await store.loadNotes();
    const id = store.createNote({ title: "Confirmed locally" });
    await store.waitForAll();

    const refresh = store.loadNotes({ background: true });
    assert.equal(store.getSnapshot().boardStatus, "ready");
    await refresh;
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");

    await backend.updateNote(id, { title: "Changed in another workspace" });
    await store.loadNotes({ background: true });
    assert.equal(store.getSnapshot().notes[0].note.title, "Changed in another workspace");
    assert.equal(store.getSnapshot().notes[0].syncStatus, "idle");

    store.updateNote(id, { title: "Saved again" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
    await store.loadNotes();
    assert.equal(store.getSnapshot().notes[0].syncStatus, "idle");
  });

  it("keeps a canonical UUID addressable after create confirmation and refresh", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend);
    const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    assert.equal(store.createNote({ id: id.toUpperCase() }), id);
    await store.waitForAll();
    store.updateNote(store.getSnapshot().notes[0].note.id, { title: "Edited after create" });
    await store.waitForAll();
    await store.loadNotes();

    assert.deepEqual(store.getSnapshot().notes.map(({ note }) => [note.id, note.title]), [
      [id, "Edited after create"],
    ]);
    assert.equal(backend.requests.find(({ method }) => method === "POST")?.id, id);
  });

  it("blocks malformed Unicode without a write and saves corrected well-formed text", async () => {
    const backend = new ContractMockBackend();
    backend.seed(note);
    const store = new NotesStore(backend);
    await store.loadNotes();

    for (const invalid of ["nul\0", "\ud800"]) {
      store.updateNote(note.id, { title: invalid });
      await store.waitForAll();
      const [record] = store.getSnapshot().notes;
      assert.equal(record.syncStatus, "error");
      assert.equal(record.error?.code, "VALIDATION_ERROR");
      assert.ok(record.error?.fieldErrors?.title?.length);
      assert.deepEqual(record.confirmed, note);
    }
    assert.deepEqual(backend.requests.map(({ method }) => method), ["GET"]);

    store.updateNote(note.id, { title: "Valid 🌱" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].confirmed?.title, "Valid 🌱");
    assert.deepEqual(backend.requests.map(({ method }) => method), ["GET", "PATCH"]);
  });
});

describe("HTTP DELETE adapter and NotesStore deletion & reconciliation", () => {
  const sampleNote: NoteDTO = {
    ...NOTE_DEFAULTS,
    id: "7777777a-1111-4111-8111-11111111111b",
    title: "To delete",
    content: "Original",
    zIndex: 1,
    createdAt: "2026-11-30T08:00:00.000Z",
    updatedAt: "2026-11-30T08:00:00.000Z",
  };

  it("sends DELETE /api/notes/:id without body, validates canonical UUID confirmation, and maps 410 NOTE_DELETED", async () => {
    const calls: Array<{ url: string; method: string; body: unknown; headers: HeadersInit | undefined }> = [];
    let nextStatus = 200;
    let nextBody: unknown = { data: { id: sampleNote.id } };
    let nextRawText: string | null = null;

    const api = createHttpNotesApi(async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: init?.body,
        headers: init?.headers,
      });
      assert.equal(init?.cache, "no-store");
      if (nextRawText !== null) {
        const text = nextRawText;
        nextRawText = null;
        return new Response(text, { status: nextStatus });
      }
      return Response.json(nextBody, { status: nextStatus });
    });

    // Accepts canonical lowercase confirmation for uppercase request ID and sends no body
    await api.deleteNote(sampleNote.id.toUpperCase());
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "DELETE");
    assert.equal(calls[0].url, `/api/notes/${encodeURIComponent(sampleNote.id.toUpperCase())}`);
    assert.equal(calls[0].body, undefined);
    assert.equal((calls[0].headers as Record<string, string>)["Content-Type"], undefined);

    // Rejects mismatched UUID, uppercase UUID, non-UUID, or missing envelope
    for (const bad of [
      {},
      { data: { id: "88888888-1111-4111-8111-111111111111" } },
      { data: { id: sampleNote.id.toUpperCase() } },
      { data: { id: "not-a-uuid" } },
    ]) {
      nextStatus = 200;
      nextBody = bad;
      await assert.rejects(() => api.deleteNote(sampleNote.id), { code: "INTERNAL_ERROR" });
    }

    // Only the application error and matching HTTP status confirm retirement.
    nextStatus = 410;
    nextBody = { error: { code: "NOTE_DELETED", message: "Already retired" } };
    await assert.rejects(
      () => api.updateNote(sampleNote.id, { title: "Late" }),
      (err: unknown) => {
        assert.ok(err instanceof NotesApiError);
        assert.equal(err.status, 410);
        assert.equal(err.code, "NOTE_DELETED");
        assert.equal(err.message, "Already retired");
        return true;
      }
    );

    nextStatus = 410;
    nextRawText = "Gone";
    await assert.rejects(
      () => api.createNote({ id: sampleNote.id }),
      (err: unknown) => {
        assert.ok(err instanceof NotesApiError);
        assert.equal(err.status, 410);
        assert.equal(err.code, "INTERNAL_ERROR");
        return true;
      }
    );
  });

  it("keeps a live note when DELETE reports an unconfirmed HTTP error", async () => {
    for (const response of [
      new Response("Endpoint unavailable", { status: 410 }),
      Response.json({ error: { code: "NOTE_DELETED" } }, { status: 500 }),
    ]) {
      const store = new NotesStore(createHttpNotesApi(async (_path, init) =>
        init?.method === "DELETE" ? response : Response.json({ data: [sampleNote] })
      ));
      await store.loadNotes();
      assert.equal(await store.deleteNote(sampleNote.id), false);
      const [record] = store.getSnapshot().notes;
      assert.equal(record?.note.id, sampleNote.id);
      assert.equal(record?.deleteStatus, "error");
    }
  });

  it("settles an acknowledged save and keeps any unsent edit retryable when deletion fails", async () => {
    for (const queuedEdit of [false, true]) {
      const backend = new ContractMockBackend();
      backend.seed(sampleNote);
      const store = new NotesStore(backend);
      await store.loadNotes();

      const update = Promise.withResolvers<void>();
      backend.setUpdateGate(() => update.promise);
      backend.setFailNextDelete(new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Temporary deletion failure",
      }));
      store.updateNote(sampleNote.id, { title: "Confirmed edit" });
      if (queuedEdit) store.updateNote(sampleNote.id, { content: "Queued content" });
      const deleting = store.deleteNote(sampleNote.id);
      update.resolve();

      assert.equal(await deleting, false);
      const [record] = store.getSnapshot().notes;
      assert.equal(record.deleteStatus, "error");
      assert.equal(record.confirmed?.title, "Confirmed edit");
      assert.equal(record.syncStatus, queuedEdit ? "error" : "saved");
      assert.equal(record.hasUnsavedChanges, queuedEdit);
      if (queuedEdit) {
        assert.equal(record.note.content, "Queued content");
        store.retryNote(sampleNote.id);
        await store.waitForAll();
        assert.equal(backend.notes.get(sampleNote.id)?.content, "Queued content");
        assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
      }
    }
  });

  it("removes a failed-PATCH persisted note on fresh refresh after remote deletion (reproduced defect fix)", async () => {
    const backend = new ContractMockBackend();
    backend.seed(sampleNote);
    const store = new NotesStore(backend);
    await store.loadNotes();

    backend.setFailNextUpdate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Offline",
      })
    );
    store.updateNote(sampleNote.id, { title: "Failed local edit" });
    await store.waitForAll();

    assert.equal(store.getSnapshot().notes.length, 1);
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(store.getSnapshot().notes[0].hasUnsavedChanges, true);

    // Remote client permanently deletes the row
    backend.removeRemotely(sampleNote.id);

    // Fresh refresh removes the note and supersedes its failed PATCH / retry state
    await store.loadNotes();
    assert.equal(store.getSnapshot().notes.length, 0);

    // Delayed draft flush or stale retry after retirement is ignored
    store.updateNote(sampleNote.id, { title: "Delayed flush" });
    store.retryNote(sampleNote.id);
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes.length, 0);
    assert.equal(backend.requests.filter((r) => r.method === "PATCH").length, 1);
  });

  it("suspends writes during pending delete, retains pending edits on failed delete, and removes only after confirmed retry", async () => {
    const backend = new ContractMockBackend();
    backend.seed(sampleNote);
    const confirmedDeletes: string[] = [];
    const store = new NotesStore(backend, {
      onConfirmedDelete: (id) => confirmedDeletes.push(id),
    });
    await store.loadNotes();

    // Queue a failed edit first
    backend.setFailNextUpdate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Save failed",
      })
    );
    store.updateNote(sampleNote.id, { title: "Unsaved edit before delete" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");

    // Gate DELETE and force it to fail
    let releaseDelete!: () => void;
    const deleteStarted = new Promise<void>((resolve) => {
      backend.setDeleteGate(
        () =>
          new Promise<void>((release) => {
            releaseDelete = release;
            resolve();
          })
      );
    });
    backend.setFailNextDelete(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Delete failed temporarily",
      })
    );

    const deletePromise = store.deleteNote(sampleNote.id);
    await deleteStarted;

    // While pending: card stays mounted, deleteStatus is "deleting", new writes/retries are suspended
    assert.equal(store.getSnapshot().notes.length, 1);
    assert.equal(store.getSnapshot().notes[0].deleteStatus, "deleting");
    assert.deepEqual(confirmedDeletes, []);
    store.updateNote(sampleNote.id, { title: "Should be suspended" });
    store.retryNote(sampleNote.id);
    assert.equal(store.getSnapshot().notes[0].note.title, "Unsaved edit before delete");

    // Release failed DELETE: card AND pending edit AND retry state remain intact
    releaseDelete();
    const firstResult = await deletePromise;
    assert.equal(firstResult, false);
    assert.deepEqual(confirmedDeletes, []);
    const afterFail = store.getSnapshot().notes[0];
    assert.equal(afterFail.deleteStatus, "error");
    assert.equal(afterFail.deleteError?.message, "Delete failed temporarily");
    assert.equal(afterFail.syncStatus, "error");
    assert.equal(afterFail.hasUnsavedChanges, true);
    assert.equal(afterFail.note.title, "Unsaved edit before delete");

    // Refresh while row still exists on server keeps the note and its queued edit intact
    await store.loadNotes();
    assert.equal(store.getSnapshot().notes.length, 1);
    assert.equal(store.getSnapshot().notes[0].note.title, "Unsaved edit before delete");
    assert.equal(store.getSnapshot().notes[0].deleteStatus, "error");

    // Retry delete succeeds -> removes entry and broadcasts confirmed deletion
    const retryResult = await store.retryDeleteNote(sampleNote.id);
    assert.equal(retryResult, true);
    assert.equal(store.getSnapshot().notes.length, 0);
    assert.deepEqual(confirmedDeletes, [sampleNote.id]);
    assert.equal(backend.notes.has(sampleNote.id), false);
    assert.equal(backend.retiredIds.has(sampleNote.id), true);
  });

  it("serializes delete behind an in-flight PATCH and handles ambiguous delete recovery on refresh", async () => {
    const backend = new ContractMockBackend();
    backend.seed(sampleNote);
    const store = new NotesStore(backend);
    await store.loadNotes();

    let releasePatch!: () => void;
    const patchStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releasePatch = release;
            resolve();
          })
      );
    });
    backend.setFailAfterDeleteCommit(
      new NotesApiError({
        status: 0,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Lost response after delete commit",
        isNetworkError: true,
      })
    );

    store.updateNote(sampleNote.id, { title: "In-flight edit" });
    await patchStarted;

    const deletePromise = store.deleteNote(sampleNote.id);
    assert.equal(store.getSnapshot().notes[0].deleteStatus, "deleting");
    releasePatch();
    const deleted = await deletePromise;

    // Delete committed on server, but response was lost -> card stays with error until refresh confirms absence
    assert.equal(deleted, false);
    assert.equal(backend.notes.has(sampleNote.id), false);
    assert.equal(store.getSnapshot().notes.length, 1);
    assert.equal(store.getSnapshot().notes[0].deleteStatus, "error");

    await store.loadNotes();
    assert.equal(store.getSnapshot().notes.length, 0);
  });

  it("retires an unconfirmed draft on NOTE_DELETED or cross-tab delete while preserving brand-new drafts on refresh", async () => {
    const backend = new ContractMockBackend();
    const draftA = "88888888-1111-4111-8111-111111111111";
    const draftB = "88888888-2222-4222-8222-222222222222";
    const store = new NotesStore(backend);
    await store.loadNotes();

    // Draft A fails initial POST (ambiguous or offline), must survive refresh
    backend.setFailNextCreate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Offline",
      })
    );
    store.createNote({ id: draftA, title: "Local draft A" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes.length, 1);
    assert.equal(store.getSnapshot().notes[0].isPersisted, false);

    await store.loadNotes();
    assert.equal(store.getSnapshot().notes.length, 1);
    assert.equal(store.getSnapshot().notes[0].note.id, draftA);

    // Storage retires draftA (simulating committed create deleted elsewhere) -> retry gets NOTE_DELETED and retires immediately
    backend.removeRemotely(draftA);
    store.retryNote(draftA);
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes.length, 0);

    // Draft B fails initial POST, then same-origin tab broadcasts confirmed delete -> retires immediately
    backend.setFailNextCreate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Offline",
      })
    );
    store.createNote({ id: draftB, title: "Local draft B" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes.length, 1);

    store.reconcileConfirmedDelete(draftB);
    assert.equal(store.getSnapshot().notes.length, 0);

    // Deleting an unconfirmed ambiguous draft still invokes storage.deleteNote to retire its UUID
    const draftC = "88888888-3333-4333-8333-333333333333";
    backend.setFailAfterCreateCommit(
      new NotesApiError({
        status: 0,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Lost create response",
        isNetworkError: true,
      })
    );
    store.createNote({ id: draftC, title: "Ambiguous draft C" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].isPersisted, false);
    assert.equal(backend.notes.has(draftC), true);

    assert.equal(await store.deleteNote(draftC), true);
    assert.equal(store.getSnapshot().notes.length, 0);
    assert.equal(backend.notes.has(draftC), false);
    assert.equal(backend.retiredIds.has(draftC), true);
  });

  it("prevents stale GET and late PATCH acknowledgements from resurrecting a deleted note, and allows deleting invalid drafts", async () => {
    const backend = new ContractMockBackend();
    backend.seed(sampleNote);
    const store = new NotesStore(backend);
    await store.loadNotes();

    // Start a stale GET before deletion
    let releaseStaleList!: () => void;
    const staleListStarted = new Promise<void>((resolve) => {
      backend.setListGate(
        () =>
          new Promise<void>((release) => {
            releaseStaleList = release;
            resolve();
          })
      );
    });
    const staleListPromise = store.loadNotes();
    await staleListStarted;

    // Start an in-flight PATCH on the same note, then reconcile a cross-tab confirmed delete
    let releaseLatePatch!: () => void;
    const latePatchStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releaseLatePatch = release;
            resolve();
          })
      );
    });
    store.updateNote(sampleNote.id, { title: "Late write" });
    await latePatchStarted;

    // Cross-tab delete arrives while BOTH GET and PATCH are in flight
    store.reconcileConfirmedDelete(sampleNote.id);
    assert.equal(store.getSnapshot().notes.length, 0);

    // Both stale GET and late PATCH resolve -> neither resurrects the note
    releaseLatePatch();
    await store.waitForAll();
    releaseStaleList();
    await staleListPromise;
    assert.equal(store.getSnapshot().notes.length, 0);

    // Note with client-side validation error (over-length title) is still deletable
    const invalidId = "99999999-1111-4111-8111-111111111111";
    backend.seed({ ...sampleNote, id: invalidId, zIndex: 5 });
    await store.loadNotes();
    store.updateNote(invalidId, { title: "x".repeat(NOTE_LIMITS.titleLength + 5) });
    assert.equal(store.getSnapshot().notes[0].error?.code, "VALIDATION_ERROR");

    assert.equal(await store.deleteNote(invalidId), true);
    assert.equal(store.getSnapshot().notes.length, 0);
    assert.equal(backend.retiredIds.has(invalidId), true);
  });
});

describe("Manual testing refinements Phase 1: autosave, validation, and legacy records", () => {
  const baseNote: NoteDTO = {
    ...NOTE_DEFAULTS,
    id: "aaaaaaaa-1111-4111-8111-111111111111",
    title: "Baseline",
    content: "Body",
    color: "yellow",
    status: "todo",
    x: 40,
    y: 40,
    zIndex: 1,
    createdAt: "2026-11-24T09:00:00.000Z",
    updatedAt: "2026-11-24T09:00:00.000Z",
  };

  it("allows partial updates on persisted notes with genuinely over-limit legacy fields without truncating them", async () => {
    const legacyTitle = "L".repeat(NOTE_LIMITS.titleLength + 15);
    let currentStored: NoteDTO = { ...baseNote, title: legacyTitle };
    const patches: UpdateNoteRequest[] = [];

    const store = new NotesStore({
      async listNotes() {
        return [currentStored];
      },
      async createNote() {
        throw new Error("unused");
      },
      async updateNote(_id, patch) {
        patches.push(patch);
        currentStored = { ...currentStored, ...patch };
        return currentStored;
      },
      async deleteNote() {},
    });

    await store.loadNotes();

    // Unrelated partial writes (color, status, position, content) all succeed while keeping legacyTitle intact
    store.updateNote(currentStored.id, { color: "sage" });
    await store.waitForAll();
    store.updateNote(currentStored.id, { status: "in_progress" });
    await store.waitForAll();
    store.moveNote(currentStored.id, 180, 220);
    await store.waitForAll();
    store.updateNote(currentStored.id, { content: "Updated body" });
    await store.waitForAll();

    const record = store.getSnapshot().notes[0];
    assert.equal(patches.length, 4);
    assert.equal(record.syncStatus, "saved");
    assert.equal(record.error, null);
    assert.equal(record.note.title, legacyTitle);
    assert.equal(record.note.color, "sage");
    assert.equal(record.note.content, "Updated body");

    // Editing the over-limit title itself to another over-limit value still triggers authoritative validation
    store.updateNote(currentStored.id, { title: "L".repeat(NOTE_LIMITS.titleLength + 5) });
    await store.waitForAll();
    const afterInvalid = store.getSnapshot().notes[0];
    assert.equal(patches.length, 4);
    assert.equal(afterInvalid.syncStatus, "error");
    assert.equal(afterInvalid.error?.code, "VALIDATION_ERROR");
    assert.equal(afterInvalid.error?.message.includes("<=120"), false);
  });

  it("accepts 120 astral emoji (240 UTF-16 code units) and rejects 121 emoji with safe copy", async () => {
    const emoji120 = "😀".repeat(120);
    const emoji121 = "😀".repeat(121);
    const patches: UpdateNoteRequest[] = [];

    const store = new NotesStore({
      async listNotes() {
        return [baseNote];
      },
      async createNote() {
        throw new Error("unused");
      },
      async updateNote(_id, patch) {
        patches.push(patch);
        return { ...baseNote, ...patch };
      },
      async deleteNote() {},
    });

    await store.loadNotes();
    store.updateNote(baseNote.id, { title: emoji120 });
    await store.waitForAll();
    assert.equal(patches.length, 1);
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
    assert.equal(store.getSnapshot().notes[0].note.title, emoji120);

    store.updateNote(baseNote.id, { title: emoji121 });
    await store.waitForAll();
    assert.equal(patches.length, 1);
    const invalid = store.getSnapshot().notes[0];
    assert.equal(invalid.syncStatus, "error");
    assert.equal(invalid.error?.code, "VALIDATION_ERROR");
    assert.equal(invalid.error?.message, "Title must be 120 characters or fewer.");
  });

  it("never lets an older held PATCH or create completion clear a newer invalid edit", async () => {
    let releasePatch!: () => void;
    const patchStatuses: Array<{ syncStatus: string; code: string | null }> = [];

    const store = new NotesStore({
      async listNotes() {
        return [baseNote];
      },
      async createNote() {
        throw new Error("unused");
      },
      async updateNote(_id, patch) {
        return new Promise<NoteDTO>((resolve) => {
          releasePatch = () => resolve({ ...baseNote, ...patch });
        });
      },
      async deleteNote() {},
    });

    await store.loadNotes();
    store.subscribe(() => {
      const n = store.getSnapshot().notes[0];
      if (n) {
        patchStatuses.push({ syncStatus: n.syncStatus, code: n.error?.code ?? null });
      }
    });

    store.updateNote(baseNote.id, { title: "Valid in-flight" });
    store.updateNote(baseNote.id, { title: "x".repeat(NOTE_LIMITS.titleLength + 1) });
    releasePatch();
    await store.waitForAll();

    // After the invalid edit arrived, no snapshot ever cleared it back to saving/saved
    const firstErrorIdx = patchStatuses.findIndex((s) => s.syncStatus === "error");
    assert.ok(firstErrorIdx >= 0);
    for (const later of patchStatuses.slice(firstErrorIdx)) {
      assert.equal(later.syncStatus, "error");
      assert.equal(later.code, "VALIDATION_ERROR");
    }

    // Same guarantee for held createNote completion followed by newer invalid edit
    let releaseCreate!: () => void;
    const createStatuses: Array<{ syncStatus: string; code: string | null }> = [];
    const store2 = new NotesStore({
      async listNotes() {
        return [];
      },
      async createNote(payload) {
        return new Promise<NoteDTO>((resolve) => {
          releaseCreate = () =>
            resolve({
              ...baseNote,
              id: payload.id,
              title: payload.title ?? "",
            });
        });
      },
      async updateNote() {
        throw new Error("should not PATCH invalid edit");
      },
      async deleteNote() {},
    });

    await store2.loadNotes();
    store2.subscribe(() => {
      const n = store2.getSnapshot().notes[0];
      if (n) {
        createStatuses.push({ syncStatus: n.syncStatus, code: n.error?.code ?? null });
      }
    });

    const createdId = store2.createNote({ title: "Created valid" });
    store2.updateNote(createdId, { title: "y".repeat(NOTE_LIMITS.titleLength + 2) });
    releaseCreate();
    await store2.waitForAll();

    const firstCreateErrIdx = createStatuses.findIndex((s) => s.syncStatus === "error");
    assert.ok(firstCreateErrIdx >= 0);
    for (const later of createStatuses.slice(firstCreateErrIdx)) {
      assert.equal(later.syncStatus, "error");
      assert.equal(later.code, "VALIDATION_ERROR");
    }
  });

  it("treats obsolete validation failures separately from real unresolved persistence failures", async () => {
    // 1. Obsolete PATCH validation failure: newer valid edit on failed field flushes automatically
    let rejectValidation!: () => void;
    const sentTitles: string[] = [];
    const store1 = new NotesStore({
      async listNotes() {
        return [baseNote];
      },
      async createNote() {
        throw new Error("unused");
      },
      async updateNote(_id, patch) {
        sentTitles.push(patch.title ?? "");
        if (sentTitles.length === 1) {
          return new Promise<NoteDTO>((_resolve, reject) => {
            rejectValidation = () =>
              reject(
                new NotesStorageError("Server validation", "VALIDATION_ERROR", {
                  title: ["Too big: expected string to have <=120 characters"],
                })
              );
          });
        }
        return { ...baseNote, ...patch };
      },
      async deleteNote() {},
    });

    await store1.loadNotes();
    store1.updateNote(baseNote.id, { title: "bad-on-server" });
    store1.updateNote(baseNote.id, { title: "Fixed valid title" });
    rejectValidation();
    await store1.waitForAll();

    assert.deepEqual(sentTitles, ["bad-on-server", "Fixed valid title"]);
    assert.equal(store1.getSnapshot().notes[0].syncStatus, "saved");
    assert.equal(store1.getSnapshot().notes[0].error, null);

    // 2. Non-obsolete validation failure: unrelated color edit does NOT clear title validation failure
    let rejectUnrelated!: () => void;
    let patchCalls2 = 0;
    const store2 = new NotesStore({
      async listNotes() {
        return [baseNote];
      },
      async createNote() {
        throw new Error("unused");
      },
      async updateNote(_id, patch) {
        patchCalls2 += 1;
        if (patchCalls2 === 1) {
          return new Promise<NoteDTO>((_resolve, reject) => {
            rejectUnrelated = () =>
              reject(
                new NotesStorageError("Server validation", "VALIDATION_ERROR", {
                  title: ["Too big: expected string to have <=120 characters"],
                })
              );
          });
        }
        return { ...baseNote, ...patch };
      },
      async deleteNote() {},
    });

    await store2.loadNotes();
    store2.updateNote(baseNote.id, { title: "still-bad" });
    store2.updateNote(baseNote.id, { color: "peach" });
    rejectUnrelated();
    await store2.waitForAll();

    assert.equal(patchCalls2, 1);
    assert.equal(store2.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(store2.getSnapshot().notes[0].error?.code, "VALIDATION_ERROR");

    // 3. Real unresolved persistence failure (network/storage) is NEVER swallowed by a newer valid edit
    let rejectNetwork!: () => void;
    const receivedPatches: UpdateNoteRequest[] = [];
    const store3 = new NotesStore({
      async listNotes() {
        return [baseNote];
      },
      async createNote() {
        throw new Error("unused");
      },
      async updateNote(_id, patch) {
        receivedPatches.push(patch);
        if (receivedPatches.length === 1) {
          return new Promise<NoteDTO>((_resolve, reject) => {
            rejectNetwork = () =>
              reject(
                new NotesApiError({
                  status: 0,
                  code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
                  message: "Unable to reach the notes service. Check your connection and try again.",
                  isNetworkError: true,
                })
              );
          });
        }
        return { ...baseNote, ...patch };
      },
      async deleteNote() {},
    });

    await store3.loadNotes();
    store3.updateNote(baseNote.id, { title: "Title edit" });
    store3.updateNote(baseNote.id, { content: "Newer body edit" });
    rejectNetwork();
    await store3.waitForAll();

    const failedRecord = store3.getSnapshot().notes[0];
    assert.equal(receivedPatches.length, 1);
    assert.equal(failedRecord.syncStatus, "error");
    assert.equal(failedRecord.error?.code, "STORAGE_UNAVAILABLE");
    assert.equal(failedRecord.error?.isNetworkError, true);

    // Explicit retry sends BOTH the failed title and the newer body edit
    store3.retryNote(baseNote.id);
    await store3.waitForAll();
    assert.equal(receivedPatches.length, 2);
    assert.deepEqual(receivedPatches[1], {
      title: "Title edit",
      content: "Newer body edit",
    });
    assert.equal(store3.getSnapshot().notes[0].syncStatus, "saved");
  });

  it("retains mixed field-specific and unscoped validation failures after an edit", async () => {
    const first = Promise.withResolvers<NoteDTO>();
    let attempts = 0;
    const store = new NotesStore({
      listNotes: async () => [baseNote],
      createNote: async () => { throw new Error("unused"); },
      updateNote: async (_id, patch) => {
        attempts += 1;
        return attempts === 1 ? first.promise : { ...baseNote, ...patch };
      },
      deleteNote: async () => {},
    });

    await store.loadNotes();
    store.updateNote(baseNote.id, { title: "First title" });
    store.updateNote(baseNote.id, { title: "New title" });
    first.reject(new NotesStorageError("Validation error", "VALIDATION_ERROR", {
      title: ["Unknown title problem"],
      _: ["Unknown request problem"],
    }));
    await store.waitForAll();

    assert.equal(attempts, 1);
    const record = store.getSnapshot().notes[0];
    assert.equal(record.syncStatus, "error");
    assert.equal(record.note.title, "New title");
    assert.equal(record.hasUnsavedChanges, true);
    store.retryNote(baseNote.id);
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
  });

  it("retries obsolete createNote validation failure automatically with the same UUID once fixed", async () => {
    let rejectCreate!: () => void;
    const createPayloads: CreateNoteRequest[] = [];
    const store = new NotesStore({
      async listNotes() {
        return [];
      },
      async createNote(payload) {
        createPayloads.push(payload);
        if (createPayloads.length === 1) {
          return new Promise<NoteDTO>((_resolve, reject) => {
            rejectCreate = () =>
              reject(
                new NotesStorageError("Invalid title", "VALIDATION_ERROR", {
                  title: ["Too big"],
                })
              );
          });
        }
        return {
          ...baseNote,
          id: payload.id,
          title: payload.title ?? "",
          content: payload.content ?? "",
        };
      },
      async updateNote() {
        throw new Error("unused");
      },
      async deleteNote() {},
    });

    await store.loadNotes();
    const id = store.createNote({ title: "bad-initial" });
    store.updateNote(id, { title: "Fixed initial" });
    rejectCreate();
    await store.waitForAll();

    assert.equal(createPayloads.length, 2);
    assert.equal(createPayloads[0].id, id);
    assert.equal(createPayloads[1].id, id);
    assert.equal(createPayloads[1].title, "Fixed initial");
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
  });
});

describe("Milestone 1: optional task status, task priority, and calendar date", () => {
  it("creates plain notes by default (status/priority/date all null) and supports adding/clearing metadata", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend, {
      generateId: () => "77777777-1111-4111-8111-111111111111",
    });

    await store.loadNotes();
    const id = store.createNote({ color: "yellow", x: 100, y: 120 });

    // Immediate optimistic plain-note defaults
    const optimistic = store.getSnapshot().notes[0].note;
    assert.equal(optimistic.status, null);
    assert.equal(optimistic.priority, null);
    assert.equal(optimistic.date, null);

    await store.waitForAll();
    const persisted = backend.notes.get(id)!;
    assert.equal(persisted.status, null);
    assert.equal(persisted.priority, null);
    assert.equal(persisted.date, null);

    // Date works on a plain note without status
    store.updateNote(id, { date: "2026-12-27" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].note.date, "2026-12-27");
    assert.equal(backend.notes.get(id)?.date, "2026-12-27");

    // Add task status + priority together
    store.updateNote(id, { status: "todo", priority: "high" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].note.status, "todo");
    assert.equal(store.getSnapshot().notes[0].note.priority, "high");
    assert.equal(backend.notes.get(id)?.status, "todo");
    assert.equal(backend.notes.get(id)?.priority, "high");

    // Removing task status automatically clears priority optimistically and in storage, while preserving date
    store.updateNote(id, { status: null });
    assert.equal(store.getSnapshot().notes[0].note.status, null);
    assert.equal(store.getSnapshot().notes[0].note.priority, null);
    assert.equal(store.getSnapshot().notes[0].note.date, "2026-12-27");
    await store.waitForAll();
    assert.equal(backend.notes.get(id)?.status, null);
    assert.equal(backend.notes.get(id)?.priority, null);
    assert.equal(backend.notes.get(id)?.date, "2026-12-27");

    // Clearing calendar date with explicit null
    store.updateNote(id, { date: null });
    assert.equal(store.getSnapshot().notes[0].note.date, null);
    await store.waitForAll();
    assert.equal(backend.notes.get(id)?.date, null);
  });

  it("handles concurrent in-flight patches with explicit null clears and status-removal priority invariant", async () => {
    const backend = new ContractMockBackend();
    const noteId = "77777777-2222-4222-8222-222222222222";
    backend.seed({
      id: noteId,
      title: "Task note",
      content: "",
      color: "peach",
      status: "todo",
      priority: "medium",
      date: "2026-12-27",
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 40,
      y: 40,
      zIndex: 1,
      createdAt: "2026-11-24T09:00:00.000Z",
      updatedAt: "2026-11-24T09:00:00.000Z",
    });

    const store = new NotesStore(backend);
    await store.loadNotes();

    let releaseFirstPatch!: () => void;
    const firstPatchStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releaseFirstPatch = release;
            resolve();
          })
      );
    });

    // First PATCH is in-flight changing priority to "high"
    store.updateNote(noteId, { priority: "high" });
    await firstPatchStarted;

    // While in flight: queue date set -> date clear (explicit null), then priority change, then status removal
    store.updateNote(noteId, { date: "2027-01-15" });
    store.updateNote(noteId, { date: null });
    store.updateNote(noteId, { priority: "low" });
    store.updateNote(noteId, { status: null });

    // Local optimistic state reflects latest intent immediately
    const mid = store.getSnapshot().notes[0].note;
    assert.equal(mid.status, null);
    assert.equal(mid.priority, null);
    assert.equal(mid.date, null);

    releaseFirstPatch();
    await store.waitForAll();

    const finalNote = store.getSnapshot().notes[0];
    assert.equal(finalNote.syncStatus, "saved");
    assert.equal(finalNote.note.status, null);
    assert.equal(finalNote.note.priority, null);
    assert.equal(finalNote.note.date, null);
    assert.equal(backend.notes.get(noteId)?.status, null);
    assert.equal(backend.notes.get(noteId)?.priority, null);
    assert.equal(backend.notes.get(noteId)?.date, null);

    const patches = backend.requests.filter((r) => r.method === "PATCH");
    assert.equal(patches.length, 2);
    assert.deepEqual(patches[1].payload, {
      date: null,
      priority: null,
      status: null,
    });
  });

  it("blocks invalid priority-without-status and invalid calendar dates with safe validation errors", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend, {
      generateId: () => "77777777-3333-4333-8333-333333333333",
    });

    await store.loadNotes();
    const id = store.createNote({ title: "Plain note" });
    await store.waitForAll();

    const patchesBefore = backend.requests.filter((r) => r.method === "PATCH").length;

    // Attempting to set priority on a plain note fails validation locally without hitting storage
    store.updateNote(id, { priority: "high" });
    await store.waitForAll();
    assert.equal(backend.requests.filter((r) => r.method === "PATCH").length, patchesBefore);
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(store.getSnapshot().notes[0].error?.code, "VALIDATION_ERROR");
    assert.equal(
      store.getSnapshot().notes[0].error?.message,
      "Add a task status before setting priority."
    );

    // Adding task status resolves the queued priority and persists both cleanly
    store.updateNote(id, { status: "in_progress" });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
    assert.equal(store.getSnapshot().notes[0].note.status, "in_progress");
    assert.equal(store.getSnapshot().notes[0].note.priority, "high");
    assert.equal(backend.notes.get(id)?.status, "in_progress");
    assert.equal(backend.notes.get(id)?.priority, "high");

    // Explicit conflicting patch { status: null, priority: "high" } is rejected
    const patchesAfterValid = backend.requests.filter((r) => r.method === "PATCH").length;
    store.updateNote(id, { status: null, priority: "high" });
    await store.waitForAll();
    assert.equal(backend.requests.filter((r) => r.method === "PATCH").length, patchesAfterValid);
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(
      store.getSnapshot().notes[0].error?.message,
      "Add a task status before setting priority."
    );

    // Invalid calendar date on createNote is rejected with safe copy
    const badDateStore = new NotesStore(backend, {
      generateId: () => "77777777-4444-4444-8444-444444444444",
    });
    await badDateStore.loadNotes();
    badDateStore.createNote({ title: "Bad date", date: "2026-02-30" });
    await badDateStore.waitForAll();
    const badDateRecord = badDateStore.getSnapshot().notes.find(
      (r) => r.note.id === "77777777-4444-4444-8444-444444444444"
    )!;
    assert.equal(badDateRecord.syncStatus, "error");
    assert.equal(badDateRecord.error?.message, "Enter a valid calendar date.");
  });

  it("formats canonical YYYY-MM-DD calendar dates without timezone shift and resolves Asia/Manila today", () => {
    assert.equal(formatCalendarDate("2026-12-27"), "Dec 27, 2026");
    assert.equal(formatCalendarDate("2026-01-01"), "Jan 1, 2026");
    assert.equal(formatCalendarDate("2024-02-29"), "Feb 29, 2024");
    assert.equal(formatCalendarDate("2025-02-29"), "");
    assert.equal(formatCalendarDate("not-a-date"), "");

    // 2026-12-27T17:30:00.000Z is 2026-12-28 01:30 in Asia/Manila (UTC+8)
    assert.equal(
      getTodayManilaDate(new Date("2026-12-27T17:30:00.000Z")),
      "2026-12-28"
    );
    // 2026-12-27T15:59:59.000Z is still 2026-12-27 23:59 in Asia/Manila
    assert.equal(
      getTodayManilaDate(new Date("2026-12-27T15:59:59.000Z")),
      "2026-12-27"
    );
  });

  it("supports checklist create/update, deep equality on background refresh, validation, and concurrent field-level LWW", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend, {
      generateId: () => "88888888-1111-4111-8111-111111111111",
    });

    await store.loadNotes();

    const item1 = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      text: "Review mobile layout",
      checked: false,
    };
    const item2 = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      text: "Share preview link",
      checked: false,
    };

    const id = store.createNote({
      title: "Website refresh",
      status: "in_progress",
      checklist: [item1, item2],
    });
    await store.waitForAll();

    const saved = store.getSnapshot().notes[0];
    assert.equal(saved.syncStatus, "saved");
    assert.deepEqual(saved.note.checklist, [item1, item2]);
    assert.equal(saved.note.status, "in_progress");

    // Background refresh with identical checklist preserves "saved" status (deep equality, not ===)
    await store.loadNotes({ background: true });
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");

    // Toggling a checklist item while a concurrent title PATCH is in flight preserves BOTH edits (field-level LWW)
    let releaseTitlePatch!: () => void;
    const titlePatchStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releaseTitlePatch = release;
            resolve();
          })
      );
    });

    store.updateNote(id, { title: "Website refresh v2" });
    await titlePatchStarted;

    const toggledChecklist = [
      { ...item1, checked: true },
      { ...item2, checked: true },
    ];
    store.updateNote(id, { checklist: toggledChecklist });

    // Local optimistic state immediately reflects both title and checklist, without touching status
    const mid = store.getSnapshot().notes[0].note;
    assert.equal(mid.title, "Website refresh v2");
    assert.deepEqual(mid.checklist, toggledChecklist);
    assert.equal(mid.status, "in_progress");

    releaseTitlePatch();
    await store.waitForAll();

    const finalRecord = store.getSnapshot().notes[0];
    assert.equal(finalRecord.syncStatus, "saved");
    assert.equal(finalRecord.note.title, "Website refresh v2");
    assert.deepEqual(finalRecord.note.checklist, toggledChecklist);
    assert.equal(finalRecord.note.status, "in_progress");
    assert.deepEqual(backend.notes.get(id)?.checklist, toggledChecklist);

    // Invalid checklist item (blank text) fails validation locally with safe copy
    const patchesBefore = backend.requests.filter((r) => r.method === "PATCH").length;
    store.updateNote(id, {
      checklist: [{ id: item1.id, text: "   ", checked: false }],
    });
    await store.waitForAll();
    assert.equal(backend.requests.filter((r) => r.method === "PATCH").length, patchesBefore);
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(
      store.getSnapshot().notes[0].error?.message,
      "Check your checklist items (up to 50 non-empty items, 200 characters each)."
    );
  });

  it("supports Milestone 4 card size (width, height, isMinimized) lifecycle, explicit null resets, LWW concurrency, validation, and retry", async () => {
    const backend = new ContractMockBackend();
    const store = new NotesStore(backend, {
      generateId: () => "99999999-1111-4111-8111-111111111111",
    });

    await store.loadNotes();
    const id = store.createNote({
      title: "Resizable note",
      width: 420,
      height: 340,
      isMinimized: false,
      x: 120,
      y: 140,
    });
    await store.waitForAll();

    const created = store.getSnapshot().notes[0];
    assert.equal(created.syncStatus, "saved");
    assert.equal(created.note.width, 420);
    assert.equal(created.note.height, 340);
    assert.equal(created.note.isMinimized, false);

    // Background refresh keeps "saved" when size and minimized state match confirmed
    await store.loadNotes({ background: true });
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");

    // Concurrent in-flight PATCHes: resize + minimize queued while title PATCH is in flight,
    // followed by explicit null reset of width/height
    let releaseFirstPatch!: () => void;
    const firstPatchStarted = new Promise<void>((resolve) => {
      backend.setUpdateGate(
        () =>
          new Promise<void>((release) => {
            releaseFirstPatch = release;
            resolve();
          })
      );
    });

    store.updateNote(id, { title: "Updated while resizing" });
    await firstPatchStarted;

    store.updateNote(id, { width: 520, height: 480 });
    store.updateNote(id, { isMinimized: true });

    const optimistic = store.getSnapshot().notes[0].note;
    assert.equal(optimistic.title, "Updated while resizing");
    assert.equal(optimistic.width, 520);
    assert.equal(optimistic.height, 480);
    assert.equal(optimistic.isMinimized, true);

    releaseFirstPatch();
    await store.waitForAll();

    const afterConcurrent = store.getSnapshot().notes[0];
    assert.equal(afterConcurrent.syncStatus, "saved");
    assert.equal(afterConcurrent.note.title, "Updated while resizing");
    assert.equal(afterConcurrent.note.width, 520);
    assert.equal(afterConcurrent.note.height, 480);
    assert.equal(afterConcurrent.note.isMinimized, true);
    assert.equal(backend.notes.get(id)?.width, 520);
    assert.equal(backend.notes.get(id)?.height, 480);
    assert.equal(backend.notes.get(id)?.isMinimized, true);

    // Explicit null reset ({ width: null, height: null }) clears custom size cleanly
    store.updateNote(id, { width: null, height: null, isMinimized: false });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
    assert.equal(store.getSnapshot().notes[0].note.width, null);
    assert.equal(store.getSnapshot().notes[0].note.height, null);
    assert.equal(store.getSnapshot().notes[0].note.isMinimized, false);
    assert.equal(backend.notes.get(id)?.width, null);
    assert.equal(backend.notes.get(id)?.height, null);
    assert.equal(backend.notes.get(id)?.isMinimized, false);

    // Out-of-range width and height fail validation locally without hitting storage
    const patchesBeforeInvalid = backend.requests.filter((r) => r.method === "PATCH").length;
    store.updateNote(id, { width: NOTE_LIMITS.widthMin - 1 });
    await store.waitForAll();
    assert.equal(
      backend.requests.filter((r) => r.method === "PATCH").length,
      patchesBeforeInvalid
    );
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(
      store.getSnapshot().notes[0].error?.message,
      "Note width must be between 220 and 680 px."
    );

    // Fixing width back to valid and sending invalid height reports height validation copy
    store.updateNote(id, { width: 320, height: NOTE_LIMITS.heightMax + 1 });
    await store.waitForAll();
    assert.equal(
      backend.requests.filter((r) => r.method === "PATCH").length,
      patchesBeforeInvalid
    );
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(
      store.getSnapshot().notes[0].error?.message,
      "Note height must be between 160 and 720 px."
    );

    // Transient storage failure on valid resize retains pending size and succeeds on retry
    backend.setFailNextUpdate(
      new NotesApiError({
        status: 503,
        code: NOTE_ERROR_CODES.DATABASE_UNAVAILABLE,
        message: "Temporary storage failure",
      })
    );
    store.updateNote(id, { width: 360, height: 300 });
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].syncStatus, "error");
    assert.equal(store.getSnapshot().notes[0].note.width, 360);
    assert.equal(store.getSnapshot().notes[0].note.height, 300);

    store.retryNote(id);
    await store.waitForAll();
    assert.equal(store.getSnapshot().notes[0].syncStatus, "saved");
    assert.equal(backend.notes.get(id)?.width, 360);
    assert.equal(backend.notes.get(id)?.height, 300);

    // Fresh store reload preserves custom width, height, and minimized state
    store.updateNote(id, { isMinimized: true });
    await store.waitForAll();
    const reloaded = new NotesStore(backend);
    await reloaded.loadNotes();
    assert.equal(reloaded.getSnapshot().notes[0].note.width, 360);
    assert.equal(reloaded.getSnapshot().notes[0].note.height, 300);
    assert.equal(reloaded.getSnapshot().notes[0].note.isMinimized, true);
  });

  it("removeMovedNote removes without retiring UUID, blocks stale overlapping loadNotes, and allows clean Undo / move-back reconciliation", async () => {
    const movedNote: NoteDTO = {
      id: "aaaaaaaa-1111-4111-8111-111111111111",
      title: "Local dev commands",
      content: "pnpm dev\npnpm lint\n#dev",
      color: "lavender",
      status: null,
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 2048,
      y: 2048,
      zIndex: 1,
      createdAt: "2026-12-27T00:00:00.000Z",
      updatedAt: "2026-12-27T00:00:00.000Z",
    };
    const backend = new ContractMockBackend();
    backend.seed(movedNote);
    const store = new NotesStore(backend);
    await store.loadNotes();
    store.setActiveNote(movedNote.id);
    assert.equal(store.getSnapshot().notes.length, 1);
    assert.equal(store.getSnapshot().activeNoteId, movedNote.id);

    // Start a loadNotes that still sees movedNote on the backend before move commits
    let releaseStaleList!: () => void;
    const staleListStarted = new Promise<void>((resolve) => {
      backend.setListGate(
        () =>
          new Promise<void>((release) => {
            releaseStaleList = release;
            resolve();
          })
      );
    });
    const staleLoadPromise = store.loadNotes({ background: true });
    await staleListStarted;

    // Move completes while stale GET is in flight
    backend.notes.delete(movedNote.id);
    store.removeMovedNote(movedNote.id.toUpperCase());
    assert.equal(store.getSnapshot().notes.length, 0);
    assert.equal(store.getSnapshot().activeNoteId, null);

    // Stale GET resolves (returning pre-move snapshot) -> must NOT resurrect moved note
    releaseStaleList();
    await staleLoadPromise;
    assert.equal(store.getSnapshot().notes.length, 0);

    // Undo / Move back restores the exact same UUID on backend -> fresh loadNotes brings it right back!
    backend.seed(movedNote);
    await store.loadNotes({ background: true });
    assert.equal(store.getSnapshot().notes.length, 1);
    assert.equal(store.getSnapshot().notes[0].note.id, movedNote.id);
    assert.equal(store.getSnapshot().notes[0].note.title, movedNote.title);

    // Another tab observing the note disappear on background refresh can ALSO reconcile when Undo restores it
    const peerStore = new NotesStore(backend);
    await peerStore.loadNotes();
    assert.equal(peerStore.getSnapshot().notes.length, 1);

    backend.notes.delete(movedNote.id);
    await peerStore.loadNotes({ background: true });
    assert.equal(peerStore.getSnapshot().notes.length, 0);

    backend.seed(movedNote);
    await peerStore.loadNotes({ background: true });
    assert.equal(peerStore.getSnapshot().notes.length, 1);
    assert.equal(peerStore.getSnapshot().notes[0].note.id, movedNote.id);
  });

  it("superseded loadNotes awaits the newer active load so callers always observe an applied snapshot", async () => {
    const backend = new ContractMockBackend();
    const noteId = "77777777-2222-4222-8222-222222222222";
    backend.seed({
      id: noteId,
      title: "Moved note",
      content: "",
      color: "yellow",
      status: null,
      priority: null,
      date: null,
      checklist: [],
      width: null,
      height: null,
      isMinimized: false,
      x: 100,
      y: 100,
      zIndex: 1,
      createdAt: "2026-12-29T00:00:00.000Z",
      updatedAt: "2026-12-29T00:00:00.000Z",
    });

    const store = new NotesStore(backend);
    await store.loadNotes();
    assert.equal(store.getSnapshot().notes.length, 1);

    // Move removes note from backend storage
    backend.notes.delete(noteId);

    // Hold load #1 and supersede it with held load #2
    let releaseLoad1!: () => void;
    let releaseLoad2!: () => void;
    const load1Started = new Promise<void>((resolve) => {
      backend.setListGate(() => {
        resolve();
        return new Promise<void>((r) => {
          releaseLoad1 = r;
        });
      });
    });

    let load1Resolved = false;
    const load1Promise = store.loadNotes({ background: true }).then(() => {
      load1Resolved = true;
    });
    await load1Started;

    const load2Started = new Promise<void>((resolve) => {
      backend.setListGate(() => {
        resolve();
        return new Promise<void>((r) => {
          releaseLoad2 = r;
        });
      });
    });
    const load2Promise = store.loadNotes({ background: true });
    await load2Started;

    // Releasing superseded load #1 MUST NOT resolve load1Promise while load #2 is still applying
    releaseLoad1();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(load1Resolved, false);
    assert.equal(store.getSnapshot().notes.length, 1);

    // Once load #2 resolves and applies the fresh snapshot, BOTH promises settle with the updated snapshot
    releaseLoad2();
    await Promise.all([load1Promise, load2Promise]);
    assert.equal(load1Resolved, true);
    assert.equal(store.getSnapshot().notes.length, 0);
  });
});
