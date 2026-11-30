/**
 * Adapted from React Bits BlurText (TypeScript + Tailwind).
 * https://reactbits.dev/text-animations/blur-text
 * Copyright (c) 2026 David Haz. See react-bits.LICENSE.md.
 */
import type { CSSProperties } from "react";

export function BlurText({ text }: { text: string }) {
  const words = text.split(" ");

  return (
    <span aria-hidden="true">
      {words.map((word, index) => (
        <span key={index}>
          {index > 0 && " "}
          <span
            className="public-blur-word inline-block"
            style={{ "--blur-delay": `${index * 38}ms` } as CSSProperties}
          >
            {word}
          </span>
        </span>
      ))}
    </span>
  );
}
