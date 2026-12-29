import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { NotesBackupV4 } from "../../lib/contracts/notes-backup";
import type { NoteDTO } from "../../lib/contracts/notes";
import {
  BackupDownloadUrlRegistry,
  createBackupFilename,
  describeDownloadStarted,
  describePreviewOutcome,
  describeRestoreSuccess,
  formatBackupByteSize,
  formatBackupConflict,
  formatManilaBackupDate,
  normalizeBackupError,
  serializeBackupForDownload,
  summarizeBackupConflicts,
} from "./notes-backup-flow";

const MAX_BYTES = 16 * 1024 * 1024;

const sampleNote: NoteDTO = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Sprint checklist",
  content: "Verify backup export",
  color: "yellow",
  status: "todo",
  priority: "medium",
  date: "2026-12-27",
  checklist: [],
  width: 360,
  height: 280,
  isMinimized: false,
  x: 100,
  y: 120,
  zIndex: 1,
  createdAt: "2026-11-28T08:00:00.000Z",
  updatedAt: "2026-11-28T08:00:00.000Z",
};

describe("notes-backup-flow serialization and download lifecycle", () => {
  it("serializes backups with compact JSON and Asia/Manila calendar date filename", () => {
    const doc: NotesBackupV4 = {
      format: "note-it-backup",
      version: 4,
      notes: [sampleNote],
    };
    // 2026-11-28T17:30:00.000Z is 2026-11-29 in Asia/Manila (UTC+8)
    const utcEvening = new Date("2026-11-28T17:30:00.000Z");
    assert.equal(formatManilaBackupDate(utcEvening), "2026-11-29");
    assert.equal(createBackupFilename(utcEvening), "note-it-backup-2026-11-29.json");

    const result = serializeBackupForDownload(doc, { now: utcEvening, maxBytes: MAX_BYTES });
    assert.equal(result.ok, true);
    assert.equal(result.download.json, JSON.stringify(doc));
    assert.equal(result.download.json.includes("\n"), false);
    assert.equal(
      result.download.byteLength,
      new TextEncoder().encode(result.download.json).byteLength
    );
    assert.equal(result.download.noteCount, 1);
    assert.equal(result.download.filename, "note-it-backup-2026-11-29.json");
  });

  it("refuses to report an export exceeding 16 MiB UTF-8 bytes as downloadable", () => {
    const chunk = "é".repeat(1024); // 2 UTF-8 bytes per char = 2 KiB
    const notes: NoteDTO[] = [];
    for (let i = 0; i < 8600; i += 1) {
      notes.push({
        ...sampleNote,
        id: `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
        content: chunk,
        zIndex: i + 1,
      });
    }
    const oversized: NotesBackupV4 = {
      format: "note-it-backup",
      version: 4,
      notes,
    };

    assert.ok(new TextEncoder().encode(JSON.stringify(oversized)).byteLength > MAX_BYTES);
    const result = serializeBackupForDownload(oversized, { maxBytes: MAX_BYTES });
    assert.equal(result.ok, false);
    assert.equal(result.code, "BACKUP_TOO_LARGE");
  });

  it("rejects malformed export payloads before creating a download", () => {
    const result = serializeBackupForDownload({
      format: "other" as "note-it-backup",
      version: 4,
      notes: [],
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, "INVALID_BACKUP");
  });

  it("tracks and revokes created download URLs on timer completion and unmount cleanup", () => {
    const created: string[] = [];
    const revoked: string[] = [];
    const scheduled: Array<() => void> = [];
    let counter = 0;

    const registry = new BackupDownloadUrlRegistry({
      createObjectURL: () => {
        const url = `blob:note-it/${++counter}`;
        created.push(url);
        return url;
      },
      revokeObjectURL: (url) => {
        revoked.push(url);
      },
      setTimeoutFn: (fn) => {
        scheduled.push(fn);
        return scheduled.length as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimeoutFn: () => {},
    });

    const url1 = registry.createAndScheduleRevoke(new Blob(["{}"], { type: "application/json" }));
    const url2 = registry.createAndScheduleRevoke(new Blob(["{}"], { type: "application/json" }));
    assert.equal(registry.activeCount, 2);
    assert.deepEqual(created, [url1, url2]);

    // Timer fires for first URL
    scheduled[0]();
    assert.deepEqual(revoked, [url1]);
    assert.equal(registry.activeCount, 1);

    // Unmount revokes remaining URLs once without double-revoking url1
    registry.revokeAll();
    assert.deepEqual(revoked, [url1, url2]);
    assert.equal(registry.activeCount, 0);
  });
});

describe("notes-backup-flow conflicts, errors, and copy helpers", () => {
  it("summarizes and formats ID and stacking conflicts with existing note context", () => {
    const existingById = new Map<string, NoteDTO>([
      [sampleNote.id, sampleNote],
      [
        "22222222-2222-4222-8222-222222222222",
        { ...sampleNote, id: "22222222-2222-4222-8222-222222222222", title: "", zIndex: 4 },
      ],
    ]);

    const conflicts = [
      { type: "id" as const, id: sampleNote.id },
      {
        type: "stacking" as const,
        id: "33333333-3333-4333-8333-333333333333",
        zIndex: 4,
        existingId: "22222222-2222-4222-8222-222222222222",
      },
    ];

    assert.deepEqual(summarizeBackupConflicts(conflicts), {
      total: 2,
      idCount: 1,
      stackingCount: 1,
    });

    const formattedId = formatBackupConflict(conflicts[0], existingById);
    assert.equal(formattedId.badge, "ID conflict");
    assert.match(formattedId.summary, /Sprint checklist/);
    assert.deepEqual(formattedId.details, [`Note ID: ${sampleNote.id}`]);

    const reservedId = "44444444-4444-4444-8444-444444444444";
    const formattedReservedId = formatBackupConflict(
      { type: "id", id: reservedId },
      existingById
    );
    assert.equal(formattedReservedId.badge, "ID conflict");
    assert.match(formattedReservedId.summary, /saved note/i);
    assert.match(formattedReservedId.summary, /permanently reserved|deleted/i);
    assert.deepEqual(formattedReservedId.details, [`Note ID: ${reservedId}`]);

    const formattedStack = formatBackupConflict(conflicts[1], existingById);
    assert.equal(formattedStack.badge, "Stacking conflict");
    assert.match(formattedStack.summary, /#4/);
    assert.match(formattedStack.summary, /Untitled note/);
    assert.equal(formattedStack.details.length, 2);
  });

  it("normalizes backup error codes with truthful retryability", () => {
    const unavailableErr = Object.assign(new Error("IndexedDB is locked."), {
      name: "NotesBackupError",
      code: "STORAGE_UNAVAILABLE",
    });
    const unavailable = normalizeBackupError(unavailableErr, "preview");
    assert.equal(unavailable.code, "STORAGE_UNAVAILABLE");
    assert.equal(unavailable.canRetry, true);
    assert.equal(unavailable.message, "IndexedDB is locked.");

    const unsupportedErr = Object.assign(new Error("Version 9 is not supported."), {
      name: "NotesBackupError",
      code: "UNSUPPORTED_VERSION",
    });
    const unsupported = normalizeBackupError(unsupportedErr, "preview");
    assert.equal(unsupported.code, "UNSUPPORTED_VERSION");
    assert.equal(unsupported.canRetry, false);

    const readFailure = normalizeBackupError(new Error("Disk unreadable"), "read");
    assert.equal(readFailure.canRetry, false);
  });

  it("formats preview, restore, export, and byte-size messages accurately", () => {
    assert.equal(formatBackupByteSize(512), "512 B");
    assert.equal(formatBackupByteSize(2048), "2.0 KB");
    assert.equal(formatBackupByteSize(1.5 * 1024 * 1024), "1.50 MB");

    assert.match(
      describePreviewOutcome({ total: 0, added: 0, unchanged: 0, conflicts: [] }),
      /0 notes/
    );
    assert.match(
      describePreviewOutcome({ total: 2, added: 0, unchanged: 2, conflicts: [] }),
      /already match/
    );
    assert.match(
      describePreviewOutcome({ total: 3, added: 2, unchanged: 1, conflicts: [] }),
      /add 2 notes/
    );
    assert.match(describeRestoreSuccess(0, 0), /0 notes/);
    assert.match(describeRestoreSuccess(1, 0), /Restored 1 note/);
    assert.match(describeRestoreSuccess(2, 1), /Restored 2 notes/);
    assert.match(describeDownloadStarted(0, "a.json"), /empty backup/);
    assert.match(describeDownloadStarted(1, "a.json"), /1 saved note/);
  });
});
