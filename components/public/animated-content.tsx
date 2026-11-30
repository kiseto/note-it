/**
 * Adapted from React Bits AnimatedContent (TypeScript + Tailwind).
 * https://reactbits.dev/animations/animated-content
 * Copyright (c) 2026 David Haz. See react-bits.LICENSE.md.
 */
"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function AnimatedContent({ children }: { children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const content = contentRef.current;
    if (!content || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      content.setAttribute("data-revealed", "");
      observer.disconnect();
    }, { rootMargin: "0px 0px -64px" });

    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  return <div ref={contentRef} className="public-animated-content">{children}</div>;
}
