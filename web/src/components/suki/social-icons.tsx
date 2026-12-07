import { cn } from '@/lib/utils';

interface SocialIconsProps {
  className?: string;
}

const SOCIALS = [
  {
    name: 'Facebook',
    svg: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="size-4">
        <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
      </svg>
    ),
  },
  {
    name: 'Instagram',
    svg: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="size-4">
        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
      </svg>
    ),
  },
  {
    name: 'TikTok',
    svg: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="size-4">
        <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
      </svg>
    ),
  },
] as const;

/**
 * Blank placeholder social icons (Facebook, Instagram, TikTok) ready to wire
 * once official SukiWash social pages are live.
 */
export function SocialIcons({ className }: SocialIconsProps) {
  return (
    <div className={cn('inline-flex items-center gap-2', className)}>
      {SOCIALS.map((item) => (
        <button
          key={item.name}
          type="button"
          onClick={(e) => e.preventDefault()}
          aria-label={item.name}
          title={item.name}
          className="inline-flex size-10 sm:size-9 items-center justify-center rounded-full border border-hairline bg-surface text-ink-secondary hover:border-accent/50 hover:bg-raised hover:text-ink transition-colors duration-150 cursor-pointer"
        >
          {item.svg}
        </button>
      ))}
    </div>
  );
}
