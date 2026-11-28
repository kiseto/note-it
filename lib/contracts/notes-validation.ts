import { z } from "zod";

import { NOTE_COLORS, NOTE_LIMITS, NOTE_STATUSES } from "./notes";

export const noteId = z.uuid();

const plainText = z.string().refine(
  (value) => value.isWellFormed() && !value.includes("\0"),
  "Enter valid text without null characters.",
);
const coordinate = z.number().int().min(NOTE_LIMITS.coordinateMin).max(NOTE_LIMITS.coordinateMax);
const fields = z.strictObject({
  title: plainText.max(NOTE_LIMITS.titleLength),
  content: plainText.max(NOTE_LIMITS.contentLength),
  color: z.enum(NOTE_COLORS),
  status: z.enum(NOTE_STATUSES),
  x: coordinate,
  y: coordinate,
});
const pairedPosition = ({ x, y }: { x?: number; y?: number }) => (x === undefined) === (y === undefined);
const positionMessage = { path: ["x"], message: "Send x and y together." };
const patchFields = fields.partial();

export const noteDraftFields = patchFields.refine(pairedPosition, positionMessage);
export const createNoteInput = patchFields.extend({ id: noteId }).refine(pairedPosition, positionMessage);
export const updateNoteInput = patchFields.extend({ bringToFront: z.literal(true).optional() })
  .refine(pairedPosition, positionMessage)
  .refine((value) => Object.values(value).some((field) => field !== undefined), "Send at least one field or action.");

export const storedNote = z.object({
  ...fields.shape,
  // PostgreSQL bounds persisted text by code points, while input limits use JS string length.
  title: plainText,
  content: plainText,
  id: noteId,
  zIndex: z.int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export function validateNotePatch(patch: unknown) {
  const result = noteDraftFields.safeParse(patch);
  if (result.success) return { valid: true as const };

  return {
    valid: false as const,
    fieldErrors: noteFieldErrors(result.error),
    message: result.error.issues[0]?.message ?? "Please check your note fields.",
  };
}

export function noteFieldErrors(error: z.ZodError): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return fieldErrors;
}
