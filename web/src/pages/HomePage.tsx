import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Clock, Droplets } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { BlurFade } from '@/components/ui/blur-fade';
import { Button } from '@/components/ui/button';
import { MagicCard } from '@/components/ui/magic-card';
import { Marquee } from '@/components/ui/marquee';
import { Ripple } from '@/components/ui/ripple';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { useCatalog } from '@/hooks/use-catalog';
import { formatSqlTime, splitInclusions, WEEKDAY_NAMES } from '@/lib/api';
import { formatDuration, formatPhp } from '@/lib/format';
import { cn } from '@/lib/utils';

const WASH_STANDARDS = [
  'pH-neutral snow foam',
  '30-minute reserved bay slots',
  'Counter QR check-in',
  'Live wash countdown timer',
  'Microfiber hand dry',
  'Cash and QR Ph counter payment',
  'Email and SMS pickup alerts',
  'Open daily 7:00 AM to 7:00 PM',
];

const HOW_IT_WORKS = [
  {
    title: 'Pick your car and bay slot',
    body: 'Choose a saved vehicle, wash package, and any add-on to see live 30-minute slots across open bays.',
  },
  {
    title: 'Show your ticket QR at the counter',
    body: 'We send your booking code and QR right away by email and SMS. The cashier scans it to check you in.',
  },
  {
    title: 'Follow each step from your phone',
    body: 'Watch your wash move from waiting to the bay to ready for pickup, with an estimated finish time.',
  },
  {
    title: 'Pay at the counter and rate the wash',
    body: 'Get an email and SMS once your keys are ready. Receipts go straight to your email after payment.',
  },
];

