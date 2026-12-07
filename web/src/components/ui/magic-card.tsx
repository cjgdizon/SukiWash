import { useCallback, useState, type MouseEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface MagicCardProps {
  children: ReactNode;
  className?: string;
}

/**
 * Magic UI MagicCard — subtle cursor-following rinse/wax gloss highlight
 * used on wash package cards on the public Home and Catalog screens.
 */
export function MagicCard({ children, className }: MagicCardProps) {
  const [coords, setCoords] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const handleMove = useCallback((e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setCoords({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      active: true,
    });
  }, []);

  const handleLeave = useCallback(() => {
    setCoords((prev) => ({ ...prev, active: false }));
  }, []);

  return (
    <div
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={cn(
        'relative overflow-hidden rounded-[22px] border border-hairline bg-surface shadow-[var(--shadow-sm)]',
        'transition-[border-color,transform,box-shadow] duration-200 ease-[var(--ease-suki)] hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-[var(--shadow-ticket)]',
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: coords.active ? 1 : 0,
          background: `radial-gradient(260px circle at ${coords.x}px ${coords.y}px, var(--accent-soft), transparent 72%)`,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}
