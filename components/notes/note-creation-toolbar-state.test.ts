import assert from "node:assert/strict";
import test from "node:test";

import {
  CREATION_TOOLBAR_COLLAPSE_DURATION_S,
  CREATION_TOOLBAR_EXPAND_DURATION_S,
  CREATION_TOOLBAR_STORAGE_KEY,
  readCreationToolbarCollapsed,
  shouldSuppressChromeContextMenu,
  subscribeCreationToolbarCollapsed,
  writeCreationToolbarCollapsed,
  type StorageLike,
} from "./note-creation-toolbar-state";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

test("readCreationToolbarCollapsed defaults to expanded for missing, invalid, or throwing storage", () => {
  assert.equal(readCreationToolbarCollapsed(null), false);
  assert.equal(readCreationToolbarCollapsed(createMemoryStorage()), false);
  assert.equal(
    readCreationToolbarCollapsed(createMemoryStorage({ [CREATION_TOOLBAR_STORAGE_KEY]: "0" })),
    false
  );
  assert.equal(
    readCreationToolbarCollapsed(createMemoryStorage({ [CREATION_TOOLBAR_STORAGE_KEY]: "true" })),
    false
  );
  assert.equal(
    readCreationToolbarCollapsed(createMemoryStorage({ [CREATION_TOOLBAR_STORAGE_KEY]: "1" })),
    true
  );

  const throwingStorage: StorageLike = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(readCreationToolbarCollapsed(throwingStorage), false);
});

test("writeCreationToolbarCollapsed persists preference, notifies listeners, and handles storage failures", () => {
  const storage = createMemoryStorage();
  let notifications = 0;
  const unsubscribe = subscribeCreationToolbarCollapsed(() => {
    notifications += 1;
  });

  try {
    assert.equal(writeCreationToolbarCollapsed(true, storage), true);
    assert.equal(storage.getItem(CREATION_TOOLBAR_STORAGE_KEY), "1");
    assert.equal(readCreationToolbarCollapsed(storage), true);
    assert.equal(notifications, 1);

    assert.equal(writeCreationToolbarCollapsed(false, storage), true);
    assert.equal(storage.getItem(CREATION_TOOLBAR_STORAGE_KEY), "0");
    assert.equal(readCreationToolbarCollapsed(storage), false);
    assert.equal(notifications, 2);

    const failingStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    assert.equal(writeCreationToolbarCollapsed(true, failingStorage), false);
    assert.equal(notifications, 3);
  } finally {
    unsubscribe();
  }
});

test("shouldSuppressChromeContextMenu suppresses only non-interactive chrome surfaces", () => {
  const nonInteractive = {
    isContentEditable: false,
    closest: () => null,
  } as unknown as EventTarget;
  assert.equal(shouldSuppressChromeContextMenu(nonInteractive), true);

  const interactiveLink = {
    isContentEditable: false,
    closest: (selector: string) => (selector.includes("a,") ? {} : null),
  } as unknown as EventTarget;
  assert.equal(shouldSuppressChromeContextMenu(interactiveLink), false);

  const editable = {
    isContentEditable: true,
    closest: () => null,
  } as unknown as EventTarget;
  assert.equal(shouldSuppressChromeContextMenu(editable), false);

  assert.equal(shouldSuppressChromeContextMenu(null), false);
  assert.equal(shouldSuppressChromeContextMenu({} as EventTarget), false);
});

test("creation toolbar GSAP durations remain within the 250-350ms restrained range", () => {
  assert.ok(
    CREATION_TOOLBAR_COLLAPSE_DURATION_S >= 0.25 &&
      CREATION_TOOLBAR_COLLAPSE_DURATION_S <= 0.35
  );
  assert.ok(
    CREATION_TOOLBAR_EXPAND_DURATION_S >= 0.25 &&
      CREATION_TOOLBAR_EXPAND_DURATION_S <= 0.35
  );
});
