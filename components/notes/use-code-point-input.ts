"use client";

import * as React from "react";
import {
  clampDraftChangeToCodePointLimit,
  clampInsertionToCodePointLimit,
} from "@/lib/note-text-limits";
import {
  applyEditableValueChange,
  type EditableTextElement,
} from "./text-edit-history";

export interface UseCodePointInputOptions<T extends EditableTextElement> {
  ref: React.RefObject<T | null>;
  value: string;
  maxCodePoints: number;
  singleLine: boolean;
  onValueChange: (nextValue: string, composing: boolean) => void;
}

function insertClampedText(
  el: EditableTextElement,
  insertedText: string,
  nextValue: string,
  nextCaret: number,
  inputType: "insertFromPaste" | "insertText"
): void {
  let handledByExecCommand = false;
  if (typeof document !== "undefined" && typeof document.execCommand === "function") {
    try {
      handledByExecCommand = document.execCommand("insertText", false, insertedText);
    } catch {
      handledByExecCommand = false;
    }
  }

  if (handledByExecCommand && el.value === nextValue) {
    return;
  }

  applyEditableValueChange(
    el,
    {
      value: nextValue,
      selectionStart: nextCaret,
      selectionEnd: nextCaret,
      selectionDirection: "none",
    },
    inputType,
    insertedText
  );
}

/**
 * Enforces an exact Unicode code-point ceiling on `<input>` / `<textarea>` without
 * breaking native typing/paste/undo when edits fit within the limit, without
 * corrupting IME compositions, and without truncating existing over-limit values.
 */
export function useCodePointInput<T extends EditableTextElement>({
  ref,
  value,
  maxCodePoints,
  singleLine,
  onValueChange,
}: UseCodePointInputOptions<T>) {
  const isComposingRef = React.useRef(false);
  const preCompositionValueRef = React.useRef(value);
  const lastCommittedValueRef = React.useRef(value);
  const isInsertingClampedRef = React.useRef(false);
  const onValueChangeRef = React.useRef(onValueChange);

  React.useLayoutEffect(() => {
    lastCommittedValueRef.current = value;
    onValueChangeRef.current = onValueChange;
  }, [value, onValueChange]);

  const scheduleCaretRestore = React.useCallback(
    (el: EditableTextElement, expectedValue: string, caret: number | null) => {
      if (caret === null) return;
      const apply = () => {
        if (!el.isConnected || el.disabled) return;
        if (document.activeElement !== el) return;
        if (el.value !== expectedValue) return;
        const clampedCaret = Math.max(0, Math.min(caret, el.value.length));
        el.setSelectionRange(clampedCaret, clampedCaret);
      };
      queueMicrotask(apply);
    },
    []
  );

  // Attach native DOM `beforeinput` so keyboard typing, Enter, drop, and replacement
  // insertions obey the exact code-point cap before mutating DOM or native history.
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const handleBeforeInput = (rawEvent: Event) => {
      const event = rawEvent as InputEvent;
      if (isInsertingClampedRef.current || isComposingRef.current || event.isComposing) {
        return;
      }
      if (!event.cancelable) return;

      const inputType = event.inputType;
      if (
        !inputType ||
        !inputType.startsWith("insert") ||
        inputType === "insertCompositionText"
      ) {
        return;
      }

      let rawInserted: string | null = null;
      if (inputType === "insertLineBreak" || inputType === "insertParagraph") {
        rawInserted = singleLine ? "" : "\n";
      } else if (typeof event.data === "string") {
        rawInserted = event.data;
      } else if (event.dataTransfer) {
        rawInserted = event.dataTransfer.getData("text/plain");
      }

      if (rawInserted === null) {
        return;
      }

      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const result = clampInsertionToCodePointLimit(
        el.value,
        start,
        end,
        rawInserted,
        maxCodePoints,
        singleLine
      );

      if (result.fitsNatively) {
        return;
      }

      event.preventDefault();
      if (result.noOp) {
        return;
      }

      isInsertingClampedRef.current = true;
      try {
        insertClampedText(
          el,
          result.insertedText,
          result.nextValue,
          result.nextSelectionStart,
          inputType === "insertFromPaste" ? "insertFromPaste" : "insertText"
        );
        scheduleCaretRestore(el, result.nextValue, result.nextSelectionStart);
      } finally {
        isInsertingClampedRef.current = false;
      }
    };

    el.addEventListener("beforeinput", handleBeforeInput);
    return () => {
      el.removeEventListener("beforeinput", handleBeforeInput);
    };
  }, [maxCodePoints, ref, scheduleCaretRestore, singleLine]);

  const handlePaste = React.useCallback(
    (event: React.ClipboardEvent<T>) => {
      if (isComposingRef.current) return;
      const el = event.currentTarget;
      const rawText = event.clipboardData?.getData("text/plain");
      if (typeof rawText !== "string") return;

      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const result = clampInsertionToCodePointLimit(
        el.value,
        start,
        end,
        rawText,
        maxCodePoints,
        singleLine
      );

      if (result.fitsNatively) {
        return;
      }

      event.preventDefault();
      if (result.noOp) {
        return;
      }

      isInsertingClampedRef.current = true;
      try {
        insertClampedText(
          el,
          result.insertedText,
          result.nextValue,
          result.nextSelectionStart,
          "insertFromPaste"
        );
        scheduleCaretRestore(el, result.nextValue, result.nextSelectionStart);
      } finally {
        isInsertingClampedRef.current = false;
      }
    },
    [maxCodePoints, scheduleCaretRestore, singleLine]
  );

  const handleCompositionStart = React.useCallback(
    (event: React.CompositionEvent<T>) => {
      isComposingRef.current = true;
      preCompositionValueRef.current = event.currentTarget.value;
    },
    []
  );

  const handleCompositionEnd = React.useCallback(
    (event: React.CompositionEvent<T>) => {
      isComposingRef.current = false;
      const el = event.currentTarget;
      const clamped = clampDraftChangeToCodePointLimit(
        preCompositionValueRef.current,
        el.value,
        el.selectionEnd,
        maxCodePoints
      );
      lastCommittedValueRef.current = clamped.value;
      onValueChangeRef.current(clamped.value, false);
      if (clamped.clamped) {
        scheduleCaretRestore(el, clamped.value, clamped.caret);
      }
    },
    [maxCodePoints, scheduleCaretRestore]
  );

  const handleChange = React.useCallback(
    (event: React.ChangeEvent<T>) => {
      const el = event.currentTarget;
      const rawNext = el.value;

      if (isComposingRef.current) {
        onValueChangeRef.current(rawNext, true);
        return;
      }

      const inputType = (event.nativeEvent as InputEvent).inputType;
      if (inputType === "historyUndo" || inputType === "historyRedo") {
        lastCommittedValueRef.current = rawNext;
        onValueChangeRef.current(rawNext, false);
        return;
      }

      const clamped = clampDraftChangeToCodePointLimit(
        lastCommittedValueRef.current,
        rawNext,
        el.selectionEnd,
        maxCodePoints
      );
      lastCommittedValueRef.current = clamped.value;
      onValueChangeRef.current(clamped.value, false);

      if (clamped.clamped) {
        scheduleCaretRestore(el, clamped.value, clamped.caret);
      }
    },
    [maxCodePoints, scheduleCaretRestore]
  );

  return {
    isComposingRef,
    handlePaste,
    handleCompositionStart,
    handleCompositionEnd,
    handleChange,
  };
}
