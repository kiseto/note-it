import Image from "next/image";
import { useId, type ComponentProps } from "react";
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

/**
 * The compact "n!" mark asset (public/note-it-favicon.svg) has viewBox 0 0 120 100
 * with visible stroke/circle ink spanning x = 21..96 and y = 18..81 (~37% transparent
 * padding on both axes). Trimming to 20..97 x 17..82 (1-unit anti-alias buffer) lets
 * consumers size visible artwork directly without dead margin while preserving the
 * <img>'s exact native 120:100 aspect ratio.
 */
const MARK_NATURAL_WIDTH = 120;
const MARK_NATURAL_HEIGHT = 100;
const MARK_CROP_LEFT = 20;
const MARK_CROP_TOP = 17;
const MARK_CROP_WIDTH = 77;
const MARK_CROP_HEIGHT = 65;

const MARK_IMG_WIDTH_PERCENT = (MARK_NATURAL_WIDTH / MARK_CROP_WIDTH) * 100;
const MARK_IMG_HEIGHT_PERCENT = (MARK_NATURAL_HEIGHT / MARK_CROP_HEIGHT) * 100;
const MARK_IMG_LEFT_PERCENT = -(MARK_CROP_LEFT / MARK_CROP_WIDTH) * 100;
const MARK_IMG_TOP_PERCENT = -(MARK_CROP_TOP / MARK_CROP_HEIGHT) * 100;

function BrandImage({ alt, style, ...props }: ComponentProps<typeof Image>) {
  const inkId = useId();
  return (
    <>
      <svg aria-hidden="true" className="pointer-events-none absolute size-0">
        <defs>
          <filter id={inkId} colorInterpolationFilters="sRGB">
            <feFlood floodColor="var(--brand-ink, var(--pub-fg, var(--foreground)))" />
            <feComposite in2="SourceAlpha" operator="in" />
          </filter>
        </defs>
      </svg>
      <Image {...props} alt={alt} style={{ ...style, filter: `url("#${inkId}")` }} />
    </>
  );
}

export interface BrandMarkProps {
  /** Frame height classes (e.g. "h-[34px]"). Width follows the cropped 77:65 ink ratio. */
  className?: string;
  /** Additional classes applied directly to the <Image>. */
  imageClassName?: string;
  /** Accessible alt text (defaults to "Note It!"). */
  alt?: string;
  /** Optional data-slot attribute override (defaults to "brand-mark"). */
  slot?: string;
}

export function BrandMark({
  className,
  imageClassName,
  alt = "Note It!",
  slot = "brand-mark",
}: BrandMarkProps) {
  return (
    <span
      data-slot={slot}
      data-brand-mark-fit="tight"
      className={cn(
        "relative inline-block shrink-0 overflow-hidden align-middle",
        className
      )}
      style={{ aspectRatio: `${MARK_CROP_WIDTH} / ${MARK_CROP_HEIGHT}` }}
    >
      <BrandImage
        src="/note-it-favicon.svg"
        alt={alt}
        width={MARK_NATURAL_WIDTH}
        height={MARK_NATURAL_HEIGHT}
        loading="eager"
        unoptimized
        className={cn(
          "absolute block max-h-none max-w-none select-none",
          imageClassName
        )}
        style={{
          width: `${MARK_IMG_WIDTH_PERCENT}%`,
          height: `${MARK_IMG_HEIGHT_PERCENT}%`,
          left: `${MARK_IMG_LEFT_PERCENT}%`,
          top: `${MARK_IMG_TOP_PERCENT}%`,
        }}
      />
    </span>
  );
}

export interface BrandLogoProps {
  /** Frame height classes (e.g. "h-6 sm:h-8"). Width follows the frame aspect ratio. */
  className?: string;
  /** Additional classes applied directly to the <Image>. */
  imageClassName?: string;
  /** "tight" trims PNG alpha margins for the hero. "default" keeps the footer framing. */
  fit?: "default" | "tight";
  preload?: boolean;
}

export function BrandLogo({
  className,
  imageClassName,
  fit = "default",
  preload = false,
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
        <BrandImage
          src="/note_it_logo.png"
          alt="Note It!"
          width={LOGO_NATURAL_WIDTH}
          height={LOGO_NATURAL_HEIGHT}
          preload={preload}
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
      <BrandImage
        src="/note_it_logo.png"
        alt="Note It!"
        width={LOGO_NATURAL_WIDTH}
        height={LOGO_NATURAL_HEIGHT}
        preload={preload}
        className={cn(
          "block h-full w-auto max-w-none select-none object-contain",
          imageClassName
        )}
        style={{ transform: `translateX(-${LOGO_SHIFT_X_PERCENT}%)` }}
      />
    </span>
  );
}
