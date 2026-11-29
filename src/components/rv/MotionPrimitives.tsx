import { m, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { MOTION_EASE } from "@/lib/design-tokens";
import { cn } from "@/lib/utils";

const MAX_STAGGER_ITEMS = 8;

export function StaggerList({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={className}>{children}</div>;
}

/**
 * Staggers list rows using GPU transform + opacity only, capped at 8 items
 * so long lists never delay below-the-fold items or violate prefers-reduced-motion.
 */
export function StaggerItem({
  index,
  children,
  className,
}: {
  index: number;
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();

  if (reduced || index >= MAX_STAGGER_ITEMS) {
    return <div className={cn(className)}>{children}</div>;
  }

  return (
    <m.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.2,
        delay: Math.min(index, MAX_STAGGER_ITEMS - 1) * 0.025,
        ease: MOTION_EASE.ios,
      }}
      className={className}
    >
      {children}
    </m.div>
  );
}
