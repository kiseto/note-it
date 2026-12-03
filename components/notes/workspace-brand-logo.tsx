import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * Workspace-scoped tight-cropped wordmark for public/note_it_logo.png (2170x725).
 * Measured visible artwork bounds (alpha > 2) span x = 406..1762 and y = 118..598.
 * Cropping the transparent margins enlarges the visible wordmark inside the existing
 * navbar height and closes the dead transparent gap to the note counter while
 * preserving the <img>'s exact natural 2170:725 aspect ratio.
 */
const LOGO_NATURAL_WIDTH = 2170;
const LOGO_NATURAL_HEIGHT = 725;
const LOGO_CROP_LEFT = 406;
const LOGO_CROP_TOP = 116;
const LOGO_CROP_WIDTH = 1358;
const LOGO_CROP_HEIGHT = 484;

const IMG_WIDTH_PERCENT = (LOGO_NATURAL_WIDTH / LOGO_CROP_WIDTH) * 100;
const IMG_HEIGHT_PERCENT = (LOGO_NATURAL_HEIGHT / LOGO_CROP_HEIGHT) * 100;
const IMG_LEFT_PERCENT = -(LOGO_CROP_LEFT / LOGO_CROP_WIDTH) * 100;
const IMG_TOP_PERCENT = -(LOGO_CROP_TOP / LOGO_CROP_HEIGHT) * 100;

export interface WorkspaceBrandLogoProps {
  /** Frame height classes (e.g. "h-7 sm:h-8"). Width follows the cropped artwork aspect ratio. */
  className?: string;
  /** Additional classes applied directly to the <Image>. */
  imageClassName?: string;
}

export function WorkspaceBrandLogo({
  className,
  imageClassName,
}: WorkspaceBrandLogoProps) {
  return (
    <span
      data-slot="workspace-brand-logo"
      className={cn(
        "relative inline-block shrink-0 overflow-hidden align-middle",
        className
      )}
      style={{ aspectRatio: `${LOGO_CROP_WIDTH} / ${LOGO_CROP_HEIGHT}` }}
    >
      <Image
        src="/note_it_logo.png"
        alt="Note It!"
        width={LOGO_NATURAL_WIDTH}
        height={LOGO_NATURAL_HEIGHT}
        loading="eager"
        className={cn("absolute block max-w-none select-none", imageClassName)}
        style={{
          width: `${IMG_WIDTH_PERCENT}%`,
          height: `${IMG_HEIGHT_PERCENT}%`,
          left: `${IMG_LEFT_PERCENT}%`,
          top: `${IMG_TOP_PERCENT}%`,
        }}
      />
    </span>
  );
}
