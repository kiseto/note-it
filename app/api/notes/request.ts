import "server-only";

import { z } from "zod";

import { NotesStorageError } from "@/lib/contracts/notes-storage";
import type { NoteErrorResponse } from "@/lib/contracts/notes";
import { noteFieldErrors } from "@/lib/contracts/notes-validation";
import { DatabaseConfigurationError } from "@/lib/db";
import { getNotesStorageProvider, NotesStorageConfigurationError } from "@/lib/notes-storage-provider";

const headers = { "Cache-Control": "no-store" };

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers });
}

export function errorResponse(
  status: number,
  code: NoteErrorResponse["error"]["code"],
  message: string,
  fieldErrors?: NoteErrorResponse["error"]["fieldErrors"],
) {
  return json({ error: { code, message, fieldErrors } } satisfies NoteErrorResponse, status);
}

export function postgresRouteError(): Response | undefined {
  try {
    if (getNotesStorageProvider() === "postgres") return;
    return errorResponse(404, "NOT_FOUND", "PostgreSQL notes storage is disabled.");
  } catch (error) {
    if (!(error instanceof NotesStorageConfigurationError)) throw error;
    return errorResponse(500, "INTERNAL_ERROR", error.message);
  }
}

export async function readNote<T extends z.ZodType>(request: Request, schema: T) {
  let payload: unknown;
  try {
    const reader = request.body?.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let body = "";
    let bytes = 0;
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          // The maximum supported fields fit even when every astral code point is JSON-escaped (12 bytes each).
          if (bytes > 256 * 1024) {
            await reader.cancel();
            return { response: errorResponse(422, "VALIDATION_ERROR", "Note request is too large.") };
          }
          body += decoder.decode(value, { stream: true });
        }
      } finally {
        reader.releaseLock();
      }
    }
    payload = JSON.parse(body + decoder.decode());
  } catch {
    return { response: errorResponse(400, "BAD_REQUEST", "Request body must be valid JSON.") };
  }

  const result = schema.safeParse(payload);
  if (result.success) return { data: result.data };
  if (result.error.issues.some((issue) => issue.path[0] === "id") &&
      typeof payload === "object" && payload !== null && Object.hasOwn(payload, "id")) {
    return { response: errorResponse(400, "BAD_REQUEST", "Note ID must be a valid UUID.") };
  }
  return {
    response: errorResponse(
      422, "VALIDATION_ERROR", "Check the note fields and try again.", noteFieldErrors(result.error),
    ),
  };
}

const unavailableCodes = new Set([
  "40001", "40P01", "53100", "53300", "55P03", "57014", "57P01", "57P02", "57P03",
  "ECONNREFUSED", "ECONNRESET", "EPIPE", "ETIMEDOUT", "EAI_AGAIN", "ENOTFOUND",
]);

export function isDatabaseUnavailable(error: unknown): boolean {
  let cause = error;
  while (cause instanceof Error) {
    const code = "code" in cause && typeof cause.code === "string" ? cause.code : "";
    if (cause instanceof DatabaseConfigurationError || code.startsWith("08") || unavailableCodes.has(code) ||
        cause.message === "Connection terminated unexpectedly" ||
        cause.message === "Connection terminated due to connection timeout" ||
        cause.message === "timeout exceeded when trying to connect") {
      return true;
    }
    cause = cause.cause;
  }
  return false;
}

export function databaseError(error: unknown): Response {
  if (error instanceof NotesStorageError) {
    if (error.code === "VALIDATION_ERROR") return errorResponse(422, error.code, error.message, error.fieldErrors);
    if (error.code === "NOTE_DELETED") return errorResponse(410, error.code, error.message);
    if (error.code === "INTERNAL_ERROR") return errorResponse(500, error.code, error.message);
  }
  return isDatabaseUnavailable(error)
    ? errorResponse(503, "DATABASE_UNAVAILABLE", "Notes are temporarily unavailable. Try again.")
    : errorResponse(500, "INTERNAL_ERROR", "The server could not complete the note request.");
}
