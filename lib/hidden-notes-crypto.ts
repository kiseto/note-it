import {
  HIDDEN_ENVELOPE_VERSION,
  HIDDEN_NOTES_LIMITS,
  HIDDEN_VAULT_VERSION,
  type EncryptedNoteEnvelope,
  type HiddenNotePlaintext,
  type HiddenVaultMetadata,
  type RsaOaepPublicKeyJwk,
  type SetupHiddenVaultRequest,
  type UpdateHiddenVaultRequest,
} from "./contracts/hidden-notes";
import {
  encryptedNoteEnvelopeSchema,
  hiddenNotePlaintextSchema,
  hiddenPasswordInput,
  rsaOaepPublicKeyJwkSchema,
  storedHiddenNotePlaintextSchema,
} from "./contracts/hidden-notes-validation";
import type { NoteDTO } from "./contracts/notes";
import { noteId } from "./contracts/notes-validation";

const VAULT_VERIFIER_SENTINEL = "note-it-hidden-vault-v1";
const AAD_VAULT_KEY = "note-it:vault-key:v1";
const AAD_VAULT_VERIFIER = "note-it:vault-verifier:v1";
const AAD_SEAL_PRIVATE_KEY = "note-it:seal-private-key:v1";
const AAD_NOTE_PREFIX = "note-it:hidden-note:v1:";

export class HiddenVaultCryptoError extends Error {
  readonly code:
    | "CRYPTO_UNAVAILABLE"
    | "INVALID_PASSWORD"
    | "CORRUPTED_VAULT"
    | "CORRUPTED_ENVELOPE"
    | "INVALID_INPUT";

  constructor(
    code:
      | "CRYPTO_UNAVAILABLE"
      | "INVALID_PASSWORD"
      | "CORRUPTED_VAULT"
      | "CORRUPTED_ENVELOPE"
      | "INVALID_INPUT",
    message: string,
  ) {
    super(message);
    this.name = "HiddenVaultCryptoError";
    this.code = code;
  }
}

/** Unlocked in-memory session keys. Never serialize or persist outside RAM. */
export interface HiddenVaultSessionKeys {
  readonly vaultId: string;
  readonly keyVersion: number;
  readonly vaultKey: CryptoKey;
  readonly sealPublicKey: CryptoKey;
  readonly sealPublicKeyJwk: RsaOaepPublicKeyJwk;
  readonly sealPrivateKey: CryptoKey;
}

export function isWebCryptoAvailable(): boolean {
  return (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.subtle !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  );
}

