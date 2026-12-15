import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, Clock, Plus, X } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern';
import { BlurFade } from '@/components/ui/blur-fade';
import { BorderBeam } from '@/components/ui/border-beam';
import { MagicCard } from '@/components/ui/magic-card';
import { NumberTicker } from '@/components/ui/number-ticker';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { useCatalog } from '@/hooks/use-catalog';
import { splitInclusions } from '@/lib/api';
import { formatDuration, formatPhp } from '@/lib/format';
import { cn } from '@/lib/utils';

export function CatalogPage() {
  const { data: catalog, isLoading } = useCatalog();
  const activeTypes = useMemo(
    () => (catalog?.vehicleTypes ?? []).filter((vt) => vt.is_active),
    [catalog],
  );

  const [selectedTypeId, setSelectedTypeId] = useState<string>('');
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);

  const currentTypeId = selectedTypeId || activeTypes[0]?.vehicle_type_id || '';
  const currentType = activeTypes.find((vt) => vt.vehicle_type_id === currentTypeId);

  const packages = useMemo(() => {
    if (!catalog || !currentTypeId) return [];
    return catalog.services
      .filter((s) => s.is_active && s.kind === 'package')
      .map((service) => {
        const rate = catalog.prices.find(
          (p) => p.service_id === service.service_id && p.vehicle_type_id === currentTypeId,
        );
        return rate ? { service, rate } : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      .sort((a, b) => Number(a.rate.price) - Number(b.rate.price));
  }, [catalog, currentTypeId]);

  const addons = useMemo(() => {
    if (!catalog || !currentTypeId) return [];
    return catalog.services
      .filter((s) => s.is_active && s.kind === 'addon')
      .map((service) => {
        const rate = catalog.prices.find(
          (p) => p.service_id === service.service_id && p.vehicle_type_id === currentTypeId,
        );
        return rate ? { service, rate } : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      .sort((a, b) => Number(a.rate.price) - Number(b.rate.price));
  }, [catalog, currentTypeId]);

  const recommendedPackageId = packages[Math.min(1, packages.length - 1)]?.service.service_id ?? '';
  const activePackage =
    packages.find((p) => p.service.service_id === selectedPackageId) ??
    packages.find((p) => p.service.service_id === recommendedPackageId) ??
    packages[0] ??
    null;

  const activeAddons = addons.filter((a) => selectedAddonIds.includes(a.service.service_id));

  const estimatedTotal = useMemo(() => {
    let sum = Number(activePackage?.rate.price ?? 0);
    for (const a of activeAddons) sum += Number(a.rate.price);
    return sum;
  }, [activePackage, activeAddons]);

  const estimatedMinutes = useMemo(() => {
    let mins = activePackage?.rate.duration_minutes ?? 0;
    for (const a of activeAddons) mins += a.rate.duration_minutes;
    return mins;
  }, [activePackage, activeAddons]);

  const toggleAddon = (id: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const bookingHref = useMemo(() => {
    const params = new URLSearchParams();
    if (activePackage) params.set('service', activePackage.service.service_id);
    if (currentTypeId) params.set('vehicleType', currentTypeId);
    if (activeAddons.length > 0) {
      params.set('addons', activeAddons.map((a) => a.service.service_id).join(','));
    }
    const qs = params.toString();
    return qs ? `/bookings/new?${qs}` : '/bookings/new';
  }, [activePackage, currentTypeId, activeAddons]);

  return (
    <PublicShell>
      <div className="relative overflow-hidden">
        <AnimatedGridPattern
          width={52}
          height={52}
          numSquares={16}
          maxOpacity={0.14}
          className="opacity-60 [mask-image:radial-gradient(640px_circle_at_top_right,white,transparent)]"
        />

        <main className="relative z-10 mx-auto max-w-[1440px] px-4 py-7 sm:px-8 sm:py-12 space-y-8 sm:space-y-10">
          {/* Header + Vehicle Size Selector */}
          <BlurFade delay={0.04}>
            <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
              <div className="space-y-1.5">
                <h1 className="font-display text-[32px] sm:text-[42px] font-semibold leading-[1.08] tracking-[-0.03em]">
                  Wash menu and prices
                </h1>
                <p className="text-[15px] sm:text-[15.5px] text-ink-secondary max-w-[58ch]">
                  Every package is washed by hand with pH-neutral snow foam and dried with clean
                  microfiber towels. Choose your vehicle size to see exact prices and bay times.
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
          </BlurFade>

          {isLoading ? (
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="lg:col-span-8 space-y-4">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-28 rounded-[18px] border border-hairline bg-surface animate-pulse"
                  />
                ))}
              </div>
              <div className="lg:col-span-4 h-72 rounded-[24px] border border-hairline bg-surface animate-pulse" />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 items-start">
              {/* Left column: Architectural Hairline Menu Board (zero SaaS 3-card pricing slop) */}
              <div className="lg:col-span-8 space-y-12">
                {/* 1. Wash Packages Menu */}
                <section className="space-y-4">
                  <div className="flex items-baseline justify-between gap-4">
                    <h2 className="font-display text-[22px] font-semibold text-ink">
                      Wash packages
                    </h2>
                    <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                      {currentType?.name ?? 'Vehicle'} rates
                    </span>
                  </div>

                  <div className="divide-y divide-hairline border-y border-hairline">
                    {packages.map(({ service, rate }, idx) => {
                      const items = splitInclusions(service.inclusions);
                      const isSelected = activePackage?.service.service_id === service.service_id;
                      const isRecommended =
                        service.service_id === recommendedPackageId && packages.length >= 2;

                      return (
                        <button
                          key={service.service_id}
                          type="button"
                          onClick={() => setSelectedPackageId(service.service_id)}
                          aria-pressed={isSelected}
                          className={cn(
                            'group relative block w-full text-left py-5 sm:py-6 pl-4 pr-3 sm:pl-6 sm:pr-5 transition-colors duration-200 cursor-pointer',
                            isSelected
                              ? 'bg-surface/85'
                              : 'bg-transparent hover:bg-surface/45',
                          )}
                        >
                          {/* Crisp active accent bar */}
                          <span
                            aria-hidden="true"
                            className={cn(
                              'absolute left-0 top-4 bottom-4 w-[3px] rounded-full transition-colors duration-200',
                              isSelected
                                ? 'bg-accent'
                                : 'bg-transparent group-hover:bg-border-strong',
                            )}
                          />

                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                            <div className="space-y-2.5 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                                  0{idx + 1}
                                </span>
                                <h3 className="font-display text-[20px] sm:text-[22px] font-semibold text-ink leading-snug">
                                  {service.name}
                                </h3>
                                {isRecommended && (
                                  <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-accent">
                                    <span className="size-1.5 rounded-full bg-accent" />
                                    Most booked
                                  </span>
                                )}
                              </div>

                              <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13.5px] sm:text-[14px] text-ink-secondary">
                                {items.map((inc) => (
                                  <li key={inc} className="inline-flex items-center gap-1.5">
                                    <Check className="size-3.5 shrink-0 text-accent stroke-[2]" />
                                    <span>{inc}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>

                            {/* Right price + duration + radio */}
                            <div className="flex items-center justify-between sm:flex-col sm:items-end gap-2 shrink-0 pt-1 sm:pt-0">
                              <div className="flex items-baseline gap-2.5 sm:flex-col sm:items-end sm:gap-1">
                                <p className="font-mono text-[24px] sm:text-[28px] font-semibold leading-none text-ink tabular-nums">
                                  <NumberTicker
                                    value={Number(rate.price)}
                                    prefix="₱"
                                    decimalPlaces={0}
                                  />
                                </p>
                                <span className="inline-flex items-center gap-1 font-mono text-[12px] text-ink-muted tabular-nums">
                                  <Clock className="size-3 stroke-[1.6]" />
                                  {formatDuration(rate.duration_minutes)}
                                </span>
                              </div>

                              <span
                                className={cn(
                                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition-colors duration-150',
                                  isSelected
                                    ? 'bg-accent text-accent-foreground'
                                    : 'border border-hairline text-ink-muted group-hover:border-border-strong group-hover:text-ink',
                                )}
                              >
                                {isSelected ? (
                                  <>
                                    <Check className="size-3 stroke-[2.5]" />
                                    Selected
                                  </>
                                ) : (
                                  'Select'
                                )}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 2. Add-ons Toggle Ledger (no awkward orphan 3rd box) */}
                {addons.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-baseline justify-between gap-4">
                      <div className="flex items-baseline gap-3">
                        <h2 className="font-display text-[22px] font-semibold text-ink">
                          Optional add-ons
                        </h2>
                        {activeAddons.length > 0 && (
                          <span className="font-mono text-[12px] text-accent tabular-nums">
                            {activeAddons.length} selected
                          </span>
                        )}
                      </div>
                      {activeAddons.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedAddonIds([])}
                          className="text-[13px] font-medium text-ink-muted hover:text-ink cursor-pointer"
                        >
                          Clear all
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-hairline border-y border-hairline">
                      {addons.map(({ service, rate }) => {
                        const checked = selectedAddonIds.includes(service.service_id);
                        return (
                          <button
                            key={service.service_id}
                            type="button"
                            onClick={() => toggleAddon(service.service_id)}
                            aria-pressed={checked}
                            className={cn(
                              'group flex w-full flex-col sm:flex-row sm:items-center justify-between gap-3 py-4 px-4 sm:px-5 text-left transition-colors duration-150 cursor-pointer',
                              checked ? 'bg-surface/80' : 'hover:bg-surface/40',
                            )}
                          >
                            <div className="flex items-start gap-3.5 min-w-0">
                              <span
                                className={cn(
                                  'mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors duration-150',
                                  checked
                                    ? 'border-accent bg-accent text-accent-foreground'
                                    : 'border-border-strong bg-page text-ink-muted group-hover:border-accent group-hover:text-accent',
                                )}
                              >
                                {checked ? (
                                  <Check className="size-3.5 stroke-[2.4]" />
                                ) : (
                                  <Plus className="size-3.5 stroke-[2]" />
                                )}
                              </span>
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-[15.5px] font-medium text-ink">{service.name}</p>
                                <p className="text-[13.5px] text-ink-secondary">
                                  {service.inclusions}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-4 pl-9 sm:pl-0 shrink-0 font-mono tabular-nums">
                              <span className="text-[12.5px] text-ink-muted">
                                +{formatDuration(rate.duration_minutes)}
                              </span>
                              <span className="text-[16px] font-semibold text-ink">
                                +{formatPhp(rate.price, { decimals: Number(rate.price) % 1 === 0 ? 0 : 2 })}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>

              {/* Right column: Anchored Sticky Wash Estimate Slip */}
              <aside className="lg:col-span-4 lg:sticky lg:top-24">
                <MagicCard className="rounded-[24px] border-border-strong/75 bg-surface">
                  <BorderBeam
                    size={130}
                    duration={10}
                    borderWidth={1.5}
                    borderRadius={24}
                    colorFrom="var(--accent-light)"
                    colorTo="var(--accent)"
                  />

                  <div className="p-5 sm:p-6 space-y-5">
                    <div className="flex items-baseline justify-between gap-3">
                      <h2 className="font-display text-[20px] font-semibold text-ink">
                        Your wash slip
                      </h2>
                      <span className="rounded-full bg-raised px-3 py-0.5 text-[12px] font-medium text-ink-secondary">
                        {currentType?.name ?? 'Vehicle'}
                      </span>
                    </div>

                    {activePackage ? (
                      <div className="space-y-3 text-[14px]">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-medium text-ink">{activePackage.service.name}</p>
                            <p className="font-mono text-[12px] text-ink-muted tabular-nums">
                              {formatDuration(activePackage.rate.duration_minutes)}
                            </p>
                          </div>
                          <span className="font-mono font-medium text-ink tabular-nums shrink-0">
                            {formatPhp(activePackage.rate.price, {
                              decimals: Number(activePackage.rate.price) % 1 === 0 ? 0 : 2,
                            })}
                          </span>
                        </div>

                        <AnimatePresence initial={false}>
                          {activeAddons.map(({ service, rate }) => (
                            <motion.div
                              key={service.service_id}
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.2 }}
                              className="overflow-hidden"
                            >
                              <div className="flex items-start justify-between gap-2 pt-2 border-t border-hairline/70">
                                <div className="flex items-start gap-2 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => toggleAddon(service.service_id)}
                                    aria-label={`Remove ${service.name}`}
                                    className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink cursor-pointer"
                                  >
                                    <X className="size-3 stroke-[2]" />
                                  </button>
                                  <div className="min-w-0">
                                    <p className="text-ink-secondary truncate">{service.name}</p>
                                    <p className="font-mono text-[11.5px] text-ink-muted tabular-nums">
                                      +{formatDuration(rate.duration_minutes)}
                                    </p>
                                  </div>
                                </div>
                                <span className="font-mono text-ink-secondary tabular-nums shrink-0">
                                  +{formatPhp(rate.price, {
                                    decimals: Number(rate.price) % 1 === 0 ? 0 : 2,
                                  })}
                                </span>
                              </div>
                            </motion.div>
                          ))}
                        </AnimatePresence>

                        {activeAddons.length === 0 && (
                          <p className="text-[12.5px] text-ink-muted pt-1">
                            Tap any add-on on the left to include it in this estimate.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-[14px] text-ink-secondary">
                        Select a wash package to see your estimate.
                      </p>
                    )}
                  </div>

                  <div className="ticket-perf" />

                  <div className="p-5 sm:p-6 space-y-5">
                    <div className="flex items-baseline justify-between gap-4">
                      <div>
                        <p className="text-[12px] text-ink-muted">Estimated total</p>
                        <p className="font-mono text-[30px] font-semibold leading-none text-ink tabular-nums mt-1">
                          <NumberTicker
                            value={estimatedTotal}
                            prefix="₱"
                            decimalPlaces={estimatedTotal % 1 === 0 ? 0 : 2}
                          />
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[12px] text-ink-muted">Bay time</p>
                        <p className="font-mono text-[16px] font-semibold text-ink tabular-nums mt-1">
                          {estimatedMinutes > 0 ? formatDuration(estimatedMinutes) : '--'}
                        </p>
                      </div>
                    </div>

                    <Link to={bookingHref} className="block">
                      <ShimmerButton className="h-12 w-full text-[15px]">
                        Continue to pick time
                        <ArrowRight />
                      </ShimmerButton>
                    </Link>

                    <p className="text-[12px] text-ink-muted text-center">
                      Pay at the counter by Cash or QR Ph once you check the finish.
                    </p>
                  </div>
                </MagicCard>
              </aside>
            </div>
          )}
        </main>
      </div>
    </PublicShell>
  );
}
