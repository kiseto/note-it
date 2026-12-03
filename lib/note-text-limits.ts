import { NOTE_LIMITS } from "./contracts/notes";

export function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

export function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Count Unicode code points, matching Zod 4's string `.max()` and PostgreSQL `char_length`.
 * Each valid UTF-16 surrogate pair counts as 1; any lone surrogate counts as 1.
 */
export function countCodePoints(value: string): number {
  let count = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (
      isHighSurrogate(value.charCodeAt(i)) &&
      i + 1 < value.length &&
      isLowSurrogate(value.charCodeAt(i + 1))
    ) {
      i += 1;
    }
    count += 1;
  }
  return count;
}

/**
 * Return the longest prefix of `value` containing at most `maxCodePoints` Unicode code points,
 * never splitting a UTF-16 surrogate pair.
 */
export function sliceByCodePoints(value: string, maxCodePoints: number): string {
  if (maxCodePoints <= 0 || value.length === 0) return "";
  let count = 0;
  let index = 0;
  while (index < value.length && count < maxCodePoints) {
    const code = value.charCodeAt(index);
    index += 1;
    if (
      isHighSurrogate(code) &&
      index < value.length &&
      isLowSurrogate(value.charCodeAt(index))
    ) {
      index += 1;
    }
    count += 1;
  }
  return value.slice(0, index);
}

/**
 * Native HTML `maxLength` counts UTF-16 code units, while authoritative limits count
 * Unicode code points. Since every Unicode code point takes at most 2 UTF-16 code units,
 * `maxCodePoints * 2` is the tightest native ceiling that never rejects valid content
 * (e.g. 120 astral emoji = 240 UTF-16 code units).
 */
export function getSafeNativeMaxLength(maxCodePoints: number): number {
  return maxCodePoints * 2;
}

export function normalizeInsertedText(text: string, singleLine: boolean): string {
  if (!singleLine) {
    return text.replace(/\r\n?/g, "\n");
  }
  return text.replace(/\r\n?|\n/g, " ");
}

export interface ClampedInsertionResult {
  /** True when the entire normalized insertion fits within `maxCodePoints` natively. */
  fitsNatively: boolean;
  /** True when the insertion was partially shortened or completely blocked. */
  truncated: boolean;
  /** True when nothing changed (e.g., field is already at or above the limit). */
  noOp: boolean;
  insertedText: string;
  nextValue: string;
  nextSelectionStart: number;
  nextSelectionEnd: number;
}

/**
 * Compute a code-point-capped replacement of `[selectionStart, selectionEnd]` in `currentValue`.
 * Preserves existing over-limit text without truncating untouched content and avoids
 * deleting an active selection when zero new code points can fit.
 */
export function clampInsertionToCodePointLimit(
  currentValue: string,
  selectionStart: number,
  selectionEnd: number,
  rawInserted: string,
  maxCodePoints: number,
  singleLine: boolean
): ClampedInsertionResult {
  const normalized = normalizeInsertedText(rawInserted, singleLine);
  const start = Math.max(0, Math.min(selectionStart, currentValue.length));
  const end = Math.max(start, Math.min(selectionEnd, currentValue.length));
  const before = currentValue.slice(0, start);
  const after = currentValue.slice(end);
  const baseCodePoints = countCodePoints(before) + countCodePoints(after);
  const insertedCodePoints = countCodePoints(normalized);

  if (baseCodePoints + insertedCodePoints <= maxCodePoints) {
    const nextValue = before + normalized + after;
    const caret = start + normalized.length;
    return {
      fitsNatively: true,
      truncated: false,
      noOp: nextValue === currentValue && start === end,
      insertedText: normalized,
      nextValue,
      nextSelectionStart: caret,
      nextSelectionEnd: caret,
    };
  }

  const remaining = Math.max(0, maxCodePoints - baseCodePoints);
  if (remaining === 0) {
    // Field is already at or above the cap even without the selected range:
    // keep the current value and selection intact rather than deleting the selection.
    return {
      fitsNatively: false,
      truncated: normalized.length > 0,
      noOp: true,
      insertedText: "",
      nextValue: currentValue,
      nextSelectionStart: start,
      nextSelectionEnd: end,
    };
  }

  const clampedInsert = sliceByCodePoints(normalized, remaining);
  const nextValue = before + clampedInsert + after;
  const caret = start + clampedInsert.length;
  return {
    fitsNatively: false,
    truncated: clampedInsert.length < normalized.length,
    noOp: nextValue === currentValue && start === end,
    insertedText: clampedInsert,
    nextValue,
    nextSelectionStart: caret,
    nextSelectionEnd: caret,
  };
}

