import "server-only";

import { z } from "zod";

import { NOTE_COLORS, NOTE_LIMITS, NOTE_STATUSES, type NoteErrorResponse } from "@/lib/contracts/notes";
import { DatabaseConfigurationError } from "@/lib/db";

export const uuid = z.uuid();

const plainText = (limit: number) => z.string().max(limit).refine(
  (value) => value.isWellFormed() && !value.includes("\0"),
  "Enter valid text without null characters.",
);

const coordinate = z.number().int().min(NOTE_LIMITS.coordinateMin).max(NOTE_LIMITS.coordinateMax);
const fields = {
  title: plainText(NOTE_LIMITS.titleLength).optional(),
  content: plainText(NOTE_LIMITS.contentLength).optional(),
  color: z.enum(NOTE_COLORS).optional(),
  status: z.enum(NOTE_STATUSES).optional(),
  x: coordinate.optional(),
  y: coordinate.optional(),
};
const pairedPosition = ({ x, y }: { x?: number; y?: number }) => (x === undefined) === (y === undefined);
const positionMessage = { path: ["x"], message: "Send x and y together." };

export const createNote = z.strictObject({ id: uuid, ...fields }).refine(pairedPosition, positionMessage);
export const updateNote = z.strictObject({ ...fields, bringToFront: z.literal(true).optional() })
  .refine(pairedPosition, positionMessage)
  .refine((value) => Object.keys(value).length > 0, "Send at least one field or action.");

const headers = { "Cache-Control": "no-store" };

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers });
}

export function errorResponse(status: number, code: NoteErrorResponse["error"]["code"], message: string) {
  return json({ error: { code, message } } satisfies NoteErrorResponse, status);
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
          // The maximum supported fields fit even when every character is JSON-escaped.
          if (bytes > 64 * 1024) {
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
  return { response: errorResponse(422, "VALIDATION_ERROR", "Check the note fields and try again.") };
}

const transientCodes = new Set([
  "40001", "40P01", "53300", "55P03", "57014", "57P01", "57P02", "57P03",
  "ECONNREFUSED", "ECONNRESET", "EPIPE", "ETIMEDOUT", "EAI_AGAIN", "ENOTFOUND",
]);

export function databaseError(error: unknown): Response {
  let cause = error;
  while (cause instanceof Error) {
    const code = "code" in cause && typeof cause.code === "string" ? cause.code : "";
    if (cause instanceof DatabaseConfigurationError || code.startsWith("08") || transientCodes.has(code) ||
        cause.message === "Connection terminated unexpectedly" ||
        cause.message === "Connection terminated due to connection timeout" ||
        cause.message === "timeout exceeded when trying to connect") {
      return errorResponse(503, "DATABASE_UNAVAILABLE", "Notes are temporarily unavailable. Try again.");
    }
    cause = cause.cause;
  }
  return errorResponse(500, "INTERNAL_ERROR", "The server could not complete the note request.");
}
