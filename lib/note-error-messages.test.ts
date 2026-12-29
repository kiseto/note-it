import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NOTE_DEFAULTS } from "./contracts/notes";
import type { NoteRecord } from "./notes-store";
import {
  formatAggregateSaveErrorMessage,
  getSafeFieldErrorMessage,
  getSafeSaveErrorMessage,
  SAFE_VALIDATION_MESSAGES,
  sanitizeValidationError,
} from "./note-error-messages";

function makeErrorRecord(id: string, error: NoteRecord["error"]): NoteRecord {
  return {
    note: {
      ...NOTE_DEFAULTS,
      id,
      zIndex: 1,
      createdAt: "2026-11-24T09:00:00.000Z",
      updatedAt: "2026-11-24T09:00:00.000Z",
    },
    confirmed: null,
    isPersisted: true,
    syncStatus: "error",
    error,
    hasUnsavedChanges: true,
    deleteStatus: "idle",
    deleteError: null,
  };
}

describe("note-error-messages (safe allowlisted save error explanations)", () => {
  it("sanitizes raw Zod validation messages into plain English", () => {
    const sanitized = sanitizeValidationError(
      { title: ["Too big: expected string to have <=120 characters"] },
      { title: "a".repeat(121) }
    );
    assert.equal(sanitized.code, "VALIDATION_ERROR");
    assert.equal(sanitized.message, SAFE_VALIDATION_MESSAGES.titleLength);
    assert.deepEqual(sanitized.fieldErrors?.title, [SAFE_VALIDATION_MESSAGES.titleLength]);
    assert.equal(sanitized.message.includes("<=120"), false);

    const nulErr = sanitizeValidationError(
      { content: ["Enter valid text without null characters."] },
      { content: "bad\0text" }
    );
    assert.equal(nulErr.message, SAFE_VALIDATION_MESSAGES.contentInvalidText);

    assert.equal(
      getSafeFieldErrorMessage("title", {
        code: "VALIDATION_ERROR",
        message: "Too big: expected string to have <=120 characters",
        fieldErrors: { title: ["Too big: expected string to have <=120 characters"] },
      }),
      SAFE_VALIDATION_MESSAGES.titleLength
    );
  });

  it("sanitizes priority and calendar date validation errors into safe copy", () => {
    const priorityWithoutStatus = sanitizeValidationError({
      priority: ["Add a task status before setting priority."],
    });
    assert.equal(priorityWithoutStatus.code, "VALIDATION_ERROR");
    assert.equal(
      priorityWithoutStatus.message,
      SAFE_VALIDATION_MESSAGES.priorityRequiresStatus
    );
    assert.deepEqual(priorityWithoutStatus.fieldErrors?.priority, [
      SAFE_VALIDATION_MESSAGES.priorityRequiresStatus,
    ]);
    assert.equal(
      getSafeFieldErrorMessage("priority", priorityWithoutStatus),
      SAFE_VALIDATION_MESSAGES.priorityRequiresStatus
    );

    const invalidPriority = sanitizeValidationError({
      priority: ["Invalid enum value 'urgent'"],
    });
    assert.equal(invalidPriority.message, SAFE_VALIDATION_MESSAGES.priority);
    assert.equal(invalidPriority.message.includes("urgent"), false);
    assert.equal(
      getSafeFieldErrorMessage("priority", invalidPriority),
      SAFE_VALIDATION_MESSAGES.priority
    );

    const invalidDate = sanitizeValidationError({
      date: ["Enter a valid calendar date in YYYY-MM-DD format."],
    });
    assert.equal(invalidDate.message, SAFE_VALIDATION_MESSAGES.date);
    assert.deepEqual(invalidDate.fieldErrors?.date, [SAFE_VALIDATION_MESSAGES.date]);
    assert.equal(
      getSafeFieldErrorMessage("date", invalidDate),
      SAFE_VALIDATION_MESSAGES.date
    );

    const invalidChecklist = sanitizeValidationError({
      checklist: ["Checklist items cannot be blank."],
    });
    assert.equal(invalidChecklist.code, "VALIDATION_ERROR");
    assert.equal(invalidChecklist.message, SAFE_VALIDATION_MESSAGES.checklist);
    assert.deepEqual(invalidChecklist.fieldErrors?.checklist, [
      SAFE_VALIDATION_MESSAGES.checklist,
    ]);
    assert.equal(
      getSafeFieldErrorMessage("checklist", invalidChecklist),
      SAFE_VALIDATION_MESSAGES.checklist
    );

    const invalidWidth = sanitizeValidationError({
      width: ["Too small: expected number to be >=220"],
    });
    assert.equal(invalidWidth.code, "VALIDATION_ERROR");
    assert.equal(invalidWidth.message, SAFE_VALIDATION_MESSAGES.width);
    assert.equal(invalidWidth.message, "Note width must be between 220 and 680 px.");
    assert.deepEqual(invalidWidth.fieldErrors?.width, [SAFE_VALIDATION_MESSAGES.width]);
    assert.equal(
      getSafeFieldErrorMessage("width", invalidWidth),
      SAFE_VALIDATION_MESSAGES.width
    );

    const invalidHeight = sanitizeValidationError({
      height: ["Too big: expected number to be <=720"],
    });
    assert.equal(invalidHeight.message, SAFE_VALIDATION_MESSAGES.height);
    assert.equal(invalidHeight.message, "Note height must be between 160 and 720 px.");
    assert.deepEqual(invalidHeight.fieldErrors?.height, [SAFE_VALIDATION_MESSAGES.height]);
    assert.equal(
      getSafeFieldErrorMessage("height", invalidHeight),
      SAFE_VALIDATION_MESSAGES.height
    );

    const invalidBothSizes = sanitizeValidationError({
      width: ["invalid"],
      height: ["invalid"],
    });
    assert.equal(invalidBothSizes.message, SAFE_VALIDATION_MESSAGES.size);

    const invalidMinimized = sanitizeValidationError({
      isMinimized: ["Invalid input: expected boolean"],
    });
    assert.equal(invalidMinimized.message, SAFE_VALIDATION_MESSAGES.isMinimized);
    assert.equal(
      getSafeFieldErrorMessage("isMinimized", invalidMinimized),
      SAFE_VALIDATION_MESSAGES.isMinimized
    );
  });

  it("does not infer a length or character problem from an unknown field error", () => {
    const error = sanitizeValidationError({ title: ["Unexpected character column failure 120"] });
    assert.equal(error.message, SAFE_VALIDATION_MESSAGES.titleInvalid);
    assert.equal(getSafeSaveErrorMessage(error), SAFE_VALIDATION_MESSAGES.titleInvalid);
    assert.equal(getSafeFieldErrorMessage("title", error), SAFE_VALIDATION_MESSAGES.titleInvalid);
  });

  it("maps HTTP network errors and known IndexedDB quota/version/unavailable causes", () => {
    assert.match(
      getSafeSaveErrorMessage(
        {
          code: "STORAGE_UNAVAILABLE",
          message: "Arbitrary fetch error with host 10.0.0.1",
          isNetworkError: true,
        },
        "postgres"
      ),
      /connection/i
    );

    assert.equal(
      getSafeSaveErrorMessage(
        {
          code: "STORAGE_UNAVAILABLE",
          message: "Browser storage is full. Free up space and try again.",
        },
        "indexeddb"
      ),
      "Browser storage is full. Free up space and retry."
    );

    assert.equal(
      getSafeSaveErrorMessage(
        {
          code: "STORAGE_UNAVAILABLE",
          message:
            "This version of Note It! cannot open your stored notes. Open a newer version and try again.",
        },
        "indexeddb"
      ),
      "This version of Note It! cannot open your stored notes. Open a newer version and retry."
    );

    assert.equal(
      getSafeSaveErrorMessage(
        {
          code: "STORAGE_UNAVAILABLE",
          message: "Browser storage is unavailable in this window. Check site storage settings and try again.",
        },
        "indexeddb"
      ),
      "Browser storage is unavailable in this window. Check site storage settings and retry."
    );
  });

  it("never exposes arbitrary unrecognized storage or internal error messages", () => {
    const leaked = "SECRET_SQL_HOST=10.2.3.4:5432 syntax error at token $1";
    const storageSafe = getSafeSaveErrorMessage(
      { code: "STORAGE_UNAVAILABLE", message: leaked },
      "indexeddb"
    );
    assert.equal(storageSafe.includes("SECRET_SQL_HOST"), false);
    assert.equal(storageSafe, "Browser storage could not save this note. Retry in a moment.");

    const internalSafe = getSafeSaveErrorMessage(
      { code: "INTERNAL_ERROR", message: leaked },
      "postgres"
    );
    assert.equal(internalSafe.includes("SECRET_SQL_HOST"), false);
    assert.equal(internalSafe, "Could not save your changes. Retry in a moment.");
  });

  it("formats compact deduplicated aggregate navbar explanations", () => {
    const quota = {
      code: "STORAGE_UNAVAILABLE",
      message: "Browser storage is full. Free up space and try again.",
    };
    const titleErr = {
      code: "VALIDATION_ERROR",
      message: "Too big: expected string to have <=120 characters",
      fieldErrors: { title: ["Too big: expected string to have <=120 characters"] },
    };
    const networkErr = {
      code: "STORAGE_UNAVAILABLE",
      message: "failed",
      isNetworkError: true,
    };

    // Single failure shows direct cause without count prefix
    assert.equal(
      formatAggregateSaveErrorMessage([makeErrorRecord("1", quota)], "indexeddb"),
      "Browser storage is full. Free up space and retry."
    );

    // Duplicate causes deduplicate cleanly
    assert.equal(
      formatAggregateSaveErrorMessage(
        [makeErrorRecord("1", quota), makeErrorRecord("2", quota)],
        "indexeddb"
      ),
      "2 notes not saved: Browser storage is full. Free up space and retry."
    );

    // Distinct causes stay compact and cap at 2 shown + overflow count
    const multi = formatAggregateSaveErrorMessage(
      [
        makeErrorRecord("1", quota),
        makeErrorRecord("2", titleErr),
        makeErrorRecord("3", networkErr),
      ],
      "indexeddb"
    );
    assert.equal(
      multi,
      "3 notes not saved: Browser storage is full. Free up space and retry. · Title must be 120 characters or fewer. (+1 more)"
    );
  });
});
