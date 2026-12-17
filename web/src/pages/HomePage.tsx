import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock,
  MapPin,
  X,
} from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { SocialIcons } from '@/components/suki/social-icons';
import { WashFeatureShowcase } from '@/components/suki/wash-feature-showcase';
import { BlurFade } from '@/components/ui/blur-fade';
import { BorderBeam } from '@/components/ui/border-beam';
import { DotPattern } from '@/components/ui/dot-pattern';
import { InteractiveHoverButton } from '@/components/ui/interactive-hover-button';
import { MagicCard } from '@/components/ui/magic-card';
import { Marquee } from '@/components/ui/marquee';
import { NumberTicker } from '@/components/ui/number-ticker';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { useCatalog } from '@/hooks/use-catalog';
import { formatSqlTime, splitInclusions, WEEKDAY_NAMES } from '@/lib/api';
import { formatDuration, formatPhp } from '@/lib/format';
import { cn } from '@/lib/utils';

const WASH_STANDARDS = [
  'Snow Foam Wash',
  'Microfiber Hand Dry',
  'Interior Vacuum',
  'Carnauba Wax',
  'Wheel Cleaning',
  'Underchassis Rinse',
  'Glass Water Repellent',
  'Engine Bay Rinse',
];

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Pick your wash package',
    body: 'Choose an exterior wash, a full interior and exterior clean, or hand-applied carnauba wax, plus any add-on your car needs.',
  },
  {
    step: '02',
    title: 'Reserve a bay or pull straight in',
    body: 'Book a 30-minute bay slot ahead of time or come by as a walk-in. Show your booking code at the counter when you arrive.',
  },
  {
    step: '03',
    title: 'Hand-washed by our Makati crew',
    body: 'We pre-rinse off road grit, wash with pH-neutral foam and clean mitts, and dry by hand while you follow progress on your phone.',
  },
  {
    step: '04',
    title: 'Check the finish and drive out',
    body: 'We text and email you once your keys are at the counter. Pay by Cash or QR Ph after inspection and get your receipt by email.',
  },
];

const PACKAGE_FALLBACK_IMAGES = [
  {
    src: '/images/pkg-basic-wash.jpg',
    alt: 'Snow foam and high-pressure rinse during Basic Exterior Wash',
  },
  {
    src: '/images/pkg-full-vacuum.jpg',
    alt: 'Interior vacuuming and dashboard wipe-down during Full Wash and Vacuum',
  },
  {
    src: '/images/pkg-premium-wax.jpg',
    alt: 'Hand-applied carnauba wax and buffing during Premium Wax and Polish',
  },
] as const;

interface CustomerBlogPost {
  slug: string;
  title: string;
  excerpt: string;
  serviceHighlight: string;
  customerName: string;
  vehicle: string;
  readTime: string;
  dateLabel: string;
  image: string;
  imageAlt: string;
  body: string[];
  takeaway: string;
}

