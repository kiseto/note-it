"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onStoreChange: () => void) {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => {};
  }
  const mql = window.matchMedia(REDUCED_MOTION_QUERY);
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onStoreChange);
    return () => mql.removeEventListener("change", onStoreChange);
  }
  mql.addListener(onStoreChange);
  return () => mql.removeListener(onStoreChange);
}

function getReducedMotionSnapshot() {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return true;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getReducedMotionServerSnapshot() {
  return true;
}

function subscribeTabVisibility(onStoreChange: () => void) {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("visibilitychange", onStoreChange);
  return () => document.removeEventListener("visibilitychange", onStoreChange);
}

function getTabVisibleSnapshot() {
  if (typeof document === "undefined") return false;
  return document.visibilityState !== "hidden";
}

function getTabVisibleServerSnapshot() {
  return false;
}

export type DemoPlaybackState = "running" | "paused" | undefined;

interface FeatureDemoMotionContextValue {
  motionAllowed: boolean;
  userPaused: boolean;
  hasToggled: boolean;
  togglePaused: () => void;
  getPlaybackState: (id: string) => DemoPlaybackState;
  isStageInView: (id: string) => boolean;
  isStageStarted: (id: string) => boolean;
  registerStage: (id: string, element: Element | null) => void;
}

const FeatureDemoMotionContext =
  createContext<FeatureDemoMotionContextValue | null>(null);

function useFeatureDemoMotion() {
  const ctx = useContext(FeatureDemoMotionContext);
  if (!ctx) {
    throw new Error(
      "FeatureDemoMotion components must be used inside FeatureDemoMotionProvider."
    );
  }
  return ctx;
}

export function FeatureDemoMotionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const prefersReducedOrStatic = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );
  const isTabVisible = useSyncExternalStore(
    subscribeTabVisibility,
    getTabVisibleSnapshot,
    getTabVisibleServerSnapshot
  );
  const motionAllowed = !prefersReducedOrStatic;

  const [userPaused, setUserPaused] = useState(false);
  const [hasToggled, setHasToggled] = useState(false);
  const [stageState, setStageState] = useState<{
    inView: ReadonlySet<string>;
    started: ReadonlySet<string>;
  }>(() => ({
    inView: new Set<string>(),
    started: new Set<string>(),
  }));

  const userPausedRef = useRef(false);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const elementByIdRef = useRef<Map<string, Element>>(new Map());
  const idByElementRef = useRef<Map<Element, string>>(new Map());

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        setStageState((prev) => {
          let nextInView: Set<string> | null = null;
          let nextStarted: Set<string> | null = null;

          for (const entry of entries) {
            const id = idByElementRef.current.get(entry.target);
            if (!id) continue;

            const wasInView = prev.inView.has(id);
            if (entry.isIntersecting !== wasInView) {
              nextInView ??= new Set(prev.inView);
              if (entry.isIntersecting) {
                nextInView.add(id);
              } else {
                nextInView.delete(id);
              }
            }

            if (
              entry.isIntersecting &&
              !userPausedRef.current &&
              !prev.started.has(id)
            ) {
              nextStarted ??= new Set(prev.started);
              nextStarted.add(id);
            }
          }

          if (!nextInView && !nextStarted) return prev;
          return {
            inView: nextInView ?? prev.inView,
            started: nextStarted ?? prev.started,
          };
        });
      },
      { threshold: 0.25, rootMargin: "0px 0px -24px" }
    );

    observerRef.current = observer;
    for (const element of elementByIdRef.current.values()) {
      observer.observe(element);
    }

    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, []);

  const registerStage = useCallback((id: string, element: Element | null) => {
    const previous = elementByIdRef.current.get(id);
    if (previous && previous !== element) {
      observerRef.current?.unobserve(previous);
      idByElementRef.current.delete(previous);
      elementByIdRef.current.delete(id);
    }

    if (element && previous !== element) {
      elementByIdRef.current.set(id, element);
      idByElementRef.current.set(element, id);
      observerRef.current?.observe(element);
    }
  }, []);

  const togglePaused = useCallback(() => {
    const nextPaused = !userPausedRef.current;
    userPausedRef.current = nextPaused;
    setUserPaused(nextPaused);
    setHasToggled(true);

    if (!nextPaused) {
      setStageState((prev) => {
        let nextStarted: Set<string> | null = null;
        for (const id of prev.inView) {
          if (!prev.started.has(id)) {
            nextStarted ??= new Set(prev.started);
            nextStarted.add(id);
          }
        }
        return nextStarted ? { ...prev, started: nextStarted } : prev;
      });
    }
  }, []);

  const getPlaybackState = useCallback(
    (id: string): DemoPlaybackState => {
      if (!motionAllowed) return undefined;
      const inView = stageState.inView.has(id);
      if (!userPaused && isTabVisible && inView) return "running";
      if (userPaused && !stageState.started.has(id)) return undefined;
      return "paused";
    },
    [isTabVisible, motionAllowed, stageState, userPaused]
  );

  const isStageInView = useCallback(
    (id: string) => stageState.inView.has(id),
    [stageState]
  );

  const isStageStarted = useCallback(
    (id: string) => stageState.started.has(id),
    [stageState]
  );

  const value = useMemo(
    () => ({
      motionAllowed,
      userPaused,
      hasToggled,
      togglePaused,
      getPlaybackState,
      isStageInView,
      isStageStarted,
      registerStage,
    }),
    [
      getPlaybackState,
      hasToggled,
      isStageInView,
      isStageStarted,
      motionAllowed,
      registerStage,
      togglePaused,
      userPaused,
    ]
  );

  return (
    <FeatureDemoMotionContext.Provider value={value}>
      {children}
    </FeatureDemoMotionContext.Provider>
  );
}

