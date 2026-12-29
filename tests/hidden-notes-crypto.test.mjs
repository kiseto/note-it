import assert from "node:assert/strict";
import test from "node:test";

import { HIDDEN_NOTES_LIMITS } from "../lib/contracts/hidden-notes.ts";
import {
  encryptedNoteEnvelopeSchema,
  setupHiddenVaultInput,
  updateHiddenVaultInput,
} from "../lib/contracts/hidden-notes-validation.ts";
import {
  changeVaultPasswordCrypto,
  decryptHiddenNoteEnvelope,
  encryptHiddenNotePayload,
  HiddenVaultCryptoError,
  isWebCryptoAvailable,
  sealHiddenNotePayload,
  setupVaultCrypto,
  unlockVaultCrypto,
} from "../lib/hidden-notes-crypto.ts";

const FAST_TEST_ITERATIONS = HIDDEN_NOTES_LIMITS.kdfIterationsMin;

const SAMPLE_NOTE_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_NOTE_ID = "22222222-2222-4222-8222-222222222222";

const SAMPLE_PLAINTEXT = {
  title: "Gift ideas",
  content: "Ceramics workshop or a weekend away.\n#ideas 🚀",
  color: "peach",
  status: "in_progress",
  priority: "high",
  date: "2026-12-06",
  checklist: [
    {
      id: "33333333-3333-4333-8333-333333333333",
      text: "Check studio dates",
      checked: false,
    },
  ],
  width: 340,
  height: 280,
  isMinimized: false,
  x: 1920,
  y: 1840,
};

function toStoredVaultMetadata(request, keyVersion = 1) {
  const now = new Date().toISOString();
  return {
    ...request,
    keyVersion,
    createdAt: now,
    updatedAt: now,
  };
}

test("Web Crypto is available in Node test runtime", () => {
  assert.equal(isWebCryptoAvailable(), true);
});

test("setup, unlock, wrong password rejection, and vault-mode encrypt/decrypt round-trip", async () => {
  const { request, sessionKeys } = await setupVaultCrypto("correct-horse-99", {
    iterations: FAST_TEST_ITERATIONS,
  });
  assert.equal(setupHiddenVaultInput.safeParse(request).success, true);

  const vault = toStoredVaultMetadata(request, 1);

  await assert.rejects(
    () => unlockVaultCrypto("wrong-password-1", vault),
    (err) => err instanceof HiddenVaultCryptoError && err.code === "INVALID_PASSWORD",
  );

  const unlocked = await unlockVaultCrypto("correct-horse-99", vault);
  const envelope = await encryptHiddenNotePayload(
    SAMPLE_NOTE_ID,
    SAMPLE_PLAINTEXT,
    sessionKeys.vaultKey,
  );
  assert.equal(envelope.mode, "vault");
  assert.equal(envelope.wrappedKey, undefined);
  assert.equal(encryptedNoteEnvelopeSchema.safeParse(envelope).success, true);

  assert.equal(envelope.ciphertext.includes("Gift ideas"), false);
  assert.equal(envelope.ciphertext.includes("Ceramics"), false);

  const decrypted = await decryptHiddenNoteEnvelope(SAMPLE_NOTE_ID, envelope, unlocked);
  assert.deepEqual(decrypted, SAMPLE_PLAINTEXT);

  // AAD binds ciphertext to canonical note UUID (prevents cross-note swapping)
  await assert.rejects(
    () => decryptHiddenNoteEnvelope(OTHER_NOTE_ID, envelope, unlocked),
    (err) => err instanceof HiddenVaultCryptoError && err.code === "CORRUPTED_ENVELOPE",
  );
});

