import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { AnimatedCircularProgressBar } from '@/components/ui/animated-circular-progress-bar';
import { formatDuration, formatManilaTime } from '@/lib/format';
import { cn } from '@/lib/utils';

interface LiveWashTimerProps {
  startedAt: string;
  durationMinutes: number;
  estimatedPickupAt?: string | null;
  variant?: 'ring' | 'compact';
  className?: string;
}

function formatClock(totalSeconds: number): string {
  const abs = Math.max(0, Math.floor(Math.abs(totalSeconds)));
  const hours = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Synchronized 1-second live countdown during the Washing (`in_progress`) stage.
 * Counts down to `estimatedPickupAt` and transitions calmly to `+MM:SS over estimate` in amber if exceeded.
 */
export function LiveWashTimer({
  startedAt,
  durationMinutes,
  estimatedPickupAt,
  variant = 'ring',
  className,
}: LiveWashTimerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const startMs = new Date(startedAt).getTime();
  const safeDurationMins = Math.max(1, durationMinutes || 30);
  const totalSeconds = safeDurationMins * 60;
  const endMs = estimatedPickupAt
    ? new Date(estimatedPickupAt).getTime()
    : startMs + totalSeconds * 1000;

  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const remainingSeconds = Math.floor((endMs - nowMs) / 1000);
  const isOver = remainingSeconds < 0;
  const pct = Math.min(100, Math.max(0, (elapsedSeconds / totalSeconds) * 100));
  const estFinishLabel = formatManilaTime(new Date(endMs));

  if (variant === 'compact') {
    return (
      <div
        className={cn(
          'inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[8px] border px-2.5 py-1.5 text-[12px] font-mono tabular-nums',
          isOver
            ? 'border-warning/35 bg-warning-soft text-warning'
            : 'border-accent/25 bg-accent-soft text-accent',
          className,
        )}
      >
        <span className="inline-flex items-center gap-1 font-medium">
          <Clock className="size-3.5 stroke-[1.5]" />
          {isOver ? `+${formatClock(remainingSeconds)} over` : `${formatClock(remainingSeconds)} left`}
        </span>
        <span className="text-ink-muted">·</span>
        <span className="text-ink-secondary">Est. {estFinishLabel}</span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex items-center gap-4 rounded-[12px] border p-4',
        isOver
          ? 'border-warning/35 bg-warning-soft/50'
          : 'border-accent/25 bg-accent-soft/45',
        className,
      )}
    >
      <AnimatedCircularProgressBar
        value={isOver ? 100 : pct}
        size={96}
        strokeWidth={7}
        gaugePrimaryColor={isOver ? 'var(--warning)' : 'var(--accent)'}
        gaugeSecondaryColor="var(--bg-surface)"
        label={isOver ? `+${formatClock(remainingSeconds)}` : formatClock(remainingSeconds)}
        sublabel={isOver ? 'over est.' : 'remaining'}
      />

      <div className="min-w-0 flex-1 space-y-1">
        <p className={cn('text-[14px] font-medium', isOver ? 'text-warning' : 'text-ink')}>
          {isOver ? 'Wrapping up in the bay' : 'Washing in progress'}
        </p>
        <p className="font-mono text-[13px] text-ink-secondary tabular-nums">
          Est. finish {estFinishLabel} · {formatDuration(safeDurationMins)} wash
        </p>
        <p className="font-mono text-[12px] text-ink-muted tabular-nums">
          {formatClock(elapsedSeconds)} elapsed
        </p>
      </div>
    </div>
  );
}
