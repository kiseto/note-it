import assert from "node:assert/strict";
import test from "node:test";

import {
  THEME_PREFERENCE_STORAGE_KEY,
  applyThemePreferenceToDocument,
  parseExplicitThemePreference,
  readExplicitThemePreference,
  resetThemePreferenceFallbackForTests,
  resolvePublicTheme,
  resolveWorkspaceTheme,
  writeExplicitThemePreference,
  type ThemeStorageLike,
} from "./theme-preference";

function createMemoryStorage(initial: Record<string, string> = {}): ThemeStorageLike & {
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
    removeItem(key) {
      data.delete(key);
    },
  };
}

function createFakeDoc() {
  const classes = new Set<string>(["dark"]);
  const dataset: Record<string, string | undefined> = {
    workspaceTheme: "dark",
  };
  return {
    classes,
    dataset,
    documentElement: {
      dataset,
      classList: {
        add(name: string) {
          classes.add(name);
        },
        remove(name: string) {
          classes.delete(name);
        },
      },
      removeAttribute(attr: string) {
        if (attr === "data-theme-preference") {
          delete dataset.themePreference;
        }
      },
    },
  } as unknown as {
    classes: Set<string>;
    dataset: Record<string, string | undefined>;
    documentElement: HTMLElement;
  };
}

test("defaults preserve public system and workspace dark when no explicit preference is saved", () => {
  resetThemePreferenceFallbackForTests();
  const storage = createMemoryStorage();
  const explicit = readExplicitThemePreference(storage);
  assert.equal(explicit, null);
  assert.equal(resolvePublicTheme(explicit), "system");
  assert.equal(resolveWorkspaceTheme(explicit), "dark");
});

test("parseExplicitThemePreference accepts only light or dark", () => {
  assert.equal(parseExplicitThemePreference("light"), "light");
  assert.equal(parseExplicitThemePreference("dark"), "dark");
  assert.equal(parseExplicitThemePreference("system"), null);
  assert.equal(parseExplicitThemePreference("invalid"), null);
  assert.equal(parseExplicitThemePreference(null), null);
});

test("writing explicit light/dark persists, updates document root, and clearing restores route defaults", () => {
  resetThemePreferenceFallbackForTests();
  const storage = createMemoryStorage();
  const fakeDoc = createFakeDoc();

  assert.equal(writeExplicitThemePreference("light", storage, fakeDoc), true);
  assert.equal(storage.data.get(THEME_PREFERENCE_STORAGE_KEY), "light");
  assert.equal(readExplicitThemePreference(storage), "light");
  assert.equal(resolveWorkspaceTheme(readExplicitThemePreference(storage)), "light");
  assert.equal(resolvePublicTheme(readExplicitThemePreference(storage)), "light");
  assert.equal(fakeDoc.dataset.themePreference, "light");
  assert.equal(fakeDoc.dataset.workspaceTheme, "light");
  assert.equal(fakeDoc.classes.has("dark"), false);

  assert.equal(writeExplicitThemePreference("dark", storage, fakeDoc), true);
  assert.equal(storage.data.get(THEME_PREFERENCE_STORAGE_KEY), "dark");
  assert.equal(fakeDoc.dataset.themePreference, "dark");
  assert.equal(fakeDoc.dataset.workspaceTheme, "dark");
  assert.equal(fakeDoc.classes.has("dark"), true);

  assert.equal(writeExplicitThemePreference(null, storage, fakeDoc), true);
  assert.equal(storage.data.has(THEME_PREFERENCE_STORAGE_KEY), false);
  assert.equal(readExplicitThemePreference(storage), null);
  assert.equal(resolvePublicTheme(readExplicitThemePreference(storage)), "system");
  assert.equal(resolveWorkspaceTheme(readExplicitThemePreference(storage)), "dark");
  assert.equal(fakeDoc.dataset.themePreference, undefined);
  assert.equal(fakeDoc.dataset.workspaceTheme, "dark");
  assert.equal(fakeDoc.classes.has("dark"), true);
});

test("falls back cleanly to in-memory preference when localStorage throws", () => {
  resetThemePreferenceFallbackForTests();
  const throwingStorage: ThemeStorageLike = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
    removeItem() {
      throw new Error("blocked");
    },
  };
  const fakeDoc = createFakeDoc();

  assert.equal(readExplicitThemePreference(throwingStorage), null);
  assert.equal(writeExplicitThemePreference("light", throwingStorage, fakeDoc), false);
  assert.equal(readExplicitThemePreference(throwingStorage), "light");
  assert.equal(fakeDoc.classes.has("dark"), false);

  applyThemePreferenceToDocument(null, fakeDoc);
  assert.equal(fakeDoc.classes.has("dark"), true);
  resetThemePreferenceFallbackForTests();
});

test("a blocked write or clear takes precedence over a readable saved theme", () => {
  const storage = createMemoryStorage({ [THEME_PREFERENCE_STORAGE_KEY]: "dark" });
  const blocked = () => { throw new Error("blocked write"); };
  storage.setItem = blocked;
  storage.removeItem = blocked;
  try {
    assert.equal(readExplicitThemePreference(storage), "dark");
    assert.equal(writeExplicitThemePreference("light", storage), false);
    assert.equal(readExplicitThemePreference(storage), "light");
    assert.equal(writeExplicitThemePreference(null, storage), false);
    assert.equal(readExplicitThemePreference(storage), null);
  } finally {
    resetThemePreferenceFallbackForTests();
  }
});
