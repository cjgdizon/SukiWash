import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Calendar, Check, Clock, Loader2, Plus } from 'lucide-react';
import { CarModelDatalist } from '@/components/suki/car-model-datalist';
import { PlateBadge } from '@/components/suki/plate-badge';
import { PublicShell } from '@/components/suki/public-shell';
import {
  SukiTicket,
  type DeliveryStatusChip,
  type SukiTicketData,
} from '@/components/suki/suki-ticket';
import { BlurFade } from '@/components/ui/blur-fade';
import { Button } from '@/components/ui/button';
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
import {
  formatDuration,
  formatManilaShortDate,
  formatManilaTime,
  formatPhp,
} from '@/lib/format';
import type { AvailableSlot, BookingRow, VehicleRow } from '@/lib/types';
import { cn } from '@/lib/utils';

export function BookWashPage() {
  const { user, customer } = useAuth();
  const { data: catalog } = useCatalog();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [searchParams] = useSearchParams();

  const initialServiceId = searchParams.get('service') ?? '';
  const initialVehicleId = searchParams.get('vehicle') ?? '';
  const initialVehicleTypeId = searchParams.get('vehicleType') ?? '';
  const initialAddonIds = useMemo(
    () =>
      (searchParams.get('addons') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    [searchParams],
  );

  const activeTypes = useMemo(
    () => (catalog?.vehicleTypes ?? []).filter((vt) => vt.is_active),
    [catalog],
  );
  const typeMap = useMemo(
    () => new Map(activeTypes.map((vt) => [vt.vehicle_type_id, vt.name])),
    [activeTypes],
  );
  const bayMap = useMemo(
    () => new Map((catalog?.bays ?? []).map((b) => [b.bay_id, b.name])),
    [catalog],
  );

  const { data: vehicles = [], isLoading: loadingVehicles } = useQuery({
    queryKey: ['my-vehicles', user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('vehicles')
        .select('*')
        .eq('is_active', true)
        .order('plate_number', { ascending: true });
      if (error) throw error;
      return (data ?? []) as VehicleRow[];
    },
  });

  // Inline quick-add vehicle when user has zero vehicles
  const [quickPlate, setQuickPlate] = useState('');
  const [quickModel, setQuickModel] = useState('');
  const [quickTypeId, setQuickTypeId] = useState(initialVehicleTypeId);
  const [quickPlateError, setQuickPlateError] = useState<string | null>(null);
  const [addingVehicle, setAddingVehicle] = useState(false);

  const [selectedVehicleId, setSelectedVehicleId] = useState(initialVehicleId);
  const [selectedPackageId, setSelectedPackageId] = useState(initialServiceId);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>(initialAddonIds);
  const [selectedDate, setSelectedDate] = useState(getManilaDateString(0));
  const [selectedSlotStart, setSelectedSlotStart] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  // Confirmed booking state
  const [confirmedTicket, setConfirmedTicket] = useState<SukiTicketData | null>(null);

  const activeVehicle =
    vehicles.find((v) => v.vehicle_id === selectedVehicleId) ??
    (initialVehicleTypeId
      ? vehicles.find((v) => v.vehicle_type_id === initialVehicleTypeId)
      : undefined) ??
    vehicles[0] ??
    null;

  const vehicleTypeId = activeVehicle?.vehicle_type_id ?? '';

  const packages = useMemo(() => {
    if (!catalog || !vehicleTypeId) return [];
    return catalog.services
      .filter((s) => s.is_active && s.kind === 'package')
      .map((service) => ({
        service,
        rate: catalog.prices.find(
          (p) => p.service_id === service.service_id && p.vehicle_type_id === vehicleTypeId,
        ),
      }))
      .filter((x) => Boolean(x.rate));
  }, [catalog, vehicleTypeId]);

  const addons = useMemo(() => {
    if (!catalog || !vehicleTypeId) return [];
    return catalog.services
      .filter((s) => s.is_active && s.kind === 'addon')
      .map((service) => ({
        service,
        rate: catalog.prices.find(
          (p) => p.service_id === service.service_id && p.vehicle_type_id === vehicleTypeId,
        ),
      }))
      .filter((x) => Boolean(x.rate));
  }, [catalog, vehicleTypeId]);

  const activePackage =
    packages.find((p) => p.service.service_id === selectedPackageId) ?? packages[0] ?? null;

  const activeAddons = addons.filter((a) => selectedAddonIds.includes(a.service.service_id));

  const selectedServiceIds = useMemo(() => {
    const ids: string[] = [];
    if (activePackage) ids.push(activePackage.service.service_id);
    for (const a of activeAddons) ids.push(a.service.service_id);
    return ids;
  }, [activePackage, activeAddons]);

  const totalPhp = useMemo(() => {
    let sum = Number(activePackage?.rate?.price ?? 0);
    for (const a of activeAddons) sum += Number(a.rate?.price ?? 0);
    return sum;
  }, [activePackage, activeAddons]);

  const totalMinutes = useMemo(() => {
    let mins = activePackage?.rate?.duration_minutes ?? 0;
    for (const a of activeAddons) mins += a.rate?.duration_minutes ?? 0;
    return mins;
  }, [activePackage, activeAddons]);

  const dateChoices = useMemo(
    () =>
      Array.from({ length: 10 }, (_, idx) => {
        const value = getManilaDateString(idx);
        const label =
          idx === 0
            ? 'Today'
            : idx === 1
              ? 'Tomorrow'
              : formatManilaShortDate(`${value}T12:00:00+08:00`);
        return { value, label };
      }),
    [],
  );

  // Live sync available slots when bays fill up or open in real time
  useRealtimeSync('book-wash-slots-realtime', [['available-slots']], Boolean(user));

  const { data: slots = [], isLoading: loadingSlots } = useQuery({
    queryKey: ['available-slots', selectedDate, vehicleTypeId, selectedServiceIds.join(',')],
    enabled: Boolean(selectedDate && vehicleTypeId && selectedServiceIds.length > 0),
    refetchInterval: 15_000,
    queryFn: async () => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('get_available_slots', {
        p_date: selectedDate,
        p_vehicle_type_id: vehicleTypeId,
        p_service_ids: selectedServiceIds,
        p_slot_step_minutes: 30,
      });
      if (error) throw error;
      return (data ?? []) as AvailableSlot[];
    },
  });

  // Notify live when maximum bays are occupied and no slots remain for the selected date
  const prevSlotsCountRef = useRef<number | null>(null);
  useEffect(() => {
    if (loadingSlots || !selectedDate || !vehicleTypeId) return;
    if (prevSlotsCountRef.current !== null && prevSlotsCountRef.current > 0 && slots.length === 0) {
      pushToast({
        title: 'All wash bays are now full',
        description: 'Maximum bay capacity was just reached for this date. Pick another day.',
        tone: 'negative',
      });
    }
    prevSlotsCountRef.current = slots.length;
  }, [loadingSlots, pushToast, selectedDate, slots.length, vehicleTypeId]);

  const activeSlot = slots.find((s) => s.starts_at === selectedSlotStart) ?? null;

  const toggleAddon = (id: string) => {
    setSelectedSlotStart('');
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleQuickAddVehicle = async () => {
    const chosenType = quickTypeId || activeTypes[0]?.vehicle_type_id;
    if (!quickPlate.trim() || !quickModel.trim() || !chosenType) return;
    setQuickPlateError(null);
    setAddingVehicle(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('save_customer_vehicle', {
        p_plate_number: quickPlate.trim().toUpperCase(),
        p_model: quickModel.trim(),
        p_vehicle_type_id: chosenType,
      });
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ['my-vehicles'] });
      if (data?.vehicle?.vehicle_id) {
        setSelectedVehicleId(data.vehicle.vehicle_id);
      }
      setQuickPlate('');
      setQuickModel('');
      pushToast({ title: 'Vehicle saved', tone: 'positive' });
    } catch (err) {
      const msg = formatRpcError(err);
      if (msg.toLowerCase().includes('plate')) {
        setQuickPlateError(msg);
      }
      pushToast({ title: 'Could not save vehicle', description: msg, tone: 'negative' });
    } finally {
      setAddingVehicle(false);
    }
  };

  const handleConfirm = async () => {
    if (!activeVehicle || selectedServiceIds.length === 0 || !activeSlot) return;
    setSubmitting(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_booking', {
        p_vehicle_id: activeVehicle.vehicle_id,
        p_service_ids: selectedServiceIds,
        p_starts_at: activeSlot.starts_at,
        p_request_key: crypto.randomUUID(),
      });
      if (error) throw error;

      const booking = data.booking as BookingRow;
      const eventId = data.event_id as string | undefined;

      // Immediately dispatch email + SMS confirmation so delivery happens in seconds
      const dispatchResults = await dispatchNotificationEvent(eventId);
      const deliveries: DeliveryStatusChip[] =
        dispatchResults.length > 0
          ? dispatchResults.map((r) => ({
              channel: r.channel,
              status: r.delivery_status,
            }))
          : [
              { channel: 'email', status: 'pending' },
              { channel: 'sms', status: 'pending' },
            ];

      setConfirmedTicket({
        bookingCode: booking.booking_code,
        qrValue: booking.qr_token,
        status: booking.status,
        plateNumber: activeVehicle.plate_number,
        vehicleModel: activeVehicle.model,
        vehicleType: typeMap.get(activeVehicle.vehicle_type_id),
        customerName: customer?.full_name,
        packageName: activePackage?.service.name ?? 'Wash package',
        addons: activeAddons.map((a) => a.service.name),
        bayName: data.bay_id ? bayMap.get(data.bay_id) ?? 'Assigned bay' : undefined,
        slotLabel: `${formatManilaShortDate(activeSlot.starts_at)}, ${formatManilaTime(activeSlot.starts_at)}`,
        durationMinutes: Number(data.total_duration_minutes ?? totalMinutes),
        totalPhp: Number(data.total_price ?? totalPhp),
        deliveries,
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-bookings'] }),
        queryClient.invalidateQueries({ queryKey: ['my-job-tracker'] }),
        queryClient.invalidateQueries({ queryKey: ['my-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['unread-notifications-count'] }),
        queryClient.invalidateQueries({ queryKey: ['available-slots'] }),
      ]);
      void queryClient.refetchQueries({ queryKey: ['my-bookings'] });
      void queryClient.refetchQueries({ queryKey: ['my-job-tracker'] });
      pushToast({
        title: `Booking confirmed (${booking.booking_code})`,
        description: 'Show this ticket QR at the counter when you arrive.',
        tone: 'positive',
      });
    } catch (err) {
      pushToast({
        title: 'Could not reserve slot',
        description: formatRpcError(err),
        tone: 'negative',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedTicket) {
    return (
      <PublicShell>
        <main className="mx-auto max-w-[520px] px-5 py-10 sm:py-14 space-y-6">
          <BlurFade delay={0.04} className="space-y-1.5">
            <h1 className="font-display text-[32px] font-semibold leading-tight tracking-[-0.025em]">
              Bay reserved
            </h1>
            <p className="text-[15px] text-ink-secondary">
              Show this ticket QR or booking code to the cashier when you pull in.
            </p>
          </BlurFade>

          <BlurFade delay={0.1}>
            <SukiTicket ticket={confirmedTicket} variant="full" />
          </BlurFade>

          <div className="flex flex-wrap items-center gap-3">
            <Link to="/bookings" className="flex-1">
              <ShimmerButton className="w-full">
                View my bookings and tracker
              </ShimmerButton>
            </Link>
            <Button
              variant="secondary"
              size="lg"
              className="rounded-full"
              onClick={() => {
                setConfirmedTicket(null);
                setSelectedSlotStart('');
              }}
            >
              Book another
            </Button>
          </div>
        </main>
      </PublicShell>
    );
  }

  const previewTicket: SukiTicketData = {
    bookingCode: 'NEW TICKET',
    status: 'confirmed',
    plateNumber: activeVehicle?.plate_number ?? 'ABC 1234',
    vehicleModel: activeVehicle?.model ?? 'Select a vehicle',
    vehicleType: activeVehicle ? typeMap.get(activeVehicle.vehicle_type_id) : undefined,
    packageName: activePackage?.service.name ?? 'Choose a wash package',
    addons: activeAddons.map((a) => a.service.name),
    slotLabel: activeSlot
      ? `${formatManilaShortDate(activeSlot.starts_at)}, ${formatManilaTime(activeSlot.starts_at)}`
      : 'Pick a date and time',
    durationMinutes: totalMinutes || undefined,
    totalPhp,
  };

  const canConfirm = Boolean(activeVehicle && activePackage && activeSlot && !submitting);

  return (
    <PublicShell hideMobileNav>
      <main className="mx-auto max-w-[1200px] px-4 pt-6 pb-36 sm:px-8 sm:pt-8 lg:pb-16 space-y-6">
        <BlurFade delay={0.04} className="space-y-1">
          <Link
            to="/bookings"
            className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted hover:text-ink mb-2"
          >
            <ArrowLeft className="size-3.5 stroke-[1.5]" />
            <span>Back to my bookings</span>
          </Link>
          <h1 className="font-display text-[32px] sm:text-[40px] font-semibold leading-tight tracking-[-0.025em]">
            Book a wash
          </h1>
          <p className="text-[15px] text-ink-secondary">
            Pick your car, services, and an open bay slot. Your confirmation goes out by email and SMS.
          </p>
        </BlurFade>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
          {/* Left column: single-page choices */}
          <div className="lg:col-span-7 space-y-8">
            {/* 1. Vehicle */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[20px] font-medium text-ink">Vehicle</h2>
                <Link to="/vehicles" className="text-[13px] font-medium text-accent hover:underline">
                  Manage cars
                </Link>
              </div>

              {loadingVehicles ? (
                <div className="h-20 rounded-[12px] border border-hairline bg-surface animate-pulse" />
              ) : vehicles.length === 0 ? (
                <div className="rounded-[14px] border border-hairline bg-surface p-5 space-y-3">
                  <p className="text-[14px] font-medium text-ink">Add your car to see exact prices</p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="q-plate">Plate</Label>
                      <Input
                        id="q-plate"
                        value={quickPlate}
                        onChange={(e) => {
                          setQuickPlate(e.target.value.toUpperCase());
                          if (quickPlateError) setQuickPlateError(null);
                        }}
                        aria-invalid={Boolean(quickPlateError)}
                        placeholder="NBC 4821"
                        className={
                          quickPlateError
                            ? 'font-mono uppercase border-negative focus:border-negative'
                            : 'font-mono uppercase'
                        }
                      />
                      {quickPlateError && (
                        <p role="alert" className="text-[12px] text-negative">
                          {quickPlateError}
                        </p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="q-model">Model</Label>
                      <Input
                        id="q-model"
                        list="car-models-list"
                        value={quickModel}
                        onChange={(e) => setQuickModel(e.target.value)}
                        placeholder="Toyota Vios"
                      />
                      <CarModelDatalist />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="q-type">Size</Label>
                      <select
                        id="q-type"
                        value={quickTypeId || activeTypes[0]?.vehicle_type_id || ''}
                        onChange={(e) => setQuickTypeId(e.target.value)}
                        className="flex h-11 sm:h-10 w-full rounded-[12px] sm:rounded-[9px] border border-hairline bg-surface px-3.5 sm:px-3 text-[16px] sm:text-[14px] text-ink"
                      >
                        {activeTypes.map((vt) => (
                          <option key={vt.vehicle_type_id} value={vt.vehicle_type_id}>
                            {vt.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleQuickAddVehicle}
                    disabled={addingVehicle || !quickPlate.trim() || !quickModel.trim()}
                  >
                    <Plus />
                    {addingVehicle ? 'Saving' : 'Save car and continue'}
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {vehicles.map((veh) => {
                    const isSelected = activeVehicle?.vehicle_id === veh.vehicle_id;
                    return (
                      <button
                        key={veh.vehicle_id}
                        type="button"
                        onClick={() => {
                          setSelectedVehicleId(veh.vehicle_id);
                          setSelectedSlotStart('');
                        }}
                        className={cn(
                          'flex flex-col items-start gap-1.5 rounded-[18px] border p-4 text-left cursor-pointer shadow-[var(--shadow-sm)]',
                          'transition-[border-color,background-color] duration-150',
                          isSelected
                            ? 'border-accent bg-raised/45'
                            : 'border-hairline bg-surface hover:border-border-strong',
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <PlateBadge plate={veh.plate_number} size="sm" />
                          <span className="text-[12px] text-ink-muted">
                            {typeMap.get(veh.vehicle_type_id)}
                          </span>
                        </div>
                        <p className="text-[14px] font-medium text-ink">{veh.model}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 2. Wash package */}
            {activeVehicle && (
              <section className="space-y-3">
                <h2 className="font-display text-[20px] font-medium text-ink">
                  Wash package for {typeMap.get(activeVehicle.vehicle_type_id)}
                </h2>
                <div className="space-y-2.5">
                  {packages.map(({ service, rate }) => {
                    if (!rate) return null;
                    const isSelected = activePackage?.service.service_id === service.service_id;
                    return (
                      <button
                        key={service.service_id}
                        type="button"
                        onClick={() => {
                          setSelectedPackageId(service.service_id);
                          setSelectedSlotStart('');
                        }}
                        className={cn(
                          'w-full rounded-[18px] border p-4 text-left cursor-pointer shadow-[var(--shadow-sm)]',
                          'transition-[border-color,background-color] duration-150',
                          isSelected
                            ? 'border-accent bg-raised/45'
                            : 'border-hairline bg-surface hover:border-border-strong',
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <p className="text-[15px] font-medium text-ink">{service.name}</p>
                            <p className="text-[13px] text-ink-secondary">{service.inclusions}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-[16px] font-medium text-ink tabular-nums">
                              {formatPhp(rate.price)}
                            </p>
                            <p className="font-mono text-[12px] text-ink-muted tabular-nums">
                              {formatDuration(rate.duration_minutes)}
                            </p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 3. Optional add-ons */}
            {activeVehicle && addons.length > 0 && (
              <section className="space-y-3">
                <h2 className="font-display text-[20px] font-medium text-ink">Optional add-ons</h2>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {addons.map(({ service, rate }) => {
                    if (!rate) return null;
                    const checked = selectedAddonIds.includes(service.service_id);
                    return (
                      <button
                        key={service.service_id}
                        type="button"
                        onClick={() => toggleAddon(service.service_id)}
                        className={cn(
                          'flex items-start justify-between gap-3 rounded-[18px] border p-4 text-left cursor-pointer shadow-[var(--shadow-sm)]',
                          'transition-[border-color,background-color] duration-150',
                          checked
                            ? 'border-accent bg-raised/45'
                            : 'border-hairline bg-surface hover:border-border-strong',
                        )}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={cn(
                              'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[4px] border',
                              checked
                                ? 'border-accent bg-accent text-accent-foreground'
                                : 'border-border-strong bg-surface',
                            )}
                          >
                            {checked && <Check className="size-3 stroke-[2.2]" />}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[14px] font-medium text-ink">{service.name}</p>
                            <p className="text-[12px] text-ink-secondary line-clamp-2">
                              {service.inclusions}
                            </p>
                          </div>
                        </div>
                        <div className="text-right font-mono text-[13px] tabular-nums shrink-0">
                          <p className="font-medium text-ink">+{formatPhp(rate.price)}</p>
                          <p className="text-[11px] text-ink-muted">+{rate.duration_minutes}m</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 4. Date and bay slot */}
            {activeVehicle && activePackage && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h2 className="font-display text-[20px] font-medium text-ink">Date and time</h2>
                    <p className="text-[12.5px] text-ink-muted">
                      Each plate number can book once per day. Slots update live as bays fill up.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[12px] text-ink-muted">
                    <Clock className="size-3.5 stroke-[1.5]" />
                    Asia/Manila time
                  </span>
                </div>

                {/* Date strip */}
                <div className="flex gap-2 overflow-x-auto pb-1.5 snap-x">
                  {dateChoices.map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => {
                        setSelectedDate(d.value);
                        setSelectedSlotStart('');
                      }}
                      className={cn(
                        'shrink-0 snap-start min-h-[44px] sm:min-h-0 rounded-full border px-4 py-2 text-[14px] sm:text-[13px] font-medium cursor-pointer',
                        'transition-[border-color,background-color,color] duration-150',
                        selectedDate === d.value
                          ? 'border-accent bg-accent text-accent-foreground shadow-[var(--shadow-sm)]'
                          : 'border-hairline bg-surface text-ink-secondary hover:bg-raised/60 hover:text-ink',
                      )}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>

                {/* Slots grid */}
                {loadingSlots ? (
                  <div className="flex items-center gap-2 py-6 text-[14px] text-ink-muted">
                    <Loader2 className="size-4 animate-spin stroke-[1.5]" />
                    <span>Checking open bay slots</span>
                  </div>
                ) : slots.length === 0 ? (
                  <div
                    role="status"
                    className="flex items-start gap-3 rounded-[14px] border border-warning/35 bg-warning-soft p-4 text-[14px] text-warning"
                  >
                    <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-medium text-ink">All wash bays are currently occupied</p>
                      <p className="text-[13px] text-ink-secondary">
                        Maximum bay capacity is full for this date and package duration. Pick another day above to reserve an open bay.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {slots.map((slot) => {
                      const isSelected = selectedSlotStart === slot.starts_at;
                      return (
                        <button
                          key={slot.starts_at}
                          type="button"
                          onClick={() => setSelectedSlotStart(slot.starts_at)}
                          className={cn(
                            'min-h-[56px] rounded-[16px] border px-3.5 py-2.5 text-left cursor-pointer shadow-[var(--shadow-sm)]',
                            'transition-[border-color,background-color] duration-150',
                            isSelected
                              ? 'border-accent bg-raised/45'
                              : 'border-hairline bg-surface hover:border-border-strong',
                          )}
                        >
                          <p className="font-mono text-[14px] font-medium text-ink tabular-nums">
                            {formatManilaTime(slot.starts_at)}
                          </p>
                          <p className="text-[12px] text-ink-muted tabular-nums mt-0.5">
                            {slot.open_bay_count} {slot.open_bay_count === 1 ? 'bay' : 'bays'} open
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>

          {/* Right column: Sticky ticket preview on desktop */}
          <aside className="hidden lg:block lg:col-span-5 lg:sticky lg:top-24 space-y-4">
            <SukiTicket
              ticket={previewTicket}
              variant="full"
              footer={
                <ShimmerButton
                  className="w-full"
                  disabled={!canConfirm}
                  onClick={handleConfirm}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Reserving bay
                    </>
                  ) : (
                    <>
                      <Calendar />
                      Confirm booking · {formatPhp(totalPhp)}
                    </>
                  )}
                </ShimmerButton>
              }
            />
            <p className="text-[12px] text-ink-muted px-1">
              Payment is collected at the counter after your wash. Reschedule or cancel up to{' '}
              {formatDuration(catalog?.settings?.cancel_cutoff_minutes ?? 120)} before your slot.
            </p>
          </aside>
        </div>
      </main>

      {/* Pinned mobile bottom summary bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-surface/95 backdrop-blur-xl px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(22,36,54,0.08)] lg:hidden">
        <div className="mx-auto flex max-w-[640px] items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[19px] font-semibold text-ink tabular-nums leading-none">
              {formatPhp(totalPhp)}
            </p>
            <p className="text-[12.5px] text-ink-muted truncate mt-1">
              {totalMinutes > 0 ? formatDuration(totalMinutes) : 'Pick services'}
              {activeSlot ? ` · ${formatManilaTime(activeSlot.starts_at)}` : ' · Pick a time'}
            </p>
          </div>
          <ShimmerButton
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="h-12 px-5 shrink-0 text-[14.5px]"
          >
            {submitting ? 'Reserving' : 'Confirm booking'}
          </ShimmerButton>
        </div>
      </div>
    </PublicShell>
  );
}
