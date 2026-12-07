import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Car,
  Check,
  ChevronDown,
  Clock,
  Droplets,
  MapPin,
  QrCode,
  Timer,
  Wallet,
} from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { SocialIcons } from '@/components/suki/social-icons';
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern';
import { BentoCard, BentoGrid } from '@/components/ui/bento-grid';
import { BlurFade } from '@/components/ui/blur-fade';
import { BorderBeam } from '@/components/ui/border-beam';
import { DotPattern } from '@/components/ui/dot-pattern';
import { InteractiveHoverButton } from '@/components/ui/interactive-hover-button';
import { MagicCard } from '@/components/ui/magic-card';
import { Marquee } from '@/components/ui/marquee';
import { NumberTicker } from '@/components/ui/number-ticker';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { WordRotate } from '@/components/ui/word-rotate';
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

const HERO_PHRASES = [
  'live bay tracking',
  'express snow foam',
  'QR counter check-in',
];

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Pick your car and bay slot',
    body: 'Choose a saved vehicle, wash package, and any add-on to see live 30-minute slots across open bays.',
  },
  {
    step: '02',
    title: 'Show your ticket QR at the counter',
    body: 'Your booking code and QR go out right away by email and SMS. The cashier scans it to check you in.',
  },
  {
    step: '03',
    title: 'Follow each rinse step from your phone',
    body: 'Watch your wash move from waiting to the bay to ready for pickup, with a live countdown finish time.',
  },
  {
    step: '04',
    title: 'Pay at the counter and rate the wash',
    body: 'Get an email and SMS once your keys are ready. Pay by cash or QR Ph and get your receipt by email.',
  },
];

