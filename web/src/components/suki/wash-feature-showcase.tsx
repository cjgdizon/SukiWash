import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, Clock, ShieldCheck } from 'lucide-react';
import { AnimatedCircularProgressBar } from '@/components/ui/animated-circular-progress-bar';
import { BorderBeam } from '@/components/ui/border-beam';
import { DotPattern } from '@/components/ui/dot-pattern';
import { MagicCard } from '@/components/ui/magic-card';
import type { BayRow, ShopSettingsRow } from '@/lib/types';
import { cn } from '@/lib/utils';

type CraftKey = 'foam' | 'interior' | 'wax' | 'tracking';

const CRAFT_PILLARS: Array<{
  key: CraftKey;
  shortLabel: string;
  title: string;
  summary: string;
  ctaLabel: string;
  ctaTo: string;
}> = [
  {
    key: 'foam',
    shortLabel: 'Snow foam',
    title: 'pH-neutral snow foam and hand wash',
    summary:
      'Every wash starts with a pressure pre-rinse to knock off road grit before a wash mitt touches your paint. Separate wheel brushes and clean microfiber towels keep swirl marks away.',
    ctaLabel: 'See exterior wash rates',
    ctaTo: '/catalog',
  },
  {
    key: 'interior',
    shortLabel: 'Interior care',
    title: 'Thorough interior vacuum and cabin wipe-down',
    summary:
      'We vacuum seats, carpets, and tight floor corners, wipe down the dashboard and door trims, and finish your tires with clean black dressing.',
    ctaLabel: 'View Full Wash & Vacuum',
    ctaTo: '/catalog',
  },
  {
    key: 'wax',
    shortLabel: 'Carnauba wax',
    title: 'Hand-applied carnauba wax and glass finish',
    summary:
      'Our top package adds hand-buffed carnauba wax for deep gloss and a water-repellent glass coat so rain beads off cleanly during Makati downpours.',
    ctaLabel: 'Explore Premium Wax',
    ctaTo: '/catalog',
  },
  {
    key: 'tracking',
    shortLabel: 'Live pickup',
    title: 'Live bay progress and easy counter pickup',
    summary:
      'Book ahead or drive in as a walk-in. Follow your car from bay start to ready for pickup on your phone, then settle at the counter by Cash or QR Ph.',
    ctaLabel: 'Check open bay slots',
    ctaTo: '/bookings/new',
  },
];

const FOAM_STEPS = [
  'High-pressure rinse to loosen mud and dust',
  'Thick pH-neutral snow foam safe for coated paint',
  'Dedicated wheel and fender brush pass',
  'Fresh microfiber hand dry with zero water spots',
];

const INTERIOR_STEPS = [
  'Full cabin and floor mat vacuuming',
  'Dashboard, console, and door trim wipe-down',
  'Clean tire black dressing on all four wheels',
  'Optional antibacterial cabin mist add-on',
];

const WAX_STEPS = [
  'Everything in Full Wash & Vacuum included',
  'Hand-applied carnauba wax for rich paint depth',
  'Hydrophobic windshield and glass finish',
  'Gentle final microfiber buff under bay lights',
];

const DEMO_STAGES = [
  { key: 'arrived', label: 'Arrived', pct: 22, timer: '35:00', sub: 'checked in', note: 'Checked in at the counter' },
  { key: 'waiting', label: 'Waiting', pct: 44, timer: '35:00', sub: 'next bay', note: 'Queued for the next open bay' },
  { key: 'washing', label: 'Washing', pct: 72, timer: '11:40', sub: 'remaining', note: 'Hand wash and rinse in progress' },
  { key: 'ready', label: 'Ready', pct: 100, timer: 'Ready', sub: 'at counter', note: 'Clean, dry, and ready for pickup' },
] as const;

interface WashFeatureShowcaseProps {
  bays: BayRow[];
  settings?: ShopSettingsRow | null;
  hoursSummary: string;
}

