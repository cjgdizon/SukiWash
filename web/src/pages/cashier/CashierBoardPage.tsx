import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  LayoutGrid,
  Loader2,
  Minus,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { LiveWashTimer } from '@/components/suki/live-wash-timer';
import { PlateBadge } from '@/components/suki/plate-badge';
import { QrScannerModal } from '@/components/suki/qr-scanner-modal';
import { StaffShell } from '@/components/suki/staff-shell';
import { StatusChip } from '@/components/suki/status-chip';
import { SukiTicket, type SukiTicketData } from '@/components/suki/suki-ticket';
import { AnimatedListItem } from '@/components/ui/animated-list';
import { AnimatePresence } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { useCatalog } from '@/hooks/use-catalog';
import { useRealtimeSync } from '@/hooks/use-realtime-sync';
import {
  dispatchNotificationEvent,
  getManilaDateString,
  requireSupabase,
  validateEmailDeliverable,
} from '@/lib/api';
import { formatRpcError } from '@/lib/errors';
import { formatDuration, formatManilaShortDate, formatManilaTime, formatPhp } from '@/lib/format';
import { formatFullName, validateNamePart, validateRealEmail } from '@/lib/validation';
import type {
  AccountRow,
  AssignmentRow,
  BayAllocationRow,
  BookingLineRow,
  BookingRow,
  CashierDailySummary,
  CustomerRow,
  EventRow,
  JobLineRow,
  JobRow,
  PaymentMethodRow,
  PaymentRow,
  ReceiptRow,
  StockItemRow,
  StockMovementRow,
  VehicleRow,
  WalkinBayGap,
} from '@/lib/types';
import { cn } from '@/lib/utils';

type SelectionKey =
  | { kind: 'booking'; id: string }
  | { kind: 'job'; id: string }
  | null;

type CashierView = 'board' | 'supplies';
type LaneKey = 'arriving' | 'waiting' | 'in_progress' | 'ready_for_pickup' | 'completed';
type StageFilter = 'all_active' | LaneKey;

const LANES: Array<{ key: LaneKey; label: string; hint: string; dotClass: string }> = [
  { key: 'arriving', label: 'Arriving', hint: 'Confirmed bookings awaiting counter check-in', dotClass: 'bg-ink-muted' },
  { key: 'waiting', label: 'Waiting', hint: 'Checked in and waiting for bay or attendant', dotClass: 'bg-warning' },
  { key: 'in_progress', label: 'Washing', hint: 'Currently in the bay with live timer', dotClass: 'bg-accent' },
  { key: 'ready_for_pickup', label: 'Ready', hint: 'Collect payment and confirm handover', dotClass: 'bg-positive' },
  { key: 'completed', label: 'Released', hint: 'Paid and handed over today', dotClass: 'bg-positive' },
];

