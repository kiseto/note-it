import { clampInsertionToCodePointLimit } from "../../lib/note-text-limits";

export type EditableTextElement = HTMLInputElement | HTMLTextAreaElement;

export type TextSelectionDirection = "forward" | "backward" | "none";

export interface TextEditSnapshot {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  selectionDirection: TextSelectionDirection;
}

export interface TextEditShortcuts {
  undo: string;
  redo: string;
  cut: string;
  copy: string;
  paste: string;
  selectAll: string;
  pasteHint: string;
  cutHint: string;
  copyHint: string;
}

type MutationKind = "typing" | "delete" | "discrete" | null;

export interface FieldHistoryEntry {
  past: TextEditSnapshot[];
  present: TextEditSnapshot;
  future: TextEditSnapshot[];
  lastMutationAt: number;
  lastMutationKind: MutationKind;
  generation: number;
  pendingBefore: TextEditSnapshot | null;
}

const MAX_HISTORY_ENTRIES = 100;
const COALESCE_WINDOW_MS = 600;

export function isEditableTextElement(
  target: EventTarget | null
): target is EditableTextElement {
  return target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && target.type === "text");
}

export function isMacPlatform(navigatorLike?: {
  platform?: string;
  userAgent?: string;
  userAgentData?: { platform?: string };
}): boolean {
  const nav =
    navigatorLike ??
    (typeof navigator !== "undefined"
      ? (navigator as {
          platform?: string;
          userAgent?: string;
          userAgentData?: { platform?: string };
        })
      : undefined);
  if (!nav) return false;
  const uaPlatform = nav.userAgentData?.platform ?? "";
  const platform = nav.platform ?? "";
  const userAgent = nav.userAgent ?? "";
  const combined = `${uaPlatform} ${platform} ${userAgent}`;
  return /\b(mac|macintosh|macintel|macos)\b/i.test(combined);
}

export function getTextEditShortcuts(mac: boolean): TextEditShortcuts {
  if (mac) {
    return {
      undo: "⌘Z",
      redo: "⇧⌘Z",
      cut: "⌘X",
      copy: "⌘C",
      paste: "⌘V",
      selectAll: "⌘A",
      pasteHint: "⌘V",
      cutHint: "⌘X",
      copyHint: "⌘C",
    };
  }
  return {
    undo: "Ctrl+Z",
    redo: "Ctrl+Shift+Z",
    cut: "Ctrl+X",
    copy: "Ctrl+C",
    paste: "Ctrl+V",
    selectAll: "Ctrl+A",
    pasteHint: "Ctrl+V",
    cutHint: "Ctrl+X",
    copyHint: "Ctrl+C",
  };
}

export function captureTextSnapshot(el: EditableTextElement): TextEditSnapshot {
  return {
    value: el.value,
    selectionStart: el.selectionStart ?? el.value.length,
    selectionEnd: el.selectionEnd ?? el.value.length,
    selectionDirection: el.selectionDirection ?? "none",
  };
}

export function getSelectedText(snapshot: TextEditSnapshot): string {
  return snapshot.value.slice(snapshot.selectionStart, snapshot.selectionEnd);
}

export function restoreTextSelection(
  el: EditableTextElement,
  snapshot: TextEditSnapshot
): void {
  el.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd, snapshot.selectionDirection);
}

export function normalizeTextForTarget(text: string, singleLine: boolean): string {
  if (!singleLine) {
    return text.replace(/\r\n?/g, "\n");
  }
  return text.replace(/\r\n?|\n/g, " ");
}

export function computeCutSnapshot(snapshot: TextEditSnapshot): TextEditSnapshot | null {
  const { value, selectionStart, selectionEnd } = snapshot;
  if (selectionStart === selectionEnd) return null;
  return {
    value: value.slice(0, selectionStart) + value.slice(selectionEnd),
    selectionStart,
    selectionEnd: selectionStart,
    selectionDirection: "none",
  };
}

