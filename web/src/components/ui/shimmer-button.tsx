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
        'group relative inline-flex h-11 items-center justify-center gap-2 overflow-hidden rounded-full',
        'bg-accent px-6 text-[14px] font-medium text-accent-foreground shadow-[var(--shadow-sm)]',
        'hover:bg-accent-hover active:scale-[0.98] transition-[background-color,transform,box-shadow] duration-150 ease-[var(--ease-suki)] cursor-pointer',
        'disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:stroke-[1.75]',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent"
        style={{ animation: 'shimmer-sweep 4s ease-in-out infinite' }}
      />
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