function commonPrefixLength(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a.charCodeAt(i) === b.charCodeAt(i)) {
    i += 1;
  }
  // Never split a surrogate pair at the boundary.
  if (i > 0 && isHighSurrogate(a.charCodeAt(i - 1))) {
    if (
      (i < a.length && isLowSurrogate(a.charCodeAt(i))) ||
      (i < b.length && isLowSurrogate(b.charCodeAt(i)))
    ) {
      i -= 1;
    }
  }
  return i;
}

function commonSuffixLength(a: string, b: string, prefixLen: number): number {
  const max = Math.min(a.length - prefixLen, b.length - prefixLen);
  let i = 0;
  while (
    i < max &&
    a.charCodeAt(a.length - 1 - i) === b.charCodeAt(b.length - 1 - i)
  ) {
    i += 1;
  }
  // Never split a surrogate pair at the boundary.
  if (i > 0) {
    const aStart = a.length - i;
    const bStart = b.length - i;
    if (
      (aStart > prefixLen &&
        isHighSurrogate(a.charCodeAt(aStart - 1)) &&
        isLowSurrogate(a.charCodeAt(aStart))) ||
      (bStart > prefixLen &&
        isHighSurrogate(b.charCodeAt(bStart - 1)) &&
        isLowSurrogate(b.charCodeAt(bStart)))
    ) {
      i -= 1;
    }
  }
  return i;
}

export interface ClampedDraftResult {
  value: string;
  caret: number | null;
  clamped: boolean;
}

/**
 * Safety-net clamp for `compositionend` and `onChange` (e.g., IME commit, Android virtual
 * keyboards, autofill, or programmatic fills that bypass `beforeinput`/`paste`).
 * - Allows any value within `maxCodePoints`.
 * - Allows deleting/shortening an already over-limit legacy value without truncating it.
 * - Clamps only the newly inserted slice around the edit point so trailing text is preserved.
 */
export function clampDraftChangeToCodePointLimit(
  prevValue: string,
  nextValue: string,
  nextSelectionEnd: number | null,
  maxCodePoints: number
): ClampedDraftResult {
  const nextCount = countCodePoints(nextValue);
  if (nextCount <= maxCodePoints) {
    return { value: nextValue, caret: nextSelectionEnd, clamped: false };
  }

  const prevCount = countCodePoints(prevValue);
  if (prevCount > maxCodePoints && nextCount <= prevCount) {
    return { value: nextValue, caret: nextSelectionEnd, clamped: false };
  }

  const prefixLen = commonPrefixLength(prevValue, nextValue);
  const suffixLen = commonSuffixLength(prevValue, nextValue, prefixLen);
  const prefix = nextValue.slice(0, prefixLen);
  const suffix = suffixLen > 0 ? nextValue.slice(nextValue.length - suffixLen) : "";
  const inserted = nextValue.slice(prefixLen, nextValue.length - suffixLen);
  const baseCodePoints = countCodePoints(prefix) + countCodePoints(suffix);
  const remaining = Math.max(0, maxCodePoints - baseCodePoints);

  if (remaining === 0 && prevCount > maxCodePoints) {
    return {
      value: prevValue,
      caret: nextSelectionEnd !== null ? Math.min(nextSelectionEnd, prevValue.length) : null,
      clamped: true,
    };
  }

  const allowedInsert = sliceByCodePoints(inserted, remaining);
  const clampedValue = prefix + allowedInsert + suffix;
  return {
    value: clampedValue,
    caret: prefix.length + allowedInsert.length,
    clamped: clampedValue !== nextValue,
  };
}

export function isTitleOverLimit(title: string): boolean {
  return countCodePoints(title) > NOTE_LIMITS.titleLength;
}

export function isContentOverLimit(content: string): boolean {
  return countCodePoints(content) > NOTE_LIMITS.contentLength;
}