const CUSTOMER_BLOG_POSTS: CustomerBlogPost[] = [
  {
    slug: 'morning-commute-full-wash-vacuum',
    title: 'Before the 9 AM Makati rush: keeping a daily Vios cabin spotless',
    excerpt:
      'How Marco fits a Full Wash & Vacuum into his weekday morning commute without waiting in line or guessing when his keys are ready.',
    serviceHighlight: 'Full Wash & Vacuum',
    customerName: 'Marco R.',
    vehicle: 'Toyota Vios · Sedan',
    readTime: '3 min read',
    dateLabel: 'Makati Regular',
    image: '/images/blog-commute-vios.jpg',
    imageAlt: 'Freshly cleaned silver sedan with open door showing spotless vacuumed cabin inside a Makati wash bay',
    body: [
      'Driving between Ayala Avenue and Sta. Cruz every weekday means dust settles on the dashboard and floor mats faster than expected. Marco used to skip weekday washes because sitting in a crowded queue meant being late for his first meeting.',
      'Now he books a 7:30 AM slot on SukiWash the night before and pulls straight into his assigned bay. While the crew pre-rinses the exterior, applies pH-neutral snow foam, and deep-vacuums the carpets and seat crevices, he checks the live wash progress from his phone.',
      'Forty-five minutes later, his notification pings that the keys are at the counter. The cabin smells clean without greasy dashboard sprays, and settling via QR Ph takes seconds before he heads to the office.',
    ],
    takeaway: 'Best for daily city commuters who want both a thorough exterior wash and a dust-free cabin on a predictable schedule.',
  },
  {
    slug: 'rainy-season-carnauba-wax-protection',
    title: 'Rainy season on Chino Roces: why Clarisse switched to hand-applied carnauba wax',
    excerpt:
      'After dealing with water spots and dull paint on her SUV, a monthly Premium Wax & Polish routine made weekday rain far easier to rinse off.',
    serviceHighlight: 'Premium Wax & Polish',
    customerName: 'Clarisse D.',
    vehicle: 'Honda CR-V · SUV',
    readTime: '4 min read',
    dateLabel: 'SUV Owner',
    image: '/images/blog-rainy-carnauba.jpg',
    imageAlt: 'Tight hydrophobic water beads resting on a dark SUV hood freshly coated with hand-applied carnauba wax',
    body: [
      'Parking outdoors during Manila downpours leaves stubborn water marks and road film along the doors and tailgate. Clarisse noticed her dark CR-V paint losing its gloss after only a few months of quick drive-through rinses.',
      'She booked the Premium Wax & Polish package at SukiWash. Our attendants started with a thick snow foam pre-wash and separate wheel brushes so brake dust never touched the body panels, followed by a hand-applied coat of carnauba wax buffed out with fresh microfiber towels.',
      'Now rainwater beads straight off the hood and windshield during her drive home, and her regular maintenance washes take half the effort to keep the finish clear and swirl-free.',
    ],
    takeaway: 'Ideal once a month for dark-colored cars and SUVs exposed to sun, rain, and city traffic grime.',
  },
  {
    slug: 'weekend-road-trip-exterior-underchassis',
    title: 'After a Cavite weekend trip: clearing mud and road grit from a family van',
    excerpt:
      'Paolo brings his Toyota HiAce straight in after out-of-town drives for a Basic Exterior Wash paired with an Underchassis Rinse.',
    serviceHighlight: 'Exterior + Underchassis',
    customerName: 'Paolo G.',
    vehicle: 'Toyota HiAce · Van/Pickup',
    readTime: '3 min read',
    dateLabel: 'Family Driver',
    image: '/images/blog-roadtrip-van.jpg',
    imageAlt: 'Wash attendant rinsing the wheel well and underchassis of a white commuter van in a Makati wash bay',
    body: [
      'Family road trips south leave mud packed inside wheel wells and fine grit underneath the chassis. Paolo wanted a shop with clear van pricing and bays spacious enough to wash underneath properly without rushing.',
      'By pairing our Basic Exterior Wash with the Underchassis Rinse add-on, the crew blasts away trapped mud from the wheel arches and suspension before foaming and hand-drying the full body.',
      'Because every package and add-on price is listed upfront by vehicle size, Paolo always knows the exact total and bay time before he even leaves home.',
    ],
    takeaway: 'Recommended after highway trips, flooded streets, or dusty provincial roads to protect underbody components.',
  },
];

function getPackageImage(serviceName: string, index: number) {
  const lower = serviceName.toLowerCase();
  if (/wax|polish|ceramic|detail/.test(lower)) return PACKAGE_FALLBACK_IMAGES[2];
  if (/full|vacuum|interior/.test(lower)) return PACKAGE_FALLBACK_IMAGES[1];
  if (/basic|exterior|express/.test(lower)) return PACKAGE_FALLBACK_IMAGES[0];
  return PACKAGE_FALLBACK_IMAGES[index % PACKAGE_FALLBACK_IMAGES.length];
}

