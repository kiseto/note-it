import { z } from "zod";

import {
  HIDDEN_ENVELOPE_VERSION,
  HIDDEN_NOTES_LIMITS,
  HIDDEN_VAULT_VERSION,
  type EncryptedNoteEnvelope,
  type HiddenNotePlaintext,
} from "./hidden-notes";
import {
  noteChecklist,
  noteDate,
  noteHeight,
  noteId,
  noteWidth,
  PRIORITY_REQUIRES_STATUS_MESSAGE,
  storedChecklist,
} from "./notes-validation";
import { NOTE_COLORS, NOTE_LIMITS, NOTE_PRIORITIES, NOTE_STATUSES } from "./notes";

const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

function decodedBase64ByteLength(value: string): number {
  if (value.length === 0 || value.length % 4 !== 0 || !BASE64_PATTERN.test(value)) {
    return -1;
  }
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return (value.length / 4) * 3 - padding;
}

function base64ExactBytes(expectedBytes: number, label: string) {
  return z
    .string()
    .refine(
      (value) => decodedBase64ByteLength(value) === expectedBytes,
      `${label} must be ${expectedBytes} base64-encoded bytes.`,
    );
}

function base64BoundedBytes(minBytes: number, maxBytes: number, label: string) {
  return z
    .string()
    .refine((value) => {
      const len = decodedBase64ByteLength(value);
      return len >= minBytes && len <= maxBytes;
    }, `${label} must be valid base64 between ${minBytes} and ${maxBytes} bytes.`);
}

export const hiddenPasswordInput = z
  .string()
  .refine(
    (value) => value.isWellFormed() && !value.includes("\0"),
    "Enter a valid password without null characters.",
  )
  .refine(
    (value) => value.trim().length > 0,
    "Password cannot be blank.",
  )
  .min(
    HIDDEN_NOTES_LIMITS.passwordMinLength,
    `Password must be at least ${HIDDEN_NOTES_LIMITS.passwordMinLength} characters.`,
  )
  .max(
    HIDDEN_NOTES_LIMITS.passwordMaxLength,
    `Password must be at most ${HIDDEN_NOTES_LIMITS.passwordMaxLength} characters.`,
  );

export const hiddenVaultKdfSchema = z.strictObject({
  alg: z.literal("PBKDF2"),
  hash: z.literal("SHA-256"),
  iterations: z
    .number()
    .int()
    .min(HIDDEN_NOTES_LIMITS.kdfIterationsMin)
    .max(HIDDEN_NOTES_LIMITS.kdfIterationsMax),
  salt: base64ExactBytes(HIDDEN_NOTES_LIMITS.saltBytes, "Salt"),
});

export const rsaOaepPublicKeyJwkSchema = z.strictObject({
  kty: z.literal("RSA"),
  alg: z.literal("RSA-OAEP-256"),
  n: z.string().min(200).max(2048).regex(BASE64URL_PATTERN, "Invalid RSA modulus."),
  e: z.string().min(2).max(32).regex(BASE64URL_PATTERN, "Invalid RSA exponent."),
  ext: z.literal(true),
  key_ops: z.tuple([z.literal("encrypt")]),
});

export const setupHiddenVaultInput = z.strictObject({
  version: z.literal(HIDDEN_VAULT_VERSION),
  kdf: hiddenVaultKdfSchema,
  // 32-byte raw AES-256 key + 16-byte GCM tag = 48 bytes
  wrappedVaultKey: base64ExactBytes(48, "Wrapped vault key"),
  wrappedVaultKeyIv: base64ExactBytes(HIDDEN_NOTES_LIMITS.ivBytes, "Wrapped vault key IV"),
  // Verifier ciphertext (at least 16-byte GCM tag + sentinel bytes)
  verifier: base64BoundedBytes(17, 256, "Vault verifier"),
  verifierIv: base64ExactBytes(HIDDEN_NOTES_LIMITS.ivBytes, "Vault verifier IV"),
  sealPublicKeyJwk: rsaOaepPublicKeyJwkSchema,
  // PKCS#8 RSA-2048 private key + 16-byte GCM tag (~1.2 KiB, cap at 8 KiB)
  wrappedSealPrivateKey: base64BoundedBytes(256, 8192, "Wrapped seal private key"),
  wrappedSealPrivateKeyIv: base64ExactBytes(HIDDEN_NOTES_LIMITS.ivBytes, "Wrapped seal private key IV"),
});

export const updateHiddenVaultInput = z.strictObject({
  expectedVaultId: noteId,
  expectedKeyVersion: z.number().int().min(1),
  kdf: hiddenVaultKdfSchema,
  wrappedVaultKey: base64ExactBytes(48, "Wrapped vault key"),
  wrappedVaultKeyIv: base64ExactBytes(HIDDEN_NOTES_LIMITS.ivBytes, "Wrapped vault key IV"),
});

