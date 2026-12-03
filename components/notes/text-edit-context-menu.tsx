"use client";

import * as React from "react";
import {
  ClipboardPaste,
  Copy,
  Info,
  Redo2,
  Scissors,
  TextSelect,
  Undo2,
  X,
} from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from "@/components/ui/context-menu";
import { cn } from "@/lib/utils";
import {
  FieldHistoryManager,
  applyEditableValueChange,
  captureTextSnapshot,
  computeCutSnapshot,
  computePasteSnapshot,
  getElementMaxCodePoints,
  getSelectedText,
  getTextEditShortcuts,
  isEditableTextElement,
  isMacPlatform,
  restoreTextSelection,
  type EditableTextElement,
  type TextEditSnapshot,
} from "./text-edit-history";

export interface TextEditContextMenuProps {
  containerRef: React.RefObject<HTMLElement | null>;
  onBeforeOpen?: () => void;
  closeRef?: React.MutableRefObject<(() => void) | null>;
  noticePlacement?: "workspace" | "dialog";
}

interface TextContextMenuState {
  target: EditableTextElement;
  clientX: number;
  clientY: number;
  snapshot: TextEditSnapshot;
  selectedText: string;
  canUndo: boolean;
  canRedo: boolean;
  generation: number;
  readOnly: boolean;
  disabled: boolean;
}

type StaleReason =
  | "target-unavailable"
  | "focus-changed"
  | "value-changed"
  | "selection-changed";

interface AsyncActionGuard {
  checkStale: () => StaleReason | null;
  dispose: () => void;
}

const NOTICE_TIMEOUT_MS = 4800;

function isInsideContextMenuPopup(node: EventTarget | null): boolean {
  if (!(node instanceof Element)) return false;
  return Boolean(
    node.closest('[data-slot="context-menu-content"], [data-slot="context-menu-sub-content"]')
  );
}

function isCoarseOnlyTouchDevice(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return (
    window.matchMedia("(pointer: coarse)").matches &&
    !window.matchMedia("(any-pointer: fine)").matches
  );
}

function shouldAllowNativeTouchContextMenu(
  event: MouseEvent,
  lastPointerType: string | null,
  lastTouchAt: number
): boolean {
  if ("pointerType" in event && (event as PointerEvent).pointerType === "touch") {
    return true;
  }
  if (lastPointerType === "touch") {
    return true;
  }
  if (
    lastTouchAt > 0 &&
    Date.now() - lastTouchAt < 1200 &&
    lastPointerType !== "mouse" &&
    lastPointerType !== "pen"
  ) {
    return true;
  }
  return isCoarseOnlyTouchDevice();
}

function writeClipboardViaLegacyExecCommand(
  target: EditableTextElement,
  snapshot: TextEditSnapshot
): boolean {
  if (typeof document === "undefined" || typeof document.execCommand !== "function") {
    return false;
  }
  try {
    target.focus({ preventScroll: true });
    restoreTextSelection(target, snapshot);
    return document.execCommand("copy");
  } catch {
    return false;
  }
}

async function writeClipboardText(
  text: string,
  target: EditableTextElement,
  snapshot: TextEditSnapshot
): Promise<{ ok: boolean; reason?: "blocked" | "unavailable" }> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    } catch {
      return { ok: false, reason: "blocked" };
    }
  }
  if (writeClipboardViaLegacyExecCommand(target, snapshot)) {
    return { ok: true };
  }
  return { ok: false, reason: "unavailable" };
}

async function readClipboardText(): Promise<
  { ok: true; text: string } | { ok: false; reason: "blocked" | "unavailable" }
> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.readText !== "function"
  ) {
    return { ok: false, reason: "unavailable" };
  }
  try {
    const text = await navigator.clipboard.readText();
    return { ok: true, text };
  } catch {
    return { ok: false, reason: "blocked" };
  }
}

