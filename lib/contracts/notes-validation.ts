import { z } from "zod";

import {
  isValidNoteDate,
  NOTE_COLORS,
  NOTE_LIMITS,
  NOTE_PRIORITIES,
  NOTE_STATUSES,
} from "./notes";

export const noteId = z.uuid();

const plainText = z.string().refine(
  (value) => value.isWellFormed() && !value.includes("\0"),
  "Enter valid text without null characters.",
);
const coordinate = z.number().int().min(NOTE_LIMITS.coordinateMin).max(NOTE_LIMITS.coordinateMax);
export const noteDate = z.string().refine(
  isValidNoteDate,
  "Enter a valid calendar date in YYYY-MM-DD format.",
);

const fields = z.strictObject({
  title: plainText.max(NOTE_LIMITS.titleLength),
  content: plainText.max(NOTE_LIMITS.contentLength),
  color: z.enum(NOTE_COLORS),
  status: z.enum(NOTE_STATUSES).nullable(),
  priority: z.enum(NOTE_PRIORITIES).nullable(),
  date: noteDate.nullable(),
  x: coordinate,
  y: coordinate,
});
const pairedPosition = ({ x, y }: { x?: number; y?: number }) => (x === undefined) === (y === undefined);
const positionMessage = { path: ["x"], message: "Send x and y together." };
const priorityCreateRule = ({ status, priority }: { status?: string | null; priority?: string | null }) =>
  priority === undefined || priority === null || (status !== undefined && status !== null);
const priorityPatchRule = ({ status, priority }: { status?: string | null; priority?: string | null }) =>
  !(status === null && priority !== undefined && priority !== null);
export const PRIORITY_REQUIRES_STATUS_MESSAGE = "Add a task status before setting priority.";
const priorityRequiresStatusMessage = {
  path: ["priority"],
  message: PRIORITY_REQUIRES_STATUS_MESSAGE,
};
const patchFields = fields.partial();

export const noteDraftFields = patchFields
  .refine(pairedPosition, positionMessage)
  .refine(priorityPatchRule, priorityRequiresStatusMessage);
export const createNoteInput = patchFields
  .extend({ id: noteId })
  .refine(pairedPosition, positionMessage)
  .refine(priorityCreateRule, priorityRequiresStatusMessage);
export const updateNoteInput = patchFields
  .extend({ bringToFront: z.literal(true).optional() })
  .refine(pairedPosition, positionMessage)
  .refine(priorityPatchRule, priorityRequiresStatusMessage)
  .refine((value) => Object.values(value).some((field) => field !== undefined), "Send at least one field or action.");

export const storedNoteShape = {
  ...fields.shape,
  // PostgreSQL bounds persisted text by code points, while input limits use JS string length.
  title: plainText,
  content: plainText,
  id: noteId,
  zIndex: z.int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};

export const storedNote = z.object(storedNoteShape).refine(
  ({ status, priority }) => status !== null || priority === null,
  priorityRequiresStatusMessage,
);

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
