import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium',
    'rounded-[9px] select-none cursor-pointer',
    'transition-[background-color,color,border-color,transform,opacity] duration-150 ease-[var(--ease-suki)]',
    'active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
    '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.5]',
  ].join(' '),
  {
    variants: {
      variant: {
        primary:
          'bg-accent text-accent-foreground hover:bg-accent-hover shadow-[var(--shadow-sm)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]',
        ink:
          'bg-ink text-surface hover:opacity-90 shadow-[var(--shadow-sm)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]',
        secondary:
          'bg-surface text-ink border border-hairline hover:bg-raised shadow-[var(--shadow-sm)]',
        ghost: 'text-ink-secondary hover:bg-raised hover:text-ink',
        destructive:
          'bg-negative-soft text-negative border border-negative/20 hover:bg-negative hover:text-white',
        link: 'text-accent underline-offset-4 hover:underline h-auto px-0',
      },
      size: {
        sm: 'h-8 px-3 text-[13px]',
        md: 'h-9 px-4 text-[14px]',
        lg: 'h-11 px-5 text-[15px]',
        touch: 'h-12 px-5 text-[15px]',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  ),
);
Button.displayName = 'Button';

export { buttonVariants };
