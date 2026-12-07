import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Star } from 'lucide-react';
import { NumberTicker } from '@/components/ui/number-ticker';
import { OwnerLayout } from '@/pages/owner/OwnerLayout';
import { getManilaDateString, requireSupabase } from '@/lib/api';
import { formatPhp } from '@/lib/format';
import type { EventRow, OwnerReport, PaymentRow } from '@/lib/types';
import { cn } from '@/lib/utils';

type PeriodKey = 'today' | 'week' | 'month';

function getDateRanges(period: PeriodKey) {
  const end = getManilaDateString(0);
  if (period === 'today') {
    const prev = getManilaDateString(-1);
    return { start: end, end, prevStart: prev, prevEnd: prev, days: 1 };
  }
  if (period === 'week') {
    return {
      start: getManilaDateString(-6),
      end,
      prevStart: getManilaDateString(-13),
      prevEnd: getManilaDateString(-7),
      days: 7,
    };
  }
  return {
    start: getManilaDateString(-29),
    end,
    prevStart: getManilaDateString(-59),
    prevEnd: getManilaDateString(-30),
    days: 30,
  };
}

function formatComparison(current: number, previous: number, unit: 'pct' | 'count', periodLabel: string) {
  if (unit === 'pct') {
    if (previous === 0) return current > 0 ? `Up vs ${periodLabel}` : `Same vs ${periodLabel}`;
    const pct = Math.round(((current - previous) / previous) * 100);
    if (pct === 0) return `Same vs ${periodLabel}`;
    return `${pct > 0 ? '+' : ''}${pct}% vs ${periodLabel}`;
  }
  const diff = current - previous;
  if (diff === 0) return `Same vs ${periodLabel}`;
  return diff > 0 ? `${diff} more vs ${periodLabel}` : `${Math.abs(diff)} fewer vs ${periodLabel}`;
}

