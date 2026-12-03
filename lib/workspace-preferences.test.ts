import assert from "node:assert/strict";
import test from "node:test";

import {
  OFFSCREEN_ALERTS_STORAGE_KEY,
  readOffscreenAlertsEnabled,
  resetOffscreenAlertsFallbackForTests,
  writeOffscreenAlertsEnabled,
  type PreferenceStorageLike,
} from "./workspace-preferences";

function createMemoryStorage(initial: Record<string, string> = {}): PreferenceStorageLike & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem(key) {
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
  };
}

test("off-screen alerts preference defaults to enabled and persists disable/re-enable", () => {
  resetOffscreenAlertsFallbackForTests();
  const storage = createMemoryStorage();

  assert.equal(readOffscreenAlertsEnabled(storage), true);

  assert.equal(writeOffscreenAlertsEnabled(false, storage), true);
  assert.equal(storage.data.get(OFFSCREEN_ALERTS_STORAGE_KEY), "0");
  assert.equal(readOffscreenAlertsEnabled(storage), false);

  assert.equal(writeOffscreenAlertsEnabled(true, storage), true);
  assert.equal(storage.data.get(OFFSCREEN_ALERTS_STORAGE_KEY), "1");
  assert.equal(readOffscreenAlertsEnabled(storage), true);
});

test("invalid stored value falls back to enabled and throwing storage uses in-memory fallback", () => {
  resetOffscreenAlertsFallbackForTests();
  const badStorage = createMemoryStorage({
    [OFFSCREEN_ALERTS_STORAGE_KEY]: "unexpected",
  });
  assert.equal(readOffscreenAlertsEnabled(badStorage), true);

  const throwingStorage: PreferenceStorageLike = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  assert.equal(writeOffscreenAlertsEnabled(false, throwingStorage), false);
  assert.equal(readOffscreenAlertsEnabled(throwingStorage), false);
  assert.equal(writeOffscreenAlertsEnabled(true, throwingStorage), false);
  assert.equal(readOffscreenAlertsEnabled(throwingStorage), true);
  resetOffscreenAlertsFallbackForTests();
});

test("a blocked write takes precedence over readable off-screen settings", () => {
  const storage = createMemoryStorage({ [OFFSCREEN_ALERTS_STORAGE_KEY]: "0" });
  storage.setItem = () => { throw new Error("blocked write"); };
  try {
    assert.equal(readOffscreenAlertsEnabled(storage), false);
    assert.equal(writeOffscreenAlertsEnabled(true, storage), false);
    assert.equal(readOffscreenAlertsEnabled(storage), true);
  } finally {
    resetOffscreenAlertsFallbackForTests();
  }
});
