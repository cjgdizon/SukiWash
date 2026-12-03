import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface ShimmerButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  className?: string;
}

/**
 * Magic UI ShimmerButton — restrained water-gloss sheen sweep across
 * the primary hero CTA button on the public Home page.
 */
export function ShimmerButton({ children, className, type = 'button', ...props }: ShimmerButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'group relative inline-flex h-11 items-center justify-center gap-2 overflow-hidden rounded-[9px]',
        'bg-accent px-5 text-[15px] font-medium text-accent-foreground shadow-[var(--shadow-sm)]',
        'hover:bg-accent-hover active:scale-[0.98] transition-[background-color,transform] duration-150 ease-[var(--ease-suki)] cursor-pointer',
        '[&_svg]:size-4 [&_svg]:stroke-[1.5]',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent"
        style={{ animation: 'shimmer-sweep 4.5s ease-in-out infinite' }}
      />
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
