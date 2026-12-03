import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

interface RippleProps {
  mainCircleSize?: number;
  mainCircleOpacity?: number;
  numCircles?: number;
  className?: string;
}

/**
 * Magic UI Ripple — subtle concentric rinse rings inspired by water droplets
 * on freshly washed paint. Kept quiet so headline copy stays effortless to read.
 */
export function Ripple({
  mainCircleSize = 200,
  mainCircleOpacity = 0.16,
  numCircles = 5,
  className,
}: RippleProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 select-none overflow-hidden',
        '[mask-image:linear-gradient(to_bottom,white,transparent)]',
        className,
      )}
    >
      {Array.from({ length: numCircles }, (_, i) => {
        const size = mainCircleSize + i * 76;
        const opacity = Math.max(0.03, mainCircleOpacity - i * 0.028);
        const delay = `${i * 0.25}s`;
        return (
          <div
            key={i}
            className="absolute rounded-full border border-accent/25 bg-accent/[0.03]"
            style={
              {
                width: `${size}px`,
                height: `${size}px`,
                opacity,
                top: '42%',
                left: '24%',
                transform: 'translate(-50%, -50%) scale(1)',
                animation: `ripple-wave 6.5s var(--ease-suki) ${delay} infinite`,
              } as CSSProperties
            }
          />
        );
      })}
    </div>
  );
}