export function CashierBoardPage() {
  const { data: catalog } = useCatalog();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const todayManila = getManilaDateString(0);
  useRealtimeSync('cashier-board-realtime', [['cashier-board']], true);
  const [view, setView] = useState<CashierView>('board');
  const [selected, setSelected] = useState<SelectionKey>(null);
  const [stageFilter, setStageFilter] = useState<StageFilter>('all_active');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);

  // Action states inside visit panel
  const [assignAttendantId, setAssignAttendantId] = useState('');
  const [assignBayId, setAssignBayId] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [panelError, setPanelError] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [handoverConfirmed, setHandoverConfirmed] = useState(false);
  const [supplyDrafts, setSupplyDrafts] = useState<Record<string, number>>({});
  const [suppliesTargetJobId, setSuppliesTargetJobId] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Walk-in form state
  const [walkinSurname, setWalkinSurname] = useState('');
  const [walkinFirstName, setWalkinFirstName] = useState('');
  const [walkinPhone, setWalkinPhone] = useState('');
  const [walkinEmail, setWalkinEmail] = useState('');
  const [walkinPlate, setWalkinPlate] = useState('');
  const [walkinModel, setWalkinModel] = useState('');
  const [walkinTypeId, setWalkinTypeId] = useState('');
  const [walkinServiceIds, setWalkinServiceIds] = useState<string[]>([]);
  const [walkinBayId, setWalkinBayId] = useState('');
  const [walkinGaps, setWalkinGaps] = useState<WalkinBayGap[]>([]);
  const [checkingGaps, setCheckingGaps] = useState(false);

  // Poll operational board every 10 seconds + on focus
  const {
    data: board,
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['cashier-board', todayManila],
    refetchInterval: 10_000,
    queryFn: async () => {
      const client = requireSupabase();
      const [
        bookingsRes,
        bookingLinesRes,
        jobsRes,
        jobLinesRes,
        allocsRes,
        assignsRes,
        customersRes,
        vehiclesRes,
        staffRes,
        methodsRes,
        paymentsRes,
        receiptsRes,
        summaryRes,
        stockItemsRes,
        stockMovementsRes,
        washEventsRes,
      ] = await Promise.all([
        client
          .from('bookings')
          .select('*')
          .in('status', ['confirmed'])
          .order('created_at', { ascending: false })
          .limit(80),
        client.from('booking_lines').select('*'),
        client.from('jobs').select('*').order('arrived_at', { ascending: false }).limit(80),
        client.from('job_lines').select('*'),
        client.from('bay_allocations').select('*'),
        client.from('assignments').select('*').order('assigned_at', { ascending: false }).limit(150),
        client.from('customers').select('*'),
        client.from('vehicles').select('*'),
        client
          .from('accounts')
          .select('*')
          .eq('role', 'attendant')
          .eq('is_active', true)
          .order('display_name'),
        client.from('payment_methods').select('*').eq('is_active', true).order('name'),
        client.from('payments').select('*'),
        client.from('receipts').select('*'),
        client.rpc('get_cashier_daily_summary', { p_business_date: todayManila }),
        client.from('stock_items').select('*').eq('is_active', true).order('name'),
        client
          .from('stock_movements')
          .select('*')
          .eq('kind', 'usage')
          .order('created_at', { ascending: false })
          .limit(100),
        client
          .from('events')
          .select('event_id, job_id, event_type, occurred_at')
          .eq('event_type', 'in_progress')
          .order('occurred_at', { ascending: false })
          .limit(100),
      ]);

      if (jobsRes.error) throw jobsRes.error;

      return {
        bookings: (bookingsRes.data ?? []) as BookingRow[],
        bookingLines: (bookingLinesRes.data ?? []) as BookingLineRow[],
        jobs: (jobsRes.data ?? []) as JobRow[],
        jobLines: (jobLinesRes.data ?? []) as JobLineRow[],
        allocs: (allocsRes.data ?? []) as BayAllocationRow[],
        assignments: (assignsRes.data ?? []) as AssignmentRow[],
        customers: (customersRes.data ?? []) as CustomerRow[],
        vehicles: (vehiclesRes.data ?? []) as VehicleRow[],
        attendants: (staffRes.data ?? []) as AccountRow[],
        paymentMethods: (methodsRes.data ?? []) as PaymentMethodRow[],
        payments: (paymentsRes.data ?? []) as PaymentRow[],
        receipts: (receiptsRes.data ?? []) as ReceiptRow[],
        dailySummary: (summaryRes.data ?? null) as CashierDailySummary | null,
        stockItems: (stockItemsRes.data ?? []) as StockItemRow[],
        stockMovements: (stockMovementsRes.data ?? []) as StockMovementRow[],
        washEvents: (washEventsRes.data ?? []) as Pick<EventRow, 'event_id' | 'job_id' | 'event_type' | 'occurred_at'>[],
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
  const customerMap = useMemo(
    () => new Map((board?.customers ?? []).map((c) => [c.customer_id, c])),
    [board],
  );
  const vehicleMap = useMemo(
    () => new Map((board?.vehicles ?? []).map((v) => [v.vehicle_id, v])),
    [board],
  );
  const attendantMap = useMemo(
    () => new Map((board?.attendants ?? []).map((a) => [a.account_id, a])),
    [board],
  );
  const stockItemMap = useMemo(
    () => new Map((board?.stockItems ?? []).map((i) => [i.item_id, i])),
    [board],
  );

  const activeAssignmentByJob = useMemo(() => {
    const map = new Map<string, AssignmentRow>();
    for (const a of board?.assignments ?? []) {
      if (!a.released_at) map.set(a.job_id, a);
    }
    return map;
  }, [board]);

  const busyAttendantJobMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of board?.assignments ?? []) {
      if (!a.released_at) map.set(a.attendant_id, a.job_id);
    }
    return map;
  }, [board]);

  const allocByBooking = useMemo(
    () =>
      new Map(
        (board?.allocs ?? []).filter((a) => a.booking_id).map((a) => [a.booking_id as string, a]),
      ),
    [board],
  );
  const allocByWalkin = useMemo(
    () =>
      new Map(
        (board?.allocs ?? [])
          .filter((a) => a.walkin_job_id)
          .map((a) => [a.walkin_job_id as string, a]),
      ),
    [board],
  );
  const paymentByJob = useMemo(
    () => new Map((board?.payments ?? []).map((p) => [p.job_id, p])),
    [board],
  );
  const receiptByPayment = useMemo(
    () => new Map((board?.receipts ?? []).map((r) => [r.payment_id, r])),
    [board],
  );
  const washStartByJob = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of board?.washEvents ?? []) {
      if (ev.job_id && !map.has(ev.job_id)) {
        map.set(ev.job_id, ev.occurred_at);
      }
    }
    return map;
  }, [board]);

  const openJobs = useMemo(
    () => (board?.jobs ?? []).filter((j) => j.status !== 'completed'),
    [board],
  );

  const invalidateBoard = async () => {
    await queryClient.invalidateQueries({ queryKey: ['cashier-board'] });
  };

  const laneItems = useMemo(() => {
    const arriving = (board?.bookings ?? []).map((b) => {
      const v = vehicleMap.get(b.vehicle_id);
      const c = customerMap.get(b.customer_id);
      const alloc = allocByBooking.get(b.booking_id);
      const lines = (board?.bookingLines ?? []).filter((l) => l.booking_id === b.booking_id);
      const total = lines.reduce((s, l) => s + Number(l.price), 0);
      const ticket: SukiTicketData = {
        bookingCode: b.booking_code,
        status: b.status,
        plateNumber: v?.plate_number ?? 'PLATE',
        vehicleModel: v?.model ?? 'Vehicle',
        customerName: c?.full_name,
        packageName: lines[0]?.service_name ?? 'Booked wash',
        bayName: alloc ? bayMap.get(alloc.bay_id) ?? null : null,
        slotLabel: alloc
          ? `${formatManilaShortDate(alloc.starts_at)}, ${formatManilaTime(alloc.starts_at)}`
          : undefined,
        totalPhp: total,
      };
      return { key: { kind: 'booking' as const, id: b.booking_id }, ticket, booking: b, alloc };
    });

    const jobBuckets: Record<
      'waiting' | 'in_progress' | 'ready_for_pickup' | 'completed',
      Array<{ key: { kind: 'job'; id: string }; ticket: SukiTicketData; job: JobRow }>
    > = {
      waiting: [],
      in_progress: [],
      ready_for_pickup: [],
      completed: [],
    };

    for (const j of board?.jobs ?? []) {
      const v = vehicleMap.get(j.vehicle_id);
      const c = customerMap.get(j.customer_id);
      const alloc =
        (j.booking_id ? allocByBooking.get(j.booking_id) : undefined) ?? allocByWalkin.get(j.job_id);
      const lines = (board?.jobLines ?? []).filter((l) => l.job_id === j.job_id);
      const total = lines.reduce((s, l) => s + Number(l.price), 0);
      const activeAsg = activeAssignmentByJob.get(j.job_id);
      const att = activeAsg ? attendantMap.get(activeAsg.attendant_id) : undefined;

      const ticket: SukiTicketData = {
        bookingCode: j.booking_id
          ? `JOB-${j.job_id.slice(0, 6).toUpperCase()}`
          : `WLK-${j.job_id.slice(0, 4).toUpperCase()}`,
        status: j.status,
        plateNumber: v?.plate_number ?? 'PLATE',
        vehicleModel: v?.model ?? 'Vehicle',
        customerName: c?.full_name,
        packageName: lines[0]?.service_name ?? 'Wash visit',
        bayName: alloc ? bayMap.get(alloc.bay_id) ?? null : null,
        attendantName: att?.display_name ?? null,
        totalPhp: total,
        isWalkIn: !j.booking_id,
      };

      if (j.status === 'completed') {
        const jobDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(
          new Date(j.handed_over_at ?? j.arrived_at),
        );
        if (jobDate !== todayManila) continue;
      }

      jobBuckets[j.status].push({ key: { kind: 'job', id: j.job_id }, ticket, job: j });
    }

    return { arriving, ...jobBuckets };
  }, [
    board,
    vehicleMap,
    customerMap,
    allocByBooking,
    allocByWalkin,
    activeAssignmentByJob,
    attendantMap,
    bayMap,
    todayManila,
  ]);

  const selectedBooking =
    selected?.kind === 'booking'
      ? (board?.bookings ?? []).find((b) => b.booking_id === selected.id) ?? null
      : null;

  const selectedJob =
    selected?.kind === 'job'
      ? (board?.jobs ?? []).find((j) => j.job_id === selected.id) ?? null
      : null;

  const selectJob = (jobId: string) => {
    setSelected({ kind: 'job', id: jobId });
    setPanelError(null);
    // Pre-select the first available attendant so assignment is one tap
    const currentAsg = activeAssignmentByJob.get(jobId);
    if (currentAsg) {
      setAssignAttendantId(currentAsg.attendant_id);
    } else {
      const firstAvailable = (board?.attendants ?? []).find(
        (att) => !busyAttendantJobMap.has(att.account_id),
      );
      setAssignAttendantId(firstAvailable?.account_id ?? '');
    }
    setAssignBayId('');
    setAssignReason('');
    setPaymentRef('');
    setHandoverConfirmed(false);
    setSupplyDrafts({});
  };

  const activeBayCount = useMemo(
    () => (catalog?.bays ?? []).filter((b) => b.is_active).length,
    [catalog],
  );

  const occupiedBayCount = useMemo(() => {
    const busyBayIds = new Set<string>();
    for (const j of board?.jobs ?? []) {
      if (j.status === 'completed') continue;
      const alloc =
        (j.booking_id ? allocByBooking.get(j.booking_id) : undefined) ??
        allocByWalkin.get(j.job_id);
      if (alloc?.bay_id) busyBayIds.add(alloc.bay_id);
    }
    return busyBayIds.size;
  }, [board?.jobs, allocByBooking, allocByWalkin]);

  const allBaysOccupied = activeBayCount > 0 && occupiedBayCount >= activeBayCount;

  const prevAllBaysFullRef = useRef(false);
  useEffect(() => {
    if (allBaysOccupied && !prevAllBaysFullRef.current) {
      pushToast({
        title: `All ${activeBayCount} wash bays are occupied`,
        description:
          'Maximum bay capacity reached across online bookings and walk-ins. Wait for an open bay before admitting another vehicle.',
        tone: 'negative',
      });
    }
    prevAllBaysFullRef.current = allBaysOccupied;
  }, [activeBayCount, allBaysOccupied, pushToast]);

  // Per-supply usage cap: 1 unit (e.g. 1 towel) covers `cars_per_unit` cars (default 3).
  // While cars used on the current unit is not more than the limit, disable adding more.
  const supplyLockMap = useMemo(() => {
    const map = new Map<string, { locked: boolean; carsUsed: number; limit: number }>();
    const allJobs = board?.jobs ?? [];
    const jobArrivalMap = new Map(allJobs.map((j) => [j.job_id, new Date(j.arrived_at).getTime()]));
    const usageMovs = (board?.stockMovements ?? []).filter((m) => m.kind === 'usage');

    for (const item of board?.stockItems ?? []) {
      const limit = Math.max(1, Number(item.cars_per_unit ?? 3));
      const lastUsage = usageMovs.find((m) => m.item_id === item.item_id);
      if (!lastUsage) {
        map.set(item.item_id, { locked: false, carsUsed: 0, limit });
        continue;
      }
      const anchorTs =
        (lastUsage.job_id ? jobArrivalMap.get(lastUsage.job_id) : undefined) ??
        new Date(lastUsage.created_at).getTime();
      const carsSinceIssue = allJobs.filter(
        (j) => new Date(j.arrived_at).getTime() >= anchorTs,
      ).length;
      const carsUsed = Math.max(1, carsSinceIssue);
      map.set(item.item_id, {
        locked: carsUsed <= limit,
        carsUsed,
        limit,
      });
    }
    return map;
  }, [board?.jobs, board?.stockItems, board?.stockMovements]);

  const stepAmountForUnit = (unit: string) => {
    const u = unit.toLowerCase();
    return u === 'pcs' || u === 'pc' || u === 'bottle' ? 1 : 0.1;
  };

  const adjustSupplyDraft = (item: StockItemRow, direction: -1 | 1) => {
    const lock = supplyLockMap.get(item.item_id);
    if (direction > 0 && lock?.locked) return;
    const step = stepAmountForUnit(item.unit);
    setSupplyDrafts((prev) => {
      const next = Math.max(0, Number(((prev[item.item_id] ?? 0) + direction * step).toFixed(2)));
      return { ...prev, [item.item_id]: next };
    });
  };

  const logSuppliesForJob = async (jobId: string) => {
    const usageEntries = Object.entries(supplyDrafts).filter(([, qty]) => qty > 0);
    if (usageEntries.length === 0) return;

    setBusyAction('supplies');
    setPanelError(null);
    try {
      const client = requireSupabase();
      for (const [itemId, quantity] of usageEntries) {
        const { error: stockErr } = await client.rpc('record_stock_movement', {
          p_item_id: itemId,
          p_kind: 'usage',
          p_quantity: Number(quantity.toFixed(3)),
          p_request_key: crypto.randomUUID(),
          p_job_id: jobId,
          p_reason: 'Issued to attendant by cashier',
        });
        if (stockErr) throw stockErr;
      }
      setSupplyDrafts({});
      await invalidateBoard();
      pushToast({
        title: `Issued ${usageEntries.length} supply ${usageEntries.length === 1 ? 'item' : 'items'}`,
        tone: 'positive',
      });
    } catch (err) {
      const msg = formatRpcError(err);
      setPanelError(msg);
      pushToast({ title: 'Could not log supplies', description: msg, tone: 'negative' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckinFromPanel = async (booking: BookingRow) => {
    setBusyAction('checkin');
    setPanelError(null);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('checkin_booking', {
        p_request_key: crypto.randomUUID(),
        p_qr_token: booking.qr_token,
      });
      if (error) throw error;
      await invalidateBoard();
      selectJob(data.job.job_id);
      pushToast({ title: 'Vehicle checked in', tone: 'positive' });
    } catch (err) {
      const msg = formatRpcError(err);
      setPanelError(msg);
      pushToast({ title: 'Check-in failed', description: msg, tone: 'negative' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleNoShow = async (booking: BookingRow) => {
    if (!overrideReason.trim()) {
      setPanelError('Add a short reason first.');
      return;
    }
    setBusyAction('no_show');
    setPanelError(null);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('mark_booking_no_show', {
        p_booking_id: booking.booking_id,
        p_expected_version: booking.version,
        p_reason: overrideReason.trim(),
      });
      if (error) throw error;
      void dispatchNotificationEvent(data?.event_id);
      setOverrideReason('');
      setSelected(null);
      await invalidateBoard();
      pushToast({ title: 'Marked as no-show', description: 'Bay slot released.', tone: 'default' });
    } catch (err) {
      const msg = formatRpcError(err);
      setPanelError(msg);
      pushToast({ title: 'Could not mark no-show', description: msg, tone: 'negative' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCashierCancel = async (booking: BookingRow) => {
    if (!overrideReason.trim()) {
      setPanelError('Add a short reason first.');
      return;
    }
    setBusyAction('cancel');
    setPanelError(null);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('cancel_booking', {
        p_booking_id: booking.booking_id,
        p_expected_version: booking.version,
        p_reason: overrideReason.trim(),
      });
      if (error) throw error;
      void dispatchNotificationEvent(data?.event_id);
      setOverrideReason('');
      setSelected(null);
      await invalidateBoard();
      pushToast({ title: 'Booking cancelled', tone: 'default' });
    } catch (err) {
      const msg = formatRpcError(err);
      setPanelError(msg);
      pushToast({ title: 'Could not cancel', description: msg, tone: 'negative' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAssignJob = async (job: JobRow) => {
    if (!assignAttendantId) {
      setPanelError('Select an available attendant first.');
      return;
    }
    const existingAsg = activeAssignmentByJob.get(job.job_id);
    const isReassign = Boolean(existingAsg && existingAsg.attendant_id !== assignAttendantId);
    if (isReassign && !assignReason.trim()) {
      setPanelError('Enter a short reason when switching to a different attendant.');
      return;
    }
    setBusyAction('assign');
    setPanelError(null);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('assign_job', {
        p_job_id: job.job_id,
        p_attendant_id: assignAttendantId,
        p_bay_id: assignBayId || null,
        p_reason: isReassign ? assignReason.trim() : null,
      });
      if (error) throw error;
      setAssignReason('');
      await invalidateBoard();
      pushToast({
        title: isReassign ? 'Job reassigned' : 'Attendant assigned',
        description: 'The job is now visible on the attendant phone view.',
        tone: 'positive',
      });
    } catch (err) {
      const msg = formatRpcError(err);
      setPanelError(msg);
      pushToast({ title: 'Assignment failed', description: msg, tone: 'negative' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecordSuppliesAndPayment = async (job: JobRow, exactAmount: number) => {
    const chosenMethod = paymentMethodId || board?.paymentMethods[0]?.method_id;
    if (!chosenMethod) {
      setPanelError('No active payment method configured.');
      return;
    }
    setBusyAction('payment');
    setPanelError(null);
    try {
      const client = requireSupabase();

      const usageEntries = Object.entries(supplyDrafts).filter(([, qty]) => qty > 0);
      for (const [itemId, quantity] of usageEntries) {
        const { error: stockErr } = await client.rpc('record_stock_movement', {
          p_item_id: itemId,
          p_kind: 'usage',
          p_quantity: Number(quantity.toFixed(3)),
          p_request_key: crypto.randomUUID(),
          p_job_id: job.job_id,
          p_reason: 'Counter usage log at payment',
        });
        if (stockErr) throw stockErr;
      }

      const { data, error: payErr } = await client.rpc('record_payment', {
        p_job_id: job.job_id,
        p_method_id: chosenMethod,
        p_amount: exactAmount,
        p_request_key: crypto.randomUUID(),
        p_external_reference: paymentRef.trim() || null,
      });
      if (payErr) throw payErr;

      void dispatchNotificationEvent(data?.event_id);
      setSupplyDrafts({});
      setPaymentRef('');
      await invalidateBoard();
      pushToast({
        title: `Payment recorded (${data.receipt.receipt_number})`,
        description: 'Email receipt sent. Confirm handover to release the vehicle.',
        tone: 'positive',
      });
    } catch (err) {
      const msg = formatRpcError(err);
      setPanelError(msg);
      pushToast({ title: 'Payment failed', description: msg, tone: 'negative' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCompleteJob = async (job: JobRow) => {
    if (!handoverConfirmed) return;
    setBusyAction('complete');
    setPanelError(null);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('complete_job', {
        p_job_id: job.job_id,
        p_handover_confirmed: true,
      });
      if (error) throw error;
      setHandoverConfirmed(false);
      await invalidateBoard();
      pushToast({
        title: 'Vehicle released',
        description: 'Bay and attendant are now open.',
        tone: 'positive',
      });
    } catch (err) {
      const msg = formatRpcError(err);
      setPanelError(msg);
      pushToast({ title: 'Could not complete handover', description: msg, tone: 'negative' });
    } finally {
      setBusyAction(null);
    }
  };

  // Walk-in helpers
  const activeVehicleTypes = (catalog?.vehicleTypes ?? []).filter((vt) => vt.is_active);
  const chosenWalkinTypeId = walkinTypeId || activeVehicleTypes[0]?.vehicle_type_id || '';
  const walkinServicesForType = useMemo(() => {
    if (!catalog || !chosenWalkinTypeId) return [];
    return catalog.services
      .filter((s) => s.is_active)
      .map((service) => ({
        service,
        rate: catalog.prices.find(
          (p) => p.service_id === service.service_id && p.vehicle_type_id === chosenWalkinTypeId,
        ),
      }))
      .filter((x) => Boolean(x.rate));
  }, [catalog, chosenWalkinTypeId]);

  const checkWalkinGaps = async (svcIds: string[], typeId: string) => {
    if (!typeId || svcIds.length === 0) {
      setWalkinGaps([]);
      return;
    }
    setCheckingGaps(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('get_walkin_bay_gaps', {
        p_vehicle_type_id: typeId,
        p_service_ids: svcIds,
        p_starts_at: new Date().toISOString(),
      });
      if (error) throw error;
      const rows = (data ?? []) as WalkinBayGap[];
      setWalkinGaps(rows);
      const firstOpen = rows.find((g) => g.is_feasible);
      setWalkinBayId(firstOpen?.bay_id ?? '');
    } catch (err) {
      pushToast({ title: 'Could not check bay gaps', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setCheckingGaps(false);
    }
  };

  const toggleWalkinService = (serviceId: string) => {
    const next = walkinServiceIds.includes(serviceId)
      ? walkinServiceIds.filter((id) => id !== serviceId)
      : [...walkinServiceIds, serviceId];
    setWalkinServiceIds(next);
    void checkWalkinGaps(next, chosenWalkinTypeId);
  };

  const handleCreateWalkin = async () => {
    if (
      !walkinSurname.trim() ||
      !walkinFirstName.trim() ||
      !walkinPlate.trim() ||
      !walkinModel.trim() ||
      !chosenWalkinTypeId ||
      walkinServiceIds.length === 0 ||
      !walkinBayId
    ) {
      return;
    }

    const surnameErr = validateNamePart(walkinSurname, 'Surname');
    if (surnameErr) {
      pushToast({ title: 'Invalid surname', description: surnameErr, tone: 'negative' });
      return;
    }
    const firstNameErr = validateNamePart(walkinFirstName, 'First name');
    if (firstNameErr) {
      pushToast({ title: 'Invalid first name', description: firstNameErr, tone: 'negative' });
      return;
    }

    let normalizedEmail: string | null = null;
    if (walkinEmail.trim()) {
      const emailCheck = validateRealEmail(walkinEmail);
      if (!emailCheck.ok) {
        pushToast({ title: 'Invalid email', description: emailCheck.error, tone: 'negative' });
        return;
      }
      normalizedEmail = emailCheck.normalized;
    }

    setBusyAction('walkin');
    try {
      if (normalizedEmail) {
        const emailDeliverable = await validateEmailDeliverable(normalizedEmail);
        if (!emailDeliverable.valid) {
          pushToast({ title: 'Invalid email', description: emailDeliverable.error, tone: 'negative' });
          return;
        }
        normalizedEmail = emailDeliverable.normalized;
      }

      const client = requireSupabase();
      const { data: custRes, error: custErr } = await client.rpc('register_walkin_customer', {
        p_full_name: formatFullName(walkinSurname, walkinFirstName),
        p_phone: walkinPhone.trim() || null,
        p_email: normalizedEmail,
        p_surname: walkinSurname.trim(),
        p_first_name: walkinFirstName.trim(),
      });
      if (custErr) throw custErr;
      const customerId = custRes.customer.customer_id as string;

      const { data: vehRes, error: vehErr } = await client.rpc('save_customer_vehicle', {
        p_plate_number: walkinPlate.trim().toUpperCase(),
        p_model: walkinModel.trim(),
        p_vehicle_type_id: chosenWalkinTypeId,
        p_customer_id: customerId,
      });
      if (vehErr) throw vehErr;
      const vehicleId = vehRes.vehicle.vehicle_id as string;

      const { data: jobRes, error: jobErr } = await client.rpc('create_walkin_job', {
        p_customer_id: customerId,
        p_vehicle_id: vehicleId,
        p_service_ids: walkinServiceIds,
        p_request_key: crypto.randomUUID(),
        p_bay_id: walkinBayId,
        p_starts_at: new Date().toISOString(),
      });
      if (jobErr) throw jobErr;

      setWalkinOpen(false);
      setWalkinSurname('');
      setWalkinFirstName('');
      setWalkinPhone('');
      setWalkinEmail('');
      setWalkinPlate('');
      setWalkinModel('');
      setWalkinServiceIds([]);
      setWalkinGaps([]);
      setView('board');
      await invalidateBoard();
      selectJob(jobRes.job.job_id);
      pushToast({
        title: 'Walk-in admitted',
        description: 'Pick an attendant on the right to start the wash.',
        tone: 'positive',
      });
    } catch (err) {
      pushToast({ title: 'Walk-in failed', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setBusyAction(null);
    }
  };

  const summary = board?.dailySummary;
  const lowStockCount = (board?.stockItems ?? []).filter(
    (item) => Number(item.on_hand) <= Number(item.reorder_level),
  ).length;
  const activeSuppliesJobId = suppliesTargetJobId || openJobs[0]?.job_id || '';
  const pendingDraftCount = Object.values(supplyDrafts).filter((q) => q > 0).length;

  return (
    <StaffShell
      roleLabel="Cashier"
      headerRight={
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-full border border-hairline bg-surface p-1 shadow-[var(--shadow-sm)]">
            <button
              type="button"
              onClick={() => setView('board')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium cursor-pointer transition-colors duration-150',
                view === 'board'
                  ? 'bg-accent text-accent-foreground'
                  : 'text-ink-secondary hover:text-ink',
              )}
            >
              <LayoutGrid className="size-3.5 stroke-[1.5]" />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setView('supplies')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium cursor-pointer transition-colors duration-150',
                view === 'supplies'
                  ? 'bg-accent text-accent-foreground'
                  : 'text-ink-secondary hover:text-ink',
              )}
            >
              <Boxes className="size-3.5 stroke-[1.5]" />
              <span>Supplies</span>
              {lowStockCount > 0 && (
                <span className="rounded-full bg-warning-soft px-1.5 text-[11px] font-mono text-warning">
                  {lowStockCount}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSummaryOpen(true)}
            className="hidden xl:inline-flex h-9 items-center gap-2 rounded-full border border-hairline bg-surface px-3.5 text-[13px] hover:bg-raised cursor-pointer transition-colors duration-150"
          >
            <Receipt className="size-3.5 text-ink-muted stroke-[1.5]" />
            <span className="font-mono font-medium text-ink tabular-nums">
              {formatPhp(summary?.paid_sales ?? 0)}
            </span>
            <span className="text-ink-muted">·</span>
            <span className="text-ink-secondary tabular-nums">
              {summary?.completed_washes ?? 0} released
            </span>
          </button>

          <Button variant="secondary" size="sm" className="rounded-full h-9 px-3.5" onClick={() => setWalkinOpen(true)}>
            <UserPlus />
            <span className="hidden sm:inline">Walk-in</span>
          </Button>
          <Button variant="primary" size="sm" className="rounded-full h-9 px-3.5" onClick={() => setScannerOpen(true)}>
            <QrCode />
            <span>Scan</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            onClick={() => void refetch()}
            aria-label="Refresh board"
            title="Refresh board"
          >
            <RefreshCw className={cn(isFetching && 'animate-spin')} />
          </Button>
        </div>
      }
    >
      {view === 'supplies' ? (
        /* DEDICATED CASHIER SUPPLIES INVENTORY VIEW */
        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <h1 className="font-display text-[28px] font-medium tracking-[-0.02em] text-ink">
                Bay supplies inventory
              </h1>
              <p className="text-[14px] text-ink-secondary">
                All products attendants use per wash. Issue supplies directly to an active vehicle
                visit so on-hand counts stay accurate.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setView('board')}>
              Back to wash board
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            {/* Supplies stock list + steppers */}
            <div className="lg:col-span-8 rounded-[14px] border border-hairline bg-surface overflow-hidden shadow-[var(--shadow-sm)]">
              <div className="border-b border-hairline px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-page/60">
                <div className="flex items-center gap-2 text-[14px]">
                  <span className="font-medium text-ink">Active job for usage:</span>
                  {openJobs.length === 0 ? (
                    <span className="text-ink-muted">No active vehicles on the floor</span>
                  ) : (
                    <select
                      value={activeSuppliesJobId}
                      onChange={(e) => setSuppliesTargetJobId(e.target.value)}
                      className="h-8 rounded-[7px] border border-hairline bg-surface px-2.5 text-[13px] font-mono text-ink"
                    >
                      {openJobs.map((j) => {
                        const v = vehicleMap.get(j.vehicle_id);
                        return (
                          <option key={j.job_id} value={j.job_id}>
                            {v?.plate_number ?? 'PLATE'} · {v?.model ?? 'Vehicle'} ({j.status.replace(/_/g, ' ')})
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  disabled={!activeSuppliesJobId || pendingDraftCount === 0 || busyAction === 'supplies'}
                  onClick={() => void logSuppliesForJob(activeSuppliesJobId)}
                >
                  {busyAction === 'supplies' ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Issuing
                    </>
                  ) : (
                    `Issue selected (${pendingDraftCount})`
                  )}
                </Button>
              </div>

              <div className="divide-y divide-hairline">
                {(board?.stockItems ?? []).length === 0 ? (
                  <p className="p-6 text-[14px] text-ink-muted">
                    No active cleaning supplies found. Ask the owner to add items in Inventory.
                  </p>
                ) : (
                  (board?.stockItems ?? []).map((item) => {
                    const isLow = Number(item.on_hand) <= Number(item.reorder_level);
                    const qty = supplyDrafts[item.item_id] ?? 0;
                    const step = stepAmountForUnit(item.unit);
                    const lock = supplyLockMap.get(item.item_id);
                    const isLocked = Boolean(lock?.locked);

                    return (
                      <div
                        key={item.item_id}
                        className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-[14px] font-medium text-ink">{item.name}</p>
                            {isLow && (
                              <span className="inline-flex items-center gap-1 rounded-[5px] bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">
                                <AlertTriangle className="size-3 stroke-[1.5]" />
                                Low stock
                              </span>
                            )}
                            {isLocked && lock && (
                              <span className="inline-flex items-center rounded-[5px] bg-raised px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                                In use: {lock.carsUsed}/{lock.limit} cars (unlocks after {lock.limit})
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[12px] text-ink-muted tabular-nums">
                            On hand: {Number(item.on_hand).toFixed(step === 1 ? 0 : 2)} {item.unit} ·
                            Reorder at {Number(item.reorder_level).toFixed(step === 1 ? 0 : 2)}{' '}
                            {item.unit} · 1 unit / {lock?.limit ?? item.cars_per_unit ?? 3} cars
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={!activeSuppliesJobId || qty <= 0}
                            onClick={() => adjustSupplyDraft(item, -1)}
                            aria-label={`Decrease ${item.name}`}
                            className="flex size-8 items-center justify-center rounded-[7px] border border-hairline bg-page hover:bg-raised disabled:opacity-40 cursor-pointer"
                          >
                            <Minus className="size-3.5 stroke-[1.5]" />
                          </button>
                          <span className="w-16 text-center font-mono text-[13px] font-medium text-ink tabular-nums">
                            {step === 1 ? qty.toFixed(0) : qty.toFixed(1)} {item.unit}
                          </span>
                          <button
                            type="button"
                            disabled={!activeSuppliesJobId || isLocked}
                            title={
                              isLocked && lock
                                ? `Locked until more than ${lock.limit} cars have used the active unit (${lock.carsUsed}/${lock.limit})`
                                : undefined
                            }
                            onClick={() => adjustSupplyDraft(item, 1)}
                            aria-label={`Increase ${item.name}`}
                            className="flex size-8 items-center justify-center rounded-[7px] border border-hairline bg-page hover:bg-raised disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Plus className="size-3.5 stroke-[1.5]" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Recent usage log */}
            <aside className="lg:col-span-4 rounded-[14px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)] space-y-3">
              <h2 className="font-display text-[18px] font-medium text-ink">
                Recent bay usage
              </h2>
              {(board?.stockMovements ?? []).length === 0 ? (
                <p className="text-[13px] text-ink-muted">
                  No supply usage logged yet. Issued items appear here right away.
                </p>
              ) : (
                <div className="divide-y divide-hairline text-[13px]">
                  {(board?.stockMovements ?? []).slice(0, 15).map((m) => {
                    const item = stockItemMap.get(m.item_id);
                    const job = (board?.jobs ?? []).find((j) => j.job_id === m.job_id);
                    const veh = job ? vehicleMap.get(job.vehicle_id) : undefined;
                    return (
                      <div key={m.movement_id} className="flex items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <p className="font-medium text-ink truncate">
                            {item?.name ?? 'Supply item'}
                          </p>
                          <p className="text-[12px] text-ink-muted font-mono truncate">
                            {veh ? veh.plate_number : 'Active visit'} ·{' '}
                            {formatManilaTime(m.created_at)}
                          </p>
                        </div>
                        <span className="font-mono font-medium text-ink tabular-nums shrink-0">
                          -{Number(m.quantity).toFixed(2)} {item?.unit ?? ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>
          </div>
        </main>
      ) : (
        /* MAIN CASHIER TODAY BOARD */
        <main className="mx-auto max-w-[1520px] px-4 py-6 sm:px-6 space-y-4">
          {/* Live bay occupancy + Online/Manual schedule sync bar */}
          <div
            role={allBaysOccupied ? 'alert' : 'status'}
            className={cn(
              'flex flex-wrap items-center justify-between gap-3 rounded-[16px] border px-4 py-3 text-[13.5px]',
              allBaysOccupied
                ? 'border-negative/35 bg-negative-soft text-negative'
                : 'border-hairline bg-surface text-ink-secondary',
            )}
          >
            <div className="flex items-center gap-2.5">
              {allBaysOccupied ? (
                <AlertTriangle className="size-4 shrink-0" />
              ) : (
                <span className="size-2 rounded-full bg-positive shrink-0" />
              )}
              <span className={allBaysOccupied ? 'font-medium text-ink' : 'text-ink'}>
                {allBaysOccupied
                  ? `All ${activeBayCount} wash bays are currently occupied (maximum capacity reached)`
                  : `Live bay status: ${occupiedBayCount} of ${activeBayCount || 4} bays occupied`}
              </span>
            </div>
            <span className="text-[12px] text-ink-muted">
              Online reservations and manual walk-ins share one live bay schedule (no double-booking)
            </span>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            {/* Left: Spacious pipeline filter + wide visit sections */}
            <div className="lg:col-span-8 space-y-6">
              {/* Stage summary & filter strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
                {(() => {
                  const activeTotal =
                    laneItems.arriving.length +
                    laneItems.waiting.length +
                    laneItems.in_progress.length +
                    laneItems.ready_for_pickup.length;
                  const isAllActive = stageFilter === 'all_active';
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (stageFilter !== 'all_active') setSelected(null);
                        setStageFilter('all_active');
                      }}
                      className={cn(
                        'rounded-[18px] border px-4 py-3 text-left transition-[border-color,background-color] duration-150 cursor-pointer',
                        isAllActive
                          ? 'border-ink/40 bg-raised/55 shadow-[var(--shadow-sm)]'
                          : 'border-hairline bg-surface/80 hover:border-border-strong hover:bg-surface',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-ink-secondary">All active</span>
                        <span className="size-2 rounded-full bg-accent" />
                      </div>
                      <p className="mt-1.5 font-mono text-[22px] font-medium leading-none text-ink tabular-nums">
                        {activeTotal}
                      </p>
                    </button>
                  );
                })()}

                {LANES.map((lane) => {
                  const count = laneItems[lane.key].length;
                  const isActive = stageFilter === lane.key;
                  return (
                    <button
                      key={lane.key}
                      type="button"
                      onClick={() => {
                        if (stageFilter !== lane.key) setSelected(null);
                        setStageFilter(lane.key);
                      }}
                      className={cn(
                        'rounded-[18px] border px-4 py-3 text-left transition-[border-color,background-color] duration-150 cursor-pointer',
                        isActive
                          ? 'border-ink/40 bg-raised/55 shadow-[var(--shadow-sm)]'
                          : 'border-hairline bg-surface/80 hover:border-border-strong hover:bg-surface',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-ink-secondary">
                          {lane.label}
                        </span>
                        <span className={cn('size-2 rounded-full', lane.dotClass)} />
                      </div>
                      <p className="mt-1.5 font-mono text-[22px] font-medium leading-none text-ink tabular-nums">
                        {count}
                      </p>
                    </button>
                  );
                })}
              </div>

              {isLoading ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-36 rounded-[14px] border border-hairline bg-surface animate-pulse"
                    />
                  ))}
                </div>
              ) : (() => {
                const visibleLanes =
                  stageFilter === 'all_active'
                    ? LANES.filter((l) => l.key !== 'completed')
                    : LANES.filter((l) => l.key === stageFilter);

                const totalVisible = visibleLanes.reduce(
                  (sum, lane) => sum + laneItems[lane.key].length,
                  0,
                );

                if (stageFilter === 'all_active' && totalVisible === 0) {
                  return (
                    <div className="rounded-[14px] border border-hairline bg-surface px-6 py-12 text-center space-y-2">
                      <p className="text-[16px] font-medium text-ink">No active vehicles on the floor</p>
                      <p className="text-[14px] text-ink-secondary">
                        New online bookings appear here automatically, or click Walk-in or Scan above.
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="space-y-6">
                    {visibleLanes.map((lane) => {
                      const list = laneItems[lane.key];
                      if (stageFilter === 'all_active' && list.length === 0) return null;

                      return (
                        <section key={lane.key} className="space-y-3">
                          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline pb-2">
                            <div className="flex items-center gap-2.5">
                              <span className={cn('size-2 rounded-full', lane.dotClass)} />
                              <h2 className="font-display text-[18px] font-medium text-ink">
                                {lane.label}
                              </h2>
                              <span className="rounded-[6px] bg-raised px-2 py-0.5 font-mono text-[12px] font-medium text-ink-secondary tabular-nums">
                                {list.length}
                              </span>
                            </div>
                            <span className="text-[12px] text-ink-muted">{lane.hint}</span>
                          </div>

                          {list.length === 0 ? (
                            <div className="rounded-[12px] border border-hairline bg-surface/60 px-5 py-8 text-center text-[13px] text-ink-muted">
                              No vehicles in {lane.label.toLowerCase()} right now
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                              <AnimatePresence initial={false}>
                                {list.map((entry) => {
                                  const isSelected =
                                    selected?.kind === entry.key.kind && selected?.id === entry.key.id;
                                  const isWashingJob =
                                    entry.key.kind === 'job' && lane.key === 'in_progress';
                                  const washStartedAt = isWashingJob
                                    ? washStartByJob.get(entry.key.id)
                                    : undefined;
                                  const jobDuration = isWashingJob
                                    ? (board?.jobLines ?? [])
                                        .filter((l) => l.job_id === entry.key.id)
                                        .reduce((sum, l) => sum + l.duration_minutes, 0)
                                    : 0;

                                  return (
                                    <AnimatedListItem key={entry.key.id} itemKey={entry.key.id}>
                                      <SukiTicket
                                        ticket={entry.ticket}
                                        variant="compact"
                                        backdropColor="var(--bg-page)"
                                        selected={isSelected}
                                        liveTimer={
                                          washStartedAt ? (
                                            <LiveWashTimer
                                              startedAt={washStartedAt}
                                              durationMinutes={jobDuration || 35}
                                              variant="compact"
                                              className="w-full justify-between"
                                            />
                                          ) : undefined
                                        }
                                        onSelect={() => {
                                          if (entry.key.kind === 'job') {
                                            selectJob(entry.key.id);
                                          } else {
                                            setSelected(entry.key);
                                            setPanelError(null);
                                            setOverrideReason('');
                                          }
                                        }}
                                      />
                                    </AnimatedListItem>
                                  );
                                })}
                              </AnimatePresence>
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Right: Visit detail & action panel */}
            <aside className="lg:col-span-4 lg:sticky lg:top-20">
              <div className="rounded-[16px] border border-hairline bg-surface p-5 shadow-[var(--shadow-sm)] space-y-5">
                {panelError && (
                  <div
                    role="alert"
                    className="rounded-[10px] border border-negative/25 bg-negative-soft px-3.5 py-2.5 text-[13px] text-negative"
                  >
                    {panelError}
                  </div>
                )}

                {!selectedBooking && !selectedJob ? (
                  <div className="py-10 text-center space-y-2">
                    <p className="text-[15px] font-medium text-ink">Select a visit ticket</p>
                    <p className="text-[13px] text-ink-secondary">
                      Tap any card on the board to check in, assign a bay and attendant, issue
                      cleaning supplies, collect payment, or release the car.
                    </p>
                  </div>
                ) : selectedBooking ? (
                  (() => {
                    const vehicle = vehicleMap.get(selectedBooking.vehicle_id);
                    const cust = customerMap.get(selectedBooking.customer_id);
                    const alloc = allocByBooking.get(selectedBooking.booking_id);
                    const lines = (board?.bookingLines ?? []).filter(
                      (l) => l.booking_id === selectedBooking.booking_id,
                    );
                    const total = lines.reduce((s, l) => s + Number(l.price), 0);

                    return (
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1">
                            <PlateBadge plate={vehicle?.plate_number ?? 'PLATE'} size="md" />
                            <p className="text-[15px] font-medium text-ink">{vehicle?.model}</p>
                            <p className="text-[13px] text-ink-secondary">
                              {cust?.full_name}
                              {cust?.phone ? ` · ${cust.phone}` : ''}
                            </p>
                          </div>
                          <StatusChip status={selectedBooking.status} />
                        </div>

                        <div className="rounded-[10px] border border-hairline bg-page p-3.5 space-y-1.5 text-[13px]">
                          <div className="flex justify-between">
                            <span className="text-ink-muted">Booking code</span>
                            <span className="font-mono font-medium text-ink">
                              {selectedBooking.booking_code}
                            </span>
                          </div>
                          {alloc && (
                            <div className="flex justify-between">
                              <span className="text-ink-muted">Reserved slot</span>
                              <span className="font-mono text-ink tabular-nums">
                                {formatManilaShortDate(alloc.starts_at)},{' '}
                                {formatManilaTime(alloc.starts_at)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between">
                            <span className="text-ink-muted">Bay</span>
                            <span className="text-ink">
                              {alloc ? bayMap.get(alloc.bay_id) : 'Auto'}
                            </span>
                          </div>
                          <div className="flex justify-between pt-1 border-t border-hairline">
                            <span className="text-ink-muted">Total</span>
                            <span className="font-mono font-medium text-ink tabular-nums">
                              {formatPhp(total)}
                            </span>
                          </div>
                        </div>

                        <Button
                          variant="primary"
                          size="lg"
                          className="w-full"
                          disabled={busyAction === 'checkin'}
                          onClick={() => void handleCheckinFromPanel(selectedBooking)}
                        >
                          <CheckCircle2 />
                          {busyAction === 'checkin' ? 'Checking in' : 'Check in vehicle'}
                        </Button>

                        <div className="border-t border-hairline pt-4 space-y-2.5">
                          <Label htmlFor="override-reason">No-show or cancellation reason</Label>
                          <Input
                            id="override-reason"
                            value={overrideReason}
                            onChange={(e) => setOverrideReason(e.target.value)}
                            placeholder="Customer did not arrive past grace window"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              variant="destructive"
                              size="sm"
                              disabled={busyAction !== null || !overrideReason.trim()}
                              onClick={() => void handleNoShow(selectedBooking)}
                            >
                              Mark no-show
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busyAction !== null || !overrideReason.trim()}
                              onClick={() => void handleCashierCancel(selectedBooking)}
                            >
                              Cancel booking
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })()
                ) : selectedJob ? (
                  (() => {
                    const vehicle = vehicleMap.get(selectedJob.vehicle_id);
                    const cust = customerMap.get(selectedJob.customer_id);
                    const alloc =
                      (selectedJob.booking_id
                        ? allocByBooking.get(selectedJob.booking_id)
                        : undefined) ?? allocByWalkin.get(selectedJob.job_id);
                    const lines = (board?.jobLines ?? []).filter(
                      (l) => l.job_id === selectedJob.job_id,
                    );
                    const total = lines.reduce((s, l) => s + Number(l.price), 0);
                    const activeAsg = activeAssignmentByJob.get(selectedJob.job_id);
                    const currentAttendant = activeAsg
                      ? attendantMap.get(activeAsg.attendant_id)
                      : undefined;
                    const payment = paymentByJob.get(selectedJob.job_id);
                    const receipt = payment ? receiptByPayment.get(payment.payment_id) : undefined;
                    const jobUsageLogs = (board?.stockMovements ?? []).filter(
                      (m) => m.job_id === selectedJob.job_id,
                    );
                    const isSwitchingAttendant = Boolean(
                      currentAttendant &&
                        assignAttendantId &&
                        assignAttendantId !== currentAttendant.account_id,
                    );

                    return (
                      <div className="space-y-5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1">
                            <PlateBadge plate={vehicle?.plate_number ?? 'PLATE'} size="md" />
                            <p className="text-[15px] font-medium text-ink">{vehicle?.model}</p>
                            <p className="text-[13px] text-ink-secondary">
                              {cust?.full_name}
                              {selectedJob.booking_id ? '' : ' · Walk-in'}
                            </p>
                          </div>
                          <StatusChip status={selectedJob.status} />
                        </div>

                        <div className="rounded-[10px] border border-hairline bg-page p-3.5 space-y-1.5 text-[13px]">
                          {lines.map((l) => (
                            <div key={l.service_id} className="flex justify-between gap-2">
                              <span className="text-ink">{l.service_name}</span>
                              <span className="font-mono text-ink-secondary tabular-nums">
                                {formatPhp(l.price)}
                              </span>
                            </div>
                          ))}
                          <div className="flex justify-between pt-2 border-t border-hairline font-medium">
                            <span>Total</span>
                            <span className="font-mono text-ink tabular-nums">
                              {formatPhp(total)}
                            </span>
                          </div>
                          <div className="flex justify-between text-[12px] text-ink-muted pt-1">
                            <span>Bay: {alloc ? bayMap.get(alloc.bay_id) : 'Unassigned'}</span>
                            <span>
                              Attendant: {currentAttendant?.display_name ?? 'Unassigned'}
                            </span>
                          </div>
                        </div>

                        {selectedJob.status === 'in_progress' && washStartByJob.get(selectedJob.job_id) && (
                          <LiveWashTimer
                            startedAt={washStartByJob.get(selectedJob.job_id)!}
                            durationMinutes={lines.reduce((s, l) => s + l.duration_minutes, 0) || 35}
                            variant="ring"
                          />
                        )}

                        {/* Assign / Reassign attendant with clickable availability cards */}
                        {(selectedJob.status === 'waiting' ||
                          selectedJob.status === 'in_progress') && (
                          <div className="space-y-3 border-t border-hairline pt-4">
                            <h3 className="text-[14px] font-medium text-ink">
                              {currentAttendant
                                ? 'Reassign bay or attendant'
                                : 'Assign wash attendant'}
                            </h3>

                            <div className="space-y-2">
                              {(board?.attendants ?? []).length === 0 ? (
                                <p className="text-[13px] text-ink-muted">
                                  No active attendants found. Add one from the Owner Staff page.
                                </p>
                              ) : (
                                (board?.attendants ?? []).map((att) => {
                                  const busyJobId = busyAttendantJobMap.get(att.account_id);
                                  const isBusyOther = Boolean(
                                    busyJobId && busyJobId !== selectedJob.job_id,
                                  );
                                  const isAssignedHere =
                                    currentAttendant?.account_id === att.account_id;
                                  const isChosen = assignAttendantId === att.account_id;

                                  return (
                                    <button
                                      key={att.account_id}
                                      type="button"
                                      disabled={isBusyOther}
                                      onClick={() => {
                                        setAssignAttendantId(att.account_id);
                                        setPanelError(null);
                                      }}
                                      className={cn(
                                        'flex w-full items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-left transition-colors duration-150',
                                        isBusyOther
                                          ? 'border-hairline bg-page/60 opacity-50 cursor-not-allowed'
                                          : isChosen
                                            ? 'border-accent bg-accent-soft text-ink cursor-pointer'
                                            : 'border-hairline bg-page hover:border-border-strong cursor-pointer',
                                      )}
                                    >
                                      <span className="text-[14px] font-medium text-ink">
                                        {att.display_name}
                                      </span>
                                      <span
                                        className={cn(
                                          'inline-flex items-center gap-1.5 text-[12px] font-medium',
                                          isBusyOther
                                            ? 'text-warning'
                                            : isAssignedHere
                                              ? 'text-accent'
                                              : 'text-positive',
                                        )}
                                      >
                                        <span
                                          className={cn(
                                            'size-1.5 rounded-full',
                                            isBusyOther
                                              ? 'bg-warning'
                                              : isAssignedHere
                                                ? 'bg-accent'
                                                : 'bg-positive',
                                          )}
                                        />
                                        {isBusyOther
                                          ? 'Busy on another bay'
                                          : isAssignedHere
                                            ? 'Assigned'
                                            : 'Available'}
                                      </span>
                                    </button>
                                  );
                                })
                              )}
                            </div>

                            {selectedJob.status === 'waiting' && (
                              <div className="space-y-1.5">
                                <Label htmlFor="assign-bay">Bay override (optional)</Label>
                                <select
                                  id="assign-bay"
                                  value={assignBayId}
                                  onChange={(e) => setAssignBayId(e.target.value)}
                                  className="flex h-10 w-full rounded-[9px] border border-hairline bg-surface px-3 text-[14px] text-ink"
                                >
                                  <option value="">
                                    Keep current bay ({alloc ? bayMap.get(alloc.bay_id) : 'default'})
                                  </option>
                                  {(catalog?.bays ?? [])
                                    .filter((b) => b.is_active)
                                    .map((bay) => (
                                      <option key={bay.bay_id} value={bay.bay_id}>
                                        {bay.name}
                                      </option>
                                    ))}
                                </select>
                              </div>
                            )}

                            {isSwitchingAttendant && (
                              <div className="space-y-1.5">
                                <Label htmlFor="assign-reason">Reassignment reason</Label>
                                <Input
                                  id="assign-reason"
                                  value={assignReason}
                                  onChange={(e) => setAssignReason(e.target.value)}
                                  placeholder="Shift change or bay transfer"
                                />
                              </div>
                            )}

                            <Button
                              variant="primary"
                              className="w-full"
                              disabled={!assignAttendantId || busyAction === 'assign'}
                              onClick={() => void handleAssignJob(selectedJob)}
                            >
                              {busyAction === 'assign'
                                ? 'Saving assignment'
                                : isSwitchingAttendant
                                  ? 'Reassign attendant'
                                  : currentAttendant
                                    ? 'Update bay / assignment'
                                    : 'Assign attendant'}
                            </Button>
                          </div>
                        )}

                        {/* Logged supplies summary + quick issue for open jobs */}
                        {selectedJob.status !== 'completed' && (board?.stockItems ?? []).length > 0 && (
                          <div className="space-y-2.5 border-t border-hairline pt-4">
                            <div className="flex items-baseline justify-between">
                              <h3 className="text-[14px] font-medium text-ink">
                                Supplies for this wash
                              </h3>
                              <button
                                type="button"
                                onClick={() => {
                                  setSuppliesTargetJobId(selectedJob.job_id);
                                  setView('supplies');
                                }}
                                className="text-[12px] font-medium text-accent hover:underline cursor-pointer"
                              >
                                Full supplies list
                              </button>
                            </div>

                            {jobUsageLogs.length > 0 && (
                              <div className="rounded-[9px] border border-hairline bg-page px-3 py-2 space-y-1 text-[12px]">
                                <p className="text-ink-muted">Already issued:</p>
                                {jobUsageLogs.map((log) => {
                                  const it = stockItemMap.get(log.item_id);
                                  return (
                                    <div key={log.movement_id} className="flex justify-between">
                                      <span className="text-ink">{it?.name ?? 'Item'}</span>
                                      <span className="font-mono text-ink-secondary tabular-nums">
                                        {Number(log.quantity).toFixed(2)} {it?.unit ?? ''}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {(board?.stockItems ?? []).map((item) => {
                                const qty = supplyDrafts[item.item_id] ?? 0;
                                const step = stepAmountForUnit(item.unit);
                                const lock = supplyLockMap.get(item.item_id);
                                const isLocked = Boolean(lock?.locked);
                                return (
                                  <div
                                    key={item.item_id}
                                    className="flex items-center justify-between gap-2 rounded-[9px] border border-hairline bg-page px-3 py-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-[13px] font-medium text-ink truncate">
                                        {item.name}
                                      </p>
                                      <p className="text-[11px] font-mono text-ink-muted tabular-nums">
                                        {isLocked && lock
                                          ? `In use (${lock.carsUsed}/${lock.limit} cars · unlocks after ${lock.limit})`
                                          : `${Number(item.on_hand).toFixed(step === 1 ? 0 : 2)} ${item.unit} left`}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={qty <= 0}
                                        onClick={() => adjustSupplyDraft(item, -1)}
                                        className="flex size-7 items-center justify-center rounded-[6px] border border-hairline bg-surface hover:bg-raised disabled:opacity-40 cursor-pointer"
                                        aria-label={`Decrease ${item.name}`}
                                      >
                                        <Minus className="size-3.5 stroke-[1.5]" />
                                      </button>
                                      <span className="w-11 text-center font-mono text-[12px] tabular-nums">
                                        {step === 1 ? qty.toFixed(0) : qty.toFixed(1)}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={isLocked}
                                        title={
                                          isLocked && lock
                                            ? `Disabled until more than ${lock.limit} cars have used the active unit`
                                            : undefined
                                        }
                                        onClick={() => adjustSupplyDraft(item, 1)}
                                        className="flex size-7 items-center justify-center rounded-[6px] border border-hairline bg-surface hover:bg-raised disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                        aria-label={`Increase ${item.name}`}
                                      >
                                        <Plus className="size-3.5 stroke-[1.5]" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {selectedJob.status !== 'ready_for_pickup' && pendingDraftCount > 0 && (
                              <Button
                                variant="secondary"
                                size="sm"
                                className="w-full"
                                disabled={busyAction === 'supplies'}
                                onClick={() => void logSuppliesForJob(selectedJob.job_id)}
                              >
                                {busyAction === 'supplies'
                                  ? 'Issuing supplies'
                                  : `Issue ${pendingDraftCount} selected ${pendingDraftCount === 1 ? 'item' : 'items'}`}
                              </Button>
                            )}
                          </div>
                        )}

                        {/* Collect payment (Cash or QR Ph only) */}
                        {selectedJob.status === 'ready_for_pickup' && !payment && (() => {
                          const activeMethodId =
                            paymentMethodId || board?.paymentMethods[0]?.method_id || '';
                          const activeMethod = (board?.paymentMethods ?? []).find(
                            (pm) => pm.method_id === activeMethodId,
                          );
                          const isQrPayment = Boolean(
                            activeMethod?.qr_image_data ||
                              activeMethod?.name.toLowerCase().includes('qr'),
                          );
                          const missingQrRef = isQrPayment && !paymentRef.trim();

                          return (
                            <div className="space-y-3.5 border-t border-hairline pt-4">
                              <h3 className="text-[14px] font-medium text-ink">Collect payment</h3>

                              <div className="grid grid-cols-2 gap-2">
                                {(board?.paymentMethods ?? []).map((pm) => {
                                  const chosen = activeMethodId === pm.method_id;
                                  return (
                                    <button
                                      key={pm.method_id}
                                      type="button"
                                      onClick={() => setPaymentMethodId(pm.method_id)}
                                      className={cn(
                                        'rounded-[9px] border px-3 py-2.5 text-[13px] font-medium cursor-pointer transition-colors duration-150',
                                        chosen
                                          ? 'border-accent bg-accent-soft text-accent'
                                          : 'border-hairline bg-page text-ink-secondary hover:text-ink',
                                      )}
                                    >
                                      {pm.name}
                                    </button>
                                  );
                                })}
                              </div>

                              {isQrPayment && (
                                <div className="rounded-[12px] border border-accent/25 bg-page p-4 flex flex-col items-center text-center gap-2.5">
                                  <p className="text-[13px] font-medium text-ink">
                                    Scan with GCash, Maya, or any QR Ph app
                                  </p>
                                  <div className="rounded-[10px] border border-hairline bg-white p-2.5">
                                    {activeMethod?.qr_image_data ? (
                                      <img
                                        src={activeMethod.qr_image_data}
                                        alt={`${activeMethod.name} QR code`}
                                        className="h-[148px] w-[148px] object-contain"
                                      />
                                    ) : (
                                      <QRCodeSVG
                                        value={`SUKIWASH-QRPH|JOB:${selectedJob.job_id.slice(0, 8).toUpperCase()}|PHP:${total.toFixed(2)}`}
                                        size={148}
                                        level="M"
                                        marginSize={2}
                                        bgColor="#ffffff"
                                        fgColor="#0f1d28"
                                      />
                                    )}
                                  </div>
                                  {!activeMethod?.qr_image_data && (
                                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                                      Placeholder QR — upload your real QR in Shop and catalog → Payment methods.
                                    </p>
                                  )}
                                  <p className="font-mono text-[15px] font-medium text-ink tabular-nums">
                                    Amount due: {formatPhp(total)}
                                  </p>
                                  <p className="text-[11px] text-ink-muted">
                                    Confirm the payment screen on the customer's phone, then enter the reference number below.
                                  </p>
                                </div>
                              )}

                              <div className="space-y-1.5">
                                <Label htmlFor="pay-ref">
                                  {isQrPayment
                                    ? 'QR Ph reference number (required)'
                                    : 'Reference number (optional)'}
                                </Label>
                                <Input
                                  id="pay-ref"
                                  required={isQrPayment}
                                  value={paymentRef}
                                  onChange={(e) => setPaymentRef(e.target.value)}
                                  placeholder={
                                    isQrPayment
                                      ? 'Enter GCash / Maya ref number'
                                      : 'Optional paper log code'
                                  }
                                  className="font-mono"
                                />
                              </div>

                              <Button
                                variant="primary"
                                size="lg"
                                className="w-full"
                                disabled={busyAction === 'payment' || missingQrRef}
                                onClick={() => void handleRecordSuppliesAndPayment(selectedJob, total)}
                              >
                                {busyAction === 'payment' ? (
                                  <>
                                    <Loader2 className="animate-spin" />
                                    Recording payment
                                  </>
                                ) : (
                                  `Take ${isQrPayment ? 'QR Ph' : 'Cash'} payment · ${formatPhp(total)}`
                                )}
                              </Button>
                              <p className="text-[12px] text-ink-muted">
                                Email receipt sends automatically once recorded.
                              </p>
                            </div>
                          );
                        })()}

                        {/* Handover & Release */}
                        {payment && selectedJob.status !== 'completed' && (
                          <div className="space-y-3 border-t border-hairline pt-4">
                            <div className="rounded-[10px] bg-positive-soft px-3.5 py-2.5 text-[13px] text-positive flex items-center justify-between">
                              <span>Paid · {formatPhp(payment.amount)}</span>
                              <span className="font-mono">{receipt?.receipt_number}</span>
                            </div>

                            <label className="flex items-start gap-2.5 rounded-[10px] border border-hairline bg-page p-3 text-[13px] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={handoverConfirmed}
                                onChange={(e) => setHandoverConfirmed(e.target.checked)}
                                className="mt-0.5 size-4 accent-[var(--accent)]"
                              />
                              <span className="text-ink">
                                Keys and vehicle checked and handed over to the customer
                              </span>
                            </label>

                            <Button
                              variant="primary"
                              size="lg"
                              className="w-full"
                              disabled={!handoverConfirmed || busyAction === 'complete'}
                              onClick={() => void handleCompleteJob(selectedJob)}
                            >
                              <Check />
                              {busyAction === 'complete' ? 'Releasing' : 'Release vehicle'}
                            </Button>
                          </div>
                        )}

                        {/* Completed summary */}
                        {selectedJob.status === 'completed' && (
                          <div className="rounded-[10px] border border-hairline bg-page p-3.5 space-y-1.5 text-[13px]">
                            <p className="font-medium text-positive">Vehicle released</p>
                            {receipt && (
                              <p className="font-mono text-ink-secondary">
                                Receipt: {receipt.receipt_number}
                              </p>
                            )}
                            {selectedJob.handed_over_at && (
                              <p className="text-ink-muted">
                                Handed over at {formatManilaTime(selectedJob.handed_over_at)}
                              </p>
                            )}
                            {jobUsageLogs.length > 0 && (
                              <p className="text-ink-muted">
                                Logged {jobUsageLogs.length} supply usage{' '}
                                {jobUsageLogs.length === 1 ? 'entry' : 'entries'}.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()
                ) : null}
              </div>
            </aside>
          </div>
        </main>
      )}

      {/* QR / Code Check-in Modal */}
      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        lateGraceMinutes={catalog?.settings?.late_grace_minutes ?? 15}
        onCheckedIn={(jobId) => {
          setView('board');
          void invalidateBoard();
          selectJob(jobId);
          pushToast({ title: 'Checked in', tone: 'positive' });
        }}
      />

      {/* Walk-in Intake Dialog */}
      <Dialog
        open={walkinOpen}
        onClose={() => setWalkinOpen(false)}
        title="Walk-in vehicle intake"
        description="Check live bay gaps before admitting a walk-in so upcoming bookings stay on schedule."
        className="sm:max-w-[560px]"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="wi-surname">Surname</Label>
              <Input
                id="wi-surname"
                required
                maxLength={60}
                value={walkinSurname}
                onChange={(e) => setWalkinSurname(e.target.value)}
                placeholder="Dela Cruz"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wi-firstname">First name</Label>
              <Input
                id="wi-firstname"
                required
                maxLength={60}
                value={walkinFirstName}
                onChange={(e) => setWalkinFirstName(e.target.value)}
                placeholder="Juan"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wi-phone">Mobile (optional)</Label>
              <Input
                id="wi-phone"
                value={walkinPhone}
                onChange={(e) => setWalkinPhone(e.target.value)}
                placeholder="0917 555 0199"
                className="font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wi-email">Email (optional)</Label>
              <Input
                id="wi-email"
                type="email"
                value={walkinEmail}
                onChange={(e) => setWalkinEmail(e.target.value)}
                placeholder="juan.delacruz@gmail.com"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wi-plate">Plate number</Label>
              <Input
                id="wi-plate"
                value={walkinPlate}
                onChange={(e) => setWalkinPlate(e.target.value.toUpperCase())}
                placeholder="ABC 1234"
                className="font-mono uppercase"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wi-model">Vehicle model</Label>
              <Input
                id="wi-model"
                value={walkinModel}
                onChange={(e) => setWalkinModel(e.target.value)}
                placeholder="Honda City"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="wi-type">Vehicle size</Label>
            <select
              id="wi-type"
              value={chosenWalkinTypeId}
              onChange={(e) => {
                setWalkinTypeId(e.target.value);
                void checkWalkinGaps(walkinServiceIds, e.target.value);
              }}
              className="flex h-10 w-full rounded-[9px] border border-hairline bg-surface px-3 text-[14px] text-ink"
            >
              {activeVehicleTypes.map((vt) => (
                <option key={vt.vehicle_type_id} value={vt.vehicle_type_id}>
                  {vt.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label>Select services ({typeMap.get(chosenWalkinTypeId)})</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 max-h-44 overflow-y-auto pr-1">
              {walkinServicesForType.map(({ service, rate }) => {
                if (!rate) return null;
                const active = walkinServiceIds.includes(service.service_id);
                return (
                  <button
                    key={service.service_id}
                    type="button"
                    onClick={() => toggleWalkinService(service.service_id)}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-[9px] border px-3 py-2 text-left text-[13px] cursor-pointer',
                      active
                        ? 'border-accent bg-accent-soft text-ink'
                        : 'border-hairline bg-page text-ink-secondary hover:text-ink',
                    )}
                  >
                    <span className="truncate font-medium">{service.name}</span>
                    <span className="font-mono text-[12px] tabular-nums shrink-0">
                      {formatPhp(rate.price)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {walkinServiceIds.length > 0 && (
            <div className="space-y-1.5">
              <Label>Bay availability right now</Label>
              {checkingGaps ? (
                <p className="flex items-center gap-2 text-[13px] text-ink-muted">
                  <Loader2 className="size-3.5 animate-spin stroke-[1.5]" />
                  Checking bay gaps
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {walkinGaps.map((gap) => (
                    <button
                      key={gap.bay_id}
                      type="button"
                      disabled={!gap.is_feasible}
                      onClick={() => setWalkinBayId(gap.bay_id)}
                      className={cn(
                        'rounded-[10px] border p-2.5 text-left text-[12px]',
                        !gap.is_feasible
                          ? 'border-hairline bg-page opacity-50 cursor-not-allowed'
                          : walkinBayId === gap.bay_id
                            ? 'border-accent bg-accent-soft text-ink cursor-pointer'
                            : 'border-hairline bg-page hover:border-border-strong cursor-pointer',
                      )}
                    >
                      <p className="font-medium text-ink">{gap.bay_name}</p>
                      <p className={gap.is_feasible ? 'text-positive mt-0.5' : 'text-negative mt-0.5'}>
                        {gap.is_feasible
                          ? gap.available_gap_minutes === null
                            ? 'Open all day'
                            : `${formatDuration(gap.available_gap_minutes)} open`
                          : `Only ${gap.available_gap_minutes ?? 0}m before booking`}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setWalkinOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={
                busyAction === 'walkin' ||
                !walkinSurname.trim() ||
                !walkinFirstName.trim() ||
                !walkinPlate.trim() ||
                !walkinModel.trim() ||
                walkinServiceIds.length === 0 ||
                !walkinBayId
              }
              onClick={handleCreateWalkin}
            >
              {busyAction === 'walkin' ? 'Admitting' : 'Admit walk-in'}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Cashier Daily Summary Dialog */}
      <Dialog
        open={summaryOpen}
        onClose={() => setSummaryOpen(false)}
        title="Daily counter summary"
        description={`Business date ${summary?.business_date ?? todayManila} (${summary?.timezone ?? 'Asia/Manila'}).`}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[12px] border border-hairline bg-page p-3.5">
              <p className="text-[12px] text-ink-muted">Paid sales</p>
              <p className="mt-1 font-mono text-[22px] font-medium text-ink tabular-nums">
                {formatPhp(summary?.paid_sales ?? 0)}
              </p>
            </div>
            <div className="rounded-[12px] border border-hairline bg-page p-3.5">
              <p className="text-[12px] text-ink-muted">Completed washes</p>
              <p className="mt-1 font-mono text-[22px] font-medium text-ink tabular-nums">
                {summary?.completed_washes ?? 0}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[13px] font-medium text-ink-secondary">By payment method</p>
            {(summary?.payment_totals ?? []).length === 0 ? (
              <p className="text-[13px] text-ink-muted">No payments recorded yet today.</p>
            ) : (
              <div className="divide-y divide-hairline rounded-[12px] border border-hairline bg-page px-3.5">
                {(summary?.payment_totals ?? []).map((row) => (
                  <div
                    key={row.method_name}
                    className="flex items-center justify-between py-2.5 text-[14px]"
                  >
                    <span>
                      {row.method_name}{' '}
                      <span className="text-[12px] text-ink-muted">({row.payment_count})</span>
                    </span>
                    <span className="font-mono font-medium tabular-nums">
                      {formatPhp(row.total_amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Dialog>
    </StaffShell>
  );
}