export function HomePage() {
  const navigate = useNavigate();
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

  const startingRate = useMemo(() => {
    if (packages.length === 0) return null;
    return packages.reduce((min, item) =>
      Number(item.rate.price) < Number(min.rate.price) ? item : min,
    );
  }, [packages]);

  const featuredPackageId = useMemo(() => {
    if (packages.length === 0) return '';
    return packages[Math.min(1, packages.length - 1)]?.service.service_id ?? '';
  }, [packages]);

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

  const handleHeroQuickBook = () => {
    const query = currentTypeId ? `?vehicleType=${encodeURIComponent(currentTypeId)}` : '';
    navigate(`/bookings/new${query}`);
  };

  return (
    <PublicShell>
      {/* Dribbble-inspired spacious hero on the Color Hunt sky-blue canvas */}
      <section className="relative overflow-hidden border-b border-hairline">
        <div className="mx-auto max-w-[1440px] px-3 py-3 sm:px-8 sm:py-8">
          <div className="relative overflow-hidden rounded-[24px] sm:rounded-[30px] border border-border-strong/75 bg-gradient-to-br from-surface via-page to-raised/65 px-5 pt-7 pb-6 sm:px-10 sm:pt-14 sm:pb-10 lg:px-14 lg:pt-16 lg:pb-0 shadow-[var(--shadow-ticket)]">
            {/* Subtle architectural grid & map-like contour lines */}
            <AnimatedGridPattern
              width={52}
              height={52}
              numSquares={24}
              maxOpacity={0.18}
              className="opacity-70 [mask-image:radial-gradient(680px_circle_at_30%_35%,white,transparent)]"
            />
            <svg
              aria-hidden="true"
              viewBox="0 0 1200 620"
              fill="none"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35 dark:opacity-20"
            >
              <path
                d="M-40 120 L260 60 L540 170 L840 90 L1240 210 M-20 340 L210 280 L490 410 L760 320 L1220 440 M180 -20 L260 210 L140 640 M620 -20 L540 240 L670 640 M960 -20 L860 290 L1020 640"
                stroke="var(--accent-light)"
                strokeWidth="1"
              />
            </svg>

            <div className="relative z-10 grid grid-cols-1 gap-7 sm:gap-10 lg:grid-cols-12 lg:items-end">
              {/* Left column: bold display headline + signature quick-book pill */}
              <div className="lg:col-span-7 space-y-5 sm:space-y-6 lg:pb-14">
                <BlurFade delay={0.04}>
                  <h1 className="font-display text-[33px] sm:text-[54px] lg:text-[62px] font-semibold leading-[1.06] sm:leading-[1.02] tracking-[-0.03em] text-ink">
                    Smarter carwash
                    <span className="block min-h-[1.14em]">
                      with{' '}
                      <span className="italic font-medium text-accent">
                        <WordRotate words={HERO_PHRASES} />
                      </span>
                    </span>
                    and spotless bays
                  </h1>
                </BlurFade>

                <BlurFade delay={0.1}>
                  <p className="max-w-[46ch] text-[15.5px] sm:text-[17.5px] leading-[1.55] text-ink-secondary">
                    Reserve a wash bay online or pull in as a walk-in. Scan your ticket QR at the
                    counter, track every rinse step live, and drive out on schedule.
                  </p>
                </BlurFade>

                {/* Signature Dribbble-style rounded quick-book pill bar */}
                <BlurFade delay={0.16} className="space-y-2 pt-0.5">
                  <p className="text-[12.5px] font-medium text-ink-muted">
                    Pick your vehicle size to view live open bay slots
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center w-full max-w-[520px] rounded-[22px] sm:rounded-full border border-border-strong bg-surface/95 p-2 sm:p-1.5 shadow-[var(--shadow-ticket)] backdrop-blur-md">
                    <div className="flex flex-1 items-center justify-between gap-2 pl-2.5 pr-1 sm:pl-3.5 sm:pr-2">
                      <div className="relative flex flex-1 items-center gap-2.5 min-w-0">
                        <Car className="size-4 shrink-0 text-accent stroke-[1.75]" />
                        <select
                          aria-label="Vehicle size"
                          value={currentTypeId}
                          onChange={(e) => setSelectedTypeId(e.target.value)}
                          className="h-11 sm:h-10 w-full appearance-none bg-transparent pr-7 text-[16px] sm:text-[14px] font-medium text-ink focus:outline-none cursor-pointer"
                        >
                          {activeTypes.length === 0 ? (
                            <option value="">All vehicle sizes</option>
                          ) : (
                            activeTypes.map((vt) => (
                              <option key={vt.vehicle_type_id} value={vt.vehicle_type_id}>
                                {vt.name}
                              </option>
                            ))
                          )}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 size-4 text-ink-muted stroke-[1.75]" />
                      </div>

                      {startingRate && (
                        <span className="inline-flex items-center rounded-full bg-raised/85 px-2.5 py-1 font-mono text-[12px] font-medium text-ink tabular-nums shrink-0">
                          From {formatPhp(startingRate.rate.price)}
                        </span>
                      )}
                    </div>

                    <ShimmerButton
                      onClick={handleHeroQuickBook}
                      className="h-12 sm:h-11 w-full sm:w-auto shrink-0 text-[15px] sm:text-[14px]"
                    >
                      Book a wash
                      <ArrowRight />
                    </ShimmerButton>
                  </div>
                </BlurFade>

                {/* Live operational micro-strip */}
                <BlurFade delay={0.22} className="pt-2">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-ink-secondary">
                    <span className="inline-flex items-center gap-2 font-medium text-ink">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-raised text-accent">
                        <Droplets className="size-3.5 stroke-[1.75]" />
                      </span>
                      <span className="tabular-nums">
                        {activeBayCount > 0 ? (
                          <>
                            <NumberTicker value={activeBayCount} /> wash bays open
                          </>
                        ) : (
                          'Wash bays ready'
                        )}
                      </span>
                    </span>
                    <span className="font-mono text-[12.5px] tabular-nums">
                      Daily {hoursSummary}
                    </span>
                    <Link
                      to="/catalog"
                      className="font-medium text-accent hover:underline inline-flex items-center gap-1"
                    >
                      View full menu
                      <ArrowRight className="size-3.5 stroke-[1.75]" />
                    </Link>
                  </div>
                </BlurFade>
              </div>

              {/* Right column: Dribbble-inspired smartphone showcase rising from the hero floor */}
              <div className="lg:col-span-5 flex justify-center lg:justify-end">
                <BlurFade delay={0.18} className="relative w-full max-w-[260px] sm:max-w-[330px] lg:max-w-[350px] lg:translate-y-3">
                  {/* Subtle layered glow behind the phone frame using palette blue */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-4 rounded-[48px] bg-gradient-to-b from-accent/18 via-raised/40 to-transparent blur-2xl"
                  />

                  <div className="relative rounded-[36px] sm:rounded-[44px] border-[5px] sm:border-[6px] border-ink/90 dark:border-border-strong bg-surface p-1.5 sm:p-2 shadow-[var(--shadow-float)]">
                    <BorderBeam
                      size={160}
                      duration={8}
                      borderWidth={2}
                      borderRadius={42}
                      colorFrom="var(--accent-light)"
                      colorTo="var(--accent)"
                    />

                    {/* Dynamic Island */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute left-1/2 top-4 z-20 h-6 w-24 -translate-x-1/2 rounded-full bg-ink/95 shadow-sm"
                    />

                    {/* Inner phone screen with studio car + sky-blue rinse beam render */}
                    <div className="relative aspect-[3/4] w-full overflow-hidden rounded-[36px] bg-raised/40">
                      <img
                        src="/images/hero-car-scan.jpg"
                        alt="Studio sedan inside a sky-blue SukiWash bay illuminated by a diagonal rinse scanner beam"
                        fetchPriority="high"
                        width={960}
                        height={1280}
                        className="h-full w-full object-cover object-center"
                      />

                      {/* Soft top vignette so Dynamic Island sits cleanly */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-ink/20 to-transparent"
                      />

                      {/* Floating live wash-tracker pill anchored inside bottom of phone */}
                      <div className="absolute inset-x-3 bottom-3 z-10 rounded-[22px] border border-hairline bg-surface/90 p-3.5 backdrop-blur-md shadow-[var(--shadow-sm)]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-raised text-accent">
                              <Timer className="size-4 stroke-[1.75]" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[12.5px] font-semibold text-ink leading-tight truncate">
                                Live wash tracker
                              </p>
                              <p className="text-[11.5px] text-ink-muted truncate">
                                {activeBayCount > 0
                                  ? `${activeBayCount} active bays · 30-min slots`
                                  : 'Real-time bay countdown'}
                              </p>
                            </div>
                          </div>
                          <span className="rounded-full bg-positive-soft px-2.5 py-1 text-[11px] font-medium text-positive shrink-0">
                            Open
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </BlurFade>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Smooth Magic UI Marquee of real wash bay standards */}
      <div className="border-b border-hairline bg-surface/80 py-3.5">
        <div className="mx-auto max-w-[1440px]">
          <Marquee durationSeconds={38}>
            {WASH_STANDARDS.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-2.5 rounded-full border border-hairline bg-page px-3.5 py-1 text-[13px] font-medium text-ink-secondary whitespace-nowrap"
              >
                <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
                <span>{item}</span>
              </span>
            ))}
          </Marquee>
        </div>
      </div>

      {/* Dribbble-inspired Trust Quote Band */}
      <section className="border-b border-hairline bg-surface/55">
        <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-8 sm:py-14">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <h2 className="font-display text-[30px] sm:text-[42px] lg:text-[46px] font-semibold leading-[1.06] tracking-[-0.03em] text-ink">
              Trusted by Everyday
              <span className="block">
                Makati{' '}
                <span className="italic font-medium text-accent">Car Owners</span>
              </span>
            </h2>

            <div className="flex flex-col items-start gap-3.5 max-w-[390px]">
              <div className="flex items-center">
                <div className="flex -space-x-2.5">
                  {[
                    { initials: 'MS', bg: 'bg-raised text-ink' },
                    { initials: 'JR', bg: 'bg-border-strong text-ink' },
                    { initials: 'KD', bg: 'bg-accent/20 text-ink' },
                  ].map((driver) => (
                    <span
                      key={driver.initials}
                      aria-hidden="true"
                      className={cn(
                        'inline-flex size-11 items-center justify-center rounded-full border-2 border-surface font-display text-[13px] font-semibold shadow-[var(--shadow-sm)]',
                        driver.bg,
                      )}
                    >
                      {driver.initials}
                    </span>
                  ))}
                  <Link
                    to="/bookings/new"
                    aria-label="Book a wash"
                    className="inline-flex size-11 items-center justify-center rounded-full border-2 border-surface bg-accent text-accent-foreground shadow-[var(--shadow-sm)] hover:bg-accent-hover transition-colors duration-150"
                  >
                    <ArrowUpRight className="size-5 stroke-[2]" />
                  </Link>
                </div>
              </div>

              <p className="text-[14.5px] sm:text-[15px] leading-[1.55] text-ink-secondary">
                Consistent hand washes, clear wait times, and spotless bays. Join drivers across
                Makati who trust SukiWash for a spotless shine every time.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Magic UI BentoGrid — Why SukiWash */}
      <section className="mx-auto max-w-[1440px] px-4 pt-11 pb-4 sm:px-8 sm:pt-20 sm:pb-6 space-y-6 sm:space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-[56ch] space-y-2">
            <h2 className="font-display text-[26px] sm:text-[36px] font-semibold leading-[1.12] tracking-[-0.025em]">
              Built for faster, clearer car washes
            </h2>
            <p className="text-[15px] sm:text-[15.5px] text-ink-secondary">
              Every part of a visit is connected from booking to counter release so you always know
              where your car stands.
            </p>
          </div>
          <Link to="/bookings/new" className="w-full sm:w-auto sm:self-start">
            <InteractiveHoverButton className="w-full sm:w-auto">Check open slots</InteractiveHoverButton>
          </Link>
        </div>

        <BentoGrid>
          <BentoCard
            className="md:col-span-7"
            icon={<Timer />}
            title="Live wash tracker and countdown"
            description="Follow your vehicle across every stage from arrival to ready for pickup, complete with a synchronized wash timer and estimated finish time."
            href="/bookings"
            cta="Open my bookings"
            background={
              <DotPattern className="opacity-35 [mask-image:radial-gradient(320px_circle_at_top_right,white,transparent)]" />
            }
          >
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {['Arrived', 'Waiting', 'Washing', 'Ready'].map((stage, idx) => (
                <div
                  key={stage}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium',
                    idx === 2
                      ? 'border-accent bg-accent text-accent-foreground'
                      : idx < 2
                        ? 'border-border-strong bg-raised/80 text-ink'
                        : 'border-hairline bg-page text-ink-muted',
                  )}
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      idx === 2
                        ? 'bg-accent-foreground'
                        : idx < 2
                          ? 'bg-accent'
                          : 'bg-ink-muted/50',
                    )}
                  />
                  <span>{stage}</span>
                </div>
              ))}
            </div>
          </BentoCard>

          <BentoCard
            className="md:col-span-5"
            icon={<QrCode />}
            title="Instant QR counter check-in"
            description="Every booking generates a scannable ticket QR and code delivered by email and SMS. Pull up, scan at the counter, and hand over the keys."
            href="/bookings/new"
            cta="Reserve a ticket"
          />

          <BentoCard
            className="md:col-span-5"
            icon={<Wallet />}
            title="Pay at the counter with Cash or QR Ph"
            description="No online prepayment needed. Settle via Cash or QR Ph (GCash and Maya) once your wash is ready and receive your receipt by email."
            href="/catalog"
            cta="See transparent prices"
          />

          <BentoCard
            className="md:col-span-7"
            icon={<CalendarClock />}
            title="Reserved 30-minute bays or walk-in"
            description="Book an open bay ahead of time or drive straight in. Live bay capacity prevents double-booking while keeping walk-in wait times honest."
            background={
              <div className="absolute -right-8 -top-8 size-44 rounded-full bg-raised/60 blur-2xl" />
            }
          >
            <div className="grid grid-cols-3 gap-3 max-w-[420px]">
              <div className="rounded-[14px] border border-hairline bg-page/90 p-3">
                <p className="text-[11.5px] text-ink-muted">Active bays</p>
                <p className="font-mono text-[20px] font-semibold text-ink tabular-nums mt-0.5">
                  {activeBayCount > 0 ? <NumberTicker value={activeBayCount} /> : '—'}
                </p>
              </div>
              <div className="rounded-[14px] border border-hairline bg-page/90 p-3">
                <p className="text-[11.5px] text-ink-muted">Change cutoff</p>
                <p className="font-mono text-[18px] font-semibold text-ink tabular-nums mt-0.5">
                  {formatDuration(catalog?.settings?.cancel_cutoff_minutes ?? 120)}
                </p>
              </div>
              <div className="rounded-[14px] border border-hairline bg-page/90 p-3">
                <p className="text-[11.5px] text-ink-muted">Late grace</p>
                <p className="font-mono text-[18px] font-semibold text-ink tabular-nums mt-0.5">
                  {catalog?.settings?.late_grace_minutes ?? 15} min
                </p>
              </div>
            </div>
          </BentoCard>
        </BentoGrid>
      </section>

      {/* Live Packages & Vehicle-Type Pricing */}
      <section className="mx-auto max-w-[1440px] px-4 py-12 sm:px-8 sm:py-20 space-y-6 sm:space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-[58ch] space-y-2">
            <h2 className="font-display text-[26px] sm:text-[36px] font-semibold leading-[1.12] tracking-[-0.025em]">
              Wash packages by vehicle size
            </h2>
            <p className="text-[15px] sm:text-[15.5px] text-ink-secondary">
              Prices and estimated durations pulled live from the shop menu. Switch vehicle type to
              check exact rates.
            </p>
          </div>

          {activeTypes.length > 0 && (
            <div
              role="tablist"
              aria-label="Vehicle type"
              className="flex max-w-full flex-nowrap overflow-x-auto sm:inline-flex sm:flex-wrap gap-1 rounded-full border border-hairline bg-surface p-1.5 shadow-[var(--shadow-sm)] self-start"
            >
              {activeTypes.map((vt) => (
                <button
                  key={vt.vehicle_type_id}
                  type="button"
                  role="tab"
                  aria-selected={vt.vehicle_type_id === currentTypeId}
                  onClick={() => setSelectedTypeId(vt.vehicle_type_id)}
                  className={cn(
                    'shrink-0 min-h-[40px] sm:min-h-0 rounded-full px-4 py-1.5 text-[13.5px] sm:text-[13px] font-medium transition-colors duration-150 cursor-pointer',
                    vt.vehicle_type_id === currentTypeId
                      ? 'bg-accent text-accent-foreground shadow-[var(--shadow-sm)]'
                      : 'text-ink-secondary hover:bg-raised/60 hover:text-ink',
                  )}
                >
                  {vt.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-64 rounded-[22px] border border-hairline bg-surface p-6 animate-pulse"
              />
            ))}
          </div>
        ) : packages.length === 0 ? (
          <div className="rounded-[22px] border border-hairline bg-surface p-6 text-[14px] text-ink-secondary">
            No active wash packages are configured for this vehicle type yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {packages.map(({ service, rate }) => {
              const items = splitInclusions(service.inclusions);
              const isFeatured = service.service_id === featuredPackageId && packages.length >= 2;
              return (
                <MagicCard
                  key={service.service_id}
                  className={cn(isFeatured && 'border-accent/45 shadow-[var(--shadow-ticket)]')}
                >
                  {isFeatured && (
                    <BorderBeam
                      size={130}
                      duration={9}
                      borderWidth={1.5}
                      borderRadius={22}
                      colorFrom="var(--accent-light)"
                      colorTo="var(--accent)"
                    />
                  )}
                  <article className="flex h-full flex-col justify-between p-6">
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <h3 className="font-display text-[21px] font-semibold text-ink leading-snug">
                            {service.name}
                          </h3>
                          {isFeatured && (
                            <span className="inline-flex rounded-full bg-raised px-2.5 py-0.5 text-[11.5px] font-medium text-accent">
                              Popular choice
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-page px-2.5 py-1 text-[12px] font-mono text-ink-muted tabular-nums shrink-0">
                          <Clock className="size-3.5 stroke-[1.5]" />
                          {formatDuration(rate.duration_minutes)}
                        </span>
                      </div>

                      <p className="font-mono text-[32px] font-semibold leading-none text-ink tabular-nums">
                        {formatPhp(rate.price)}
                      </p>

                      <ul className="space-y-2 pt-3 border-t border-hairline text-[14px] text-ink-secondary">
                        {items.map((inc) => (
                          <li key={inc} className="flex items-start gap-2.5">
                            <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-raised text-accent">
                              <Check className="size-3 stroke-[2.2]" />
                            </span>
                            <span>{inc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="pt-6">
                      <Link
                        to={`/bookings/new?service=${service.service_id}&vehicleType=${currentTypeId}`}
                        className="block"
                      >
                        {isFeatured ? (
                          <ShimmerButton className="w-full">
                            Book this package
                            <ArrowRight />
                          </ShimmerButton>
                        ) : (
                          <InteractiveHoverButton className="w-full">
                            Book this package
                          </InteractiveHoverButton>
                        )}
                      </Link>
                    </div>
                  </article>
                </MagicCard>
              );
            })}
          </div>
        )}

        {addons.length > 0 && (
          <div className="rounded-[22px] border border-hairline bg-surface p-6 shadow-[var(--shadow-sm)] space-y-4">
            <div className="flex items-baseline justify-between gap-4">
              <h3 className="font-display text-[19px] font-semibold text-ink">
                Optional add-ons for {currentType?.name ?? 'your vehicle'}
              </h3>
              <Link
                to="/catalog"
                className="text-[13.5px] font-medium text-accent hover:underline shrink-0"
              >
                Full menu
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {addons.map(({ service, rate }) => (
                <div
                  key={service.service_id}
                  className="flex items-center justify-between gap-4 rounded-[16px] border border-hairline bg-page/75 px-4 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-medium text-ink">{service.name}</p>
                    <p className="text-[13px] text-ink-secondary">{service.inclusions}</p>
                  </div>
                  <div className="text-right font-mono text-[14px] tabular-nums shrink-0">
                    <p className="font-semibold text-ink">{formatPhp(rate.price)}</p>
                    <p className="text-[12px] text-ink-muted">
                      +{formatDuration(rate.duration_minutes)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* How it works + Operating Hours */}
      <section className="border-t border-hairline bg-surface/65">
        <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-8 sm:py-20 grid grid-cols-1 gap-10 lg:gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-6">
            <h2 className="font-display text-[28px] sm:text-[34px] font-semibold leading-[1.12] tracking-[-0.025em]">
              How a visit runs
            </h2>
            <div className="space-y-3">
              {HOW_IT_WORKS.map((item) => (
                <div
                  key={item.title}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:gap-5 rounded-[18px] border border-hairline bg-surface p-4 sm:p-5 shadow-[var(--shadow-sm)]"
                >
                  <div className="sm:col-span-5 flex items-start gap-3">
                    <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-raised font-mono text-[12px] font-semibold text-accent">
                      {item.step}
                    </span>
                    <h3 className="text-[15px] font-semibold text-ink pt-0.5">{item.title}</h3>
                  </div>
                  <p className="sm:col-span-7 text-[14px] leading-relaxed text-ink-secondary">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <h2 className="font-display text-[28px] sm:text-[34px] font-semibold leading-[1.12] tracking-[-0.025em]">
              Shop hours and rules
            </h2>
            <div className="rounded-[22px] border border-hairline bg-surface p-6 shadow-[var(--shadow-sm)] space-y-5">
              <dl className="divide-y divide-hairline text-[14px]">
                {displayHours.map((h) => (
                  <div
                    key={h.weekday}
                    className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
                  >
                    <dt className="font-medium text-ink-secondary">{WEEKDAY_NAMES[h.weekday]}</dt>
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
                  <div className="rounded-[14px] bg-page p-3 border border-hairline">
                    <p className="text-ink-muted text-[12px]">Active bays</p>
                    <p className="font-mono font-semibold text-ink tabular-nums mt-0.5">
                      {activeBayCount}
                    </p>
                  </div>
                  <div className="rounded-[14px] bg-page p-3 border border-hairline">
                    <p className="text-ink-muted text-[12px]">Change cutoff</p>
                    <p className="font-mono font-semibold text-ink tabular-nums mt-0.5">
                      {formatDuration(catalog.settings.cancel_cutoff_minutes)}
                    </p>
                  </div>
                  <div className="rounded-[14px] bg-page p-3 border border-hairline">
                    <p className="text-ink-muted text-[12px]">Late grace</p>
                    <p className="font-mono font-semibold text-ink tabular-nums mt-0.5">
                      {catalog.settings.late_grace_minutes} min
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* About Us & Branch Location */}
      <section id="about" className="scroll-mt-20 border-t border-hairline bg-page">
        <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-8 sm:py-16">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-7 rounded-[24px] border border-hairline bg-surface p-6 sm:p-8 shadow-[var(--shadow-sm)] flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <h2 className="font-display text-[26px] sm:text-[34px] font-semibold leading-[1.12] tracking-[-0.025em] text-ink">
                  About SukiWash
                </h2>
                <p className="text-[15px] sm:text-[15.5px] leading-[1.6] text-ink-secondary max-w-[58ch]">
                  SukiWash is a neighborhood car wash in Brgy. Sta. Cruz, Makati City built around
                  careful hand washes, pH-neutral snow foam, and honest bay timing. Whether you book
                  a 30-minute slot ahead of your errand or pull in as a walk-in, you can follow
                  every step from counter check-in to pickup right from your phone.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 border-t border-hairline text-[13.5px] text-ink-secondary">
                <span className="font-medium text-ink">Hand wash and microfiber dry</span>
                <span>Live countdown timer</span>
                <span>Cash and QR Ph at counter</span>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-[24px] border border-border-strong bg-raised/40 p-6 sm:p-8 shadow-[var(--shadow-sm)] flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <h3 className="font-display text-[20px] font-semibold text-ink">Visit our shop</h3>

                <div className="flex items-start gap-3">
                  <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface border border-hairline text-accent">
                    <MapPin className="size-4 stroke-[1.75]" />
                  </span>
                  <div className="space-y-1">
                    <p className="text-[13px] font-medium text-ink-muted">Address</p>
                    <p className="text-[15px] font-medium leading-snug text-ink">
                      1191 Pablo Ocampo Sr. Extension, Brgy. Sta. Cruz, Makati City
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface border border-hairline text-accent">
                    <Clock className="size-4 stroke-[1.75]" />
                  </span>
                  <div className="space-y-1">
                    <p className="text-[13px] font-medium text-ink-muted">Hours</p>
                    <p className="font-mono text-[14px] font-medium text-ink tabular-nums">
                      Daily {hoursSummary}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-hairline pt-4">
                <span className="text-[13px] font-medium text-ink-secondary">Follow SukiWash</span>
                <SocialIcons />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Final conversion band */}
      <section className="mx-auto max-w-[1440px] px-4 py-10 sm:px-8 sm:py-16">
        <div className="relative overflow-hidden rounded-[24px] sm:rounded-[28px] border border-border-strong bg-gradient-to-r from-raised/75 via-surface to-raised/65 px-5 py-8 sm:px-12 sm:py-12 shadow-[var(--shadow-ticket)]">
          <DotPattern className="opacity-45 [mask-image:radial-gradient(520px_circle_at_right,white,transparent)]" />
          <div className="relative z-10 flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="max-w-[52ch] space-y-2">
              <h2 className="font-display text-[26px] sm:text-[36px] font-semibold leading-[1.1] tracking-[-0.025em] text-ink">
                Ready for a spotless drive?
              </h2>
              <p className="text-[15px] sm:text-[15.5px] text-ink-secondary">
                Reserve an open wash bay in under a minute and track your car from counter check-in
                to ready for pickup.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 shrink-0">
              <Link to="/bookings/new" className="w-full sm:w-auto">
                <ShimmerButton className="h-12 sm:h-11 w-full sm:w-auto">
                  Book a wash
                  <ArrowRight />
                </ShimmerButton>
              </Link>
              <Link to="/catalog" className="w-full sm:w-auto">
                <InteractiveHoverButton className="w-full sm:w-auto">
                  Explore packages
                </InteractiveHoverButton>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
