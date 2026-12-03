import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface MarqueeProps {
  children: ReactNode;
  className?: string;
  pauseOnHover?: boolean;
  durationSeconds?: number;
  repeat?: number;
}

/**
 * Magic UI Marquee — quiet infinite horizontal strip for wash bay inclusions and standards.
 */
export function Marquee({
  children,
  className,
  pauseOnHover = true,
  durationSeconds = 36,
  repeat = 3,
}: MarqueeProps) {
  return (
    <div
      style={{ '--gap': '1.25rem' } as CSSProperties}
      className={cn(
        'group flex overflow-hidden [gap:var(--gap)]',
        '[mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]',
        className,
      )}
    >
      {Array.from({ length: repeat }, (_, i) => (
        <div
          key={i}
          aria-hidden={i > 0}
          style={{ animation: `marquee-scroll ${durationSeconds}s linear infinite` }}
          className={cn(
            'flex shrink-0 items-center [gap:var(--gap)]',
            pauseOnHover && 'group-hover:[animation-play-state:paused]',
          )}
        >
          {children}
        </div>
      ))}
    </div>
  );
}
