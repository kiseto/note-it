import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * The supplied wordmark asset is 2170x725 with transparent margin around the
 * drawn lettering (visible ink bounds alpha > 2: x = 406..1762, y = 118..598).
 *
 * - `fit="default"` preserves the original 2170/725 frame used in /workspace,
 *   /docs, and the footer, shifting horizontally to align the left ink edge.
 * - `fit="tight"` (opt-in for the landing navbar) trims the surrounding alpha
 *   padding (404..1764 x 115..601, keeping a small anti-alias buffer) so the
 *   visible wordmark scales naturally without inflating header height while
 *   keeping the rendered <img> at its exact 2170/725 natural aspect ratio.
 */
const LOGO_NATURAL_WIDTH = 2170;
const LOGO_NATURAL_HEIGHT = 725;
const LOGO_VISIBLE_LEFT = 406;
const LOGO_SHIFT_X_PERCENT = (LOGO_VISIBLE_LEFT / LOGO_NATURAL_WIDTH) * 100;

const LOGO_TIGHT_LEFT = 404;
const LOGO_TIGHT_TOP = 115;
const LOGO_TIGHT_WIDTH = 1360;
const LOGO_TIGHT_HEIGHT = 486;

export interface BrandLogoProps {
  /** Frame height classes (e.g. "h-6 sm:h-8"). Width follows the frame aspect ratio. */
  className?: string;
  /** Additional classes applied directly to the <Image>. */
  imageClassName?: string;
  /** "tight" trims PNG alpha margins (landing navbar opt-in); "default" keeps legacy framing. */
  fit?: "default" | "tight";
  priority?: boolean;
}

export function BrandLogo({
  className,
  imageClassName,
  fit = "default",
  priority = false,
}: BrandLogoProps) {
  if (fit === "tight") {
    return (
      <span
        data-slot="brand-logo"
        data-brand-logo-fit="tight"
        className={cn(
          "relative inline-block shrink-0 overflow-hidden align-middle",
          className
        )}
        style={{ aspectRatio: `${LOGO_TIGHT_WIDTH} / ${LOGO_TIGHT_HEIGHT}` }}
      >
        <Image
          src="/note_it_logo.png"
          alt="Note It!"
          width={LOGO_NATURAL_WIDTH}
          height={LOGO_NATURAL_HEIGHT}
          priority={priority}
          className={cn(
            "absolute block max-h-none max-w-none select-none",
            imageClassName
          )}
          style={{
            width: `${(LOGO_NATURAL_WIDTH / LOGO_TIGHT_WIDTH) * 100}%`,
            height: `${(LOGO_NATURAL_HEIGHT / LOGO_TIGHT_HEIGHT) * 100}%`,
            left: `-${(LOGO_TIGHT_LEFT / LOGO_TIGHT_WIDTH) * 100}%`,
            top: `-${(LOGO_TIGHT_TOP / LOGO_TIGHT_HEIGHT) * 100}%`,
          }}
        />
      </span>
    );
  }

  return (
    <span
      data-slot="brand-logo"
      data-brand-logo-fit="default"
      className={cn(
        "relative inline-block shrink-0 overflow-hidden align-middle",
        className
      )}
      style={{ aspectRatio: `${LOGO_NATURAL_WIDTH} / ${LOGO_NATURAL_HEIGHT}` }}
    >
      <Image
        src="/note_it_logo.png"
        alt="Note It!"
        width={LOGO_NATURAL_WIDTH}
        height={LOGO_NATURAL_HEIGHT}
        priority={priority}
        className={cn(
          "block h-full w-auto max-w-none select-none object-contain",
          imageClassName
        )}
        style={{ transform: `translateX(-${LOGO_SHIFT_X_PERCENT}%)` }}
      />
    </span>
  );
}