export function getElementMaxCodePoints(el: EditableTextElement): number | undefined {
  const raw = el.dataset?.maxCodePoints;
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function computePasteSnapshot(
  snapshot: TextEditSnapshot,
  rawText: string,
  singleLine: boolean,
  maxCodePoints?: number
): { snapshot: TextEditSnapshot; insertedText: string; truncated: boolean; noOp: boolean } {
  if (maxCodePoints !== undefined) {
    const result = clampInsertionToCodePointLimit(
      snapshot.value,
      snapshot.selectionStart,
      snapshot.selectionEnd,
      rawText,
      maxCodePoints,
      singleLine
    );
    return {
      snapshot: {
        value: result.nextValue,
        selectionStart: result.nextSelectionStart,
        selectionEnd: result.nextSelectionEnd,
        selectionDirection: result.noOp ? snapshot.selectionDirection : "none",
      },
      insertedText: result.insertedText,
      truncated: result.truncated,
      noOp: result.noOp,
    };
  }

  const insertedText = normalizeTextForTarget(rawText, singleLine);
  const { value, selectionStart, selectionEnd } = snapshot;
  const nextCaret = selectionStart + insertedText.length;

  return {
    snapshot: {
      value: value.slice(0, selectionStart) + insertedText + value.slice(selectionEnd),
      selectionStart: nextCaret,
      selectionEnd: nextCaret,
      selectionDirection: "none",
    },
    insertedText,
    truncated: false,
    noOp: false,
  };
}

export function applyEditableValueChange(
  el: EditableTextElement,
  next: TextEditSnapshot,
  inputType:
    | "historyUndo"
    | "historyRedo"
    | "deleteByCut"
    | "insertFromPaste"
    | "insertText"
    | "insertReplacementText",
  data: string | null = null
): void {
  const proto =
    typeof HTMLTextAreaElement !== "undefined" && el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor?.set) {
    descriptor.set.call(el, next.value);
  } else {
    el.value = next.value;
  }

  restoreTextSelection(el, next);

  let event: Event;
  try {
    event = new InputEvent("input", {
      bubbles: true,
      composed: true,
      inputType,
      data,
    });
  } catch {
    event = new Event("input", { bubbles: true, composed: true });
  }
  el.dispatchEvent(event);
}

/**
 * Apply a programmatic discrete replacement (such as hashtag autocomplete) through
 * non-cancelable `beforeinput` + `input` events so `TextEditContextMenu`'s
 * `FieldHistoryManager` records an undoable/redoable history entry and React
 * controlled inputs stay in sync.
 */
export function applyDiscreteEditableValueChange(
  el: EditableTextElement,
  next: TextEditSnapshot,
  data: string | null = null
): void {
  let beforeEvent: Event;
  try {
    beforeEvent = new InputEvent("beforeinput", {
      bubbles: true,
      composed: true,
      cancelable: false,
      inputType: "insertReplacementText",
      data,
    });
  } catch {
    beforeEvent = new Event("beforeinput", {
      bubbles: true,
      composed: true,
      cancelable: false,
    });
  }
  el.dispatchEvent(beforeEvent);
  applyEditableValueChange(el, next, "insertReplacementText", data);
}

function classifyInputType(
  inputType: string | undefined,
  before: TextEditSnapshot,
  after: TextEditSnapshot
): MutationKind {
  if (!inputType) return "discrete";
  if (inputType === "insertText") {
    const delta = after.value.length - before.value.length;
    if (delta === 1 && before.selectionStart === before.selectionEnd) {
      return "typing";
    }
    return "discrete";
  }
  if (inputType === "deleteContentBackward" || inputType === "deleteContentForward") {
    const delta = before.value.length - after.value.length;
    if (delta === 1 && before.selectionStart === before.selectionEnd) {
      return "delete";
    }
    return "discrete";
  }
  return "discrete";
}

function shouldCoalesce(
  entry: FieldHistoryEntry,
  kind: MutationKind,
  before: TextEditSnapshot,
  after: TextEditSnapshot,
  now: number
): boolean {
  if (entry.past.length === 0) return false;
  if (kind !== "typing" && kind !== "delete") return false;
  if (entry.lastMutationKind !== kind) return false;
  if (now - entry.lastMutationAt > COALESCE_WINDOW_MS) return false;

  // Must be contiguous with the previous caret position.
  if (before.selectionStart !== entry.present.selectionEnd) {
    return false;
  }

  // Break typing bursts when transitioning into whitespace after non-whitespace so
  // word-level undo feels natural.
  if (kind === "typing") {
    const insertedChar = after.value.slice(before.selectionStart, after.selectionStart);
    const prevChar =
      before.selectionStart > 0 ? before.value[before.selectionStart - 1] : "";
    if (/\s/.test(insertedChar) && prevChar && !/\s/.test(prevChar)) {
      return false;
    }
  }

  return true;
}

export class FieldHistoryManager {
  private readonly store = new WeakMap<object, FieldHistoryEntry>();

