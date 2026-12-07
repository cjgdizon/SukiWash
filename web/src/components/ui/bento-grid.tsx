import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface BentoGridProps {
  children: ReactNode;
  className?: string;
}

/**
 * Magic UI BentoGrid — asymmetric architectural feature showcase grid.
 */
export function BentoGrid({ children, className }: BentoGridProps) {
  return (
    <div
      className={cn(
        'grid w-full grid-cols-1 gap-4 md:grid-cols-12 auto-rows-[minmax(190px,auto)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

interface BentoCardProps {
  title: string;
  description: string;
  icon: ReactNode;
  background?: ReactNode;
  href?: string;
  cta?: string;
  className?: string;
  children?: ReactNode;
}

export function BentoCard({
  title,
  description,
  icon,
  background,
  href,
  cta,
  className,
  children,
}: BentoCardProps) {
  return (
    <article
      className={cn(
        'group relative flex flex-col justify-between overflow-hidden rounded-[22px] border border-hairline bg-surface p-6 shadow-[var(--shadow-sm)]',
        'transition-[border-color,transform,box-shadow] duration-200 ease-[var(--ease-suki)] hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-[var(--shadow-ticket)]',
        className,
      )}
    >
      {background && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {background}
        </div>
      )}

      <div className="relative z-10 flex items-start justify-between gap-3">
        <span className="inline-flex size-11 items-center justify-center rounded-[14px] border border-hairline bg-raised/70 text-accent transition-transform duration-200 group-hover:scale-105 [&_svg]:size-5 [&_svg]:stroke-[1.6]">
          {icon}
        </span>
      </div>

      {children && <div className="relative z-10 my-4">{children}</div>}

      <div className="relative z-10 mt-auto space-y-1.5 pt-3">
        <h3 className="font-display text-[20px] font-medium leading-snug text-ink">{title}</h3>
        <p className="text-[14px] leading-relaxed text-ink-secondary max-w-[44ch]">{description}</p>
        {href && cta && (
          <div className="pt-2">
            <Link
              to={href}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent transition-transform duration-150 group-hover:translate-x-0.5 hover:underline"
            >
              <span>{cta}</span>
              <ArrowRight className="size-3.5 stroke-[1.75]" />
            </Link>
          </div>
        )}
      </div>
    </article>
  );
}
