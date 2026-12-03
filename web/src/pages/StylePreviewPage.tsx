import { useState } from 'react';
import { ArrowRight, Calendar, Check, Mail, MessageSquare, QrCode, Search, Star } from 'lucide-react';
import { BrandMark } from '@/components/suki/brand-mark';
import { PlateBadge } from '@/components/suki/plate-badge';
import { StatusChip } from '@/components/suki/status-chip';
import { ReceiptThanksNote, SukiTicket, type SukiTicketData } from '@/components/suki/suki-ticket';
import { WashTracker } from '@/components/suki/wash-tracker';
import { BlurFade } from '@/components/ui/blur-fade';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberTicker } from '@/components/ui/number-ticker';
import { ThemeToggle } from '@/components/ui/theme-toggle';

const HERO_TICKET: SukiTicketData = {
  bookingCode: 'SW-2026-4819',
  qrValue: 'SUKIWASH:SW-2026-4819',
  status: 'confirmed',
  plateNumber: 'NGA 8421',
  vehicleModel: 'Toyota Vios 1.3 XLE',
  vehicleType: 'Sedan',
  customerName: 'Maria Santos',
  packageName: 'Full Suki Wash',
  addons: ['Underchassis Rinse', 'Tire Black'],
  bayName: 'Bay 2',
  attendantName: 'R. Dela Cruz',
  slotLabel: 'Today, 2:30 PM',
  durationMinutes: 45,
  totalPhp: 480,
  deliveries: [
    { channel: 'email', status: 'sent' },
    { channel: 'sms', status: 'sent' },
  ],
};

const COMPACT_TICKETS: SukiTicketData[] = [
  {
    bookingCode: 'SW-2026-4819',
    status: 'in_progress',
    plateNumber: 'NGA 8421',
    vehicleModel: 'Toyota Vios',
    customerName: 'Maria Santos',
    packageName: 'Full Suki Wash',
    bayName: 'Bay 2',
    attendantName: 'R. Dela Cruz',
    totalPhp: 480,
  },
  {
    bookingCode: 'SW-2026-4822',
    status: 'waiting',
    plateNumber: 'DAK 3092',
    vehicleModel: 'Mitsubishi Xpander',
    customerName: 'Kenji Bautista',
    packageName: 'Express Wash & Vacuum',
    bayName: 'Bay 1',
    attendantName: null,
    totalPhp: 320,
  },
  {
    bookingCode: 'WLK-104',
    status: 'ready_for_pickup',
    plateNumber: 'CBM 7145',
    vehicleModel: 'Honda Civic',
    customerName: 'Walk-in',
    packageName: 'Premium Wax & Detail',
    bayName: 'Bay 3',
    attendantName: 'J. Mendoza',
    totalPhp: 950,
    isWalkIn: true,
  },
];

const ATTENDANT_TICKET: SukiTicketData = {
  bookingCode: 'SW-2026-4819',
  status: 'in_progress',
  plateNumber: 'NGA 8421',
  vehicleModel: 'Toyota Vios 1.3 XLE',
  vehicleType: 'Sedan',
  packageName: 'Full Suki Wash',
  addons: ['Tire Black'],
  inclusions: [
    'High-pressure pre-rinse and wheel wells',
    'pH-neutral snow foam hand wash',
    'Interior vacuum and dashboard wipe-down',
    'Microfiber dry and glass polish',
    'Tire black dressing',
  ],
  bayName: 'Bay 2',
  slotLabel: 'Started 2:32 PM',
  durationMinutes: 45,
  totalPhp: 480,
};