export const storedHiddenVaultMetadataSchema = setupHiddenVaultInput.extend({
  vaultId: noteId,
  keyVersion: z.number().int().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const hiddenVaultStatusSchema = z.discriminatedUnion("configured", [
  z.strictObject({ configured: z.literal(false), vault: z.null() }),
  z.strictObject({ configured: z.literal(true), vault: storedHiddenVaultMetadataSchema }),
]);

const envelopeBaseSchema = z.strictObject({
  v: z.literal(HIDDEN_ENVELOPE_VERSION),
  mode: z.enum(["vault", "sealed"]),
  iv: base64ExactBytes(HIDDEN_NOTES_LIMITS.ivBytes, "Envelope IV"),
  // AES-GCM ciphertext must include at least the 16-byte auth tag + plaintext bytes
  ciphertext: base64BoundedBytes(17, HIDDEN_NOTES_LIMITS.maxEnvelopeBytes, "Envelope ciphertext"),
  wrappedKey: base64BoundedBytes(128, 1024, "Wrapped key").optional(),
});

export const encryptedNoteEnvelopeSchema = envelopeBaseSchema
  .refine(
    (env) => (env.mode === "sealed" ? env.wrappedKey !== undefined : env.wrappedKey === undefined),
    {
      path: ["wrappedKey"],
      message: "Sealed envelopes require wrappedKey; vault envelopes must omit wrappedKey.",
    },
  )
  .refine(
    (env) => new TextEncoder().encode(JSON.stringify(env)).byteLength <= HIDDEN_NOTES_LIMITS.maxEnvelopeBytes,
    {
      path: ["ciphertext"],
      message: "Encrypted note envelope exceeds the maximum allowed size.",
    },
  );

export function isValidEncryptedNoteEnvelope(value: unknown): value is EncryptedNoteEnvelope {
  return encryptedNoteEnvelopeSchema.safeParse(value).success;
}

export const createHiddenNoteInput = z.strictObject({
  id: noteId,
  envelope: encryptedNoteEnvelopeSchema,
  expectedVaultId: noteId,
});

export const updateHiddenNoteInput = z
  .strictObject({
    expectedVaultId: noteId,
    expectedRevision: z.number().int().min(1).optional(),
    envelope: encryptedNoteEnvelopeSchema.optional(),
    bringToFront: z.literal(true).optional(),
  })
  .refine(
    (value) => value.envelope !== undefined || value.bringToFront === true,
    "Send an updated envelope or bringToFront.",
  )
  .refine(
    (value) => value.envelope === undefined || value.expectedRevision !== undefined,
    {
      path: ["expectedRevision"],
      message: "Send expectedRevision when updating a hidden note envelope.",
    },
  );

const noteVersionToken = z
  .string()
  .regex(/^[0-9a-f]{64}$/, "Source version token must be a valid 64-character lowercase hex digest.");

export const moveMainNoteToHiddenInput = z.strictObject({
  id: noteId,
  envelope: encryptedNoteEnvelopeSchema,
  expectedVaultId: noteId,
  expectedKeyVersion: z.number().int().min(1),
  expectedSourceVersion: noteVersionToken,
  operationId: noteId.optional(),
});

const plainText = z.string().refine(
  (value) => value.isWellFormed() && !value.includes("\0"),
  "Enter valid text without null characters.",
);
const coordinate = z.number().int().min(NOTE_LIMITS.coordinateMin).max(NOTE_LIMITS.coordinateMax);
const pairedPosition = ({ x, y }: { x?: number; y?: number }) => (x === undefined) === (y === undefined);
const positionMessage = { path: ["x"], message: "Send x and y together." };
const priorityCreateRule = ({ status, priority }: { status?: string | null; priority?: string | null }) =>
  priority === undefined || priority === null || (status !== undefined && status !== null);
const priorityRequiresStatusMessage = {
  path: ["priority"],
  message: PRIORITY_REQUIRES_STATUS_MESSAGE,
};

const notePlaintextShape = z.strictObject({
  title: plainText.max(NOTE_LIMITS.titleLength),
  content: plainText.max(NOTE_LIMITS.contentLength),
  color: z.enum(NOTE_COLORS),
  status: z.enum(NOTE_STATUSES).nullable(),
  priority: z.enum(NOTE_PRIORITIES).nullable(),
  date: noteDate.nullable(),
  checklist: noteChecklist,
  width: noteWidth.nullable(),
  height: noteHeight.nullable(),
  isMinimized: z.boolean(),
  x: coordinate,
  y: coordinate,
});

export const moveHiddenNoteToMainInput = z.strictObject({
  id: noteId,
  note: notePlaintextShape
    .partial()
    .refine(pairedPosition, positionMessage)
    .refine(priorityCreateRule, priorityRequiresStatusMessage),
  expectedVaultId: noteId,
  expectedSourceRevision: z.number().int().min(1),
  operationId: noteId.optional(),
});

export const storedHiddenNoteRecordSchema = z.strictObject({
  id: noteId,
  zIndex: z.int(),
  revision: z.number().int().min(1),
  envelope: encryptedNoteEnvelopeSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const hiddenNotePlaintextSchema: z.ZodType<HiddenNotePlaintext> = notePlaintextShape.refine(
  ({ status, priority }) => status !== null || priority === null,
  priorityRequiresStatusMessage,
);

/** Stored plaintext schema relaxes text length caps for forward-compatible decryption reads. */
export const storedHiddenNotePlaintextSchema: z.ZodType<HiddenNotePlaintext> = z
  .strictObject({
    title: plainText,
    content: plainText,
    color: z.enum(NOTE_COLORS),
    status: z.enum(NOTE_STATUSES).nullable(),
    priority: z.enum(NOTE_PRIORITIES).nullable(),
    date: noteDate.nullable(),
    checklist: storedChecklist,
    width: noteWidth.nullable(),
    height: noteHeight.nullable(),
    isMinimized: z.boolean(),
    x: coordinate,
    y: coordinate,
  })
  .refine(
    ({ status, priority }) => status !== null || priority === null,
    { path: ["priority"], message: PRIORITY_REQUIRES_STATUS_MESSAGE },
  );