export function HomePage() {
  const { data: catalog, isLoading } = useCatalog();
  const activeTypes = useMemo(
    () => (catalog?.vehicleTypes ?? []).filter((vt) => vt.is_active),
    [catalog],
  );
  const [selectedTypeId, setSelectedTypeId] = useState<string>('');
  const [activePost, setActivePost] = useState<CustomerBlogPost | null>(null);

  useEffect(() => {
    if (!activePost) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePost(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePost]);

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
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => Number(a.rate.price) - Number(b.rate.price));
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
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => Number(a.rate.price) - Number(b.rate.price));
  }, [catalog, currentTypeId]);

  const lowestPackagePrice = useMemo(() => {
    if (!catalog) return 220;
    const pkgIds = new Set(
      catalog.services.filter((s) => s.is_active && s.kind === 'package').map((s) => s.service_id),
    );
    const prices = catalog.prices
      .filter((p) => pkgIds.has(p.service_id))
      .map((p) => Number(p.price))
      .filter((n) => Number.isFinite(n) && n > 0);
    return prices.length > 0 ? Math.min(...prices) : 220;
  }, [catalog]);

  const activeBayCount = (catalog?.bays ?? []).filter((b) => b.is_active).length;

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

  return (
    <PublicShell>
      {/* WashMe-inspired full-bleed dark car wash hero */}
      <section
        id="top"
        aria-labelledby="hero-title"
        className="relative overflow-hidden border-b border-hairline bg-deep"
      >
        {/* Full-bleed dark bay photograph with directional shade for clean legibility */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <img
            src="/images/pkg-basic-wash.jpg"
            alt=""
            fetchPriority="high"
            width={1600}
            height={900}
            className="h-full w-full object-cover object-[68%_center] sm:object-[72%_center] opacity-85"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(95deg, rgba(12,19,29,0.97) 0%, rgba(12,19,29,0.92) 38%, rgba(16,25,38,0.68) 64%, rgba(16,25,38,0.28) 100%)',
            }}
          />
          <div
            className="absolute inset-x-0 bottom-0 h-44"
            style={{
              background:
                'linear-gradient(to top, var(--bg-deep) 0%, rgba(12,19,29,0.72) 55%, transparent 100%)',
            }}
          />
        </div>

        <div className="relative z-10 mx-auto flex min-h-[540px] sm:min-h-[640px] lg:min-h-[680px] max-w-[1440px] flex-col justify-between px-4 pt-12 pb-8 sm:px-8 sm:pt-20 sm:pb-10">
          {/* Main left-aligned service-first hero copy */}
          <div className="my-auto max-w-[600px] space-y-5 sm:space-y-6 py-4">
            <BlurFade delay={0.04}>
              <h1
                id="hero-title"
                className="font-display text-[42px] sm:text-[60px] lg:text-[72px] font-semibold leading-[1.01] tracking-[-0.035em] text-ink"
              >
                Your car.
                <span className="block italic font-medium text-accent">Careful hands.</span>
                Spotless shine.
              </h1>
            </BlurFade>

            <BlurFade delay={0.1}>
              <p className="max-w-[46ch] text-[15.5px] sm:text-[17.5px] leading-[1.58] text-ink-secondary">
                Your neighborhood hand car wash in Makati. Save a bay ahead or pull straight in
                whenever your car needs a wash.
              </p>
            </BlurFade>

            <BlurFade delay={0.18} className="space-y-3 pt-1">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <Link to="/bookings/new" className="w-full sm:w-auto">
                  <ShimmerButton className="h-12 w-full sm:w-auto px-6 text-[15px]">
                    Book your car wash
                    <ArrowRight />
                  </ShimmerButton>
                </Link>
                <a
                  href="#packages"
                  className="inline-flex h-12 w-full sm:w-auto items-center justify-center rounded-full border border-white/20 bg-deep/60 px-6 text-[15px] font-medium text-ink backdrop-blur-md hover:border-accent/60 hover:bg-raised/70 transition-colors duration-150"
                >
                  View services
                </a>
              </div>

              <p className="text-[13.5px] text-ink-muted">
                Car wash from{' '}
                <span className="font-mono font-semibold text-ink tabular-nums">
                  {formatPhp(lowestPackagePrice, {
                    decimals: Number(lowestPackagePrice) % 1 === 0 ? 0 : 2,
                  })}
                </span>{' '}
                · Pay at the counter after pickup
              </p>
            </BlurFade>
          </div>

          {/* WashMe-style clean horizontal summary strip anchored along hero foot */}
          <BlurFade delay={0.24} className="pt-8">
            <dl
              aria-label="SukiWash at a glance"
              className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/12 pt-5 sm:grid-cols-4"
            >
              <div>
                <dt className="text-[12px] text-ink-muted">Active wash bays</dt>
                <dd className="mt-1 font-display text-[20px] sm:text-[22px] font-semibold text-ink tabular-nums">
                  {activeBayCount > 0 ? (
                    <>
                      <NumberTicker value={activeBayCount} /> bays
                    </>
                  ) : (
                    '4 bays'
                  )}
                </dd>
              </div>

              <div>
                <dt className="text-[12px] text-ink-muted">Open daily</dt>
                <dd className="mt-1 font-mono text-[15px] sm:text-[17px] font-semibold text-ink tabular-nums">
                  {hoursSummary}
                </dd>
              </div>

              <div>
                <dt className="text-[12px] text-ink-muted">Branch</dt>
                <dd className="mt-1 font-display text-[17px] sm:text-[19px] font-semibold text-ink">
                  Sta. Cruz, Makati
                </dd>
              </div>

              <div>
                <dt className="text-[12px] text-ink-muted">Payment</dt>
                <dd className="mt-1 font-display text-[17px] sm:text-[19px] font-semibold text-ink">
                  Cash and QR Ph
                </dd>
              </div>
            </dl>
          </BlurFade>
        </div>
      </section>

      {/* Clean WashMe-style borderless bold display marquee with 4-point sparkle dividers */}
      <div className="border-b border-hairline bg-deep py-4 sm:py-5">
        <div className="mx-auto max-w-[1440px]">
          <Marquee durationSeconds={32}>
            {WASH_STANDARDS.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-8 font-display text-[19px] sm:text-[23px] font-semibold tracking-[-0.015em] text-ink whitespace-nowrap"
              >
                <span>{item}</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                  className="size-3 shrink-0 text-accent"
                >
                  <path d="M8 0L9.8 6.2L16 8L9.8 9.8L8 16L6.2 9.8L0 8L6.2 6.2L8 0Z" />
                </svg>
              </span>
            ))}
          </Marquee>
        </div>
      </div>

      {/* Trust Quote Band */}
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

            <div className="flex flex-col items-start gap-3.5 max-w-[400px]">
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
                Fresh microfiber towels on every panel, pH-neutral snow foam that protects your
                paint, and clean interior detailing. Stop by once and you will notice the care.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive SukiWash Craft & Service Showcase */}
      <section className="mx-auto max-w-[1440px] px-4 pt-11 pb-4 sm:px-8 sm:pt-20 sm:pb-6 space-y-6 sm:space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-[56ch] space-y-2">
            <h2 className="font-display text-[26px] sm:text-[36px] font-semibold leading-[1.12] tracking-[-0.025em]">
              How we take care of your car
            </h2>
            <p className="text-[15px] sm:text-[15.5px] text-ink-secondary">
              Every car goes through the same careful hand-wash routine, from thick pre-wash foam
              down to the final microfiber dry.
            </p>
          </div>
          <Link to="/catalog" className="w-full sm:w-auto sm:self-start">
            <InteractiveHoverButton className="w-full sm:w-auto">
              Compare all services
            </InteractiveHoverButton>
          </Link>
        </div>

        <WashFeatureShowcase
          bays={catalog?.bays ?? []}
          settings={catalog?.settings}
          hoursSummary={hoursSummary}
        />
      </section>

      {/* Live Packages & Vehicle-Type Pricing */}
      <section
        id="packages"
        className="scroll-mt-20 mx-auto max-w-[1440px] px-4 py-12 sm:px-8 sm:py-20 space-y-6 sm:space-y-8"
      >
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-[58ch] space-y-2">
            <h2 className="font-display text-[26px] sm:text-[36px] font-semibold leading-[1.12] tracking-[-0.025em]">
              Choose your level of clean
            </h2>
            <p className="text-[15px] sm:text-[15.5px] text-ink-secondary">
              Pick your vehicle size to see exact shop rates and estimated bay times before you
              book.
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
                className="h-80 rounded-[22px] border border-hairline bg-surface p-6 animate-pulse"
              />
            ))}
          </div>
        ) : packages.length === 0 ? (
          <div className="rounded-[22px] border border-hairline bg-surface p-6 text-[14px] text-ink-secondary">
            No active wash packages are configured for this vehicle type yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {packages.map(({ service, rate }, idx) => {
              const items = splitInclusions(service.inclusions);
              const isFeatured = service.service_id === featuredPackageId && packages.length >= 2;
              const photo = getPackageImage(service.name, idx);
              return (
                <MagicCard
                  key={service.service_id}
                  className={cn(
                    'group',
                    isFeatured && 'border-accent/45 shadow-[var(--shadow-ticket)]',
                  )}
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
                  <article className="flex h-full flex-col justify-between">
                    <div>
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-deep">
                        <img
                          src={photo.src}
                          alt={photo.alt}
                          loading="lazy"
                          width={800}
                          height={500}
                          className="h-full w-full object-cover object-center transition-transform duration-500 ease-[var(--ease-suki)] group-hover:scale-[1.04]"
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-surface/20 to-deep/20"
                        />

                        {isFeatured && (
                          <span className="absolute left-3.5 top-3.5 inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-deep/85 backdrop-blur-md px-3 py-1 text-[11.5px] font-medium text-accent-light">
                            <span className="size-1.5 rounded-full bg-accent" />
                            Most booked
                          </span>
                        )}

                        <span className="absolute right-3.5 top-3.5 inline-flex items-center gap-1 rounded-full border border-white/12 bg-deep/80 backdrop-blur-md px-2.5 py-1 text-[12px] font-mono text-ink tabular-nums">
                          <Clock className="size-3.5 stroke-[1.6] text-accent-light" />
                          {formatDuration(rate.duration_minutes)}
                        </span>
                      </div>

                      <div className="p-6 pb-0 space-y-4">
                        <h3 className="font-display text-[21px] font-semibold text-ink leading-snug">
                          {service.name}
                        </h3>

                        <p className="font-mono text-[30px] sm:text-[32px] font-semibold leading-none text-ink tabular-nums">
                          {formatPhp(rate.price, {
                            decimals: Number(rate.price) % 1 === 0 ? 0 : 2,
                          })}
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
                    </div>

                    <div className="p-6 pt-6">
                      <Link
                        to={`/bookings/new?service=${service.service_id}&vehicleType=${currentTypeId}`}
                        className="block"
                      >
                        {isFeatured ? (
                          <ShimmerButton className="h-12 sm:h-11 w-full">
                            Book this wash
                            <ArrowRight />
                          </ShimmerButton>
                        ) : (
                          <InteractiveHoverButton className="w-full">
                            Book this wash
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
                Extra treatments for {currentType?.name ?? 'your car'}
              </h3>
              <Link
                to="/catalog"
                className="text-[13.5px] font-medium text-accent hover:underline shrink-0"
              >
                Build custom wash
              </Link>
            </div>
            <div className="divide-y divide-hairline border-t border-hairline">
              {addons.map(({ service, rate }) => (
                <div
                  key={service.service_id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3.5 first:pt-4 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-ink">{service.name}</p>
                    <p className="text-[13.5px] text-ink-secondary">{service.inclusions}</p>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-[14px] tabular-nums shrink-0">
                    <span className="text-[12.5px] text-ink-muted">
                      +{formatDuration(rate.duration_minutes)}
                    </span>
                    <span className="font-semibold text-ink">
                      +{formatPhp(rate.price, { decimals: Number(rate.price) % 1 === 0 ? 0 : 2 })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* How a visit runs + Operating Hours */}
      <section className="border-t border-hairline bg-surface/65">
        <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-8 sm:py-20 grid grid-cols-1 gap-10 lg:gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-6">
            <h2 className="font-display text-[28px] sm:text-[34px] font-semibold leading-[1.12] tracking-[-0.025em]">
              How a wash works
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
              Shop hours and booking rules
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

      {/* Customer Service Highlight Blogs */}
      <section id="stories" className="scroll-mt-20 border-t border-hairline bg-page">
        <div className="mx-auto max-w-[1440px] px-4 py-14 sm:px-8 sm:py-20 space-y-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-[58ch] space-y-2">
              <h2 className="font-display text-[26px] sm:text-[36px] font-semibold leading-[1.12] tracking-[-0.025em] text-ink text-balance">
                Customer stories from our bays
              </h2>
              <p className="text-[14.5px] sm:text-[15.5px] text-ink-secondary">
                Real ways Makati drivers use our wash packages and add-ons to keep daily commuters
                and family cars clean.
              </p>
            </div>
            <Link
              to="/catalog"
              className="inline-flex items-center gap-1.5 text-[14px] font-medium text-accent hover:underline underline-offset-4 shrink-0"
            >
              Explore all services
              <ArrowRight className="size-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {CUSTOMER_BLOG_POSTS.map((post, idx) => (
              <BlurFade key={post.slug} delay={0.05 * idx} className="h-full">
                <MagicCard className="group h-full">
                  <article className="flex h-full flex-col">
                    <button
                      type="button"
                      onClick={() => setActivePost(post)}
                      className="block w-full overflow-hidden bg-deep text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
                    >
                      <div className="aspect-[16/10] w-full overflow-hidden">
                        <img
                          src={post.image}
                          alt={post.imageAlt}
                          loading="lazy"
                          width={800}
                          height={500}
                          className="size-full object-cover object-center transition-transform duration-500 ease-[var(--ease-suki)] group-hover:scale-[1.04]"
                        />
                      </div>
                    </button>

                    <div className="flex flex-1 flex-col justify-between p-5 sm:p-6 gap-5">
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-[12.5px]">
                          <span className="font-medium text-accent">{post.serviceHighlight}</span>
                          <span className="text-ink-muted shrink-0">{post.readTime}</span>
                        </div>

                        <h3 className="font-display text-[19px] font-semibold leading-[1.26] tracking-[-0.015em] text-ink">
                          <button
                            type="button"
                            onClick={() => setActivePost(post)}
                            className="text-left hover:text-accent transition-colors cursor-pointer"
                          >
                            {post.title}
                          </button>
                        </h3>

                        <p className="text-[14px] leading-[1.58] text-ink-secondary">
                          {post.excerpt}
                        </p>
                      </div>

                      <div className="pt-3.5 border-t border-hairline flex items-center justify-between gap-3">
                        <p className="text-[12.5px] text-ink-muted truncate">
                          <span className="font-medium text-ink">{post.customerName}</span>
                          {' · '}
                          {post.vehicle}
                        </p>
                        <button
                          type="button"
                          onClick={() => setActivePost(post)}
                          className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-accent hover:underline underline-offset-4 cursor-pointer"
                        >
                          Read
                          <ArrowRight className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                </MagicCard>
              </BlurFade>
            ))}
          </div>
        </div>
      </section>

      {activePost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="blog-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setActivePost(null)}
        >
          <div
            className="relative max-h-[88dvh] w-full max-w-[680px] overflow-y-auto rounded-[24px] border border-border-strong bg-surface shadow-[var(--shadow-ticket)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-deep">
              <img
                src={activePost.image}
                alt={activePost.imageAlt}
                className="size-full object-cover object-center"
              />
              <button
                type="button"
                onClick={() => setActivePost(null)}
                aria-label="Close story"
                className="absolute right-4 top-4 inline-flex size-9 items-center justify-center rounded-full border border-white/15 bg-deep/85 text-ink hover:bg-raised transition-colors cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="p-6 sm:p-8 space-y-5">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px]">
                  <span className="font-medium text-accent">{activePost.serviceHighlight}</span>
                  <span aria-hidden="true" className="text-ink-muted">·</span>
                  <span className="text-ink-muted">
                    {activePost.customerName} ({activePost.vehicle})
                  </span>
                  <span aria-hidden="true" className="text-ink-muted">·</span>
                  <span className="text-ink-muted">{activePost.readTime}</span>
                </div>
                <h3
                  id="blog-modal-title"
                  className="font-display text-[24px] sm:text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink text-balance"
                >
                  {activePost.title}
                </h3>
              </div>

              <div className="space-y-3.5 text-[15px] leading-[1.68] text-ink-secondary">
                {activePost.body.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>

              <div className="rounded-[16px] border border-hairline bg-page p-4 space-y-1">
                <p className="text-[12.5px] font-medium text-accent">
                  Featured service: {activePost.serviceHighlight}
                </p>
                <p className="text-[13.5px] leading-relaxed text-ink-secondary">
                  {activePost.takeaway}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-2 border-t border-hairline">
                <Link
                  to="/catalog"
                  onClick={() => setActivePost(null)}
                  className="inline-flex h-11 items-center justify-center rounded-full border border-hairline bg-page px-5 text-[14px] font-medium text-ink hover:bg-raised transition-colors"
                >
                  Compare packages
                </Link>
                <Link
                  to="/bookings/new"
                  onClick={() => setActivePost(null)}
                  className="w-full sm:w-auto"
                >
                  <ShimmerButton className="h-11 w-full sm:w-auto px-5 text-[14px]">
                    Book this service
                    <ArrowRight />
                  </ShimmerButton>
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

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
                  SukiWash is a neighborhood car wash in Brgy. Sta. Cruz, Makati City focused on
                  careful hand washes. We use pH-neutral snow foam, separate wheel brushes, and
                  clean microfiber towels so daily commuters and family cars leave spotless without
                  rushing the finish.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 border-t border-hairline text-[13.5px] text-ink-secondary">
                <span className="font-medium text-ink">pH-neutral snow foam</span>
                <span>Fresh microfiber hand dry</span>
                <span>Hand-applied carnauba wax</span>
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
                Ready for a proper wash?
              </h2>
              <p className="text-[15px] sm:text-[15.5px] text-ink-secondary">
                Pick your package and hold an open bay in Sta. Cruz, Makati, or pull in anytime
                during shop hours ({hoursSummary}).
              </p>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 shrink-0">
              <Link to="/bookings/new" className="w-full sm:w-auto">
                <ShimmerButton className="h-12 sm:h-11 w-full sm:w-auto">
                  Book your car wash
                  <ArrowRight />
                </ShimmerButton>
              </Link>
              <Link to="/catalog" className="w-full sm:w-auto">
                <InteractiveHoverButton className="w-full sm:w-auto">
                  View all services
                </InteractiveHoverButton>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
