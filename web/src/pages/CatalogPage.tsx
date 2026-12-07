import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Clock } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern';
import { BlurFade } from '@/components/ui/blur-fade';
import { BorderBeam } from '@/components/ui/border-beam';
import { InteractiveHoverButton } from '@/components/ui/interactive-hover-button';
import { MagicCard } from '@/components/ui/magic-card';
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
  const currentTypeId = selectedTypeId || activeTypes[0]?.vehicle_type_id || '';

  const packages = useMemo(() => {
    if (!catalog || !currentTypeId) return [];
    return catalog.services
      .filter((s) => s.is_active && s.kind === 'package')
      .map((service) => ({
        service,
        rate: catalog.prices.find(
          (p) => p.service_id === service.service_id && p.vehicle_type_id === currentTypeId,
        ),
      }))
      .filter((entry) => Boolean(entry.rate));
  }, [catalog, currentTypeId]);

  const addons = useMemo(() => {
    if (!catalog || !currentTypeId) return [];
    return catalog.services
      .filter((s) => s.is_active && s.kind === 'addon')
      .map((service) => ({
        service,
        rate: catalog.prices.find(
          (p) => p.service_id === service.service_id && p.vehicle_type_id === currentTypeId,
        ),
      }))
      .filter((entry) => Boolean(entry.rate));
  }, [catalog, currentTypeId]);

  const featuredPackageId = packages[Math.min(1, packages.length - 1)]?.service.service_id ?? '';

  return (
    <PublicShell>
      <div className="relative overflow-hidden">
        <AnimatedGridPattern
          width={52}
          height={52}
          numSquares={18}
          maxOpacity={0.14}
          className="opacity-65 [mask-image:radial-gradient(640px_circle_at_top_right,white,transparent)]"
        />

        <main className="relative z-10 mx-auto max-w-[1440px] px-4 py-7 sm:px-8 sm:py-14 space-y-8 sm:space-y-10">
          <BlurFade delay={0.04}>
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div className="space-y-1.5">
                <h1 className="font-display text-[30px] sm:text-[42px] font-semibold leading-[1.08] tracking-[-0.025em]">
                  Service catalog
                </h1>
                <p className="text-[15px] sm:text-[15.5px] text-ink-secondary max-w-[60ch]">
                  Select your vehicle size to see exact prices and wash durations. All packages can
                  be paired with any add-on during booking.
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
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-64 rounded-[22px] border border-hairline bg-surface animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              <section className="space-y-4">
                <h2 className="font-display text-[22px] font-semibold text-ink">Wash packages</h2>
                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                  {packages.map(({ service, rate }) => {
                    if (!rate) return null;
                    const items = splitInclusions(service.inclusions);
                    const isFeatured =
                      service.service_id === featuredPackageId && packages.length >= 2;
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
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1">
                                <h3 className="font-display text-[21px] font-semibold text-ink">
                                  {service.name}
                                </h3>
                                {isFeatured && (
                                  <span className="inline-flex rounded-full bg-raised px-2.5 py-0.5 text-[11.5px] font-medium text-accent">
                                    Popular choice
                                  </span>
                                )}
                              </div>
                              <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-page px-2.5 py-1 font-mono text-[12px] text-ink-muted tabular-nums shrink-0">
                                <Clock className="size-3.5 stroke-[1.5]" />
                                {formatDuration(rate.duration_minutes)}
                              </span>
                            </div>

                            <p className="font-mono text-[32px] font-semibold leading-none text-ink tabular-nums">
                              {formatPhp(rate.price)}
                            </p>

                            <ul className="space-y-2 border-t border-hairline pt-3 text-[14px] text-ink-secondary">
                              {items.map((item) => (
                                <li key={item} className="flex items-start gap-2.5">
                                  <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-raised text-accent">
                                    <Check className="size-3 stroke-[2.2]" />
                                  </span>
                                  <span>{item}</span>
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
                                <ShimmerButton className="h-12 sm:h-11 w-full">
                                  Book with this package
                                  <ArrowRight />
                                </ShimmerButton>
                              ) : (
                                <InteractiveHoverButton className="w-full">
                                  Book with this package
                                </InteractiveHoverButton>
                              )}
                            </Link>
                          </div>
                        </article>
                      </MagicCard>
                    );
                  })}
                </div>
              </section>

              {addons.length > 0 && (
                <section className="space-y-4">
                  <h2 className="font-display text-[22px] font-semibold text-ink">
                    Add-on services
                  </h2>
                  <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                    {addons.map(({ service, rate }) => {
                      if (!rate) return null;
                      return (
                        <div
                          key={service.service_id}
                          className="flex flex-col gap-3 rounded-[20px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)] sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="space-y-1">
                            <h3 className="text-[16px] font-semibold text-ink">{service.name}</h3>
                            <p className="text-[14px] text-ink-secondary">{service.inclusions}</p>
                          </div>
                          <div className="flex items-center gap-4 shrink-0">
                            <span className="rounded-full bg-page border border-hairline px-2.5 py-1 font-mono text-[12.5px] text-ink-muted tabular-nums">
                              +{formatDuration(rate.duration_minutes)}
                            </span>
                            <span className="font-mono text-[19px] font-semibold text-ink tabular-nums">
                              {formatPhp(rate.price)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </PublicShell>
  );
}
