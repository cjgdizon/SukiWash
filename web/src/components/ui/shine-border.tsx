import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

interface ShineBorderProps {
  borderWidth?: number;
  duration?: number;
  shineColor?: string[];
  className?: string;
}

/**
 * Magic UI ShineBorder — moving clean-water gloss edge for active washing/ready cards
 * and selected cashier tickets.
 */
export function ShineBorder({
  borderWidth = 1.5,
  duration = 10,
  shineColor = ['var(--accent)', 'var(--positive)', 'var(--accent)'],
  className,
}: ShineBorderProps) {
  return (
    <div
      aria-hidden="true"
      style={
        {
          '--border-width': `${borderWidth}px`,
          backgroundImage: `radial-gradient(transparent, transparent, ${shineColor.join(',')}, transparent, transparent)`,
          backgroundSize: '260% 260%',
          mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
          padding: 'var(--border-width)',
          animation: `shine-pulse ${duration}s linear infinite`,
        } as CSSProperties
      }
      className={cn(
        'pointer-events-none absolute inset-0 size-full rounded-[inherit] will-change-[background-position]',
        className,
      )}
    />
  );
}
