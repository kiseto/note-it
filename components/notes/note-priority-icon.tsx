import * as React from "react";
import { Flag } from "lucide-react";
import type { NotePriority } from "@/lib/contracts/notes";
import { cn } from "@/lib/utils";

export interface NotePriorityIconProps
  extends Omit<React.SVGProps<SVGSVGElement>, "children"> {
  priority: NotePriority;
}

/**
 * Monochrome flag glyph paired with visible text labels for task priority
 * so priority is never communicated through color alone.
 */
export function NotePriorityIcon({
  priority,
  className,
  ...props
}: NotePriorityIconProps) {
  const commonProps = {
    "aria-hidden": true as const,
    focusable: false as const,
    "data-priority-icon": priority,
    className: cn("size-3 shrink-0", className),
    ...props,
  };

  switch (priority) {
    case "high":
      return (
        <Flag
          {...commonProps}
          strokeWidth={2.25}
          fill="currentColor"
          fillOpacity={0.28}
        />
      );
    case "medium":
      return <Flag {...commonProps} strokeWidth={1.85} />;
    case "low":
      return <Flag {...commonProps} strokeWidth={1.45} />;
  }
}
