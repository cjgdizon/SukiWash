import { cn } from '@/lib/utils';

interface BrandMarkProps {
  className?: string;
}

/** Clean SukiWash wordmark without the ticket icon. */
export function BrandMark({ className }: BrandMarkProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center select-none font-display text-[19px] font-semibold leading-none tracking-[-0.02em] text-ink',
        className,
      )}
    >
      Suki<span className="text-accent">Wash</span>
    </span>
  );
}
