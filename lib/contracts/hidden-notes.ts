import type {
  CreateNoteRequest,
  NoteChecklistItem,
  NoteColor,
  NoteDTO,
  NotePriority,
  NoteStatus,
} from "./notes";

export const HIDDEN_VAULT_VERSION = 1 as const;
export const HIDDEN_ENVELOPE_VERSION = 1 as const;
export const HIDDEN_NOTES_API_BASE = "/api/hidden-notes";

export const HIDDEN_NOTES_LIMITS = {
  passwordMinLength: 8,
  passwordMaxLength: 128,
  kdfIterationsMin: 100_000,
  kdfIterationsDefault: 600_000,
  kdfIterationsMax: 2_000_000,
  saltBytes: 16,
  ivBytes: 12,
  /** Maximum UTF-8 JSON bytes for a single encrypted note envelope (covers max astral Unicode). */
  maxEnvelopeBytes: 512 * 1024,
  /** Maximum UTF-8 JSON bytes for a vault setup/update request body. */
  maxVaultPayloadBytes: 32 * 1024,
  /** Default idle auto-lock timeout while the Hidden notes canvas is unlocked (15 minutes). */
  idleAutoLockMs: 15 * 60 * 1000,
} as const;

export interface HiddenVaultKdfParams {
  alg: "PBKDF2";
  hash: "SHA-256";
  iterations: number;
  /** Base64-encoded 16-byte random salt. */
  salt: string;
}

/** Restricted public-only RSA-OAEP-256 JWK used to seal notes moved into Hidden notes while locked. */
export interface RsaOaepPublicKeyJwk {
  kty: "RSA";
  alg: "RSA-OAEP-256";
  n: string;
  e: string;
  ext: true;
  key_ops: ["encrypt"];
}

export interface HiddenVaultMetadata {
  version: typeof HIDDEN_VAULT_VERSION;
  /** Unique lowercase UUID generated on each vault setup (prevents delayed writes into a reset replacement vault). */
  vaultId: string;
  /** Monotonically increasing positive integer incremented on password change. */
  keyVersion: number;
  kdf: HiddenVaultKdfParams;
  /** Base64 AES-256-GCM ciphertext of the raw 32-byte Vault DEK wrapped under the PBKDF2 KEK. */
  wrappedVaultKey: string;
  /** Base64 12-byte IV for wrappedVaultKey. */
  wrappedVaultKeyIv: string;
  /** Base64 AES-256-GCM ciphertext of the canonical vault verifier encrypted under the Vault DEK. */
  verifier: string;
  /** Base64 12-byte IV for verifier. */
  verifierIv: string;
  /** Public key used to encrypt notes moved from Main -> Hidden while the vault is locked. */
  sealPublicKeyJwk: RsaOaepPublicKeyJwk;
  /** Base64 AES-256-GCM ciphertext of the PKCS#8 seal private key encrypted under the Vault DEK. */
  wrappedSealPrivateKey: string;
  /** Base64 12-byte IV for wrappedSealPrivateKey. */
  wrappedSealPrivateKeyIv: string;
  createdAt: string;
  updatedAt: string;
}

export type HiddenVaultStatus =
  | { configured: false; vault: null }
  | { configured: true; vault: HiddenVaultMetadata };

export type EncryptedNoteEnvelopeMode = "vault" | "sealed";

export interface EncryptedNoteEnvelope {
  v: typeof HIDDEN_ENVELOPE_VERSION;
  mode: EncryptedNoteEnvelopeMode;
  /** Base64 12-byte AES-256-GCM IV. */
  iv: string;
  /** Base64 AES-256-GCM ciphertext of JSON-encoded HiddenNotePlaintext. */
  ciphertext: string;
  /** Required iff mode === "sealed": base64 RSA-OAEP-256 ciphertext of raw 32-byte ephemeral AES key. */
  wrappedKey?: string;
}

/** All user-authored note fields stored inside an EncryptedNoteEnvelope. */
export interface HiddenNotePlaintext {
  title: string;
  content: string;
  color: NoteColor;
  status: NoteStatus | null;
  priority: NotePriority | null;
  date: string | null;
  checklist: NoteChecklistItem[];
  width: number | null;
  height: number | null;
  isMinimized: boolean;
  x: number;
  y: number;
}

/** Row stored in hidden_notes / IndexedDB hiddenNotes (no plaintext note content). */
export interface StoredHiddenNoteRecord {
  id: string;
  zIndex: number;
  /** Monotonically increasing positive integer incremented on every envelope update. */
  revision: number;
  envelope: EncryptedNoteEnvelope;
  createdAt: string;
  updatedAt: string;
}

export interface SetupHiddenVaultRequest {
  version: typeof HIDDEN_VAULT_VERSION;
  kdf: HiddenVaultKdfParams;
  wrappedVaultKey: string;
  wrappedVaultKeyIv: string;
  verifier: string;
  verifierIv: string;
  sealPublicKeyJwk: RsaOaepPublicKeyJwk;
  wrappedSealPrivateKey: string;
  wrappedSealPrivateKeyIv: string;
}

export interface UpdateHiddenVaultRequest {
  expectedVaultId: string;
  expectedKeyVersion: number;
  kdf: HiddenVaultKdfParams;
  wrappedVaultKey: string;
  wrappedVaultKeyIv: string;
}

export interface CreateHiddenNoteRequest {
  id: string;
  envelope: EncryptedNoteEnvelope;
  expectedVaultId: string;
}

/** At least one of envelope or bringToFront is required at runtime. */
export interface UpdateHiddenNoteRequest {
  expectedVaultId: string;
  /** Required whenever envelope is provided to prevent silent overwrites across tabs. */
  expectedRevision?: number;
  envelope?: EncryptedNoteEnvelope;
  bringToFront?: true;
}

