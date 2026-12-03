import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

interface BorderBeamProps {
  className?: string;
  size?: number;
  duration?: number;
  borderWidth?: number;
  colorFrom?: string;
  colorTo?: string;
}

/**
 * Magic UI BorderBeam — reserved exclusively for the "Ready for pickup" state
 * in the customer live wash tracker so that one moment stands out cleanly.
 */
export function BorderBeam({
  className,
  size = 110,
  duration = 7,
  borderWidth = 1.5,
  colorFrom = 'var(--positive)',
  colorTo = 'var(--accent)',
}: BorderBeamProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] border border-transparent',
        '[mask-clip:padding-box,border-box] [mask-composite:intersect]',
        '[mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]',
        className,
      )}
      style={{ borderWidth }}
    >
      <div
        className="absolute aspect-square"
        style={
          {
            width: `${size}px`,
            offsetPath: 'rect(0 auto auto 0 round 14px)',
            background: `linear-gradient(to left, ${colorFrom}, ${colorTo}, transparent)`,
            animation: `border-beam-move ${duration}s linear infinite`,
          } as CSSProperties
        }
      />
    </div>
  );
}
