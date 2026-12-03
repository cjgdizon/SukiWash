import { cn } from '@/lib/utils';

export type VisitStatus =
  | 'confirmed'
  | 'checked_in'
  | 'waiting'
  | 'in_progress'
  | 'ready_for_pickup'
  | 'completed'
  | 'cancelled'
  | 'no_show';

const STATUS_META: Record<
  VisitStatus,
  { label: string; dotClass: string; textClass: string; bgClass: string }
> = {
  confirmed: {
    label: 'Booked',
    dotClass: 'bg-ink-muted',
    textClass: 'text-ink-secondary',
    bgClass: 'bg-raised',
  },
  checked_in: {
    label: 'Checked in',
    dotClass: 'bg-ink',
    textClass: 'text-ink',
    bgClass: 'bg-raised',
  },
  waiting: {
    label: 'Waiting for bay',
    dotClass: 'bg-warning',
    textClass: 'text-warning',
    bgClass: 'bg-warning-soft',
  },
  in_progress: {
    label: 'Washing',
    dotClass: 'bg-accent',
    textClass: 'text-accent',
    bgClass: 'bg-accent-soft',
  },
  ready_for_pickup: {
    label: 'Ready for pickup',
    dotClass: 'bg-positive',
    textClass: 'text-positive',
    bgClass: 'bg-positive-soft',
  },
  completed: {
    label: 'Released',
    dotClass: 'bg-positive',
    textClass: 'text-ink-secondary',
    bgClass: 'bg-raised',
  },
  cancelled: {
    label: 'Cancelled',
    dotClass: 'bg-negative',
    textClass: 'text-negative',
    bgClass: 'bg-negative-soft',
  },
  no_show: {
    label: 'No-show',
    dotClass: 'bg-negative',
    textClass: 'text-negative',
    bgClass: 'bg-negative-soft',
  },
};

export function StatusChip({
  status,
  className,
}: {
  status: VisitStatus;
  className?: string;
}) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[6px] px-2 py-0.5 text-[12px] font-medium leading-[18px]',
        meta.bgClass,
        meta.textClass,
        className,
      )}
    >
      <span aria-hidden="true" className={cn('size-1.5 rounded-full shrink-0', meta.dotClass)} />
      <span>{meta.label}</span>
    </span>
  );
}
