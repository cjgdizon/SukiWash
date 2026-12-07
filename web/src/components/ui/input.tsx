import * as React from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-11 sm:h-10 w-full rounded-[12px] sm:rounded-[9px] border border-hairline bg-surface px-3.5 sm:px-3 text-[16px] sm:text-[14px] text-ink',
        'placeholder:text-ink-muted',
        'transition-[border-color,background-color] duration-150 ease-[var(--ease-suki)]',
        'hover:border-border-strong focus:border-accent focus:outline-none',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