function requireSubtle(): SubtleCrypto {
  if (!isWebCryptoAvailable()) {
    throw new HiddenVaultCryptoError(
      "CRYPTO_UNAVAILABLE",
      "Web Crypto is unavailable in this browser context. Open Note It! over HTTPS or localhost to use Hidden notes.",
    );
  }
  return globalThis.crypto.subtle;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  if (!isWebCryptoAvailable()) {
    throw new HiddenVaultCryptoError(
      "CRYPTO_UNAVAILABLE",
      "Web Crypto is unavailable in this browser context. Open Note It! over HTTPS or localhost to use Hidden notes.",
    );
  }
  const bytes = new Uint8Array(new ArrayBuffer(length));
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function toUtf8(value: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(value);
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  copy.set(encoded);
  return copy;
}

function fromUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  if (typeof Buffer !== "undefined") {
    const decoded = Buffer.from(value, "base64");
    const out = new Uint8Array(new ArrayBuffer(decoded.byteLength));
    out.set(decoded);
    return out;
  }
  const binary = atob(value);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function canonicalNoteId(id: string): string {
  const parsed = noteId.safeParse(id);
  if (!parsed.success) {
    throw new HiddenVaultCryptoError("INVALID_INPUT", "Note ID must be a valid UUID.");
  }
  return parsed.data.toLowerCase();
}

async function deriveKek(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const subtle = requireSubtle();
  const baseKey = await subtle.importKey(
    "raw",
    toUtf8(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations,
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function aesGcmEncrypt(
  key: CryptoKey,
  plaintext: Uint8Array<ArrayBuffer>,
  aad: string,
): Promise<{ iv: string; ciphertext: string }> {
  const subtle = requireSubtle();
  const iv = randomBytes(HIDDEN_NOTES_LIMITS.ivBytes);
  const encrypted = await subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: toUtf8(aad),
    },
    key,
    plaintext,
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

async function aesGcmDecrypt(
  key: CryptoKey,
  ivBase64: string,
  ciphertextBase64: string,
  aad: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const subtle = requireSubtle();
  const iv = base64ToBytes(ivBase64);
  const ciphertext = base64ToBytes(ciphertextBase64);
  const decrypted = await subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: toUtf8(aad),
    },
    key,
    ciphertext,
  );
  const out = new Uint8Array(new ArrayBuffer(decrypted.byteLength));
  out.set(new Uint8Array(decrypted));
  return out;
}

export async function setupVaultCrypto(
  password: string,
  options?: { iterations?: number },
): Promise<{
  request: SetupHiddenVaultRequest;
  sessionKeys: HiddenVaultSessionKeys;
}> {
  const validPassword = hiddenPasswordInput.safeParse(password);
  if (!validPassword.success) {
    throw new HiddenVaultCryptoError(
      "INVALID_INPUT",
      validPassword.error.issues[0]?.message ?? "Enter a valid password.",
    );
  }

  const subtle = requireSubtle();
  const iterations = options?.iterations ?? HIDDEN_NOTES_LIMITS.kdfIterationsDefault;
  if (
    !Number.isInteger(iterations) ||
    iterations < HIDDEN_NOTES_LIMITS.kdfIterationsMin ||
    iterations > HIDDEN_NOTES_LIMITS.kdfIterationsMax
  ) {
    throw new HiddenVaultCryptoError("INVALID_INPUT", "Invalid key derivation iteration count.");
  }

  const salt = randomBytes(HIDDEN_NOTES_LIMITS.saltBytes);
  const kek = await deriveKek(validPassword.data, salt, iterations);

  // Random 256-bit Vault DEK (extractable once at setup/password-change or held in RAM).
  const rawVaultKey = randomBytes(32);
  const vaultKey = await subtle.importKey(
    "raw",
    rawVaultKey,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
  const wrappedVault = await aesGcmEncrypt(kek, rawVaultKey, AAD_VAULT_KEY);
  rawVaultKey.fill(0);

  const verifier = await aesGcmEncrypt(vaultKey, toUtf8(VAULT_VERIFIER_SENTINEL), AAD_VAULT_VERIFIER);

  // RSA-OAEP-256 keypair allows sealing notes moved from Main -> Hidden while vault is locked.
  const rsaPair = await subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 2048,
      publicExponent: new Uint8Array([0x01, 0x00, 0x01]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"],
  );

  const exportedPublic = await subtle.exportKey("jwk", rsaPair.publicKey);
  const parsedPublicJwk = rsaOaepPublicKeyJwkSchema.safeParse({
    kty: exportedPublic.kty,
    alg: exportedPublic.alg ?? "RSA-OAEP-256",
    n: exportedPublic.n,
    e: exportedPublic.e,
    ext: true,
    key_ops: ["encrypt"],
  });
  if (!parsedPublicJwk.success) {
    throw new HiddenVaultCryptoError("CORRUPTED_VAULT", "Could not export public sealing key.");
  }

  const rawPrivatePkcs8 = new Uint8Array(await subtle.exportKey("pkcs8", rsaPair.privateKey));
  const pkcs8Buffer = new Uint8Array(new ArrayBuffer(rawPrivatePkcs8.byteLength));
  pkcs8Buffer.set(rawPrivatePkcs8);
  const wrappedPrivate = await aesGcmEncrypt(vaultKey, pkcs8Buffer, AAD_SEAL_PRIVATE_KEY);
  pkcs8Buffer.fill(0);

  const request: SetupHiddenVaultRequest = {
    version: HIDDEN_VAULT_VERSION,
    kdf: {
      alg: "PBKDF2",
      hash: "SHA-256",
      iterations,
      salt: bytesToBase64(salt),
    },
    wrappedVaultKey: wrappedVault.ciphertext,
    wrappedVaultKeyIv: wrappedVault.iv,
    verifier: verifier.ciphertext,
    verifierIv: verifier.iv,
    sealPublicKeyJwk: parsedPublicJwk.data,
    wrappedSealPrivateKey: wrappedPrivate.ciphertext,
    wrappedSealPrivateKeyIv: wrappedPrivate.iv,
  };

  return {
    request,
    sessionKeys: {
      vaultId: "",
      keyVersion: 1,
      vaultKey,
      sealPublicKey: rsaPair.publicKey,
      sealPublicKeyJwk: parsedPublicJwk.data,
      sealPrivateKey: rsaPair.privateKey,
    },
  };
}

export async function unlockVaultCrypto(
  password: string,
  vault: HiddenVaultMetadata,
): Promise<HiddenVaultSessionKeys> {
  if (typeof password !== "string" || password.length === 0) {
    throw new HiddenVaultCryptoError("INVALID_PASSWORD", "Incorrect password. Try again.");
  }

  const subtle = requireSubtle();
  const salt = base64ToBytes(vault.kdf.salt);
  const kek = await deriveKek(password, salt, vault.kdf.iterations);

  let rawVaultKey: Uint8Array<ArrayBuffer>;
  try {
    rawVaultKey = await aesGcmDecrypt(
      kek,
      vault.wrappedVaultKeyIv,
      vault.wrappedVaultKey,
      AAD_VAULT_KEY,
    );
  } catch {
    throw new HiddenVaultCryptoError("INVALID_PASSWORD", "Incorrect password. Try again.");
  }

  if (rawVaultKey.byteLength !== 32) {
    rawVaultKey.fill(0);
    throw new HiddenVaultCryptoError("CORRUPTED_VAULT", "Stored hidden vault metadata is corrupted.");
  }

  const vaultKey = await subtle.importKey(
    "raw",
    rawVaultKey,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
  rawVaultKey.fill(0);

  // Verify the unwrapped DEK against the stored verifier sentinel.
  try {
    const verifierBytes = await aesGcmDecrypt(
      vaultKey,
      vault.verifierIv,
      vault.verifier,
      AAD_VAULT_VERIFIER,
    );
    if (fromUtf8(verifierBytes) !== VAULT_VERIFIER_SENTINEL) {
      throw new Error("Verifier mismatch");
    }
  } catch {
    throw new HiddenVaultCryptoError("CORRUPTED_VAULT", "Stored hidden vault verifier failed.");
  }

  // Unwrap the RSA-OAEP-256 private key and import the public key.
  let sealPublicKey: CryptoKey;
  let sealPrivateKey: CryptoKey;
  try {
    const rawPrivate = await aesGcmDecrypt(
      vaultKey,
      vault.wrappedSealPrivateKeyIv,
      vault.wrappedSealPrivateKey,
      AAD_SEAL_PRIVATE_KEY,
    );
    sealPrivateKey = await subtle.importKey(
      "pkcs8",
      rawPrivate,
      { name: "RSA-OAEP", hash: "SHA-256" },
      false,
      ["decrypt"],
    );
    rawPrivate.fill(0);
    sealPublicKey = await subtle.importKey(
      "jwk",
      vault.sealPublicKeyJwk,
      { name: "RSA-OAEP", hash: "SHA-256" },
      false,
      ["encrypt"],
    );
  } catch {
    throw new HiddenVaultCryptoError("CORRUPTED_VAULT", "Could not unlock hidden vault sealing keys.");
  }

  return {
    vaultId: vault.vaultId,
    keyVersion: vault.keyVersion,
    vaultKey,
    sealPublicKey,
    sealPublicKeyJwk: vault.sealPublicKeyJwk,
    sealPrivateKey,
  };
}

/**
 * Re-wraps the existing Vault DEK under a new password (instant regardless of note count).
 * Requires verifying the current password against the vault metadata first.
 */
export async function changeVaultPasswordCrypto(
  currentPassword: string,
  newPassword: string,
  vault: HiddenVaultMetadata,
  options?: { iterations?: number },
): Promise<{
  request: UpdateHiddenVaultRequest;
  sessionKeys: HiddenVaultSessionKeys;
}> {
  const validNew = hiddenPasswordInput.safeParse(newPassword);
  if (!validNew.success) {
    throw new HiddenVaultCryptoError(
      "INVALID_INPUT",
      validNew.error.issues[0]?.message ?? "Enter a valid new password.",
    );
  }

  const currentKeys = await unlockVaultCrypto(currentPassword, vault);
  const subtle = requireSubtle();
  const iterations = options?.iterations ?? HIDDEN_NOTES_LIMITS.kdfIterationsDefault;
  const nextSalt = randomBytes(HIDDEN_NOTES_LIMITS.saltBytes);
  const nextKek = await deriveKek(validNew.data, nextSalt, iterations);

  const exportedRaw = new Uint8Array(await subtle.exportKey("raw", currentKeys.vaultKey));
  const rawBuffer = new Uint8Array(new ArrayBuffer(exportedRaw.byteLength));
  rawBuffer.set(exportedRaw);
  const wrappedVault = await aesGcmEncrypt(nextKek, rawBuffer, AAD_VAULT_KEY);
  rawBuffer.fill(0);

  return {
    request: {
      expectedVaultId: vault.vaultId,
      expectedKeyVersion: vault.keyVersion,
      kdf: {
        alg: "PBKDF2",
        hash: "SHA-256",
        iterations,
        salt: bytesToBase64(nextSalt),
      },
      wrappedVaultKey: wrappedVault.ciphertext,
      wrappedVaultKeyIv: wrappedVault.iv,
    },
    sessionKeys: {
      ...currentKeys,
      vaultId: vault.vaultId,
      keyVersion: vault.keyVersion + 1,
    },
  };
}

export function extractHiddenNotePlaintext(note: Pick<
  NoteDTO,
  | "title"
  | "content"
  | "color"
  | "status"
  | "priority"
  | "date"
  | "checklist"
  | "width"
  | "height"
  | "isMinimized"
  | "x"
  | "y"
>): HiddenNotePlaintext {
  return {
    title: note.title,
    content: note.content,
    color: note.color,
    status: note.status,
    priority: note.priority,
    date: note.date,
    checklist: note.checklist.map((item) => ({
      id: item.id.toLowerCase(),
      text: item.text,
      checked: item.checked,
    })),
    width: note.width,
    height: note.height,
    isMinimized: note.isMinimized,
    x: note.x,
    y: note.y,
  };
}

/** Encrypts a note payload directly with the unlocked Vault DEK. */
export async function encryptHiddenNotePayload(
  id: string,
  plaintext: HiddenNotePlaintext,
  vaultKey: CryptoKey,
): Promise<EncryptedNoteEnvelope> {
  const key = canonicalNoteId(id);
  const parsed = hiddenNotePlaintextSchema.safeParse(plaintext);
  if (!parsed.success) {
    throw new HiddenVaultCryptoError(
      "INVALID_INPUT",
      parsed.error.issues[0]?.message ?? "Check the note fields and try again.",
    );
  }
  const normalized: HiddenNotePlaintext = {
    ...parsed.data,
    checklist: parsed.data.checklist.map((item) => ({ ...item, id: item.id.toLowerCase() })),
  };
  const encrypted = await aesGcmEncrypt(
    vaultKey,
    toUtf8(JSON.stringify(normalized)),
    `${AAD_NOTE_PREFIX}${key}`,
  );
  const envelope: EncryptedNoteEnvelope = {
    v: HIDDEN_ENVELOPE_VERSION,
    mode: "vault",
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
  };
  if (!encryptedNoteEnvelopeSchema.safeParse(envelope).success) {
    throw new HiddenVaultCryptoError("INVALID_INPUT", "Encrypted note exceeds the maximum allowed size.");
  }
  return envelope;
}

/**
 * Encrypts a note payload while the vault is LOCKED using the vault's public RSA-OAEP-256 key
 * and an ephemeral AES-256-GCM key, matching the 1-click "Move to Hidden notes" workflow.
 */
export async function sealHiddenNotePayload(
  id: string,
  plaintext: HiddenNotePlaintext,
  sealPublicKeyJwk: RsaOaepPublicKeyJwk,
): Promise<EncryptedNoteEnvelope> {
  const key = canonicalNoteId(id);
  const parsed = hiddenNotePlaintextSchema.safeParse(plaintext);
  if (!parsed.success) {
    throw new HiddenVaultCryptoError(
      "INVALID_INPUT",
      parsed.error.issues[0]?.message ?? "Check the note fields and try again.",
    );
  }
  const parsedJwk = rsaOaepPublicKeyJwkSchema.safeParse(sealPublicKeyJwk);
  if (!parsedJwk.success) {
    throw new HiddenVaultCryptoError("CORRUPTED_VAULT", "Invalid hidden vault public sealing key.");
  }

  const subtle = requireSubtle();
  const publicKey = await subtle.importKey(
    "jwk",
    parsedJwk.data,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );

  const rawEphemeralKey = randomBytes(32);
  const ephemeralKey = await subtle.importKey(
    "raw",
    rawEphemeralKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const wrappedKeyBuf = await subtle.encrypt(
    { name: "RSA-OAEP" },
    publicKey,
    rawEphemeralKey,
  );
  rawEphemeralKey.fill(0);

  const normalized: HiddenNotePlaintext = {
    ...parsed.data,
    checklist: parsed.data.checklist.map((item) => ({ ...item, id: item.id.toLowerCase() })),
  };
  const encrypted = await aesGcmEncrypt(
    ephemeralKey,
    toUtf8(JSON.stringify(normalized)),
    `${AAD_NOTE_PREFIX}${key}`,
  );

  const envelope: EncryptedNoteEnvelope = {
    v: HIDDEN_ENVELOPE_VERSION,
    mode: "sealed",
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    wrappedKey: bytesToBase64(new Uint8Array(wrappedKeyBuf)),
  };
  if (!encryptedNoteEnvelopeSchema.safeParse(envelope).success) {
    throw new HiddenVaultCryptoError("INVALID_INPUT", "Encrypted note exceeds the maximum allowed size.");
  }
  return envelope;
}

/** Decrypts either a "vault" or "sealed" envelope back into a validated HiddenNotePlaintext. */
export async function decryptHiddenNoteEnvelope(
  id: string,
  envelope: EncryptedNoteEnvelope,
  sessionKeys: HiddenVaultSessionKeys,
): Promise<HiddenNotePlaintext> {
  const key = canonicalNoteId(id);
  const parsedEnv = encryptedNoteEnvelopeSchema.safeParse(envelope);
  if (!parsedEnv.success) {
    throw new HiddenVaultCryptoError("CORRUPTED_ENVELOPE", "Encrypted hidden note format is invalid.");
  }

  const subtle = requireSubtle();
  let decryptKey: CryptoKey = sessionKeys.vaultKey;
  if (parsedEnv.data.mode === "sealed") {
    try {
      const rawEphemeral = new Uint8Array(
        await subtle.decrypt(
          { name: "RSA-OAEP" },
          sessionKeys.sealPrivateKey,
          base64ToBytes(parsedEnv.data.wrappedKey!),
        ),
      );
      if (rawEphemeral.byteLength !== 32) {
        rawEphemeral.fill(0);
        throw new Error("Invalid ephemeral key length");
      }
      const keyBuf = new Uint8Array(new ArrayBuffer(32));
      keyBuf.set(rawEphemeral);
      rawEphemeral.fill(0);
      decryptKey = await subtle.importKey(
        "raw",
        keyBuf,
        { name: "AES-GCM", length: 256 },
        false,
        ["decrypt"],
      );
      keyBuf.fill(0);
    } catch {
      throw new HiddenVaultCryptoError("CORRUPTED_ENVELOPE", "Could not unwrap sealed hidden note key.");
    }
  }

  let jsonText: string;
  try {
    const plaintextBytes = await aesGcmDecrypt(
      decryptKey,
      parsedEnv.data.iv,
      parsedEnv.data.ciphertext,
      `${AAD_NOTE_PREFIX}${key}`,
    );
    jsonText = fromUtf8(plaintextBytes);
  } catch {
    throw new HiddenVaultCryptoError("CORRUPTED_ENVELOPE", "Could not decrypt hidden note.");
  }

  let rawValue: unknown;
  try {
    rawValue = JSON.parse(jsonText);
  } catch {
    throw new HiddenVaultCryptoError("CORRUPTED_ENVELOPE", "Decrypted hidden note payload is malformed.");
  }

  const parsedPayload = storedHiddenNotePlaintextSchema.safeParse(rawValue);
  if (!parsedPayload.success) {
    throw new HiddenVaultCryptoError("CORRUPTED_ENVELOPE", "Decrypted hidden note failed validation.");
  }

  return {
    ...parsedPayload.data,
    checklist: parsedPayload.data.checklist.map((item) => ({
      ...item,
      id: item.id.toLowerCase(),
    })),
  };
}
