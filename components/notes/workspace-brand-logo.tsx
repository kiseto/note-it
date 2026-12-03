import { BrandMark } from "@/components/shared/brand-logo";

export interface WorkspaceBrandLogoProps {
  /** Frame height classes (e.g. "h-[33px] sm:h-[34px]"). Width follows the cropped n! aspect ratio. */
  className?: string;
  /** Additional classes applied directly to the <Image>. */
  imageClassName?: string;
}

export function WorkspaceBrandLogo({
  className,
  imageClassName,
}: WorkspaceBrandLogoProps) {
  return (
    <BrandMark
      slot="workspace-brand-logo"
      className={className}
      imageClassName={imageClassName}
    />
  );
}
