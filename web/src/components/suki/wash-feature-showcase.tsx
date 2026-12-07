import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Banknote,
  Check,
  CheckCircle2,
  Mail,
  MessageSquare,
  QrCode,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { PlateBadge } from '@/components/suki/plate-badge';
import { AnimatedCircularProgressBar } from '@/components/ui/animated-circular-progress-bar';
import { BorderBeam } from '@/components/ui/border-beam';
import { DotPattern } from '@/components/ui/dot-pattern';
import { MagicCard } from '@/components/ui/magic-card';
import { NumberTicker } from '@/components/ui/number-ticker';
import { formatDuration } from '@/lib/format';
import type { BayRow, ShopSettingsRow } from '@/lib/types';
import { cn } from '@/lib/utils';

type FeatureKey = 'tracker' | 'qr' | 'payment' | 'bays';

const FEATURES: Array<{
  key: FeatureKey;
  shortLabel: string;
  title: string;
  summary: string;
  ctaLabel: string;
  ctaTo: string;
}> = [
  {
    key: 'tracker',
    shortLabel: 'Live tracker',
    title: 'Live wash tracker and countdown',
    summary:
      'Follow every stage from counter arrival to ready for pickup, with a synchronized bay timer and estimated finish time.',
    ctaLabel: 'Open my bookings',
    ctaTo: '/bookings',
  },
  {
    key: 'qr',
    shortLabel: 'QR check-in',
    title: 'Instant QR counter check-in',
    summary:
      'Every booking generates a scannable ticket QR and code delivered right away by email and SMS. Scan at the counter and hand over the keys.',
    ctaLabel: 'Reserve a ticket',
    ctaTo: '/bookings/new',
  },
  {
    key: 'payment',
    shortLabel: 'Cash & QR Ph',
    title: 'Pay at the counter with Cash or QR Ph',
    summary:
      'No online prepayment needed. Settle with Cash or QR Ph (GCash and Maya) once your wash is ready and receive your receipt by email.',
    ctaLabel: 'See transparent prices',
    ctaTo: '/catalog',
  },
  {
    key: 'bays',
    shortLabel: '30-min bays',
    title: 'Reserved 30-minute bays or walk-in',
    summary:
      'Live bay capacity prevents double-booking on scheduled slots while keeping walk-in wait times honest across the day.',
    ctaLabel: 'Check open slots',
    ctaTo: '/bookings/new',
  },
];

const DEMO_STAGES = [
  { key: 'arrived', label: 'Arrived', pct: 22, timer: '35:00', sub: 'checked in', note: 'Ticket scanned at counter' },
  { key: 'waiting', label: 'Waiting', pct: 44, timer: '35:00', sub: 'in queue', note: 'Queued for next open bay' },
  { key: 'washing', label: 'Washing', pct: 72, timer: '11:40', sub: 'remaining', note: 'Snow foam, rinse & dry in progress' },
  { key: 'ready', label: 'Ready', pct: 100, timer: 'Ready', sub: 'at counter', note: 'Email & SMS pickup alert sent' },
] as const;

interface WashFeatureShowcaseProps {
  bays: BayRow[];
  settings?: ShopSettingsRow | null;
  hoursSummary: string;
}

