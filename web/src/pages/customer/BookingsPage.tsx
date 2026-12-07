import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, CheckCircle2, Loader2, Plus, Star } from 'lucide-react';
import { LiveWashTimer } from '@/components/suki/live-wash-timer';
import { PublicShell } from '@/components/suki/public-shell';
import {
  ReceiptThanksNote,
  SukiTicket,
  type DeliveryStatusChip,
  type SukiTicketData,
} from '@/components/suki/suki-ticket';
import { WashTracker, type TrackerStage } from '@/components/suki/wash-tracker';
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern';
import { BlurFade } from '@/components/ui/blur-fade';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { useToast } from '@/components/ui/toast';
import { useCatalog } from '@/hooks/use-catalog';
import { useRealtimeSync } from '@/hooks/use-realtime-sync';
import {
  dispatchNotificationEvent,
  getManilaDateString,
  requireSupabase,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';
import { formatManilaShortDate, formatManilaTime } from '@/lib/format';
import type {
  AvailableSlot,
  BayAllocationRow,
  BookingLineRow,
  BookingRow,
  EventRow,
  JobTrackerRow,
  NotificationDeliveryRow,
  NotificationRow,
  VehicleRow,
} from '@/lib/types';
import { cn } from '@/lib/utils';

type CompletedFilter = 'all' | 'completed' | 'cancelled';

export function BookingsPage() {
  const { user, customer } = useAuth();
  const { data: catalog } = useCatalog();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [completedFilter, setCompletedFilter] = useState<CompletedFilter>('all');

  // Instant cross-tab sync via Supabase Realtime (+ 15s polling backup)
  useRealtimeSync(
    'customer-bookings-realtime',
    [
      ['my-bookings'],
      ['my-job-tracker'],
      ['my-notifications'],
      ['unread-notifications-count'],
    ],
    Boolean(user),
  );

  const bayMap = useMemo(
    () => new Map((catalog?.bays ?? []).map((b) => [b.bay_id, b.name])),
    [catalog],
  );
  const typeMap = useMemo(
    () => new Map((catalog?.vehicleTypes ?? []).map((vt) => [vt.vehicle_type_id, vt.name])),
    [catalog],
  );

  const { data: trackerRows = [] } = useQuery({
    queryKey: ['my-job-tracker', user?.id],
    enabled: Boolean(user),
    refetchInterval: 15_000,
    refetchOnMount: 'always',
    queryFn: async () => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('get_my_job_tracker');
      if (error) throw error;
      return (data ?? []) as JobTrackerRow[];
    },
  });

  const { data: bundle, isLoading } = useQuery({
    queryKey: ['my-bookings', user?.id],
    enabled: Boolean(user),
    refetchInterval: 15_000,
    refetchOnMount: 'always',
    queryFn: async () => {
      const client = requireSupabase();
      const [bookingsRes, linesRes, allocsRes, vehiclesRes, eventsRes, notifsRes, deliveriesRes] =
        await Promise.all([
          client.from('bookings').select('*').order('created_at', { ascending: false }).limit(40),
          client.from('booking_lines').select('*'),
          client.from('bay_allocations').select('*'),
          client.from('vehicles').select('*'),
          client.from('events').select('*').order('occurred_at', { ascending: true }),
          client.from('notifications').select('*').order('created_at', { ascending: false }).limit(40),
          client.from('notification_deliveries').select('*'),
        ]);

      if (bookingsRes.error) throw bookingsRes.error;
      return {
        bookings: (bookingsRes.data ?? []) as BookingRow[],
        lines: (linesRes.data ?? []) as BookingLineRow[],
        allocs: (allocsRes.data ?? []) as BayAllocationRow[],
        vehicles: (vehiclesRes.data ?? []) as VehicleRow[],
        events: (eventsRes.data ?? []) as EventRow[],
        notifications: (notifsRes.data ?? []) as NotificationRow[],
        deliveries: (deliveriesRes.data ?? []) as NotificationDeliveryRow[],
      };
    },
  });

  // Rating state for completed unrated job
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<{
    booking: BookingRow;
    vehicle: VehicleRow;
    serviceIds: string[];
  } | null>(null);
  const [reschedDate, setReschedDate] = useState(getManilaDateString(1));
  const [reschedSlot, setReschedSlot] = useState('');
  const [reschedReason, setReschedReason] = useState('');
  const [rescheduling, setRescheduling] = useState(false);

  // Cancel modal state
  const [cancelTarget, setCancelTarget] = useState<BookingRow | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const { data: reschedSlots = [], isLoading: loadingReschedSlots } = useQuery({
    queryKey: [
      'resched-slots',
      reschedDate,
      rescheduleTarget?.vehicle.vehicle_type_id,
      rescheduleTarget?.serviceIds.join(','),
    ],
    enabled: Boolean(rescheduleTarget && reschedDate),
    queryFn: async () => {
      if (!rescheduleTarget) return [];
      const client = requireSupabase();
      const { data, error } = await client.rpc('get_available_slots', {
        p_date: reschedDate,
        p_vehicle_type_id: rescheduleTarget.vehicle.vehicle_type_id,
        p_service_ids: rescheduleTarget.serviceIds,
        p_slot_step_minutes: 30,
      });
      if (error) throw error;
      return (data ?? []) as AvailableSlot[];
    },
  });

  const vehicleMap = useMemo(
    () => new Map((bundle?.vehicles ?? []).map((v) => [v.vehicle_id, v])),
    [bundle],
  );
  const allocByBooking = useMemo(
    () =>
      new Map(
        (bundle?.allocs ?? [])
          .filter((a) => a.booking_id)
          .map((a) => [a.booking_id as string, a]),
      ),
    [bundle],
  );
  const allocByJob = useMemo(
    () =>
      new Map(
        (bundle?.allocs ?? [])
          .filter((a) => a.walkin_job_id)
          .map((a) => [a.walkin_job_id as string, a]),
      ),
    [bundle],
  );

  // Active wash tracker (most recent non-completed, or most recent completed unrated)
  const featuredJob =
    trackerRows.find((j) => j.status !== 'completed') ??
    trackerRows.find((j) => j.status === 'completed' && !j.has_rated) ??
    null;

  const featuredJobEvents = useMemo(() => {
    if (!featuredJob || !bundle) return {};
    const map: Partial<Record<TrackerStage, string>> = {};
    for (const ev of bundle.events) {
      if (ev.job_id !== featuredJob.job_id) continue;
      if (ev.event_type === 'checked_in') map.checked_in = formatManilaTime(ev.occurred_at);
      if (ev.event_type === 'in_progress') map.in_progress = formatManilaTime(ev.occurred_at);
      if (ev.event_type === 'ready_for_pickup') map.ready_for_pickup = formatManilaTime(ev.occurred_at);
      if (ev.event_type === 'completed') map.completed = formatManilaTime(ev.occurred_at);
    }
    if (!map.checked_in) map.checked_in = formatManilaTime(featuredJob.arrived_at);
    return map;
  }, [featuredJob, bundle]);

  const featuredJobBayName = useMemo(() => {
    if (!featuredJob) return null;
    const alloc =
      (featuredJob.booking_id ? allocByBooking.get(featuredJob.booking_id) : undefined) ??
      allocByJob.get(featuredJob.job_id);
    return alloc ? bayMap.get(alloc.bay_id) ?? null : null;
  }, [featuredJob, allocByBooking, allocByJob, bayMap]);

  const handleSubmitRating = async () => {
    if (!featuredJob) return;
    setSubmittingRating(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('submit_staff_rating', {
        p_job_id: featuredJob.job_id,
        p_rating: ratingScore,
        p_comment: ratingComment.trim() || null,
      });
      if (error) throw error;
      setRatingComment('');
      await queryClient.invalidateQueries({ queryKey: ['my-job-tracker'] });
      pushToast({
        title: 'Salamat, suki',
        description: 'Your rating was saved for the shop owner.',
        tone: 'positive',
      });
    } catch (err) {
      pushToast({ title: 'Could not save rating', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSubmittingRating(false);
    }
  };

  const handleReschedule = async () => {
    if (!rescheduleTarget || !reschedSlot) return;
    setRescheduling(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('reschedule_booking', {
        p_booking_id: rescheduleTarget.booking.booking_id,
        p_new_starts_at: reschedSlot,
        p_expected_version: rescheduleTarget.booking.version,
        p_reason: reschedReason.trim() || 'Rescheduled by customer',
      });
      if (error) throw error;
      void dispatchNotificationEvent(data?.event_id);
      await queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
      setRescheduleTarget(null);
      setReschedSlot('');
      setReschedReason('');
      pushToast({ title: 'Booking rescheduled', description: 'Updated confirmation sent.', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Could not reschedule', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setRescheduling(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget || !cancelReason.trim()) return;
    setCancelling(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('cancel_booking', {
        p_booking_id: cancelTarget.booking_id,
        p_expected_version: cancelTarget.version,
        p_reason: cancelReason.trim(),
      });
      if (error) throw error;
      void dispatchNotificationEvent(data?.event_id);
      await queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
      setCancelTarget(null);
      setCancelReason('');
      pushToast({ title: 'Booking cancelled', tone: 'default' });
    } catch (err) {
      pushToast({ title: 'Could not cancel booking', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setCancelling(false);
    }
  };

  // Partition bookings cleanly into Active tickets vs Completed/Past tickets
  const { activeEntries, completedEntries } = useMemo(() => {
    const active: Array<{
      booking: BookingRow;
      vehicle: VehicleRow | undefined;
      lines: BookingLineRow[];
      ticket: SukiTicketData;
      tracker: JobTrackerRow | undefined;
    }> = [];
    const completed: typeof active = [];

    for (const booking of bundle?.bookings ?? []) {
      const vehicle = vehicleMap.get(booking.vehicle_id);
      const alloc = allocByBooking.get(booking.booking_id);
      const lines = (bundle?.lines ?? []).filter((l) => l.booking_id === booking.booking_id);
      const total = lines.reduce((sum, l) => sum + Number(l.price), 0);
      const duration = lines.reduce((sum, l) => sum + l.duration_minutes, 0);
      const packageName = lines[0]?.service_name ?? 'Wash booking';
      const addons = lines.slice(1).map((l) => l.service_name);

      const bookingEvents = (bundle?.events ?? []).filter(
        (e) => e.booking_id === booking.booking_id,
      );
      const latestEventId = bookingEvents[bookingEvents.length - 1]?.event_id;
      const deliveries: DeliveryStatusChip[] = latestEventId
        ? (bundle?.deliveries ?? [])
            .filter((d) => d.event_id === latestEventId)
            .map((d) => ({ channel: d.channel, status: d.delivery_status }))
        : [];

      const linkedTracker = trackerRows.find((t) => t.booking_id === booking.booking_id);
      const effectiveStatus = linkedTracker ? linkedTracker.status : booking.status;

      const ticket: SukiTicketData = {
        bookingCode: booking.booking_code,
        qrValue: booking.status === 'confirmed' ? booking.qr_token : undefined,
        status: effectiveStatus,
        plateNumber: vehicle?.plate_number ?? 'UNKNOWN',
        vehicleModel: vehicle?.model ?? 'Saved vehicle',
        vehicleType: vehicle ? typeMap.get(vehicle.vehicle_type_id) : undefined,
        customerName: customer?.full_name,
        packageName,
        addons,
        bayName: alloc ? bayMap.get(alloc.bay_id) ?? null : null,
        attendantName: linkedTracker?.attendant_display_name ?? null,
        slotLabel: alloc
          ? `${formatManilaShortDate(alloc.starts_at)}, ${formatManilaTime(alloc.starts_at)}`
          : undefined,
        durationMinutes: duration || undefined,
        totalPhp: total,
        deliveries,
      };

      const entry = { booking, vehicle, lines, ticket, tracker: linkedTracker };
      const isFinished =
        effectiveStatus === 'completed' ||
        effectiveStatus === 'cancelled' ||
        effectiveStatus === 'no_show';

      if (isFinished) {
        completed.push(entry);
      } else {
        active.push(entry);
      }
    }

    return { activeEntries: active, completedEntries: completed };
  }, [bundle, vehicleMap, allocByBooking, trackerRows, typeMap, customer, bayMap]);

  const filteredCompleted = useMemo(() => {
    if (completedFilter === 'all') return completedEntries;
    if (completedFilter === 'completed') {
      return completedEntries.filter((e) => e.ticket.status === 'completed');
    }
    return completedEntries.filter(
      (e) => e.ticket.status === 'cancelled' || e.ticket.status === 'no_show',
    );
  }, [completedEntries, completedFilter]);

  return (
    <PublicShell>
      <div className="relative overflow-hidden">
        <AnimatedGridPattern
          width={52}
          height={52}
          numSquares={16}
          maxOpacity={0.12}
          className="opacity-60 [mask-image:radial-gradient(600px_circle_at_top_right,white,transparent)]"
        />
      <main className="relative z-10 mx-auto max-w-[1120px] px-4 py-7 sm:px-8 sm:py-10 space-y-8 sm:space-y-10">
        <BlurFade delay={0.04}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <h1 className="font-display text-[30px] sm:text-[38px] font-semibold leading-tight tracking-[-0.025em]">
                My bookings
              </h1>
              <p className="text-[15px] text-ink-secondary">
                Updates live as soon as you book, check in, enter the wash bay, or finish pickup.
              </p>
            </div>
            <Link to="/bookings/new" className="w-full sm:w-auto">
              <ShimmerButton className="h-12 sm:h-11 w-full sm:w-auto">
                <Plus />
                Book a wash
              </ShimmerButton>
            </Link>
          </div>
        </BlurFade>

        {/* Live Wash Tracker section */}
        {featuredJob && (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            <div className="lg:col-span-7">
              <WashTracker
                currentStage={featuredJob.status}
                bayName={featuredJobBayName}
                attendantName={featuredJob.attendant_display_name}
                estimatedFinishLabel={
                  featuredJob.estimated_pickup_at
                    ? formatManilaTime(featuredJob.estimated_pickup_at)
                    : null
                }
                washingStartedAt={featuredJob.in_progress_at}
                durationMinutes={featuredJob.total_duration_minutes}
                estimatedPickupAt={featuredJob.estimated_pickup_at}
                timestamps={featuredJobEvents}
              />
            </div>

            <div className="lg:col-span-5 space-y-4">
              {featuredJob.is_paid && (
                <div className="rounded-[14px] border border-hairline bg-surface p-4 space-y-2">
                  <ReceiptThanksNote />
                  {featuredJob.receipt_number && (
                    <p className="font-mono text-[13px] text-ink-muted tabular-nums">
                      Receipt {featuredJob.receipt_number}
                    </p>
                  )}
                </div>
              )}

              {featuredJob.status === 'completed' && !featuredJob.has_rated && (
                <div className="rounded-[14px] border border-hairline bg-surface p-5 space-y-4 shadow-[var(--shadow-sm)]">
                  <div>
                    <h2 className="font-display text-[18px] font-medium text-ink">
                      Rate your attendant
                    </h2>
                    <p className="text-[13px] text-ink-secondary mt-0.5">
                      {featuredJob.attendant_display_name
                        ? `How was ${featuredJob.attendant_display_name}'s wash? Shared privately with the shop owner.`
                        : 'How was the wash? Shared privately with the shop owner.'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1" role="radiogroup" aria-label="Star rating">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRatingScore(star)}
                        aria-label={`${star} stars`}
                        className="inline-flex size-11 items-center justify-center rounded-full hover:bg-raised transition-colors duration-150 cursor-pointer"
                      >
                        <Star
                          className={cn(
                            'size-6 stroke-[1.5]',
                            star <= ratingScore
                              ? 'fill-accent text-accent'
                              : 'text-ink-muted',
                          )}
                        />
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="rate-comment">Optional note</Label>
                    <Input
                      id="rate-comment"
                      maxLength={500}
                      value={ratingComment}
                      onChange={(e) => setRatingComment(e.target.value)}
                      placeholder="Spotless windshield, fast turnaround"
                    />
                  </div>

                  <Button
                    variant="primary"
                    onClick={handleSubmitRating}
                    disabled={submittingRating}
                    className="w-full"
                  >
                    {submittingRating ? 'Sending rating' : 'Submit rating'}
                  </Button>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Section 1: Active tickets */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-[22px] font-medium text-ink">Active tickets</h2>
              <span className="rounded-[6px] bg-accent-soft px-2 py-0.5 font-mono text-[12px] font-medium text-accent tabular-nums">
                {activeEntries.length}
              </span>
            </div>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {[1, 2].map((n) => (
                <div
                  key={n}
                  className="h-64 rounded-[16px] border border-hairline bg-surface animate-pulse"
                />
              ))}
            </div>
          ) : activeEntries.length === 0 ? (
            <div className="rounded-[14px] border border-hairline bg-surface p-8 text-center space-y-3">
              <Calendar className="mx-auto size-6 text-ink-muted stroke-[1.5]" />
              <p className="text-[15px] font-medium text-ink">No active wash tickets</p>
              <p className="text-[14px] text-ink-secondary">
                Reserve an open bay slot and your scannable QR ticket will appear right here.
              </p>
              <Link to="/bookings/new" className="inline-block pt-1">
                <Button variant="primary">Book a wash</Button>
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 items-start">
              {activeEntries.map(({ booking, vehicle, lines, ticket, tracker }) => {
                const isWashing = tracker?.status === 'in_progress' && Boolean(tracker.in_progress_at);
                const isReady = tracker?.status === 'ready_for_pickup';
                return (
                  <SukiTicket
                    key={booking.booking_id}
                    ticket={ticket}
                    variant="full"
                    readyHighlight={isReady}
                    shineActive={isWashing}
                    footer={
                      isWashing && tracker?.in_progress_at ? (
                        <LiveWashTimer
                          startedAt={tracker.in_progress_at}
                          durationMinutes={tracker.total_duration_minutes}
                          estimatedPickupAt={tracker.estimated_pickup_at}
                          variant="compact"
                          className="w-full justify-between"
                        />
                      ) : booking.status === 'confirmed' && vehicle ? (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            className="min-h-[42px] sm:min-h-0 flex-1 sm:flex-none rounded-full px-4"
                            onClick={() => {
                              setRescheduleTarget({
                                booking,
                                vehicle,
                                serviceIds: lines.map((l) => l.service_id),
                              });
                              setReschedDate(getManilaDateString(1));
                              setReschedSlot('');
                            }}
                          >
                            Reschedule
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-[42px] sm:min-h-0 flex-1 sm:flex-none rounded-full px-4"
                            onClick={() => {
                              setCancelTarget(booking);
                              setCancelReason('');
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : undefined
                    }
                  />
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Completed tickets */}
        <section className="space-y-4 border-t border-hairline pt-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-[22px] font-medium text-ink">Completed tickets</h2>
              <span className="rounded-[6px] bg-raised px-2 py-0.5 font-mono text-[12px] font-medium text-ink-secondary tabular-nums">
                {completedEntries.length}
              </span>
            </div>

            {completedEntries.length > 0 && (
              <div className="inline-flex rounded-full border border-hairline bg-surface p-1 text-[12px] shadow-[var(--shadow-sm)]">
                {(
                  [
                    ['all', 'All'],
                    ['completed', 'Released'],
                    ['cancelled', 'Cancelled'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCompletedFilter(key)}
                    className={cn(
                      'rounded-full px-3 py-1 font-medium cursor-pointer transition-colors duration-150',
                      completedFilter === key
                        ? 'bg-accent text-accent-foreground'
                        : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filteredCompleted.length === 0 ? (
            <div className="rounded-[14px] border border-hairline bg-surface/70 px-6 py-7 text-center space-y-1.5">
              <CheckCircle2 className="mx-auto size-5 text-ink-muted stroke-[1.5]" />
              <p className="text-[14px] text-ink-secondary">
                {completedEntries.length === 0
                  ? 'Finished washes and past tickets will move here automatically once released.'
                  : 'No tickets match this filter.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 items-start">
              {filteredCompleted.map(({ booking, ticket, tracker }) => (
                <SukiTicket
                  key={booking.booking_id}
                  ticket={ticket}
                  variant="full"
                  className="opacity-90"
                  footer={
                    tracker?.receipt_number ? (
                      <div className="flex items-center justify-between text-[12px] text-ink-muted">
                        <span>Receipt {tracker.receipt_number}</span>
                        {tracker.has_rated && <span className="text-positive">Rated</span>}
                      </div>
                    ) : undefined
                  }
                />
              ))}
            </div>
          )}
        </section>
      </main>
      </div>

      {/* Reschedule dialog */}
      <Dialog
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title="Reschedule booking"
        description={
          rescheduleTarget
            ? `Pick a new open bay slot for ${rescheduleTarget.booking.booking_code}.`
            : undefined
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="resched-date">New date</Label>
            <Input
              id="resched-date"
              type="date"
              min={getManilaDateString(0)}
              value={reschedDate}
              onChange={(e) => {
                setReschedDate(e.target.value);
                setReschedSlot('');
              }}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Available times</Label>
            {loadingReschedSlots ? (
              <p className="flex items-center gap-2 text-[13px] text-ink-muted py-2">
                <Loader2 className="size-3.5 animate-spin stroke-[1.5]" />
                Loading slots
              </p>
            ) : reschedSlots.length === 0 ? (
              <p className="text-[13px] text-ink-secondary">No open slots on this date.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                {reschedSlots.map((slot) => (
                  <button
                    key={slot.starts_at}
                    type="button"
                    onClick={() => setReschedSlot(slot.starts_at)}
                    className={cn(
                      'min-h-[44px] sm:min-h-0 rounded-[12px] border px-3 py-2 text-left font-mono text-[13px] sm:text-[12px] cursor-pointer',
                      reschedSlot === slot.starts_at
                        ? 'border-accent bg-accent text-accent-foreground'
                        : 'border-hairline bg-page text-ink hover:border-border-strong',
                    )}
                  >
                    {formatManilaTime(slot.starts_at)}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="resched-reason">Reason (optional)</Label>
            <Input
              id="resched-reason"
              value={reschedReason}
              onChange={(e) => setReschedReason(e.target.value)}
              placeholder="Stuck in traffic, moving to afternoon"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRescheduleTarget(null)}>
              Keep current time
            </Button>
            <Button
              variant="primary"
              disabled={!reschedSlot || rescheduling}
              onClick={handleReschedule}
            >
              {rescheduling ? 'Moving slot' : 'Save new time'}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Cancel dialog */}
      <Dialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel booking"
        description={
          cancelTarget
            ? `Release the bay slot for ${cancelTarget.booking_code}. A short reason is required.`
            : undefined
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cancel-reason">Reason for cancelling</Label>
            <Input
              id="cancel-reason"
              required
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Change of plans"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCancelTarget(null)}>
              Keep booking
            </Button>
            <Button
              variant="destructive"
              disabled={!cancelReason.trim() || cancelling}
              onClick={handleCancel}
            >
              {cancelling ? 'Cancelling' : 'Cancel booking'}
            </Button>
          </div>
        </div>
      </Dialog>
    </PublicShell>
  );
}
