import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * The visible wordmark starts at x = 406 in the original 2170px-wide asset.
 * Shift the artwork inside its original layout box to align the visible edge
 * with the surrounding content and preserve the link's clickable area.
 */
const LOGO_NATURAL_WIDTH = 2170;
const LOGO_NATURAL_HEIGHT = 725;
const LOGO_VISIBLE_LEFT = 406;
const LOGO_SHIFT_X_PERCENT = (LOGO_VISIBLE_LEFT / LOGO_NATURAL_WIDTH) * 100;

export interface BrandLogoProps {
  /** Frame height classes (e.g. "h-6 sm:h-8"). Width follows the image aspect ratio. */
  className?: string;
  /** Additional classes applied directly to the <Image>. */
  imageClassName?: string;
  priority?: boolean;
}

export function BrandLogo({
  className,
  imageClassName,
  priority = false,
}: BrandLogoProps) {
  return (
    <span
      data-slot="brand-logo"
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
