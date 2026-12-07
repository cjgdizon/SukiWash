import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, Droplets, Loader2, Play, RefreshCw } from 'lucide-react';
import { LiveWashTimer } from '@/components/suki/live-wash-timer';
import { StaffShell } from '@/components/suki/staff-shell';
import { SukiTicket, type SukiTicketData } from '@/components/suki/suki-ticket';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useCatalog } from '@/hooks/use-catalog';
import { useRealtimeSync } from '@/hooks/use-realtime-sync';
import { requireSupabase, splitInclusions } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';
import { formatManilaTime } from '@/lib/format';
import type { BayAllocationRow, EventRow, JobLineRow, JobRow, VehicleRow } from '@/lib/types';
import { cn } from '@/lib/utils';

export function AttendantHomePage() {
  const { user } = useAuth();
  const { data: catalog } = useCatalog();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [checkedByJob, setCheckedByJob] = useState<Record<string, Record<number, boolean>>>({});
  const [advancing, setAdvancing] = useState(false);

  // Instant updates when cashier assigns or releases a job
  useRealtimeSync('attendant-jobs-realtime', [['attendant-jobs']], Boolean(user));

  const {
    data,
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['attendant-jobs', user?.id],
    enabled: Boolean(user),
    refetchInterval: 10_000,
    queryFn: async () => {
      const client = requireSupabase();
      const [jobsRes, linesRes, vehRes, allocsRes, eventsRes] = await Promise.all([
        client
          .from('jobs')
          .select('*')
          .neq('status', 'completed')
          .order('arrived_at', { ascending: true }),
        client.from('job_lines').select('*'),
        client.from('vehicles').select('*'),
        client.from('bay_allocations').select('*'),
        client
          .from('events')
          .select('event_id, job_id, event_type, occurred_at')
          .eq('event_type', 'in_progress')
          .order('occurred_at', { ascending: false }),
      ]);
      if (jobsRes.error) throw jobsRes.error;
      return {
        jobs: (jobsRes.data ?? []) as JobRow[],
        lines: (linesRes.data ?? []) as JobLineRow[],
        vehicles: (vehRes.data ?? []) as VehicleRow[],
        allocs: (allocsRes.data ?? []) as BayAllocationRow[],
        washEvents: (eventsRes.data ?? []) as Pick<EventRow, 'event_id' | 'job_id' | 'event_type' | 'occurred_at'>[],
      };
    },
  });

  const bayMap = useMemo(
    () => new Map((catalog?.bays ?? []).map((b) => [b.bay_id, b.name])),
    [catalog],
  );
  const typeMap = useMemo(
    () => new Map((catalog?.vehicleTypes ?? []).map((vt) => [vt.vehicle_type_id, vt.name])),
    [catalog],
  );
  const serviceMap = useMemo(
    () => new Map((catalog?.services ?? []).map((s) => [s.service_id, s])),
    [catalog],
  );
  const vehicleMap = useMemo(
    () => new Map((data?.vehicles ?? []).map((v) => [v.vehicle_id, v])),
    [data],
  );

  const activeJob = data?.jobs[0] ?? null;

  const toggleStep = (jobId: string, index: number) => {
    setCheckedByJob((prev) => ({
      ...prev,
      [jobId]: {
        ...(prev[jobId] ?? {}),
        [index]: !prev[jobId]?.[index],
      },
    }));
  };

  const handleAdvance = async (job: JobRow, target: 'in_progress' | 'ready_for_pickup') => {
    setAdvancing(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('advance_job_status', {
        p_job_id: job.job_id,
        p_target_status: target,
      });
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ['attendant-jobs'] });
      pushToast({
        title: target === 'in_progress' ? 'Wash started' : 'Marked ready for pickup',
        description:
          target === 'ready_for_pickup'
            ? 'Customer pickup alert queued and counter notified.'
            : 'Live wash countdown started on your card and customer tracker.',
        tone: 'positive',
      });
    } catch (err) {
      pushToast({
        title: 'Could not update status',
        description: formatRpcError(err),
        tone: 'negative',
      });
    } finally {
      setAdvancing(false);
    }
  };

  return (
    <StaffShell
      roleLabel="Attendant"
      headerRight={
        <Button
          variant="ghost"
          size="icon"
          onClick={() => void refetch()}
          aria-label="Refresh assigned job"
          title="Refresh assigned job"
        >
          <RefreshCw className={cn(isFetching && 'animate-spin')} />
        </Button>
      }
    >
      <main className="mx-auto max-w-[480px] px-4 py-6 sm:py-8 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-ink">
            Assigned bay job
          </h1>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-positive-soft px-3 py-1 text-[12px] font-medium text-positive">
            <span className="size-1.5 rounded-full bg-positive" />
            Live sync
          </span>
        </div>

        {isLoading ? (
          <div className="h-96 rounded-[22px] border border-hairline bg-surface animate-pulse" />
        ) : !activeJob ? (
          <div className="rounded-[22px] border border-hairline bg-surface p-8 text-center space-y-3 shadow-[var(--shadow-sm)]">
            <Droplets className="mx-auto size-7 text-ink-muted stroke-[1.5]" />
            <h2 className="font-display text-[20px] font-medium text-ink">
              No vehicle assigned right now
            </h2>
            <p className="text-[14px] text-ink-secondary">
              Once the cashier assigns your next car, its plate, bay, and wash checklist will appear
              here immediately.
            </p>
            <Button variant="secondary" onClick={() => void refetch()}>
              Check again
            </Button>
          </div>
        ) : (
          (() => {
            const vehicle = vehicleMap.get(activeJob.vehicle_id);
            const lines = (data?.lines ?? []).filter((l) => l.job_id === activeJob.job_id);
            const alloc = (data?.allocs ?? []).find(
              (a) =>
                (activeJob.booking_id && a.booking_id === activeJob.booking_id) ||
                a.walkin_job_id === activeJob.job_id,
            );
            const totalPhp = lines.reduce((sum, l) => sum + Number(l.price), 0);
            const totalDuration = lines.reduce((sum, l) => sum + l.duration_minutes, 0);
            const washStartedAt = (data?.washEvents ?? []).find(
              (ev) => ev.job_id === activeJob.job_id,
            )?.occurred_at;

            const checklist: string[] = [];
            for (const l of lines) {
              const svc = serviceMap.get(l.service_id);
              if (svc) {
                checklist.push(...splitInclusions(svc.inclusions));
              } else {
                checklist.push(l.service_name);
              }
            }

            const ticket: SukiTicketData = {
              bookingCode: activeJob.booking_id
                ? `JOB-${activeJob.job_id.slice(0, 6).toUpperCase()}`
                : `WLK-${activeJob.job_id.slice(0, 4).toUpperCase()}`,
              status: activeJob.status,
              plateNumber: vehicle?.plate_number ?? 'PLATE',
              vehicleModel: vehicle?.model ?? 'Assigned vehicle',
              vehicleType: vehicle ? typeMap.get(vehicle.vehicle_type_id) : undefined,
              packageName: lines[0]?.service_name ?? 'Wash package',
              addons: lines.slice(1).map((l) => l.service_name),
              inclusions: checklist,
              bayName: alloc ? bayMap.get(alloc.bay_id) ?? 'Assigned bay' : 'Assigned bay',
              slotLabel: `Arrived ${formatManilaTime(activeJob.arrived_at)}`,
              durationMinutes: totalDuration || undefined,
              totalPhp,
            };

            return (
              <SukiTicket
                ticket={ticket}
                variant="attendant"
                checkedInclusions={checkedByJob[activeJob.job_id]}
                onToggleInclusion={(idx) => toggleStep(activeJob.job_id, idx)}
                liveTimer={
                  activeJob.status === 'in_progress' && washStartedAt ? (
                    <LiveWashTimer
                      startedAt={washStartedAt}
                      durationMinutes={totalDuration || 35}
                      variant="ring"
                    />
                  ) : undefined
                }
                footer={
                  activeJob.status === 'waiting' ? (
                    <Button
                      variant="primary"
                      size="touch"
                      className="w-full rounded-full"
                      disabled={advancing}
                      onClick={() => void handleAdvance(activeJob, 'in_progress')}
                    >
                      {advancing ? (
                        <>
                          <Loader2 className="animate-spin" />
                          Starting wash
                        </>
                      ) : (
                        <>
                          <Play />
                          Start wash
                        </>
                      )}
                    </Button>
                  ) : activeJob.status === 'in_progress' ? (
                    <Button
                      variant="primary"
                      size="touch"
                      className="w-full rounded-full"
                      disabled={advancing}
                      onClick={() => void handleAdvance(activeJob, 'ready_for_pickup')}
                    >
                      {advancing ? (
                        <>
                          <Loader2 className="animate-spin" />
                          Updating status
                        </>
                      ) : (
                        <>
                          <Check />
                          Mark ready for pickup
                        </>
                      )}
                    </Button>
                  ) : (
                    <div className="flex items-center gap-2.5 rounded-[10px] bg-positive-soft px-3.5 py-3 text-[14px] text-positive">
                      <CheckCircle2 className="size-5 shrink-0 stroke-[1.5]" />
                      <span>
                        Ready at the counter. Waiting for the cashier to collect payment and release
                        the vehicle.
                      </span>
                    </div>
                  )
                }
              />
            );
          })()
        )}
      </main>
    </StaffShell>
  );
}