function createAsyncActionGuard(
  target: EditableTextElement,
  snapshot: TextEditSnapshot,
  generation: number,
  history: FieldHistoryManager
): AsyncActionGuard {
  let focusMovedElsewhere = false;
  let userInteractedWithTarget = false;

  const handleFocusIn = (event: FocusEvent) => {
    const focused = event.target;
    if (focused === target || isInsideContextMenuPopup(focused)) return;
    focusMovedElsewhere = true;
  };

  const handlePointerDown = (event: PointerEvent) => {
    if (isInsideContextMenuPopup(event.target)) return;
    if (event.target === target) {
      userInteractedWithTarget = true;
    } else {
      focusMovedElsewhere = true;
    }
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (isInsideContextMenuPopup(event.target)) return;
    if (event.target === target) {
      userInteractedWithTarget = true;
    } else {
      focusMovedElsewhere = true;
    }
  };

  document.addEventListener("focusin", handleFocusIn, { capture: true });
  document.addEventListener("pointerdown", handlePointerDown, { capture: true });
  document.addEventListener("keydown", handleKeyDown, { capture: true });

  const dispose = () => {
    document.removeEventListener("focusin", handleFocusIn, { capture: true });
    document.removeEventListener("pointerdown", handlePointerDown, { capture: true });
    document.removeEventListener("keydown", handleKeyDown, { capture: true });
  };

  const checkStale = (): StaleReason | null => {
    if (!target.isConnected || target.disabled || target.readOnly) {
      return "target-unavailable";
    }
    if (focusMovedElsewhere) {
      return "focus-changed";
    }
    const active = document.activeElement;
    if (
      active &&
      active !== target &&
      active !== document.body &&
      !isInsideContextMenuPopup(active)
    ) {
      return "focus-changed";
    }
    if (target.value !== snapshot.value) {
      return "value-changed";
    }
    const currentSnapshot = captureTextSnapshot(target);
    if (history.getGeneration(target, currentSnapshot) !== generation) {
      return "value-changed";
    }
    if (userInteractedWithTarget) {
      return "selection-changed";
    }
    if (
      currentSnapshot.selectionStart !== snapshot.selectionStart ||
      currentSnapshot.selectionEnd !== snapshot.selectionEnd ||
      currentSnapshot.selectionDirection !== snapshot.selectionDirection
    ) {
      return "selection-changed";
    }
    return null;
  };

  return { checkStale, dispose };
}

function resolveEditableFromEvent(
  event: MouseEvent,
  container: HTMLElement
): EditableTextElement | null {
  if (isEditableTextElement(event.target) && container.contains(event.target)) {
    return event.target;
  }
  // On Linux, `contextmenu` fires synchronously on mousedown before another open Base UI
  // ContextMenu unmounts its modal `[role="presentation"]` backdrop. Inspect the topmost
  // real element under the pointer so right-clicking directly from a note/canvas menu into
  // an editable field switches cleanly in one click without overlapping menus.
  if (
    event.target instanceof Element &&
    event.target.getAttribute("role") === "presentation" &&
    typeof document.elementsFromPoint === "function"
  ) {
    const stack = document.elementsFromPoint(event.clientX, event.clientY);
    for (const el of stack) {
      if (el.getAttribute("role") === "presentation") continue;
      if (isInsideContextMenuPopup(el)) return null;
      if (!container.contains(el)) return null;
      return isEditableTextElement(el) ? el : null;
    }
  }
  return null;
}

