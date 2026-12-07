import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

interface BorderBeamProps {
  className?: string;
  size?: number;
  duration?: number;
  borderWidth?: number;
  borderRadius?: number;
  colorFrom?: string;
  colorTo?: string;
}

/**
 * Magic UI BorderBeam — luminous perimeter sweep for showcase frames,
 * featured wash tiers, and "Ready for pickup" highlights.
 */
export function BorderBeam({
  className,
  size = 120,
  duration = 7,
  borderWidth = 1.5,
  borderRadius = 20,
  colorFrom = 'var(--accent-light)',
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
            offsetPath: `rect(0 auto auto 0 round ${borderRadius}px)`,
            background: `linear-gradient(to left, ${colorFrom}, ${colorTo}, transparent)`,
            animation: `border-beam-move ${duration}s linear infinite`,
          } as CSSProperties
        }
      />
    </div>
  );
}