export function OwnerReportsPage() {
  const [period, setPeriod] = useState<PeriodKey>('week');
  const range = useMemo(() => getDateRanges(period), [period]);

  const prevLabel =
    period === 'today' ? 'yesterday' : period === 'week' ? 'last week' : 'last month';

  const { data, isLoading } = useQuery({
    queryKey: ['owner-report', period, range.start, range.end],
    queryFn: async () => {
      const client = requireSupabase();
      const startIso = `${range.start}T00:00:00+08:00`;
      const endIso = `${range.end}T23:59:59+08:00`;

      const [currRes, prevRes, paymentsRes, eventsRes] = await Promise.all([
        client.rpc('get_owner_report', { p_start_date: range.start, p_end_date: range.end }),
        client.rpc('get_owner_report', { p_start_date: range.prevStart, p_end_date: range.prevEnd }),
        client
          .from('payments')
          .select('payment_id, amount, paid_at')
          .gte('paid_at', startIso)
          .lte('paid_at', endIso),
        client
          .from('events')
          .select('event_id, job_id, event_type, occurred_at')
          .in('event_type', ['in_progress', 'ready_for_pickup', 'no_show'])
          .gte('occurred_at', startIso)
          .lte('occurred_at', endIso),
      ]);

      if (currRes.error) throw currRes.error;

      return {
        current: currRes.data as OwnerReport,
        previous: (prevRes.data ?? null) as OwnerReport | null,
        payments: (paymentsRes.data ?? []) as Pick<PaymentRow, 'payment_id' | 'amount' | 'paid_at'>[],
        events: (eventsRes.data ?? []) as Pick<EventRow, 'event_id' | 'job_id' | 'event_type' | 'occurred_at'>[],
      };
    },
  });

  // Compute daily revenue chart series
  const dailySeries = useMemo(() => {
    const bucket = new Map<string, number>();
    for (let i = range.days - 1; i >= 0; i--) {
      bucket.set(getManilaDateString(-i), 0);
    }
    for (const p of data?.payments ?? []) {
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(
        new Date(p.paid_at),
      );
      if (bucket.has(day)) {
        bucket.set(day, (bucket.get(day) ?? 0) + Number(p.amount));
      }
    }
    return Array.from(bucket.entries()).map(([date, revenue]) => ({
      date,
      label: new Intl.DateTimeFormat('en-PH', {
        timeZone: 'Asia/Manila',
        month: 'short',
        day: 'numeric',
      }).format(new Date(`${date}T12:00:00+08:00`)),
      revenue: Math.round(revenue),
    }));
  }, [data?.payments, range.days]);

  // Average wash duration & no-show count from period events
  const { avgWashMinutes, noShowCount } = useMemo(() => {
    const startByJob = new Map<string, number>();
    const readyByJob = new Map<string, number>();
    let noShows = 0;

    for (const ev of data?.events ?? []) {
      if (ev.event_type === 'no_show') {
        noShows += 1;
      } else if (ev.job_id) {
        const ts = new Date(ev.occurred_at).getTime();
        if (ev.event_type === 'in_progress') startByJob.set(ev.job_id, ts);
        if (ev.event_type === 'ready_for_pickup') readyByJob.set(ev.job_id, ts);
      }
    }

    const durations: number[] = [];
    for (const [jobId, startTs] of startByJob) {
      const endTs = readyByJob.get(jobId);
      if (endTs && endTs >= startTs) {
        durations.push((endTs - startTs) / 60_000);
      }
    }

    const avg =
      durations.length > 0
        ? Math.round(durations.reduce((s, d) => s + d, 0) / durations.length)
        : 0;

    return { avgWashMinutes: avg, noShowCount: noShows };
  }, [data?.events]);

  const current = data?.current;
  const previous = data?.previous;
  const paidSales = Number(current?.paid_sales ?? 0);
  const prevSales = Number(previous?.paid_sales ?? 0);
  const completedWashes = current?.completed_washes ?? 0;
  const prevWashes = previous?.completed_washes ?? 0;

  const topPackages = current?.popular_services ?? [];
  const maxPackageRev = Math.max(1, ...topPackages.map((p) => Number(p.total_revenue)));
  const lowStockItems = (current?.stock_reconciliation ?? []).filter((s) => s.is_low_stock);

  return (
    <OwnerLayout>
      <div className="space-y-8">
        {/* Header + Period switcher */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <h1 className="font-display text-[32px] sm:text-[36px] font-semibold leading-tight tracking-[-0.025em]">
              Shop report
            </h1>
            <p className="text-[14px] text-ink-secondary font-mono tabular-nums">
              {range.start === range.end ? range.start : `${range.start} to ${range.end}`} · Asia/Manila
            </p>
          </div>

          <div className="inline-flex rounded-full border border-hairline bg-surface p-1.5 shadow-[var(--shadow-sm)] self-start">
            {(
              [
                ['today', 'Today'],
                ['week', 'This week'],
                ['month', 'This month'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPeriod(key)}
                className={cn(
                  'rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors duration-150 cursor-pointer',
                  period === key
                    ? 'bg-accent text-accent-foreground shadow-[var(--shadow-sm)]'
                    : 'text-ink-secondary hover:bg-raised/60 hover:text-ink',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Stat Row (4 equal height cards, numbers only) */}
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-[20px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)]">
            <p className="text-[13px] text-ink-secondary">Paid revenue</p>
            <p className="mt-2 font-mono text-[28px] font-semibold leading-none text-ink">
              <NumberTicker value={paidSales} prefix="₱" decimalPlaces={2} />
            </p>
            <p className="mt-2.5 text-[12px] text-ink-muted">
              {formatComparison(paidSales, prevSales, 'pct', prevLabel)}
            </p>
          </div>

          <div className="rounded-[20px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)]">
            <p className="text-[13px] text-ink-secondary">Cars washed</p>
            <p className="mt-2 font-mono text-[28px] font-semibold leading-none text-ink">
              <NumberTicker value={completedWashes} />
            </p>
            <p className="mt-2.5 text-[12px] text-ink-muted">
              {formatComparison(completedWashes, prevWashes, 'count', prevLabel)}
            </p>
          </div>

          <div className="rounded-[20px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)]">
            <p className="text-[13px] text-ink-secondary">Average wash time</p>
            <p className="mt-2 font-mono text-[28px] font-semibold leading-none text-ink">
              <NumberTicker value={avgWashMinutes} suffix=" min" />
            </p>
            <p className="mt-2.5 text-[12px] text-ink-muted">Wash start to ready</p>
          </div>

          <div className="rounded-[20px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)]">
            <p className="text-[13px] text-ink-secondary">No-shows</p>
            <p className="mt-2 font-mono text-[28px] font-semibold leading-none text-ink">
              <NumberTicker value={noShowCount} />
            </p>
            <p className="mt-2.5 text-[12px] text-ink-muted">Marked in period</p>
          </div>
        </section>

        {/* Main Chart (2/3) + Ranked Packages List (1/3) */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-8 rounded-[22px] border border-hairline bg-surface p-6 shadow-[var(--shadow-sm)] flex flex-col">
            <div className="flex items-baseline justify-between gap-2 pb-4">
              <h2 className="font-display text-[18px] font-medium text-ink">Revenue by day</h2>
              <span className="font-mono text-[12px] text-ink-muted tabular-nums">PHP</span>
            </div>

            <div className="h-[300px] w-full flex-1">
              {isLoading ? (
                <div className="h-full w-full rounded-[10px] bg-raised/50 animate-pulse" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid
                      stroke="var(--border-hairline)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: 'var(--text-muted)', fontSize: 12, fontFamily: 'var(--font-mono)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: 'var(--text-muted)', fontSize: 12, fontFamily: 'var(--font-mono)' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `₱${v}`}
                      width={64}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--bg-raised)', opacity: 0.6 }}
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-strong)',
                        borderRadius: '10px',
                        fontSize: '13px',
                        fontFamily: 'var(--font-mono)',
                      }}
                      formatter={(value) => [formatPhp(Number(value ?? 0)), 'Revenue']}
                    />
                    <Bar
                      dataKey="revenue"
                      fill="var(--accent-light)"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={44}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="lg:col-span-4 rounded-[14px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)] space-y-4">
            <h2 className="font-display text-[18px] font-medium text-ink">Packages by sales</h2>
            {topPackages.length === 0 ? (
              <p className="text-[13px] text-ink-muted py-8">No paid services in this period yet.</p>
            ) : (
              <ul className="space-y-3.5">
                {topPackages.map((pkg) => {
                  const pct = Math.round((Number(pkg.total_revenue) / maxPackageRev) * 100);
                  return (
                    <li key={pkg.service_id} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-[13px]">
                        <span className="font-medium text-ink truncate">{pkg.service_name}</span>
                        <span className="font-mono text-ink-secondary tabular-nums shrink-0">
                          {formatPhp(pkg.total_revenue)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-raised overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="text-[11px] font-mono text-ink-muted tabular-nums">
                        {pkg.service_count} {pkg.service_count === 1 ? 'wash' : 'washes'}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Bottom row: Payment reconciliation + Owner-only Ratings + Low stock */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Payment method reconciliation */}
          <div className="lg:col-span-4 rounded-[14px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)] space-y-4">
            <h2 className="font-display text-[18px] font-medium text-ink">
              Payment reconciliation
            </h2>
            {(current?.payment_totals ?? []).length === 0 ? (
              <p className="text-[13px] text-ink-muted">No payments in this period.</p>
            ) : (
              <div className="divide-y divide-hairline">
                {(current?.payment_totals ?? []).map((row) => (
                  <div
                    key={row.method_id}
                    className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0 text-[14px]"
                  >
                    <div>
                      <p className="font-medium text-ink">{row.method_name}</p>
                      <p className="text-[12px] text-ink-muted tabular-nums">
                        {row.payment_count} {row.payment_count === 1 ? 'payment' : 'payments'}
                      </p>
                    </div>
                    <span className="font-mono font-medium text-ink tabular-nums">
                      {formatPhp(row.total_amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Owner-only staff ratings */}
          <div className="lg:col-span-4 rounded-[14px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)] space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-[18px] font-medium text-ink">Attendant ratings</h2>
              <span className="text-[12px] text-ink-muted">Owner only</span>
            </div>

            {(current?.staff_ratings ?? []).length === 0 ? (
              <p className="text-[13px] text-ink-muted">No customer ratings in this period yet.</p>
            ) : (
              <div className="space-y-4">
                {(current?.staff_ratings ?? []).map((att) => (
                  <div
                    key={att.attendant_id}
                    className="rounded-[10px] border border-hairline bg-page p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[14px] font-medium text-ink">{att.attendant_name}</span>
                      <span className="inline-flex items-center gap-1 font-mono text-[13px] font-medium text-ink tabular-nums">
                        <Star className="size-3.5 fill-accent text-accent stroke-[1.5]" />
                        {Number(att.average_rating).toFixed(2)}
                        <span className="text-ink-muted">({att.rating_count})</span>
                      </span>
                    </div>
                    {att.ratings.slice(0, 2).map((r) =>
                      r.comment ? (
                        <p key={r.rating_id} className="text-[12px] text-ink-secondary">
                          "{r.comment}"
                        </p>
                      ) : null,
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Stock & low-stock alerts */}
          <div className="lg:col-span-4 rounded-[14px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)] space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-[18px] font-medium text-ink">Stock alerts</h2>
              <Link to="/owner/inventory" className="text-[12px] font-medium text-accent hover:underline">
                Manage stock
              </Link>
            </div>

            {lowStockItems.length > 0 ? (
              <div className="space-y-2">
                {lowStockItems.map((item) => (
                  <div
                    key={item.item_id}
                    className="flex items-center justify-between gap-2 rounded-[10px] border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-[13px]"
                  >
                    <span className="inline-flex items-center gap-2 font-medium text-warning min-w-0">
                      <AlertTriangle className="size-4 shrink-0 stroke-[1.5]" />
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span className="font-mono text-ink tabular-nums shrink-0">
                      {Number(item.cached_on_hand).toFixed(2)} {item.unit}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-positive">All active stock items are above reorder level.</p>
            )}

            {(current?.stock_reconciliation ?? []).length > 0 && (
              <div className="border-t border-hairline pt-3 space-y-1.5 text-[12px]">
                <p className="text-ink-muted">Ledger reconciliation</p>
                {(current?.stock_reconciliation ?? []).map((item) => {
                  const matched =
                    Math.abs(Number(item.cached_on_hand) - Number(item.ledger_sum)) < 0.005;
                  return (
                    <div key={item.item_id} className="flex items-center justify-between">
                      <span className="text-ink-secondary truncate">{item.name}</span>
                      <span className="font-mono text-ink tabular-nums">
                        {Number(item.cached_on_hand).toFixed(2)} {item.unit}
                        <span className={matched ? ' text-positive' : ' text-negative'}>
                          {matched ? ' · OK' : ' · Drift'}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </OwnerLayout>
  );
}
