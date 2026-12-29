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
  expectedKeyVersion: number;
  kdf: HiddenVaultKdfParams;
  wrappedVaultKey: string;
  wrappedVaultKeyIv: string;
}

export interface CreateHiddenNoteRequest {
  id: string;
  envelope: EncryptedNoteEnvelope;
}

/** At least one of envelope or bringToFront is required at runtime. */
export interface UpdateHiddenNoteRequest {
  envelope?: EncryptedNoteEnvelope;
  bringToFront?: true;
}

export interface MoveMainNoteToHiddenRequest {
  id: string;
  envelope: EncryptedNoteEnvelope;
  expectedKeyVersion: number;
}

export interface MoveHiddenNoteToMainRequest {
  id: string;
  note: Omit<CreateNoteRequest, "id">;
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

/** Storage contract for encrypted hidden notes and vault metadata across IndexedDB & PostgreSQL. */
export interface HiddenNotesStorage {
  getVaultStatus(signal?: AbortSignal): Promise<HiddenVaultStatus>;
  setupVault(payload: SetupHiddenVaultRequest, signal?: AbortSignal): Promise<HiddenVaultMetadata>;
  updateVault(payload: UpdateHiddenVaultRequest, signal?: AbortSignal): Promise<HiddenVaultMetadata>;
  /** Permanently deletes all hidden notes (retiring their UUIDs in tombstones) and clears vault metadata. */
  resetVault(signal?: AbortSignal): Promise<void>;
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
