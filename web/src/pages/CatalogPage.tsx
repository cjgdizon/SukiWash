import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Clock } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { Button } from '@/components/ui/button';
import { DotPattern } from '@/components/ui/dot-pattern';
import { MagicCard } from '@/components/ui/magic-card';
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

  return (
    <PublicShell>
      <div className="relative overflow-hidden">
        <DotPattern className="opacity-65 [mask-image:radial-gradient(640px_circle_at_top_right,white,transparent)]" />
        <main className="relative z-10 mx-auto max-w-[1440px] px-5 py-10 sm:px-8 sm:py-12 space-y-10">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="space-y-1.5">
            <h1 className="font-display text-[32px] sm:text-[38px] font-medium leading-[1.12] tracking-[-0.02em]">
              Service catalog
            </h1>
            <p className="text-[15px] text-ink-secondary max-w-[60ch]">
              Select your vehicle size to see exact prices and wash durations. All packages can be
              paired with any add-on during booking.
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
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-60 rounded-[14px] border border-hairline bg-surface animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            <section className="space-y-4">
              <h2 className="font-display text-[22px] font-medium text-ink">Wash packages</h2>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {packages.map(({ service, rate }) => {
                  if (!rate) return null;
                  const items = splitInclusions(service.inclusions);
                  return (
                    <MagicCard key={service.service_id}>
                      <article className="flex h-full flex-col justify-between p-5">
                        <div className="space-y-4">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-display text-[20px] font-medium text-ink">
                              {service.name}
                            </h3>
                            <span className="inline-flex items-center gap-1 font-mono text-[12px] text-ink-muted tabular-nums shrink-0 pt-1">
                              <Clock className="size-3.5 stroke-[1.5]" />
                              {formatDuration(rate.duration_minutes)}
                            </span>
                          </div>

                          <p className="font-mono text-[28px] font-medium leading-none text-ink tabular-nums">
                            {formatPhp(rate.price)}
                          </p>

                          <ul className="space-y-1.5 border-t border-hairline pt-3 text-[14px] text-ink-secondary">
                            {items.map((item) => (
                              <li key={item} className="flex items-start gap-2">
                                <Check className="mt-0.5 size-4 shrink-0 text-accent stroke-[1.5]" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="pt-5">
                          <Link to={`/bookings/new?service=${service.service_id}`}>
                            <Button variant="primary" className="w-full">
                              Book with this package
                              <ArrowRight />
                            </Button>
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
                <h2 className="font-display text-[22px] font-medium text-ink">Add-on services</h2>
                <div className="rounded-[14px] border border-hairline bg-surface divide-y divide-hairline">
                  {addons.map(({ service, rate }) => {
                    if (!rate) return null;
                    return (
                      <div
                        key={service.service_id}
                        className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-0.5">
                          <h3 className="text-[16px] font-medium text-ink">{service.name}</h3>
                          <p className="text-[14px] text-ink-secondary">{service.inclusions}</p>
                        </div>
                        <div className="flex items-center gap-5 shrink-0">
                          <span className="font-mono text-[13px] text-ink-muted tabular-nums">
                            +{formatDuration(rate.duration_minutes)}
                          </span>
                          <span className="font-mono text-[18px] font-medium text-ink tabular-nums">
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