export function useFeatureDemoPlayback(id: string): {
  motionAllowed: boolean;
  playback: DemoPlaybackState;
  inView: boolean;
  started: boolean;
} {
  const ctx = useContext(FeatureDemoMotionContext);
  if (!ctx) {
    return {
      motionAllowed: false,
      playback: undefined,
      inView: false,
      started: false,
    };
  }
  return {
    motionAllowed: ctx.motionAllowed,
    playback: ctx.getPlaybackState(id),
    inView: ctx.isStageInView(id),
    started: ctx.isStageStarted(id),
  };
}

export function FeatureDemoMotionToggle({
  controlsId,
  className,
}: {
  controlsId: string;
  className?: string;
}) {
  const { motionAllowed, userPaused, hasToggled, togglePaused } =
    useFeatureDemoMotion();

  if (!motionAllowed) return null;

  return (
    <div className="inline-flex shrink-0 items-center">
      <button
        type="button"
        onClick={togglePaused}
        aria-controls={controlsId}
        data-demo-motion-toggle=""
        data-demo-motion-state={userPaused ? "paused" : "playing"}
        className={cn(
          "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors hover:bg-[var(--pub-surface-elevated)] hover:text-[var(--pub-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--pub-bg)] sm:px-3",
          userPaused ? "text-[var(--pub-fg)]" : "text-[var(--pub-muted)]",
          className
        )}
        style={{
          backgroundColor: "var(--pub-surface)",
          borderColor: userPaused
            ? "var(--pub-border-strong)"
            : "var(--pub-border)",
        }}
      >
        {userPaused ? (
          <Play className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Pause className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>
          {userPaused ? "Resume" : "Pause"}
          <span className="sr-only sm:not-sr-only"> feature animations</span>
        </span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {hasToggled
          ? userPaused
            ? "Feature animations paused."
            : "Feature animations resumed."
          : ""}
      </span>
    </div>
  );
}

export function FeatureDemoStage({
  id,
  children,
  className,
}: {
  id: string;
  children: ReactNode;
  className?: string;
}) {
  const { getPlaybackState, isStageInView, registerStage } =
    useFeatureDemoMotion();

  const refCallback = useCallback(
    (node: HTMLDivElement | null) => {
      registerStage(id, node);
    },
    [id, registerStage]
  );

  const playback = getPlaybackState(id);
  const inView = isStageInView(id);

  return (
    <div
      ref={refCallback}
      data-demo-stage={id}
      data-demo-in-view={inView ? "true" : "false"}
      data-demo-playback={playback}
      className={cn("public-demo-stage", className)}
    >
      {children}
    </div>
  );
}
