import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface InteractiveHoverButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  className?: string;
}

/**
 * Magic UI InteractiveHoverButton — pill button with expanding sky-blue fill
 * and directional arrow reveal on hover.
 */
export function InteractiveHoverButton({
  children,
  className,
  type = 'button',
  ...props
}: InteractiveHoverButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'group relative inline-flex h-12 sm:h-11 cursor-pointer items-center justify-center overflow-hidden rounded-full',
        'border border-border-strong bg-surface px-5 text-[14.5px] sm:text-[14px] font-medium text-ink shadow-[var(--shadow-sm)]',
        'transition-[border-color,transform] duration-200 ease-[var(--ease-suki)] hover:border-accent active:scale-[0.98]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45',
        className,
      )}
      {...props}
    >
      <span className="flex items-center gap-2.5 transition-all duration-300 ease-[var(--ease-suki)] [@media(hover:hover)]:group-hover:translate-x-10 [@media(hover:hover)]:group-hover:opacity-0">
        <span className="size-2 rounded-full bg-accent transition-transform duration-300 [@media(hover:hover)]:group-hover:scale-[18]" />
        <span>{children}</span>
        <ArrowRight className="size-4 stroke-[1.75] text-accent [@media(hover:hover)]:hidden" />
      </span>

      <span
        aria-hidden="true"
        className="hidden [@media(hover:hover)]:flex absolute inset-0 z-10 translate-x-10 items-center justify-center gap-2 rounded-full bg-accent text-accent-foreground opacity-0 transition-all duration-300 ease-[var(--ease-suki)] group-hover:translate-x-0 group-hover:opacity-100"
      >
        <span>{children}</span>
        <ArrowRight className="size-4 stroke-[1.75]" />
      </span>
    </button>
  );
}