  ensure(target: object, current: TextEditSnapshot): FieldHistoryEntry {
    const existing = this.store.get(target);
    if (!existing) {
      const created: FieldHistoryEntry = {
        past: [],
        present: { ...current },
        future: [],
        lastMutationAt: 0,
        lastMutationKind: null,
        generation: 0,
        pendingBefore: null,
      };
      this.store.set(target, created);
      return created;
    }

    // If an external non-user update replaced the field value (e.g. reload/refresh
    // or editing via another view), resync baseline and clear stale history.
    if (existing.present.value !== current.value) {
      existing.past = [];
      existing.future = [];
      existing.present = { ...current };
      existing.lastMutationKind = null;
      existing.lastMutationAt = 0;
      existing.pendingBefore = null;
      existing.generation += 1;
    }
    return existing;
  }

  markBeforeInput(target: object, before: TextEditSnapshot): void {
    const entry = this.ensure(target, before);
    entry.pendingBefore = { ...before };
  }

  recordUserInput(
    target: object,
    after: TextEditSnapshot,
    inputType: string | undefined,
    now: number = Date.now()
  ): FieldHistoryEntry {
    const existing = this.store.get(target);
    if (!existing) {
      const created: FieldHistoryEntry = {
        past: [],
        present: { ...after },
        future: [],
        lastMutationAt: now,
        lastMutationKind: null,
        generation: 1,
        pendingBefore: null,
      };
      this.store.set(target, created);
      return created;
    }

    const before = existing.pendingBefore ?? existing.present;
    existing.pendingBefore = null;

    if (after.value === before.value) {
      existing.present = { ...after };
      return existing;
    }

    const kind = classifyInputType(inputType, before, after);
    if (shouldCoalesce(existing, kind, before, after, now)) {
      existing.present = { ...after };
      existing.future = [];
      existing.lastMutationAt = now;
      existing.generation += 1;
      return existing;
    }

    existing.past.push({ ...before });
    if (existing.past.length > MAX_HISTORY_ENTRIES) {
      existing.past.shift();
    }
    existing.present = { ...after };
    existing.future = [];
    existing.lastMutationAt = now;
    existing.lastMutationKind = kind;
    existing.generation += 1;
    return existing;
  }

  recordDiscreteEdit(
    target: object,
    before: TextEditSnapshot,
    after: TextEditSnapshot,
    now: number = Date.now()
  ): FieldHistoryEntry {
    const entry = this.ensure(target, before);
    entry.pendingBefore = null;
    if (before.value === after.value) {
      entry.present = { ...after };
      return entry;
    }
    entry.past.push({ ...before });
    if (entry.past.length > MAX_HISTORY_ENTRIES) {
      entry.past.shift();
    }
    entry.present = { ...after };
    entry.future = [];
    entry.lastMutationAt = now;
    entry.lastMutationKind = "discrete";
    entry.generation += 1;
    return entry;
  }

  markBoundary(target: object): void {
    const existing = this.store.get(target);
    if (existing) {
      existing.lastMutationKind = null;
      existing.pendingBefore = null;
    }
  }

  canUndo(target: object, current: TextEditSnapshot): boolean {
    const entry = this.ensure(target, current);
    return entry.past.length > 0;
  }

  canRedo(target: object, current: TextEditSnapshot): boolean {
    const entry = this.ensure(target, current);
    return entry.future.length > 0;
  }

  getGeneration(target: object, current: TextEditSnapshot): number {
    return this.ensure(target, current).generation;
  }

  undo(target: object, current: TextEditSnapshot): TextEditSnapshot | null {
    const entry = this.ensure(target, current);
    const previous = entry.past.pop();
    if (!previous) return null;

    entry.future.push({ ...current });
    if (entry.future.length > MAX_HISTORY_ENTRIES) {
      entry.future.shift();
    }
    entry.present = { ...previous };
    entry.lastMutationKind = null;
    entry.pendingBefore = null;
    entry.generation += 1;
    return previous;
  }

  redo(target: object, current: TextEditSnapshot): TextEditSnapshot | null {
    const entry = this.ensure(target, current);
    const next = entry.future.pop();
    if (!next) return null;

    entry.past.push({ ...current });
    if (entry.past.length > MAX_HISTORY_ENTRIES) {
      entry.past.shift();
    }
    entry.present = { ...next };
    entry.lastMutationKind = null;
    entry.pendingBefore = null;
    entry.generation += 1;
    return next;
  }
}