const OWNER_PERIODS = {
  today: {
    label: 'Today',
    revenue: 14820,
    revenueDelta: '+14% vs yesterday',
    cars: 29,
    carsDelta: '4 more vs yesterday',
    avgMinutes: 38,
    avgDelta: '3 min faster vs yesterday',
    noShows: 1,
    noShowsDelta: '2 fewer vs yesterday',
  },
  week: {
    label: 'This week',
    revenue: 86450,
    revenueDelta: '+9% vs last week',
    cars: 174,
    carsDelta: '12 more vs last week',
    avgMinutes: 41,
    avgDelta: 'Same vs last week',
    noShows: 4,
    noShowsDelta: '1 fewer vs last week',
  },
  month: {
    label: 'This month',
    revenue: 342900,
    revenueDelta: '+18% vs last month',
    cars: 698,
    carsDelta: '71 more vs last month',
    avgMinutes: 40,
    avgDelta: '2 min faster vs last month',
    noShows: 15,
    noShowsDelta: '5 fewer vs last month',
  },
} as const;

const SWATCHES = [
  { name: 'Page mist', token: '--bg-page', hexLight: '#f7fbfc', hexDark: '#101926' },
  { name: 'Surface', token: '--bg-surface', hexLight: '#ffffff', hexDark: '#162233' },
  { name: 'Soft blue', token: '--bg-raised', hexLight: '#d6e6f2', hexDark: '#1f3047' },
  { name: 'Sky border', token: '--bg-subtle', hexLight: '#b9d7ea', hexDark: '#2a405e' },
  { name: 'Palette blue', token: '--accent-light', hexLight: '#769fcd', hexDark: '#b9d7ea' },
  { name: 'Primary action', token: '--accent', hexLight: '#4c79b0', hexDark: '#769fcd' },
  { name: 'Ready teal', token: '--positive', hexLight: '#157a6e', hexDark: '#34d399' },
  { name: 'Primary ink', token: '--text-primary', hexLight: '#162436', hexDark: '#f7fbfc' },
];

