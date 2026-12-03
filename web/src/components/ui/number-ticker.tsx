import { useEffect, useRef } from 'react';
import { useInView, useMotionValue, useSpring } from 'motion/react';
import { cn } from '@/lib/utils';

interface NumberTickerProps {
  value: number;
  prefix?: string;
  suffix?: string;
  decimalPlaces?: number;
  className?: string;
}

/**
 * Magic UI NumberTicker for owner report figures.
 * Always renders with tabular figures so columns never jitter during transitions.
 */
export function NumberTicker({
  value,
  prefix = '',
  suffix = '',
  decimalPlaces = 0,
  className,
}: NumberTickerProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const motionValue = useMotionValue(value);
  const springValue = useSpring(motionValue, {
    damping: 36,
    stiffness: 220,
  });
  const isInView = useInView(ref, { once: true, margin: '0px' });
  const hasMounted = useRef(false);

  useEffect(() => {
    if (!isInView) return;
    if (!hasMounted.current) {
      hasMounted.current = true;
      motionValue.set(Math.max(0, value * 0.85));
      requestAnimationFrame(() => motionValue.set(value));
      return;
    }
    motionValue.set(value);
  }, [motionValue, isInView, value]);

  useEffect(() => {
    return springValue.on('change', (latest) => {
      if (!ref.current) return;
      const formatted = Intl.NumberFormat('en-PH', {
        minimumFractionDigits: decimalPlaces,
        maximumFractionDigits: decimalPlaces,
      }).format(Number(latest.toFixed(decimalPlaces)));
      ref.current.textContent = `${prefix}${formatted}${suffix}`;
    });
  }, [springValue, decimalPlaces, prefix, suffix]);

  const initialFormatted = Intl.NumberFormat('en-PH', {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  }).format(value);

  return (
    <span ref={ref} className={cn('inline-block tabular-nums', className)}>
      {prefix}
      {initialFormatted}
      {suffix}
    </span>
  );
}
