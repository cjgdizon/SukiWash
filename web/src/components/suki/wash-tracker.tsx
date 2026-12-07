import { Check } from 'lucide-react';
import { LiveWashTimer } from '@/components/suki/live-wash-timer';
import { BorderBeam } from '@/components/ui/border-beam';
import { ShineBorder } from '@/components/ui/shine-border';
import { cn } from '@/lib/utils';

export type TrackerStage =
  | 'checked_in'
  | 'waiting'
  | 'in_progress'
  | 'ready_for_pickup'
  | 'completed';

const TRACKER_STEPS: Array<{ key: TrackerStage; label: string; detail: string; pct: number }> = [
  { key: 'checked_in', label: 'Checked in', detail: 'Ticket scanned at the counter', pct: 20 },
  { key: 'waiting', label: 'Waiting for bay', detail: 'Queued for the next open bay', pct: 40 },
  { key: 'in_progress', label: 'Washing', detail: 'Foam, rinse, and dry in the bay', pct: 68 },
  { key: 'ready_for_pickup', label: 'Ready for pickup', detail: 'Keys waiting at the counter', pct: 92 },
  { key: 'completed', label: 'Released', detail: 'Vehicle handed over', pct: 100 },
];

interface WashTrackerProps {
  currentStage: TrackerStage;
  bayName?: string | null;
  attendantName?: string | null;
  estimatedFinishLabel?: string | null;
  washingStartedAt?: string | null;
  durationMinutes?: number;
  estimatedPickupAt?: string | null;
  timestamps?: Partial<Record<TrackerStage, string>>;
  className?: string;
}

export function WashTracker({
  currentStage,
  bayName,
  attendantName,
  estimatedFinishLabel,
  washingStartedAt,
  durationMinutes,
  estimatedPickupAt,
  timestamps,
  className,
}: WashTrackerProps) {
  const activeIdx = Math.max(0, TRACKER_STEPS.findIndex((s) => s.key === currentStage));
  const isReady = currentStage === 'ready_for_pickup';
  const isWashing = currentStage === 'in_progress';
  const progressPct = TRACKER_STEPS[activeIdx]?.pct ?? 20;

  return (
    <section
      className={cn(
        'relative overflow-hidden rounded-[22px] border border-hairline bg-surface p-6 shadow-[var(--shadow-sm)]',
        isReady && 'border-positive/35',
        className,
      )}
    >
      {isReady && <BorderBeam borderRadius={22} colorFrom="var(--positive)" colorTo="var(--accent)" />}
      {isWashing && <ShineBorder />}

      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3.5">
        <div>
          <h3 className="text-[18px] font-medium text-ink">
            {isReady ? 'Your car is ready for pickup' : 'Live wash progress'}
          </h3>
          <p className="text-[13px] text-ink-secondary mt-0.5">
            {bayName ? bayName : 'Assigning bay'}
            {attendantName ? ` · Attendant: ${attendantName}` : ''}
          </p>
        </div>
        {estimatedFinishLabel && currentStage !== 'completed' && !isWashing && (
          <div className="text-right">
            <p className="text-[12px] text-ink-muted">Est. finish</p>
            <p className="font-mono text-[14px] font-medium text-ink tabular-nums">
              {estimatedFinishLabel}
            </p>
          </div>
        )}
      </div>

      {/* Live circular countdown timer during the Washing stage */}
      {isWashing && washingStartedAt && (
        <div className="mb-4">
          <LiveWashTimer
            startedAt={washingStartedAt}
            durationMinutes={durationMinutes ?? 35}
            estimatedPickupAt={estimatedPickupAt}
            variant="ring"
          />
        </div>
      )}

      {/* Rinse-level progress rail */}
      <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-raised">
        <div
          className={cn(
            'h-full rounded-full transition-[width,background-color] duration-500 ease-[var(--ease-suki)]',
            isReady || currentStage === 'completed' ? 'bg-positive' : 'bg-accent',
          )}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <ol className="space-y-0">
        {TRACKER_STEPS.map((step, idx) => {
          const isDone = idx < activeIdx || (currentStage === 'completed' && idx === activeIdx);
          const isCurrent = idx === activeIdx && currentStage !== 'completed';
          const isLast = idx === TRACKER_STEPS.length - 1;
          const timeLabel = timestamps?.[step.key];

          return (
            <li key={step.key} className="relative flex gap-3.5 pb-5 last:pb-0">
              {!isLast && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute left-[11px] top-6 bottom-0 w-px',
                    isDone ? 'bg-accent/55' : 'bg-hairline',
                  )}
                />
              )}

              <span
                className={cn(
                  'relative z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border',
                  'transition-[background-color,border-color] duration-200 ease-[var(--ease-suki)]',
                  isDone && 'bg-accent border-accent text-accent-foreground',
                  isCurrent &&
                    (isReady
                      ? 'bg-positive border-positive text-white'
                      : 'bg-accent-soft border-accent text-accent'),
                  !isDone && !isCurrent && 'bg-surface border-border-strong text-ink-muted',
                )}
              >
                {isDone ? (
                  <Check className="size-3.5 stroke-[2]" />
                ) : (
                  <span
                    className={cn(
                      'size-2 rounded-full',
                      isCurrent ? (isReady ? 'bg-white' : 'bg-accent') : 'bg-transparent',
                    )}
                  />
                )}
              </span>

              <div className="flex-1 min-w-0 flex items-baseline justify-between gap-2 pt-0.5">
                <div>
                  <p
                    className={cn(
                      'text-[14px] leading-snug',
                      isCurrent
                        ? isReady
                          ? 'font-medium text-positive'
                          : 'font-medium text-accent'
                        : isDone
                          ? 'font-medium text-ink'
                          : 'text-ink-muted',
                    )}
                  >
                    {step.label}
                  </p>
                  <p className="text-[13px] text-ink-secondary mt-0.5">{step.detail}</p>
                </div>
                {timeLabel && (
                  <span className="font-mono text-[12px] text-ink-muted tabular-nums shrink-0">
                    {timeLabel}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