export function TextEditContextMenu({
  containerRef,
  onBeforeOpen,
  closeRef,
  noticePlacement = "workspace",
}: TextEditContextMenuProps) {
  const historyRef = React.useRef<FieldHistoryManager | null>(null);
  if (historyRef.current === null) {
    historyRef.current = new FieldHistoryManager();
  }

  const [menuState, setMenuState] = React.useState<TextContextMenuState | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const noticeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = React.useRef(true);
  const isApplyingProgrammaticRef = React.useRef(false);
  const isComposingRef = React.useRef(false);
  const lastPointerTypeRef = React.useRef<string | null>(null);
  const lastTouchAtRef = React.useRef<number>(0);
  const dismissReasonRef = React.useRef<"outside-pointer" | null>(null);
  const returnTargetRef = React.useRef<EditableTextElement | null>(null);
  const pendingSelectionRef = React.useRef<{
    target: EditableTextElement;
    value: string;
    snapshot: TextEditSnapshot;
  } | null>(null);
  const onBeforeOpenRef = React.useRef(onBeforeOpen);

  React.useLayoutEffect(() => {
    onBeforeOpenRef.current = onBeforeOpen;
  }, [onBeforeOpen]);

  const showNotice = React.useCallback((message: string) => {
    if (!isMountedRef.current) return;
    setNotice(message);
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      if (isMountedRef.current) {
        setNotice(null);
      }
    }, NOTICE_TIMEOUT_MS);
  }, []);

  const clearNotice = React.useCallback(() => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNotice(null);
  }, []);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    if (!closeRef) return;
    closeRef.current = () => {
      dismissReasonRef.current = "outside-pointer";
      setMenuState(null);
    };
    return () => {
      if (closeRef.current) {
        closeRef.current = null;
      }
    };
  }, [closeRef]);

  const scheduleSelectionRestore = React.useCallback(
    (target: EditableTextElement, snapshot: TextEditSnapshot) => {
      pendingSelectionRef.current = {
        target,
        value: snapshot.value,
        snapshot,
      };
      const applyIfMatching = () => {
        const pending = pendingSelectionRef.current;
        if (!pending || pending.target !== target) return;
        if (!target.isConnected || target.disabled) return;
        if (document.activeElement !== target) return;
        if (target.value !== pending.value) return;
        restoreTextSelection(target, pending.snapshot);
      };
      queueMicrotask(applyIfMatching);
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(applyIfMatching);
      }
    },
    []
  );

  const performUndo = React.useCallback(
    (target: EditableTextElement): boolean => {
      if (!target.isConnected || target.disabled || target.readOnly) return false;
      const history = historyRef.current;
      if (!history) return false;
      const current = captureTextSnapshot(target);
      const previous = history.undo(target, current);
      if (!previous) return false;

      isApplyingProgrammaticRef.current = true;
      try {
        target.focus({ preventScroll: true });
        applyEditableValueChange(target, previous, "historyUndo");
        scheduleSelectionRestore(target, previous);
      } finally {
        isApplyingProgrammaticRef.current = false;
      }
      return true;
    },
    [scheduleSelectionRestore]
  );

  const performRedo = React.useCallback(
    (target: EditableTextElement): boolean => {
      if (!target.isConnected || target.disabled || target.readOnly) return false;
      const history = historyRef.current;
      if (!history) return false;
      const current = captureTextSnapshot(target);
      const next = history.redo(target, current);
      if (!next) return false;

      isApplyingProgrammaticRef.current = true;
      try {
        target.focus({ preventScroll: true });
        applyEditableValueChange(target, next, "historyRedo");
        scheduleSelectionRestore(target, next);
      } finally {
        isApplyingProgrammaticRef.current = false;
      }
      return true;
    },
    [scheduleSelectionRestore]
  );

  const openForTarget = React.useCallback(
    (
      target: EditableTextElement,
      clientX: number,
      clientY: number,
      snapshot = captureTextSnapshot(target)
    ) => {
      const history = historyRef.current;
      if (!history) return;

      const selectedText = getSelectedText(snapshot);
      const canUndo = !target.disabled && !target.readOnly && history.canUndo(target, snapshot);
      const canRedo = !target.disabled && !target.readOnly && history.canRedo(target, snapshot);
      const generation = history.getGeneration(target, snapshot);

      onBeforeOpenRef.current?.();
      dismissReasonRef.current = null;
      returnTargetRef.current = target;
      pendingSelectionRef.current = {
        target,
        value: snapshot.value,
        snapshot,
      };

      setMenuState({
        target,
        clientX,
        clientY,
        snapshot,
        selectedText,
        canUndo,
        canRedo,
        generation,
        readOnly: target.readOnly,
        disabled: target.disabled,
      });
    },
    []
  );

  // Track last pointer type globally so touch long-press on hybrid devices still
  // preserves native OS text editing while mouse right-click uses the desktop menu.
  React.useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      lastPointerTypeRef.current = event.pointerType || null;
      if (event.pointerType === "touch") {
        lastTouchAtRef.current = Date.now();
      }
    };
    const handleTouchStart = () => {
      lastPointerTypeRef.current = "touch";
      lastTouchAtRef.current = Date.now();
    };
    document.addEventListener("pointerdown", handlePointerDown, {
      capture: true,
      passive: true,
    });
    document.addEventListener("touchstart", handleTouchStart, {
      capture: true,
      passive: true,
    });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, { capture: true });
      document.removeEventListener("touchstart", handleTouchStart, { capture: true });
    };
  }, []);

  // Attach field history, keyboard shortcut, and contextmenu listeners to the scoped container.
  React.useEffect(() => {
    const container = containerRef.current;
    const history = historyRef.current;
    if (!container || !history) return;

    let secondaryPress: { target: EditableTextElement; snapshot: TextEditSnapshot } | null = null;

    const handleSecondaryPress = (event: PointerEvent) => {
      secondaryPress = null;
      const target = event.target;
      if (event.pointerType === "touch" || target !== document.activeElement) return;
      if (event.button !== 2 && !(event.button === 0 && event.ctrlKey && isMacPlatform())) return;
      if (isEditableTextElement(target)) {
        secondaryPress = { target, snapshot: captureTextSnapshot(target) };
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (isApplyingProgrammaticRef.current) return;
      if (!isEditableTextElement(event.target)) return;
      history.ensure(event.target, captureTextSnapshot(event.target));
    };

    const handleFocusOut = (event: FocusEvent) => {
      if (isApplyingProgrammaticRef.current) return;
      if (!isEditableTextElement(event.target)) return;
      history.markBoundary(event.target);
    };

    const handleCompositionStart = (event: CompositionEvent) => {
      if (!isEditableTextElement(event.target)) return;
      isComposingRef.current = true;
      history.markBeforeInput(event.target, captureTextSnapshot(event.target));
    };

    const handleCompositionEnd = (event: CompositionEvent) => {
      if (!isEditableTextElement(event.target)) return;
      isComposingRef.current = false;
      history.recordUserInput(
        event.target,
        captureTextSnapshot(event.target),
        "insertCompositionText"
      );
    };

    const handleBeforeInput = (event: Event) => {
      if (isApplyingProgrammaticRef.current || isComposingRef.current) return;
      if (!isEditableTextElement(event.target)) return;
      const inputEvent = event as InputEvent;
      if (inputEvent.inputType === "historyUndo" || inputEvent.inputType === "historyRedo") {
        if (!event.cancelable || isCoarseOnlyTouchDevice() || lastPointerTypeRef.current === "touch") return;
        event.preventDefault();
        if (inputEvent.inputType === "historyUndo") {
          performUndo(event.target);
        } else {
          performRedo(event.target);
        }
        return;
      }
      history.markBeforeInput(event.target, captureTextSnapshot(event.target));
    };

    const handleInput = (event: Event) => {
      if (isApplyingProgrammaticRef.current || isComposingRef.current) return;
      if (!isEditableTextElement(event.target)) return;
      const inputEvent = event as InputEvent;
      history.recordUserInput(
        event.target,
        captureTextSnapshot(event.target),
        inputEvent.inputType
      );
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isEditableTextElement(event.target)) return;
      const target = event.target;

      const isContextMenuKey =
        event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
      if (isContextMenuKey) {
        if (isCoarseOnlyTouchDevice() || target.disabled) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = target.getBoundingClientRect();
        openForTarget(
          target,
          Math.round(rect.left + Math.min(28, Math.max(8, rect.width / 2))),
          Math.round(Math.min(rect.bottom, rect.top + 36))
        );
        return;
      }

      if (
        isCoarseOnlyTouchDevice() || event.isComposing || isComposingRef.current ||
        target.disabled || target.readOnly
      ) {
        return;
      }

      const mac = isMacPlatform();
      const mod = mac
        ? event.metaKey && !event.ctrlKey && !event.altKey
        : event.ctrlKey && !event.metaKey && !event.altKey;
      if (!mod) return;

      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        performUndo(target);
      } else if ((key === "z" && event.shiftKey) || (!mac && key === "y" && !event.shiftKey)) {
        event.preventDefault();
        performRedo(target);
      }
    };

    const handleContextMenu = (event: MouseEvent) => {
      const pressed = secondaryPress;
      secondaryPress = null;
      const target = resolveEditableFromEvent(event, container);
      if (!target || target.disabled) return;
      if (
        shouldAllowNativeTouchContextMenu(
          event,
          lastPointerTypeRef.current,
          lastTouchAtRef.current
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const snapshot = pressed?.target === target && pressed.snapshot.value === target.value
        ? pressed.snapshot
        : captureTextSnapshot(target);
      restoreTextSelection(target, snapshot);
      openForTarget(target, event.clientX, event.clientY, snapshot);
    };

    document.addEventListener("pointerdown", handleSecondaryPress, { capture: true });
    container.addEventListener("focusin", handleFocusIn, { capture: true });
    container.addEventListener("focusout", handleFocusOut, { capture: true });
    container.addEventListener("compositionstart", handleCompositionStart, { capture: true });
    container.addEventListener("compositionend", handleCompositionEnd);
    container.addEventListener("beforeinput", handleBeforeInput, { capture: true });
    container.addEventListener("input", handleInput, { capture: true });
    container.addEventListener("keydown", handleKeyDown, { capture: true });
    document.addEventListener("contextmenu", handleContextMenu, { capture: true });

    return () => {
      document.removeEventListener("pointerdown", handleSecondaryPress, { capture: true });
      container.removeEventListener("focusin", handleFocusIn, { capture: true });
      container.removeEventListener("focusout", handleFocusOut, { capture: true });
      container.removeEventListener("compositionstart", handleCompositionStart, { capture: true });
      container.removeEventListener("compositionend", handleCompositionEnd);
      container.removeEventListener("beforeinput", handleBeforeInput, { capture: true });
      container.removeEventListener("input", handleInput, { capture: true });
      container.removeEventListener("keydown", handleKeyDown, { capture: true });
      document.removeEventListener("contextmenu", handleContextMenu, { capture: true });
    };
  }, [containerRef, openForTarget, performRedo, performUndo]);

  // Base UI ContextMenu applies a 500ms outside-press grace period when opened via
  // the controlled `open` prop; dismiss immediately on any pointerdown outside the popup.
  React.useEffect(() => {
    if (!menuState) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (isInsideContextMenuPopup(event.target)) return;
      dismissReasonRef.current = "outside-pointer";
      setMenuState(null);
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown, { capture: true });
    };
  }, [menuState]);

  const menuAnchor = React.useMemo(() => {
    if (!menuState) return undefined;
    const { clientX, clientY } = menuState;
    return {
      getBoundingClientRect: () =>
        DOMRect.fromRect({ x: clientX, y: clientY, width: 0, height: 0 }),
    };
  }, [menuState]);

  const shortcuts = getTextEditShortcuts(menuState ? isMacPlatform() : false);
  const hasSelection = Boolean(menuState && menuState.selectedText.length > 0);
  const canEdit = Boolean(menuState && !menuState.disabled && !menuState.readOnly);
  const canPaste = canEdit && typeof navigator.clipboard?.readText === "function";
  const canSelectAll = Boolean(
    menuState && !menuState.disabled && menuState.snapshot.value.length > 0
  );

  const handleUndoClick = () => {
    if (!menuState) return;
    clearNotice();
    performUndo(menuState.target);
  };

  const handleRedoClick = () => {
    if (!menuState) return;
    clearNotice();
    performRedo(menuState.target);
  };

  const handleCopyClick = () => {
    if (!menuState || !menuState.selectedText) return;
    clearNotice();
    const { target, snapshot, selectedText } = menuState;
    const activeShortcuts = getTextEditShortcuts(isMacPlatform());
    scheduleSelectionRestore(target, snapshot);

    void writeClipboardText(selectedText, target, snapshot).then((result) => {
      if (!result.ok) {
        showNotice(
          result.reason === "blocked"
            ? `Clipboard access was blocked. Press ${activeShortcuts.copyHint} to copy.`
            : `Clipboard is unavailable here. Press ${activeShortcuts.copyHint} to copy.`
        );
      }
    });
  };

  const handleCutClick = () => {
    if (!menuState || !menuState.selectedText || menuState.readOnly || menuState.disabled) {
      return;
    }
    const history = historyRef.current;
    if (!history) return;
    clearNotice();

    const { target, snapshot, selectedText, generation } = menuState;
    const activeShortcuts = getTextEditShortcuts(isMacPlatform());
    const nextSnapshot = computeCutSnapshot(snapshot);
    if (!nextSnapshot) return;

    const guard = createAsyncActionGuard(target, snapshot, generation, history);
    scheduleSelectionRestore(target, snapshot);

    void writeClipboardText(selectedText, target, snapshot)
      .then((result) => {
        if (!result.ok) {
          showNotice(
            result.reason === "blocked"
              ? `Clipboard access was blocked, so nothing was cut. Press ${activeShortcuts.cutHint} to cut.`
              : `Clipboard is unavailable, so nothing was cut. Press ${activeShortcuts.cutHint} to cut.`
          );
          return;
        }

        const stale = guard.checkStale();
        if (stale) {
          showNotice(
            "Copied to clipboard, but nothing was deleted because focus or text changed."
          );
          return;
        }

        isApplyingProgrammaticRef.current = true;
        try {
          target.focus({ preventScroll: true });
          applyEditableValueChange(target, nextSnapshot, "deleteByCut");
          history.recordDiscreteEdit(target, snapshot, nextSnapshot);
          scheduleSelectionRestore(target, nextSnapshot);
        } finally {
          isApplyingProgrammaticRef.current = false;
        }
      })
      .finally(() => {
        guard.dispose();
      });
  };

  const handlePasteClick = () => {
    if (!menuState || menuState.readOnly || menuState.disabled) return;
    const history = historyRef.current;
    if (!history) return;
    clearNotice();

    const { target, snapshot, generation } = menuState;
    const activeShortcuts = getTextEditShortcuts(isMacPlatform());
    const guard = createAsyncActionGuard(target, snapshot, generation, history);
    scheduleSelectionRestore(target, snapshot);

    void readClipboardText()
      .then((result) => {
        if (!result.ok) {
          showNotice(
            result.reason === "blocked"
              ? `Clipboard paste is blocked by browser permissions. Press ${activeShortcuts.pasteHint} to paste.`
              : `Clipboard paste is unavailable in this browser context. Press ${activeShortcuts.pasteHint} to paste.`
          );
          return;
        }

        const stale = guard.checkStale();
        if (stale) {
          showNotice(
            stale === "focus-changed"
              ? "Paste canceled because focus moved before the clipboard responded."
              : "Paste canceled because the text or selection changed."
          );
          return;
        }

        if (result.text.length === 0) {
          showNotice("Clipboard is empty.");
          return;
        }

        const maxCodePoints = getElementMaxCodePoints(target);
        const pasteResult = computePasteSnapshot(
          snapshot,
          result.text,
          target instanceof HTMLInputElement,
          maxCodePoints
        );

        if (pasteResult.noOp) {
          target.focus({ preventScroll: true });
          restoreTextSelection(target, snapshot);
          scheduleSelectionRestore(target, snapshot);
          if (pasteResult.truncated) {
            showNotice("Character limit reached.");
          }
          return;
        }

        isApplyingProgrammaticRef.current = true;
        try {
          target.focus({ preventScroll: true });
          applyEditableValueChange(
            target,
            pasteResult.snapshot,
            "insertFromPaste",
            pasteResult.insertedText
          );
          history.recordDiscreteEdit(target, snapshot, pasteResult.snapshot);
          scheduleSelectionRestore(target, pasteResult.snapshot);
        } finally {
          isApplyingProgrammaticRef.current = false;
        }
      })
      .finally(() => {
        guard.dispose();
      });
  };

  const handleSelectAllClick = () => {
    if (!menuState || menuState.disabled) return;
    clearNotice();
    const { target } = menuState;
    if (!target.isConnected) return;

    const fullSnapshot: TextEditSnapshot = {
      value: target.value,
      selectionStart: 0,
      selectionEnd: target.value.length,
      selectionDirection: "none",
    };

    target.focus({ preventScroll: true });
    restoreTextSelection(target, fullSnapshot);
    scheduleSelectionRestore(target, fullSnapshot);
  };

  return (
    <>
      <ContextMenu
        open={menuState !== null}
        onOpenChange={(open, eventDetails) => {
          if (!open) {
            if (eventDetails.reason === "outside-press") {
              dismissReasonRef.current = "outside-pointer";
            }
            setMenuState(null);
          }
        }}
      >
        <ContextMenuContent
          anchor={menuAnchor}
          collisionPadding={8}
          className="w-52"
          aria-label="Text editing actions"
          data-testid="text-edit-context-menu"
          finalFocus={() => {
            if (dismissReasonRef.current === "outside-pointer") {
              dismissReasonRef.current = null;
              pendingSelectionRef.current = null;
              return false;
            }
            const target = returnTargetRef.current;
            if (target && target.isConnected && !target.disabled) {
              const pending = pendingSelectionRef.current;
              if (pending && pending.target === target) {
                scheduleSelectionRestore(target, pending.snapshot);
              }
              return target;
            }
            return false;
          }}
        >
          <ContextMenuGroup>
            <ContextMenuItem
              disabled={!menuState?.canUndo}
              onClick={handleUndoClick}
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
              <span>Undo</span>
              <ContextMenuShortcut>{shortcuts.undo}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem
              disabled={!menuState?.canRedo}
              onClick={handleRedoClick}
            >
              <Redo2 className="size-3.5" aria-hidden="true" />
              <span>Redo</span>
              <ContextMenuShortcut>{shortcuts.redo}</ContextMenuShortcut>
            </ContextMenuItem>
          </ContextMenuGroup>

          <ContextMenuSeparator />

          <ContextMenuGroup>
            <ContextMenuItem
              disabled={!canEdit || !hasSelection}
              onClick={handleCutClick}
            >
              <Scissors className="size-3.5" aria-hidden="true" />
              <span>Cut</span>
              <ContextMenuShortcut>{shortcuts.cut}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem
              disabled={!hasSelection}
              onClick={handleCopyClick}
            >
              <Copy className="size-3.5" aria-hidden="true" />
              <span>Copy</span>
              <ContextMenuShortcut>{shortcuts.copy}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem
              disabled={!canPaste}
              onClick={handlePasteClick}
            >
              <ClipboardPaste className="size-3.5" aria-hidden="true" />
              <span>Paste</span>
              <ContextMenuShortcut>{shortcuts.paste}</ContextMenuShortcut>
            </ContextMenuItem>
          </ContextMenuGroup>

          <ContextMenuSeparator />

          <ContextMenuGroup>
            <ContextMenuItem
              disabled={!canSelectAll}
              onClick={handleSelectAllClick}
            >
              <TextSelect className="size-3.5" aria-hidden="true" />
              <span>Select all</span>
              <ContextMenuShortcut>{shortcuts.selectAll}</ContextMenuShortcut>
            </ContextMenuItem>
          </ContextMenuGroup>
        </ContextMenuContent>
      </ContextMenu>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          data-testid="text-edit-feedback-notice"
          data-canvas-hud={noticePlacement === "workspace" ? "true" : undefined}
          className={cn(
            "flex items-center justify-between gap-2 rounded-lg border border-black/10 dark:border-white/12 px-3 py-2 text-xs text-foreground shadow-lg",
            noticePlacement === "workspace"
              ? "fixed bottom-16 left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 backdrop-blur-md"
              : "mx-4 mb-3 sm:mx-5 bg-muted/70"
          )}
          style={
            noticePlacement === "workspace"
              ? { backgroundColor: "var(--workspace-chrome)" }
              : undefined
          }
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Info className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 break-words">{notice}</span>
          </span>
          <button
            type="button"
            onClick={clearNotice}
            aria-label="Dismiss clipboard message"
            className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-black/6 dark:hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