test("sealed mode allows encrypting while locked and decrypting after unlock", async () => {
  const { request } = await setupVaultCrypto("vault-pass-2026", {
    iterations: FAST_TEST_ITERATIONS,
  });
  const vault = toStoredVaultMetadata(request, 1);

  const sealed = await sealHiddenNotePayload(
    SAMPLE_NOTE_ID.toUpperCase(),
    SAMPLE_PLAINTEXT,
    vault.sealPublicKeyJwk,
  );
  assert.equal(sealed.mode, "sealed");
  assert.equal(typeof sealed.wrappedKey, "string");
  assert.equal(encryptedNoteEnvelopeSchema.safeParse(sealed).success, true);

  const unlocked = await unlockVaultCrypto("vault-pass-2026", vault);
  const decrypted = await decryptHiddenNoteEnvelope(SAMPLE_NOTE_ID, sealed, unlocked);
  assert.deepEqual(decrypted, SAMPLE_PLAINTEXT);
});

test("changing password re-wraps Vault DEK without breaking existing vault or sealed notes", async () => {
  const { request, sessionKeys } = await setupVaultCrypto("old-password-123", {
    iterations: FAST_TEST_ITERATIONS,
  });
  const vaultV1 = toStoredVaultMetadata(request, 1);

  const vaultEnvelope = await encryptHiddenNotePayload(
    SAMPLE_NOTE_ID,
    SAMPLE_PLAINTEXT,
    sessionKeys.vaultKey,
  );
  const sealedEnvelope = await sealHiddenNotePayload(
    OTHER_NOTE_ID,
    SAMPLE_PLAINTEXT,
    vaultV1.sealPublicKeyJwk,
  );

  await assert.rejects(
    () =>
      changeVaultPasswordCrypto("not-old-password", "new-password-456", vaultV1, {
        iterations: FAST_TEST_ITERATIONS,
      }),
    (err) => err instanceof HiddenVaultCryptoError && err.code === "INVALID_PASSWORD",
  );

  const changed = await changeVaultPasswordCrypto(
    "old-password-123",
    "new-password-456",
    vaultV1,
    { iterations: FAST_TEST_ITERATIONS },
  );
  assert.equal(updateHiddenVaultInput.safeParse(changed.request).success, true);
  assert.equal(changed.request.expectedKeyVersion, 1);

  const vaultV2 = {
    ...vaultV1,
    keyVersion: 2,
    kdf: changed.request.kdf,
    wrappedVaultKey: changed.request.wrappedVaultKey,
    wrappedVaultKeyIv: changed.request.wrappedVaultKeyIv,
    updatedAt: new Date().toISOString(),
  };

  await assert.rejects(
    () => unlockVaultCrypto("old-password-123", vaultV2),
    (err) => err instanceof HiddenVaultCryptoError && err.code === "INVALID_PASSWORD",
  );

  const unlockedV2 = await unlockVaultCrypto("new-password-456", vaultV2);
  assert.equal(unlockedV2.keyVersion, 2);
  assert.deepEqual(
    await decryptHiddenNoteEnvelope(SAMPLE_NOTE_ID, vaultEnvelope, unlockedV2),
    SAMPLE_PLAINTEXT,
  );
  assert.deepEqual(
    await decryptHiddenNoteEnvelope(OTHER_NOTE_ID, sealedEnvelope, unlockedV2),
    SAMPLE_PLAINTEXT,
  );
});

test("rejects short/blank passwords and private JWK parameters", async () => {
  await assert.rejects(
    () => setupVaultCrypto("short", { iterations: FAST_TEST_ITERATIONS }),
    (err) => err instanceof HiddenVaultCryptoError && err.code === "INVALID_INPUT",
  );
  await assert.rejects(
    () => setupVaultCrypto("        ", { iterations: FAST_TEST_ITERATIONS }),
    (err) => err instanceof HiddenVaultCryptoError && err.code === "INVALID_INPUT",
  );

  const { request } = await setupVaultCrypto("valid-pass-1234", {
    iterations: FAST_TEST_ITERATIONS,
  });
  const leakedPrivateJwk = {
    ...request,
    sealPublicKeyJwk: { ...request.sealPublicKeyJwk, d: "leaked-private-component" },
  };
  assert.equal(setupHiddenVaultInput.safeParse(leakedPrivateJwk).success, false);
});