export function WashFeatureShowcase({
  bays,
  settings,
  hoursSummary,
}: WashFeatureShowcaseProps) {
  const [activeKey, setActiveKey] = useState<FeatureKey>('tracker');
  const [demoStageIdx, setDemoStageIdx] = useState(2);

  const activeFeature = FEATURES.find((f) => f.key === activeKey) ?? FEATURES[0];
  const activeStage = DEMO_STAGES[demoStageIdx] ?? DEMO_STAGES[2];
  const activeBays = bays.filter((b) => b.is_active);
  const displayBays =
    activeBays.length > 0
      ? activeBays
      : [
          { bay_id: '1', name: 'Bay 1', is_active: true },
          { bay_id: '2', name: 'Bay 2', is_active: true },
          { bay_id: '3', name: 'Bay 3', is_active: true },
          { bay_id: '4', name: 'Bay 4', is_active: true },
        ];

  return (
    <div className="space-y-5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-10 lg:items-stretch">
      {/* Mobile pill selector (compact single horizontal row on phones) */}
      <div
        role="tablist"
        aria-label="SukiWash features"
        className="flex lg:hidden max-w-full flex-nowrap overflow-x-auto gap-1.5 rounded-full border border-hairline bg-surface p-1.5"
      >
        {FEATURES.map((item) => {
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

      {/* Desktop hairline-divided editorial selector rail (no boxed icon-cards) */}
      <div className="hidden lg:flex lg:col-span-5 flex-col justify-between divide-y divide-hairline border-y border-hairline">
        {FEATURES.map((item, idx) => {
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
                    isSelected ? 'font-semibold text-ink' : 'font-medium text-ink-secondary group-hover:text-ink',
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

      {/* Right column: Anchored interactive product stage */}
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
          <DotPattern className="opacity-30 [mask-image:radial-gradient(480px_circle_at_80%_20%,white,transparent)]" />

          <div className="relative z-10 flex h-full flex-col justify-between p-5 sm:p-8 gap-6">
            {/* Live stage body */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeKey}
                initial={{ opacity: 0, y: 10, filter: 'blur(3px)' }}
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: -8, filter: 'blur(3px)' }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="flex-1 flex flex-col justify-center"
              >
                {activeKey === 'tracker' && (
                  <div className="space-y-6">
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
                            {displayBays[1]?.name ?? 'Bay 2'} · 35 min est.
                          </span>
                        </div>

                        <p className="font-display text-[21px] sm:text-[23px] font-semibold text-ink leading-snug">
                          {activeStage.note}
                        </p>
                        <p className="text-[13.5px] text-ink-secondary">
                          Tap any stage below to preview how your phone tracker updates in real time.
                        </p>
                      </div>
                    </div>

                    {/* Interactive stage preview pills */}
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

                {activeKey === 'qr' && (
                  <div className="mx-auto w-full max-w-[460px] rounded-[20px] border border-border-strong bg-page/85 overflow-hidden">
                    <div className="p-5 flex items-center justify-between gap-3">
                      <div className="space-y-1">
                        <PlateBadge plate="NBC 4821" size="sm" />
                        <p className="text-[14px] font-medium text-ink">Full Suki Wash · Sedan</p>
                        <p className="font-mono text-[12px] text-ink-muted tabular-nums">
                          {displayBays[0]?.name ?? 'Bay 1'} · 10:30 AM
                        </p>
                      </div>
                      <span className="rounded-full bg-positive-soft px-3 py-1 text-[12px] font-medium text-positive">
                        Confirmed
                      </span>
                    </div>

                    <div className="ticket-perf" />

                    <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-2.5">
                        <div>
                          <p className="text-[11.5px] text-ink-muted">Booking code</p>
                          <p className="font-mono text-[20px] font-semibold tracking-[0.04em] text-ink">
                            SW-2026-4819
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-positive">
                          <span className="inline-flex items-center gap-1">
                            <Mail className="size-3.5 stroke-[1.7]" />
                            Email sent
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="size-3.5 stroke-[1.7]" />
                            SMS sent
                          </span>
                        </div>
                      </div>

                      <div className="self-start sm:self-center rounded-[12px] bg-white p-2.5 shrink-0">
                        <QRCodeSVG
                          value="SUKIWASH:DEMO-TICKET"
                          size={96}
                          level="M"
                          marginSize={1}
                          bgColor="#ffffff"
                          fgColor="#0c131d"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {activeKey === 'payment' && (
                  <div className="space-y-5">
                    <div className="flex items-baseline justify-between gap-4 border-b border-hairline pb-4">
                      <div>
                        <p className="text-[12.5px] text-ink-muted">Counter settlement</p>
                        <p className="font-display text-[24px] sm:text-[28px] font-semibold text-ink mt-0.5">
                          ₱0 due at booking
                        </p>
                      </div>
                      <span className="rounded-full bg-raised px-3 py-1 text-[12px] font-medium text-ink-secondary">
                        Pay after pickup
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="flex items-center gap-3.5 rounded-[16px] border border-hairline bg-page/80 px-4 py-3.5">
                        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-raised text-accent">
                          <Banknote className="size-5 stroke-[1.6]" />
                        </span>
                        <div>
                          <p className="text-[14.5px] font-semibold text-ink">Cash at counter</p>
                          <p className="text-[12.5px] text-ink-muted">Exact change or bills</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3.5 rounded-[16px] border border-accent/45 bg-page/80 px-4 py-3.5">
                        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                          <QrCode className="size-5 stroke-[1.6]" />
                        </span>
                        <div>
                          <p className="text-[14.5px] font-semibold text-ink">QR Ph</p>
                          <p className="text-[12.5px] text-ink-muted">GCash, Maya & PH banks</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-[14px] border border-hairline bg-page/60 px-4 py-3 text-[13px]">
                      <span className="inline-flex items-center gap-2 text-positive font-medium">
                        <CheckCircle2 className="size-4 stroke-[1.75] shrink-0" />
                        Email receipt sent automatically after payment
                      </span>
                      <span className="hidden sm:inline font-mono text-[12px] text-ink-muted">
                        Paperless
                      </span>
                    </div>
                  </div>
                )}

                {activeKey === 'bays' && (
                  <div className="space-y-6">
                    <div className="space-y-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-[13px] font-medium text-ink-secondary">
                          Live wash bay capacity
                        </p>
                        <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                          Daily {hoursSummary}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {displayBays.slice(0, 4).map((bay, idx) => (
                          <div
                            key={bay.bay_id}
                            className="rounded-[14px] border border-hairline bg-page/85 px-3.5 py-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono text-[13px] font-semibold text-ink">
                                {bay.name}
                              </span>
                              <span
                                className={cn(
                                  'size-2 rounded-full',
                                  idx === 1 ? 'bg-accent' : 'bg-positive',
                                )}
                              />
                            </div>
                            <p className="text-[12px] text-ink-muted">
                              {idx === 1 ? '30-min slot' : 'Ready'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Clean hairline ledger (no nested stat boxes) */}
                    <dl className="grid grid-cols-3 divide-x divide-hairline border-y border-hairline py-4">
                      <div className="pr-3">
                        <dt className="text-[12px] text-ink-muted">Active bays</dt>
                        <dd className="mt-1 font-mono text-[24px] font-semibold leading-none text-ink tabular-nums">
                          <NumberTicker value={displayBays.length} />
                        </dd>
                      </div>
                      <div className="px-3 sm:px-5">
                        <dt className="text-[12px] text-ink-muted">Change cutoff</dt>
                        <dd className="mt-1 font-mono text-[20px] sm:text-[22px] font-semibold leading-none text-ink tabular-nums">
                          {formatDuration(settings?.cancel_cutoff_minutes ?? 120)}
                        </dd>
                      </div>
                      <div className="pl-3 sm:pl-5">
                        <dt className="text-[12px] text-ink-muted">Late grace</dt>
                        <dd className="mt-1 font-mono text-[20px] sm:text-[22px] font-semibold leading-none text-ink tabular-nums">
                          {settings?.late_grace_minutes ?? 15}m
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* Stage footer: mobile description + contextual action link */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-hairline pt-4">
              <div className="space-y-0.5 lg:hidden">
                <p className="font-display text-[17px] font-semibold text-ink">
                  {activeFeature.title}
                </p>
                <p className="text-[13.5px] text-ink-secondary">{activeFeature.summary}</p>
              </div>

              <div className="hidden lg:flex items-center gap-2 text-[13px] text-ink-muted">
                <Check className="size-3.5 text-accent stroke-[2]" />
                <span>Synced live across phone, counter, and wash bay</span>
              </div>

              <Link
                to={activeFeature.ctaTo}
                className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 text-[14px] font-medium text-accent hover:underline shrink-0"
              >
                <span>{activeFeature.ctaLabel}</span>
                <ArrowRight className="size-4 stroke-[1.75]" />
              </Link>
            </div>
          </div>
        </MagicCard>
      </div>
    </div>
  );
}