export interface MoveMainNoteToHiddenRequest {
  id: string;
  envelope: EncryptedNoteEnvelope;
  expectedVaultId: string;
  expectedKeyVersion: number;
  /** Canonical SHA-256 version token of the Main note snapshot; detects edits even at clamped max timestamp. */
  expectedSourceVersion: string;
  /** Optional client-generated UUID making retries idempotent after dropped responses. */
  operationId?: string;
}

export interface MoveHiddenNoteToMainRequest {
  id: string;
  note: Omit<CreateNoteRequest, "id">;
  expectedVaultId: string;
  /** Expected revision of the Hidden note being moved; rejects stale moves/Undos after concurrent edits. */
  expectedSourceRevision: number;
  /** Optional client-generated UUID for move correlation. */
  operationId?: string;
}

export const HIDDEN_NOTES_ERROR_CODES = {
  BAD_REQUEST: "BAD_REQUEST",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  NOT_FOUND: "NOT_FOUND",
  NOTE_DELETED: "NOTE_DELETED",
  VAULT_NOT_CONFIGURED: "VAULT_NOT_CONFIGURED",
  VAULT_ALREADY_EXISTS: "VAULT_ALREADY_EXISTS",
  VAULT_CONFLICT: "VAULT_CONFLICT",
  STORAGE_UNAVAILABLE: "STORAGE_UNAVAILABLE",
  DATABASE_UNAVAILABLE: "DATABASE_UNAVAILABLE",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;

export type HiddenNotesErrorCode = keyof typeof HIDDEN_NOTES_ERROR_CODES;

export type HiddenNotesStorageErrorCode = Exclude<
  HiddenNotesErrorCode,
  "DATABASE_UNAVAILABLE"
>;

export class HiddenNotesStorageError extends Error {
  readonly code: HiddenNotesStorageErrorCode;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(
    message: string,
    code: HiddenNotesStorageErrorCode,
    fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "HiddenNotesStorageError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export interface HiddenNotesErrorResponse {
  error: {
    code: HiddenNotesErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
  };
}

export type HiddenVaultStatusResponse = { data: HiddenVaultStatus };
export type HiddenVaultMetadataResponse = { data: HiddenVaultMetadata };
export type HiddenVaultResetResponse = { data: { reset: true } };
export type HiddenNoteResponse = { data: StoredHiddenNoteRecord };
export type HiddenNoteListResponse = { data: StoredHiddenNoteRecord[] };
export type HiddenNoteDeleteResponse = { data: { id: string } };
export type MoveHiddenToMainResponse = { data: NoteDTO };

export interface ResetHiddenVaultOptions {
  /** Optional vaultId bound to the confirmed reset dialog to prevent deleting a replacement vault. */
  expectedVaultId?: string;
}

/** Storage contract for encrypted hidden notes and vault metadata across IndexedDB & PostgreSQL. */
export interface HiddenNotesStorage {
  getVaultStatus(signal?: AbortSignal): Promise<HiddenVaultStatus>;
  setupVault(payload: SetupHiddenVaultRequest, signal?: AbortSignal): Promise<HiddenVaultMetadata>;
  updateVault(payload: UpdateHiddenVaultRequest, signal?: AbortSignal): Promise<HiddenVaultMetadata>;
  /** Permanently deletes all hidden notes (retiring their UUIDs in tombstones) and clears vault metadata. */
  resetVault(options?: ResetHiddenVaultOptions, signal?: AbortSignal): Promise<void>;
  listHiddenNotes(signal?: AbortSignal): Promise<StoredHiddenNoteRecord[]>;
  createHiddenNote(payload: CreateHiddenNoteRequest, signal?: AbortSignal): Promise<StoredHiddenNoteRecord>;
  updateHiddenNote(
    id: string,
    payload: UpdateHiddenNoteRequest,
    signal?: AbortSignal,
  ): Promise<StoredHiddenNoteRecord>;
  /** Permanently removes the hidden note and retires its UUID in tombstones. */
  deleteHiddenNote(id: string, signal?: AbortSignal): Promise<void>;
  /** Atomically moves an existing live note from Main -> Hidden without creating a tombstone. */
  moveMainNoteToHidden(
    payload: MoveMainNoteToHiddenRequest,
    signal?: AbortSignal,
  ): Promise<StoredHiddenNoteRecord>;
  /** Atomically moves an existing hidden note from Hidden -> Main without creating a tombstone. */
  moveHiddenNoteToMain(
    payload: MoveHiddenNoteToMainRequest,
    signal?: AbortSignal,
  ): Promise<NoteDTO>;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Synchronous FIPS 180-4 SHA-256 hex digest (safe inside IndexedDB transactions and non-secure contexts). */
function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, bitLenHi, false);
  view.setUint32(paddedLength - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Computes a deterministic 64-hex SHA-256 version token covering every canonical NoteDTO field.
 * Detects concurrent edits even when updatedAt is clamped at the max ISO date (9999-12-31T23:59:59.999Z).
 */
export function computeNoteVersionToken(note: NoteDTO): string {
  return sha256HexSync(
    JSON.stringify([
      note.id.toLowerCase(),
      note.title,
      note.content,
      note.color,
      note.status,
      note.priority,
      note.date,
      note.checklist.map((item) => [item.id.toLowerCase(), item.text, item.checked]),
      note.width,
      note.height,
      note.isMinimized,
      note.x,
      note.y,
      note.zIndex,
      note.createdAt,
      note.updatedAt,
    ]),
  );
}