export function WashFeatureShowcase({
  bays,
  hoursSummary,
}: WashFeatureShowcaseProps) {
  const [activeKey, setActiveKey] = useState<CraftKey>('foam');
  const [demoStageIdx, setDemoStageIdx] = useState(2);

  const activePillar = CRAFT_PILLARS.find((f) => f.key === activeKey) ?? CRAFT_PILLARS[0];
  const activeStage = DEMO_STAGES[demoStageIdx] ?? DEMO_STAGES[2];
  const activeBayCount = bays.filter((b) => b.is_active).length || 4;

  const renderPhotoStage = (
    src: string,
    alt: string,
    durationLabel: string,
    steps: string[],
  ) => (
    <div className="space-y-5">
      <div className="relative aspect-[16/9] w-full overflow-hidden rounded-[18px] border border-hairline bg-deep">
        <img
          src={src}
          alt={alt}
          loading="lazy"
          width={960}
          height={540}
          className="h-full w-full object-cover object-center"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-deep/75 via-transparent to-transparent"
        />
        <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between gap-2 text-[12px]">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-deep/80 px-3 py-1 font-medium text-ink backdrop-blur-md">
            <ShieldCheck className="size-3.5 text-accent-light stroke-[1.75]" />
            Paint-safe products
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-deep/80 px-2.5 py-1 font-mono text-ink backdrop-blur-md tabular-nums">
            <Clock className="size-3 text-accent-light stroke-[1.75]" />
            {durationLabel}
          </span>
        </div>
      </div>

      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 text-[13.5px] sm:text-[14px] text-ink-secondary">
        {steps.map((step) => (
          <li key={step} className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-raised text-accent">
              <Check className="size-3 stroke-[2.2]" />
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="space-y-5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-10 lg:items-stretch">
      {/* Mobile pill selector */}
      <div
        role="tablist"
        aria-label="SukiWash service standards"
        className="flex lg:hidden max-w-full flex-nowrap overflow-x-auto gap-1.5 rounded-full border border-hairline bg-surface p-1.5"
      >
        {CRAFT_PILLARS.map((item) => {
          const isSelected = item.key === activeKey;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveKey(item.key)}
              className={cn(
                'shrink-0 min-h-[40px] rounded-full px-4 py-1.5 text-[13.5px] font-medium transition-colors duration-150 cursor-pointer',
                isSelected
                  ? 'bg-accent text-accent-foreground'
                  : 'text-ink-secondary hover:bg-raised/60 hover:text-ink',
              )}
            >
              {item.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Desktop hairline-divided editorial selector rail */}
      <div className="hidden lg:flex lg:col-span-5 flex-col justify-between divide-y divide-hairline border-y border-hairline">
        {CRAFT_PILLARS.map((item, idx) => {
          const isSelected = item.key === activeKey;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveKey(item.key)}
              aria-pressed={isSelected}
              className={cn(
                'group relative flex flex-col items-start gap-2 py-5 pl-5 pr-3 text-left transition-colors duration-200 cursor-pointer',
                isSelected ? 'text-ink' : 'text-ink-secondary hover:text-ink',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'absolute left-0 top-5 bottom-5 w-[2.5px] rounded-full transition-colors duration-200',
                  isSelected ? 'bg-accent' : 'bg-transparent group-hover:bg-border-strong',
                )}
              />

              <div className="flex w-full items-baseline justify-between gap-3">
                <h3
                  className={cn(
                    'font-display text-[19px] leading-snug transition-colors duration-150',
                    isSelected
                      ? 'font-semibold text-ink'
                      : 'font-medium text-ink-secondary group-hover:text-ink',
                  )}
                >
                  {item.title}
                </h3>
                <span className="font-mono text-[12px] text-ink-muted tabular-nums shrink-0">
                  0{idx + 1}
                </span>
              </div>

              <p
                className={cn(
                  'text-[14px] leading-relaxed max-w-[44ch] transition-opacity duration-200',
                  isSelected ? 'text-ink-secondary opacity-100' : 'text-ink-muted opacity-80',
                )}
              >
                {item.summary}
              </p>
            </button>
          );
        })}
      </div>

      {/* Right column: Anchored service showcase stage */}
      <div className="lg:col-span-7 flex">
        <MagicCard className="w-full rounded-[26px] border-border-strong/75 bg-gradient-to-br from-surface via-surface to-raised/35">
          <BorderBeam
            size={150}
            duration={10}
            borderWidth={1.5}
            borderRadius={26}
            colorFrom="var(--accent-light)"
            colorTo="var(--accent)"
          />
          <DotPattern className="opacity-25 [mask-image:radial-gradient(480px_circle_at_80%_20%,white,transparent)]" />

          <div className="relative z-10 flex h-full flex-col justify-between p-5 sm:p-7 gap-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeKey}
                initial={{ opacity: 0, y: 10, filter: 'blur(3px)' }}
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: -8, filter: 'blur(3px)' }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="flex-1 flex flex-col justify-center"
              >
                {activeKey === 'foam' &&
                  renderPhotoStage(
                    '/images/pkg-basic-wash.jpg',
                    'Thick snow foam and high-pressure rinse over a dark sedan in a SukiWash bay',
                    '25 min',
                    FOAM_STEPS,
                  )}

                {activeKey === 'interior' &&
                  renderPhotoStage(
                    '/images/pkg-full-vacuum.jpg',
                    'Attendant wiping a clean dashboard and vacuuming leather seats inside a car',
                    '40 min',
                    INTERIOR_STEPS,
                  )}

                {activeKey === 'wax' &&
                  renderPhotoStage(
                    '/images/pkg-premium-wax.jpg',
                    'Hand-applied carnauba wax and buffing on glossy dark paintwork',
                    '1 hr 5 min',
                    WAX_STEPS,
                  )}

                {activeKey === 'tracking' && (
                  <div className="space-y-6 py-2">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-7">
                      <AnimatedCircularProgressBar
                        value={activeStage.pct}
                        size={126}
                        strokeWidth={9}
                        gaugePrimaryColor={
                          activeStage.key === 'ready' ? 'var(--positive)' : 'var(--accent)'
                        }
                        label={activeStage.timer}
                        sublabel={activeStage.sub}
                      />

                      <div className="space-y-2.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium',
                              activeStage.key === 'ready'
                                ? 'bg-positive-soft text-positive'
                                : 'bg-accent-soft text-accent-light',
                            )}
                          >
                            <span
                              className={cn(
                                'size-1.5 rounded-full',
                                activeStage.key === 'ready' ? 'bg-positive' : 'bg-accent',
                              )}
                            />
                            {activeStage.label}
                          </span>
                          <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                            {activeBayCount} bays · Daily {hoursSummary}
                          </span>
                        </div>

                        <p className="font-display text-[21px] sm:text-[23px] font-semibold text-ink leading-snug">
                          {activeStage.note}
                        </p>
                        <p className="text-[13.5px] text-ink-secondary">
                          Tap any stage below to see how we keep you updated while your car is in
                          the bay.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-2">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
                        <div
                          className={cn(
                            'h-full rounded-full transition-[width,background-color] duration-500 ease-[var(--ease-suki)]',
                            activeStage.key === 'ready' ? 'bg-positive' : 'bg-accent',
                          )}
                          style={{ width: `${activeStage.pct}%` }}
                        />
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        {DEMO_STAGES.map((st, idx) => {
                          const active = idx === demoStageIdx;
                          const done = idx < demoStageIdx;
                          return (
                            <button
                              key={st.key}
                              type="button"
                              onClick={() => setDemoStageIdx(idx)}
                              className={cn(
                                'min-h-[40px] rounded-full border px-2 py-1.5 text-[12.5px] font-medium transition-colors duration-150 cursor-pointer',
                                active
                                  ? st.key === 'ready'
                                    ? 'border-positive/60 bg-positive-soft text-positive'
                                    : 'border-accent bg-accent text-accent-foreground'
                                  : done
                                    ? 'border-border-strong bg-raised/65 text-ink'
                                    : 'border-hairline bg-page/70 text-ink-muted hover:text-ink',
                              )}
                            >
                              {st.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* Stage footer */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-hairline pt-4">
              <div className="space-y-0.5 lg:hidden">
                <p className="font-display text-[17px] font-semibold text-ink">
                  {activePillar.title}
                </p>
                <p className="text-[13.5px] text-ink-secondary">{activePillar.summary}</p>
              </div>

              <div className="hidden lg:flex items-center gap-2 text-[13px] text-ink-muted">
                <Check className="size-3.5 text-accent stroke-[2]" />
                <span>Done by hand in our Sta. Cruz, Makati bays</span>
              </div>

              <Link
                to={activePillar.ctaTo}
                className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 text-[14px] font-medium text-accent hover:underline shrink-0"
              >
                <span>{activePillar.ctaLabel}</span>
                <ArrowRight className="size-4 stroke-[1.75]" />
              </Link>
            </div>
          </div>
        </MagicCard>
      </div>
    </div>
  );
}
