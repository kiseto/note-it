import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NOTE_LIMITS } from "./contracts/notes";
import { validateNotePatch } from "./contracts/notes-validation";
import {
  clampDraftChangeToCodePointLimit,
  clampInsertionToCodePointLimit,
  countCodePoints,
  getSafeNativeMaxLength,
  sliceByCodePoints,
} from "./note-text-limits";

describe("note-text-limits (Unicode code point parity with Zod 4 & PostgreSQL)", () => {
  it("counts Unicode code points identically to Zod 4.6.7 validation", () => {
    const emoji120 = "😀".repeat(120);
    const emoji121 = "😀".repeat(121);

    assert.equal(emoji120.length, 240);
    assert.equal(countCodePoints(emoji120), 120);
    assert.equal(validateNotePatch({ title: emoji120 }).valid, true);

    assert.equal(emoji121.length, 242);
    assert.equal(countCodePoints(emoji121), 121);
    assert.equal(validateNotePatch({ title: emoji121 }).valid, false);

    // Safe native UTF-16 ceiling accepts 120 astral emoji without premature truncation.
    assert.equal(getSafeNativeMaxLength(NOTE_LIMITS.titleLength), 240);
    assert.equal(getSafeNativeMaxLength(NOTE_LIMITS.contentLength), 20_000);
    assert.ok(emoji120.length <= getSafeNativeMaxLength(NOTE_LIMITS.titleLength));

    // Combining marks and ZWJ sequences count by code point, matching Zod 4.
    assert.equal(countCodePoints("👨‍👩‍👧‍👦"), 7);
    assert.equal(countCodePoints("e\u0301"), 2);
    assert.equal(countCodePoints("\ud800a"), 2);
  });

  it("slices by code points without ever splitting surrogate pairs", () => {
    const input = "😀😁😂";
    assert.equal(sliceByCodePoints(input, 0), "");
    assert.equal(sliceByCodePoints(input, 1), "😀");
    assert.equal(sliceByCodePoints(input, 2), "😀😁");
    assert.equal(sliceByCodePoints(input, 5), "😀😁😂");
    assert.equal(sliceByCodePoints(input, 2).isWellFormed(), true);
  });

  it("clamps insertions accurately in the middle of text and preserves selection when full", () => {
    // Fits natively
    const fit = clampInsertionToCodePointLimit("hello", 5, 5, " world", 120, true);
    assert.equal(fit.fitsNatively, true);
    assert.equal(fit.nextValue, "hello world");
    assert.equal(fit.nextSelectionStart, 11);

    // Middle insertion truncates only the inserted slice and keeps trailing text intact
    const mid = clampInsertionToCodePointLimit("abcde", 2, 2, "12345", 7, true);
    assert.equal(mid.fitsNatively, false);
    assert.equal(mid.truncated, true);
    assert.equal(mid.nextValue, "ab12cde");
    assert.equal(mid.insertedText, "12");
    assert.equal(mid.nextSelectionStart, 4);

    // Emoji insertion truncates cleanly on surrogate boundary
    const emojiMid = clampInsertionToCodePointLimit("a".repeat(119), 119, 119, "😀😁", 120, true);
    assert.equal(countCodePoints(emojiMid.nextValue), 120);
    assert.equal(emojiMid.insertedText, "😀");
    assert.equal(emojiMid.nextValue.isWellFormed(), true);

    // Selection replacement frees room equal to the replaced code points
    const replace = clampInsertionToCodePointLimit("a".repeat(120), 10, 20, "😀".repeat(15), 120, true);
    assert.equal(countCodePoints(replace.nextValue), 120);
    assert.equal(countCodePoints(replace.insertedText), 10);
    assert.equal(replace.nextSelectionStart, 10 + "😀".repeat(10).length);

    // Already at limit with collapsed caret -> no-op, caret untouched
    const atCap = clampInsertionToCodePointLimit("a".repeat(120), 50, 50, "xyz", 120, true);
    assert.equal(atCap.noOp, true);
    assert.equal(atCap.nextValue, "a".repeat(120));
    assert.equal(atCap.nextSelectionStart, 50);

    // Legacy over-limit value where replacing a small selection still exceeds cap -> no-op, selection preserved
    const legacy = clampInsertionToCodePointLimit("a".repeat(130), 5, 10, "xyz", 120, true);
    assert.equal(legacy.noOp, true);
    assert.equal(legacy.nextValue, "a".repeat(130));
    assert.equal(legacy.nextSelectionStart, 5);
    assert.equal(legacy.nextSelectionEnd, 10);

    // Single-line mode normalizes line breaks to spaces before measuring
    const singleLine = clampInsertionToCodePointLimit("ab", 1, 1, "x\r\ny", 10, true);
    assert.equal(singleLine.nextValue, "ax yb");
  });

  it("clamps IME/programmatic draft edits while allowing shortening legacy over-limit values", () => {
    // Programmatic fill of 125 emoji clamps to 120 well-formed emoji
    const filled = clampDraftChangeToCodePointLimit("", "😀".repeat(125), 250, 120);
    assert.equal(filled.clamped, true);
    assert.equal(countCodePoints(filled.value), 120);
    assert.equal(filled.value.isWellFormed(), true);
    assert.equal(filled.caret, 240);

    // IME commit inserting 5 chars in the middle of 118-char string keeps 2 chars and trailing suffix
    const base = "A".repeat(60) + "B".repeat(58);
    const imeNext = "A".repeat(60) + "こんにちは" + "B".repeat(58);
    const imeResult = clampDraftChangeToCodePointLimit(base, imeNext, 65, 120);
    assert.equal(imeResult.clamped, true);
    assert.equal(imeResult.value, "A".repeat(60) + "こん" + "B".repeat(58));
    assert.equal(countCodePoints(imeResult.value), 120);
    assert.equal(imeResult.caret, 62);

    // Shortening a legacy 130-char title by 1 char is allowed without truncating to 120
    const legacy130 = "z".repeat(130);
    const shortened = clampDraftChangeToCodePointLimit(legacy130, "z".repeat(129), 129, 120);
    assert.equal(shortened.clamped, false);
    assert.equal(shortened.value.length, 129);

    // Trying to grow a legacy 130-char title keeps original 130 chars (no growth, no truncation)
    const grown = clampDraftChangeToCodePointLimit(legacy130, legacy130 + "x", 131, 120);
    assert.equal(grown.clamped, true);
    assert.equal(grown.value, legacy130);
  });
});
