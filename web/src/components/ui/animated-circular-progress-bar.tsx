import { cn } from '@/lib/utils';

interface AnimatedCircularProgressBarProps {
  value: number;
  max?: number;
  min?: number;
  gaugePrimaryColor?: string;
  gaugeSecondaryColor?: string;
  size?: number;
  strokeWidth?: number;
  label?: string;
  sublabel?: string;
  className?: string;
}

/**
 * Magic UI AnimatedCircularProgressBar tuned for the live washing countdown ring.
 */
export function AnimatedCircularProgressBar({
  value,
  max = 100,
  min = 0,
  gaugePrimaryColor = 'var(--accent)',
  gaugeSecondaryColor = 'var(--bg-raised)',
  size = 112,
  strokeWidth = 8,
  label,
  sublabel,
  className,
}: AnimatedCircularProgressBarProps) {
  const clamped = Math.min(max, Math.max(min, value));
  const pct = max === min ? 0 : ((clamped - min) / (max - min)) * 100;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (pct / 100) * circumference;

  return (
    <div
      className={cn('relative inline-flex items-center justify-center shrink-0', className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={gaugeSecondaryColor}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={gaugePrimaryColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: 'stroke-dashoffset 600ms var(--ease-suki), stroke 300ms ease',
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
        {label && (
          <span className="font-mono text-[17px] font-medium leading-none text-ink tabular-nums">
            {label}
          </span>
        )}
        {sublabel && (
          <span className="mt-1 text-[10px] text-ink-muted leading-none">{sublabel}</span>
        )}
      </div>
    </div>
  );
}