export function HomePage() {
  const { data: catalog, isLoading } = useCatalog();
  const activeTypes = useMemo(
    () => (catalog?.vehicleTypes ?? []).filter((vt) => vt.is_active),
    [catalog],
  );
  const [selectedTypeId, setSelectedTypeId] = useState<string>('');

  const currentTypeId = selectedTypeId || activeTypes[0]?.vehicle_type_id || '';
  const currentType = activeTypes.find((vt) => vt.vehicle_type_id === currentTypeId);

  const packages = useMemo(() => {
    if (!catalog || !currentTypeId) return [];
    return catalog.services
      .filter((s) => s.is_active && s.kind === 'package')
      .map((svc) => {
        const rate = catalog.prices.find(
          (p) => p.service_id === svc.service_id && p.vehicle_type_id === currentTypeId,
        );
        return rate ? { service: svc, rate } : null;
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [catalog, currentTypeId]);

  const addons = useMemo(() => {
    if (!catalog || !currentTypeId) return [];
    return catalog.services
      .filter((s) => s.is_active && s.kind === 'addon')
      .map((svc) => {
        const rate = catalog.prices.find(
          (p) => p.service_id === svc.service_id && p.vehicle_type_id === currentTypeId,
        );
        return rate ? { service: svc, rate } : null;
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [catalog, currentTypeId]);

  const activeBayCount = (catalog?.bays ?? []).filter((b) => b.is_active).length;

  const displayHours =
    catalog?.hours && catalog.hours.length > 0
      ? catalog.hours
      : [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
          weekday,
          opens_at: '07:00:00',
          closes_at: '19:00:00',
          is_closed: false,
        }));

  const firstOpenDay = displayHours.find((h) => !h.is_closed);
  const hoursSummary = firstOpenDay
    ? `${formatSqlTime(firstOpenDay.opens_at)} to ${formatSqlTime(firstOpenDay.closes_at)}`
    : '7:00 AM to 7:00 PM';

  return (
    <PublicShell>
      {/* Clean car-wash scene hero (no ticket card on opening dashboard) */}
      <section className="relative overflow-hidden border-b border-hairline">
        <div className="relative mx-auto max-w-[1440px]">
          <div className="relative min-h-[520px] lg:min-h-[600px] flex flex-col justify-between px-5 sm:px-8 pt-16 pb-10 lg:pt-24 lg:pb-12">
            {/* Subtle water-rinse ripple rings on the calm left canvas */}
            <Ripple mainCircleSize={190} mainCircleOpacity={0.18} numCircles={5} />

            {/* Foamed car wash bay hero image seamlessly blended into the page background */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <img
                src="/images/hero-wash-bay.jpg"
                alt="Freshly foamed compact sedan inside a sunlit neighborhood car wash bay"
                fetchPriority="high"
                width={1600}
                height={900}
                className="h-full w-full object-cover object-[74%_center] opacity-95 dark:opacity-45"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(90deg, var(--bg-page) 0%, color-mix(in srgb, var(--bg-page) 94%, transparent) 40%, color-mix(in srgb, var(--bg-page) 30%, transparent) 66%, transparent 100%)',
                }}
              />
              <div
                className="absolute inset-x-0 bottom-0 h-36"
                style={{
                  background:
                    'linear-gradient(to top, var(--bg-page) 0%, color-mix(in srgb, var(--bg-page) 75%, transparent) 48%, transparent 100%)',
                }}
              />
            </div>

            {/* Hero headline and actions */}
            <div className="relative z-10 max-w-[560px] space-y-5 my-auto py-6">
              <BlurFade delay={0.04}>
                <h1 className="font-display text-[40px] sm:text-[54px] lg:text-[64px] font-medium leading-[1.03] tracking-[-0.025em] text-ink">
                  Drop the keys, drive out spotless
                </h1>
              </BlurFade>

              <BlurFade delay={0.1}>
                <p className="max-w-[44ch] text-[17px] sm:text-[18px] leading-[1.55] text-ink-secondary">
                  Book an open wash bay at SukiWash or pull in as a walk-in. Check in at the
                  counter, follow every rinse step live, and get alerted the moment your keys are
                  ready.
                </p>
              </BlurFade>

              <BlurFade delay={0.16}>
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link to="/bookings/new">
                    <ShimmerButton>
                      Book a wash
                      <ArrowRight />
                    </ShimmerButton>
                  </Link>
                  <Link to="/catalog">
                    <Button variant="secondary" size="lg">
                      Packages and prices
                    </Button>
                  </Link>
                </div>
              </BlurFade>
            </div>

            {/* Quiet live wash-bay strip anchored cleanly along the hero foot */}
            <BlurFade delay={0.22} className="relative z-10 pt-8">
              <div className="inline-flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[12px] border border-hairline bg-surface/90 backdrop-blur-md px-4 py-2.5 text-[13px] text-ink-secondary shadow-[var(--shadow-sm)]">
                <span className="inline-flex items-center gap-2 font-medium text-ink">
                  <Droplets className="size-4 text-accent stroke-[1.5]" />
                  <span>{activeBayCount > 0 ? `${activeBayCount} wash bays open` : 'Wash bays ready'}</span>
                </span>
                <span className="font-mono text-[12px] tabular-nums">Daily {hoursSummary}</span>
                <span>Appointments and walk-ins</span>
              </div>
            </BlurFade>
          </div>
        </div>
      </section>

      {/* Quiet Magic UI Marquee of real wash bay standards */}
      <div className="border-b border-hairline bg-surface/75 py-3">
        <div className="mx-auto max-w-[1440px]">
          <Marquee durationSeconds={40}>
            {WASH_STANDARDS.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-2.5 text-[13px] font-medium text-ink-secondary whitespace-nowrap"
              >
                <span aria-hidden="true" className="size-1.5 rounded-full bg-accent/65" />
                <span>{item}</span>
              </span>
            ))}
          </Marquee>
        </div>
      </div>

      {/* Live Packages & Vehicle-Type Pricing */}
      <section className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 sm:py-20 space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-[58ch] space-y-2">
            <h2 className="font-display text-[28px] sm:text-[34px] font-medium leading-[1.15] tracking-[-0.02em]">
              Wash packages by vehicle size
            </h2>
            <p className="text-[15px] text-ink-secondary">
              Prices and estimated durations pulled live from the shop menu. Switch vehicle type to
              check exact rates.
            </p>
          </div>

          {activeTypes.length > 0 && (
            <div
              role="tablist"
              aria-label="Vehicle type"
              className="inline-flex flex-wrap gap-1 rounded-[10px] border border-hairline bg-surface p-1 self-start"
            >
              {activeTypes.map((vt) => (
                <button
                  key={vt.vehicle_type_id}
                  type="button"
                  role="tab"
                  aria-selected={vt.vehicle_type_id === currentTypeId}
                  onClick={() => setSelectedTypeId(vt.vehicle_type_id)}
                  className={cn(
                    'rounded-[7px] px-3 py-1.5 text-[13px] font-medium transition-colors duration-150 cursor-pointer',
                    vt.vehicle_type_id === currentTypeId
                      ? 'bg-accent text-accent-foreground'
                      : 'text-ink-secondary hover:text-ink',
                  )}
                >
                  {vt.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-56 rounded-[14px] border border-hairline bg-surface p-5 animate-pulse"
              />
            ))}
          </div>
        ) : packages.length === 0 ? (
          <div className="rounded-[14px] border border-hairline bg-surface p-6 text-[14px] text-ink-secondary">
            No active wash packages are configured for this vehicle type yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {packages.map(({ service, rate }) => {
              const items = splitInclusions(service.inclusions);
              return (
                <MagicCard key={service.service_id}>
                  <article className="flex h-full flex-col justify-between p-5">
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-display text-[20px] font-medium text-ink leading-snug">
                          {service.name}
                        </h3>
                        <span className="inline-flex items-center gap-1 text-[12px] font-mono text-ink-muted tabular-nums shrink-0 pt-1">
                          <Clock className="size-3.5 stroke-[1.5]" />
                          {formatDuration(rate.duration_minutes)}
                        </span>
                      </div>

                      <p className="font-mono text-[28px] font-medium leading-none text-ink tabular-nums">
                        {formatPhp(rate.price)}
                      </p>

                      <ul className="space-y-1.5 pt-2 border-t border-hairline text-[14px] text-ink-secondary">
                        {items.map((inc) => (
                          <li key={inc} className="flex items-start gap-2">
                            <Check className="mt-0.5 size-4 shrink-0 text-accent stroke-[1.5]" />
                            <span>{inc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="pt-5">
                      <Link to={`/bookings/new?service=${service.service_id}`}>
                        <Button variant="secondary" className="w-full">
                          Book this package
                        </Button>
                      </Link>
                    </div>
                  </article>
                </MagicCard>
              );
            })}
          </div>
        )}

        {addons.length > 0 && (
          <div className="rounded-[14px] border border-hairline bg-surface p-5 space-y-3">
            <div className="flex items-baseline justify-between gap-4">
              <h3 className="font-display text-[18px] font-medium text-ink">
                Optional add-ons for {currentType?.name ?? 'your vehicle'}
              </h3>
              <Link
                to="/catalog"
                className="text-[13px] font-medium text-accent hover:underline shrink-0"
              >
                Full menu
              </Link>
            </div>
            <div className="divide-y divide-hairline">
              {addons.map(({ service, rate }) => (
                <div
                  key={service.service_id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                >
                  <div>
                    <p className="text-[14px] font-medium text-ink">{service.name}</p>
                    <p className="text-[13px] text-ink-secondary">{service.inclusions}</p>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-[14px] tabular-nums">
                    <span className="text-ink-muted">+{formatDuration(rate.duration_minutes)}</span>
                    <span className="font-medium text-ink">{formatPhp(rate.price)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* How it works + Operating Hours */}
      <section className="border-t border-hairline bg-surface/65">
        <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 sm:py-20 grid grid-cols-1 gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-6">
            <h2 className="font-display text-[28px] sm:text-[32px] font-medium leading-[1.15] tracking-[-0.02em]">
              How a visit runs
            </h2>
            <div className="divide-y divide-hairline border-t border-b border-hairline">
              {HOW_IT_WORKS.map((step) => (
                <div key={step.title} className="py-4 sm:py-5 grid grid-cols-1 gap-1 sm:grid-cols-12 sm:gap-6">
                  <h3 className="sm:col-span-5 text-[15px] font-medium text-ink">{step.title}</h3>
                  <p className="sm:col-span-7 text-[14px] text-ink-secondary">{step.body}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <h2 className="font-display text-[28px] sm:text-[32px] font-medium leading-[1.15] tracking-[-0.02em]">
              Shop hours and rules
            </h2>
            <div className="rounded-[14px] border border-hairline bg-surface p-5 space-y-4">
              <dl className="divide-y divide-hairline text-[14px]">
                {displayHours.map((h) => (
                  <div
                    key={h.weekday}
                    className="flex items-center justify-between py-2 first:pt-0 last:pb-0"
                  >
                    <dt className="text-ink-secondary">{WEEKDAY_NAMES[h.weekday]}</dt>
                    <dd className="font-mono text-[13px] text-ink tabular-nums">
                      {h.is_closed
                        ? 'Closed'
                        : `${formatSqlTime(h.opens_at)} to ${formatSqlTime(h.closes_at)}`}
                    </dd>
                  </div>
                ))}
              </dl>

              {catalog?.settings && (
                <div className="border-t border-hairline pt-4 grid grid-cols-3 gap-3 text-[13px]">
                  <div>
                    <p className="text-ink-muted">Active bays</p>
                    <p className="font-mono font-medium text-ink tabular-nums mt-0.5">
                      {activeBayCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Change cutoff</p>
                    <p className="font-mono font-medium text-ink tabular-nums mt-0.5">
                      {formatDuration(catalog.settings.cancel_cutoff_minutes)}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Late grace</p>
                    <p className="font-mono font-medium text-ink tabular-nums mt-0.5">
                      {catalog.settings.late_grace_minutes} min
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