export function StylePreviewPage() {
  const [selectedCompact, setSelectedCompact] = useState(COMPACT_TICKETS[0].bookingCode);
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({
    0: true,
    1: true,
    2: false,
    3: false,
    4: false,
  });
  const [period, setPeriod] = useState<keyof typeof OWNER_PERIODS>('today');
  const [trackerMode, setTrackerMode] = useState<'in_progress' | 'ready_for_pickup'>('ready_for_pickup');

  const stats = OWNER_PERIODS[period];

  const toggleStep = (index: number) => {
    setCheckedSteps((prev) => ({ ...prev, [index]: !prev[index] }));
  };

  return (
    <div className="min-h-dvh bg-page text-ink">
      {/* Quiet top navigation */}
      <header className="sticky top-0 z-30 h-16 border-b border-hairline bg-page/90 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between px-6 sm:px-8">
          <div className="flex items-center gap-6">
            <BrandMark />
            <span className="hidden sm:inline text-[13px] text-ink-muted">
              Phase 1 design preview
            </span>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button variant="secondary" size="sm">
              Staff login
            </Button>
            <Button variant="primary" size="sm">
              Book a wash
            </Button>
          </div>
        </div>
      </header>

      {/* Scene hero preview: wide wash-bay photograph with calm left space and ticket rising from the bottom */}
      <section className="relative overflow-hidden border-b border-hairline">
        <div className="relative mx-auto max-w-[1440px]">
          <div className="relative min-h-[540px] lg:min-h-[600px] flex flex-col justify-between px-6 sm:px-8 pt-12 pb-10 lg:pt-20 lg:pb-12">
            {/* Hero wash-bay image seamlessly blended into page background */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              <img
                src="/images/hero-wash-bay.jpg"
                alt="Freshly foamed white sedan inside a sunlit neighborhood car wash bay"
                fetchPriority="high"
                width={1600}
                height={900}
                className="h-full w-full object-cover object-[72%_center] opacity-95 dark:opacity-50"
              />
              {/* Left and bottom fade into exact page neutral so text sits on calm space */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(90deg, var(--bg-page) 0%, color-mix(in srgb, var(--bg-page) 92%, transparent) 38%, color-mix(in srgb, var(--bg-page) 28%, transparent) 66%, transparent 100%)',
                }}
              />
              <div
                className="absolute inset-x-0 bottom-0 h-40"
                style={{
                  background:
                    'linear-gradient(to top, var(--bg-page) 0%, color-mix(in srgb, var(--bg-page) 70%, transparent) 45%, transparent 100%)',
                }}
              />
            </div>

            {/* Hero copy block */}
            <div className="relative z-10 max-w-[540px] space-y-5">
              <BlurFade delay={0.04}>
                <h1 className="font-display text-[38px] sm:text-[52px] lg:text-[60px] font-medium leading-[1.04] tracking-[-0.025em] text-ink">
                  Drop the keys, track the wash
                </h1>
              </BlurFade>

              <BlurFade delay={0.1}>
                <p className="max-w-[44ch] text-[17px] sm:text-[18px] leading-[1.5] text-ink-secondary">
                  Book a bay at SukiWash in under a minute, check in with your ticket QR at the
                  counter, and get an email and SMS the moment your car is ready.
                </p>
              </BlurFade>

              <BlurFade delay={0.16}>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button variant="primary" size="lg">
                    Book a wash
                    <ArrowRight />
                  </Button>
                  <Button variant="secondary" size="lg">
                    View packages and prices
                  </Button>
                </div>
              </BlurFade>
            </div>

            {/* Live ticket preview rising cleanly near the bottom */}
            <BlurFade delay={0.22} className="relative z-10 mt-10 max-w-[440px]">
              <SukiTicket ticket={HERO_TICKET} variant="full" />
            </BlurFade>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-[1440px] space-y-16 px-6 py-12 sm:px-8 sm:py-16">
        {/* Section 1: Signature ticket across roles */}
        <section className="space-y-6">
          <div className="max-w-[65ch] space-y-2">
            <h2 className="font-display text-[28px] sm:text-[32px] font-medium leading-[1.15] tracking-[-0.02em]">
              One ticket stub across every role
            </h2>
            <p className="text-[15px] text-ink-secondary">
              The same perforated stub and Philippine plate badge follow a vehicle from the
              customer booking screen to the cashier board and the attendant phone.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
            {/* Customer full stub */}
            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-medium text-ink">Customer ticket</h3>
                <span className="text-[12px] text-ink-muted">Booking confirmation and QR</span>
              </div>
              <SukiTicket
                ticket={HERO_TICKET}
                variant="full"
                footer={
                  <div className="flex items-center justify-between gap-2">
                    <ReceiptThanksNote />
                    <Button variant="ghost" size="sm">
                      Reschedule
                    </Button>
                  </div>
                }
              />
            </div>

            {/* Cashier compact lane stubs */}
            <div className="lg:col-span-3 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-medium text-ink">Cashier lane cards</h3>
                <span className="text-[12px] text-ink-muted">Tap to inspect</span>
              </div>
              <div className="space-y-3">
                {COMPACT_TICKETS.map((item) => (
                  <SukiTicket
                    key={item.bookingCode}
                    ticket={item}
                    variant="compact"
                    selected={selectedCompact === item.bookingCode}
                    onSelect={() => setSelectedCompact(item.bookingCode)}
                  />
                ))}
              </div>
            </div>

            {/* Attendant phone card */}
            <div className="lg:col-span-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-medium text-ink">Attendant bay card</h3>
                <span className="text-[12px] text-ink-muted">Phone first, tap to check off</span>
              </div>
              <SukiTicket
                ticket={ATTENDANT_TICKET}
                variant="attendant"
                checkedInclusions={checkedSteps}
                onToggleInclusion={toggleStep}
                footer={
                  <Button variant="primary" size="touch" className="w-full">
                    <Check />
                    Mark ready for pickup
                  </Button>
                }
              />
            </div>
          </div>
        </section>

        {/* Section 2: Customer Live Wash Tracker + Owner Report Stat Row */}
        <section className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-[24px] font-medium tracking-[-0.015em]">
                Customer wash tracker
              </h2>
              <div className="inline-flex rounded-[9px] border border-hairline bg-surface p-0.5">
                <button
                  type="button"
                  onClick={() => setTrackerMode('in_progress')}
                  className={`rounded-[7px] px-2.5 py-1 text-[12px] font-medium transition-colors duration-150 ${
                    trackerMode === 'in_progress'
                      ? 'bg-raised text-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Washing
                </button>
                <button
                  type="button"
                  onClick={() => setTrackerMode('ready_for_pickup')}
                  className={`rounded-[7px] px-2.5 py-1 text-[12px] font-medium transition-colors duration-150 ${
                    trackerMode === 'ready_for_pickup'
                      ? 'bg-raised text-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Ready for pickup
                </button>
              </div>
            </div>

            <WashTracker
              currentStage={trackerMode}
              bayName="Bay 2"
              attendantName="R. Dela Cruz"
              estimatedFinishLabel="3:15 PM"
              timestamps={{
                checked_in: '2:26 PM',
                waiting: '2:28 PM',
                in_progress: '2:32 PM',
                ...(trackerMode === 'ready_for_pickup' ? { ready_for_pickup: '3:12 PM' } : {}),
              }}
            />

            <p className="text-[13px] text-ink-muted">
              Switch between Washing and Ready for pickup to preview the single BorderBeam moment.
            </p>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-[24px] font-medium tracking-[-0.015em]">
                Owner figures with NumberTicker
              </h2>
              <div className="inline-flex rounded-[9px] border border-hairline bg-surface p-0.5">
                {(Object.keys(OWNER_PERIODS) as Array<keyof typeof OWNER_PERIODS>).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPeriod(key)}
                    className={`rounded-[7px] px-3 py-1 text-[13px] font-medium transition-colors duration-150 ${
                      period === key
                        ? 'bg-accent text-accent-foreground'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {OWNER_PERIODS[key].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-[12px] border border-hairline bg-surface p-4 shadow-[var(--shadow-sm)]">
                <p className="text-[13px] text-ink-secondary">Revenue</p>
                <p className="mt-2 font-mono text-[24px] font-medium leading-none text-ink">
                  <NumberTicker value={stats.revenue} prefix="₱" decimalPlaces={0} />
                </p>
                <p className="mt-2 text-[12px] text-positive">{stats.revenueDelta}</p>
              </div>

              <div className="rounded-[12px] border border-hairline bg-surface p-4 shadow-[var(--shadow-sm)]">
                <p className="text-[13px] text-ink-secondary">Cars washed</p>
                <p className="mt-2 font-mono text-[24px] font-medium leading-none text-ink">
                  <NumberTicker value={stats.cars} />
                </p>
                <p className="mt-2 text-[12px] text-ink-muted">{stats.carsDelta}</p>
              </div>

              <div className="rounded-[12px] border border-hairline bg-surface p-4 shadow-[var(--shadow-sm)]">
                <p className="text-[13px] text-ink-secondary">Average wash</p>
                <p className="mt-2 font-mono text-[24px] font-medium leading-none text-ink">
                  <NumberTicker value={stats.avgMinutes} suffix=" min" />
                </p>
                <p className="mt-2 text-[12px] text-ink-muted">{stats.avgDelta}</p>
              </div>

              <div className="rounded-[12px] border border-hairline bg-surface p-4 shadow-[var(--shadow-sm)]">
                <p className="text-[13px] text-ink-secondary">No-shows</p>
                <p className="mt-2 font-mono text-[24px] font-medium leading-none text-ink">
                  <NumberTicker value={stats.noShows} />
                </p>
                <p className="mt-2 text-[12px] text-ink-muted">{stats.noShowsDelta}</p>
              </div>
            </div>

            {/* Interactive Controls & States */}
            <div className="rounded-[14px] border border-hairline bg-surface p-5 space-y-5 shadow-[var(--shadow-sm)]">
              <h3 className="text-[16px] font-medium text-ink">Controls, plates, and states</h3>

              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="primary">
                  <Calendar />
                  Confirm booking
                </Button>
                <Button variant="ink">
                  <QrCode />
                  Scan ticket
                </Button>
                <Button variant="secondary">Record payment</Button>
                <Button variant="ghost">Cancel</Button>
                <Button variant="destructive">Mark no-show</Button>
                <Button variant="primary" disabled>
                  Saving
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="preview-code">Booking code lookup</Label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted stroke-[1.5]" />
                    <Input
                      id="preview-code"
                      defaultValue="SW-2026-4819"
                      className="pl-9 font-mono"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="preview-phone">Mobile number for SMS</Label>
                  <Input id="preview-phone" placeholder="0917 555 0142" className="font-mono" />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <StatusChip status="confirmed" />
                <StatusChip status="checked_in" />
                <StatusChip status="waiting" />
                <StatusChip status="in_progress" />
                <StatusChip status="ready_for_pickup" />
                <StatusChip status="completed" />
                <StatusChip status="cancelled" />
                <StatusChip status="no_show" />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <PlateBadge plate="NGA 8421" size="sm" />
                <PlateBadge plate="DAK 3092" size="md" />
                <PlateBadge plate="CBM 7145" size="lg" />
                <span className="inline-flex items-center gap-1 text-[13px] text-ink-secondary">
                  <Star className="size-4 fill-accent text-accent stroke-[1.5]" />
                  <span className="font-mono tabular-nums">4.9</span>
                  <span className="text-ink-muted">attendant rating</span>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Palette & Type Tokens */}
        <section className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
          <div className="lg:col-span-6 space-y-4">
            <h2 className="font-display text-[24px] font-medium tracking-[-0.015em]">
              Frost-white and sky-blue palette
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {SWATCHES.map((swatch) => (
                <div
                  key={swatch.token}
                  className="rounded-[12px] border border-hairline bg-surface p-2.5"
                >
                  <div
                    className="h-12 w-full rounded-[8px] border border-hairline"
                    style={{ backgroundColor: `var(${swatch.token})` }}
                  />
                  <p className="mt-2 text-[13px] font-medium text-ink">{swatch.name}</p>
                  <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                    {swatch.hexLight} / {swatch.hexDark}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4">
            <h2 className="font-display text-[24px] font-medium tracking-[-0.015em]">
              Typography
            </h2>
            <div className="rounded-[14px] border border-hairline bg-surface p-5 space-y-4">
              <div>
                <p className="text-[12px] text-ink-muted">Display · Bricolage Grotesque 500</p>
                <p className="font-display text-[32px] font-medium leading-[1.15] tracking-[-0.02em] text-ink mt-1">
                  Your neighborhood wash, timed to the minute
                </p>
              </div>
              <div className="border-t border-hairline pt-4">
                <p className="text-[12px] text-ink-muted">Interface · Figtree 400 and 500</p>
                <p className="text-[15px] text-ink-secondary mt-1 max-w-[60ch]">
                  Select your vehicle, pick a package, and choose an open 30-minute bay slot.
                  We send your ticket by email and SMS right after you confirm.
                </p>
              </div>
              <div className="border-t border-hairline pt-4 flex flex-wrap items-baseline justify-between gap-4">
                <div>
                  <p className="text-[12px] text-ink-muted">Mono · JetBrains Mono tabular</p>
                  <p className="font-mono text-[20px] font-medium text-ink tabular-nums mt-1">
                    SW-2026-4819 · ₱1,250.00 · 2:30 PM
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[12px] text-ink-secondary">
                  <span className="inline-flex items-center gap-1">
                    <Mail className="size-3.5 text-positive stroke-[1.5]" />
                    Email
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="size-3.5 text-positive stroke-[1.5]" />
                    SMS
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
