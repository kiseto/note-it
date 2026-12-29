import "server-only";

import type { z } from "zod";

import { HIDDEN_NOTES_LIMITS, HiddenNotesStorageError } from "@/lib/contracts/hidden-notes";
import type { HiddenNotesErrorResponse } from "@/lib/contracts/hidden-notes";
import { NotesStorageError } from "@/lib/contracts/notes-storage";
import { noteFieldErrors, noteId } from "@/lib/contracts/notes-validation";

import { databaseError, isDatabaseUnavailable, json, postgresRouteError } from "../notes/request";

const statuses = {
  BAD_REQUEST: 400,
  NOT_FOUND: 404,
  VAULT_NOT_CONFIGURED: 409,
  VAULT_ALREADY_EXISTS: 409,
  VAULT_CONFLICT: 409,
  NOTE_DELETED: 410,
  VALIDATION_ERROR: 422,
  STORAGE_UNAVAILABLE: 503,
  DATABASE_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
} satisfies Record<HiddenNotesErrorResponse["error"]["code"], number>;

function hiddenError(error: HiddenNotesErrorResponse["error"]) {
  return json({ error } satisfies HiddenNotesErrorResponse, statuses[error.code]);
}

export function hiddenRoute<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>) {
  return async (...args: Args) => {
    const disabled = postgresRouteError();
    if (disabled) return disabled;

    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof HiddenNotesStorageError) {
        const code = error.code === "STORAGE_UNAVAILABLE" ? "DATABASE_UNAVAILABLE" : error.code;
        return hiddenError({ code, message: error.message, fieldErrors: error.fieldErrors });
      }
      if (error instanceof NotesStorageError) return databaseError(error);
      return isDatabaseUnavailable(error)
        ? hiddenError({ code: "DATABASE_UNAVAILABLE", message: "Hidden notes are temporarily unavailable. Try again." })
        : hiddenError({ code: "INTERNAL_ERROR", message: "The server could not complete the hidden notes request." });
    }
  };
}

export async function readHiddenPayload<T extends z.ZodType>(
  request: Request,
  schema: T,
  maxBytes = HIDDEN_NOTES_LIMITS.maxEnvelopeBytes + 16 * 1024,
): Promise<z.output<T>> {
  const reader = request.body?.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body = "";
  let size = 0;
  let payload: unknown;
  try {
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new HiddenNotesStorageError("Hidden notes request is too large.", "VALIDATION_ERROR");
      }
      body += decoder.decode(value, { stream: true });
    }
    payload = JSON.parse(body + decoder.decode());
  } catch (error) {
    if (error instanceof HiddenNotesStorageError) throw error;
    throw new HiddenNotesStorageError("Request body must be valid JSON.", "BAD_REQUEST");
  } finally {
    reader?.releaseLock();
  }

  const result = schema.safeParse(payload);
  if (result.success) return result.data;

  if (result.error.issues.some(({ path }) => path[0] === "id") &&
      typeof payload === "object" && payload !== null && Object.hasOwn(payload, "id")) {
    throw new HiddenNotesStorageError("Note ID must be a valid UUID.", "BAD_REQUEST");
  }
  throw new HiddenNotesStorageError(
    "Check the hidden notes fields and try again.",
    "VALIDATION_ERROR",
    noteFieldErrors(result.error),
  );
}

export function canonicalHiddenId(id: string) {
  const result = noteId.safeParse(id);
  if (!result.success) throw new HiddenNotesStorageError("Note ID must be a valid UUID.", "BAD_REQUEST");
  return result.data.toLowerCase();
}
