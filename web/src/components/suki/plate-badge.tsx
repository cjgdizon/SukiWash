import { formatPlate } from '@/lib/format';
import { cn } from '@/lib/utils';

interface PlateBadgeProps {
  plate: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES = {
  sm: 'h-6 px-2 text-[12px] tracking-[0.06em] gap-1.5 rounded-[5px]',
  md: 'h-7 px-2.5 text-[13px] tracking-[0.07em] gap-2 rounded-[6px]',
  lg: 'h-9 px-3.5 text-[16px] tracking-[0.08em] gap-2.5 rounded-[7px]',
} as const;

/**
 * Philippine LTO-inspired aluminum plate badge.
 * Stamped mono lettering framed by a quiet hairline and two subtle mounting pins.
 */
export function PlateBadge({ plate, size = 'md', className }: PlateBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center font-mono font-medium uppercase tabular-nums select-all',
        'bg-[var(--plate-bg)] text-[var(--plate-ink)] border border-[var(--plate-border)]',
        'shadow-[0_1px_0_rgba(31,27,22,0.06)]',
        SIZE_CLASSES[size],
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="size-1 rounded-full bg-[var(--plate-border)] shrink-0"
      />
      <span>{formatPlate(plate)}</span>
      <span
        aria-hidden="true"
        className="size-1 rounded-full bg-[var(--plate-border)] shrink-0"
      />
    </span>
  );
}
