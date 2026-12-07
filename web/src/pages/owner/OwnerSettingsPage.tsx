import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { useCatalog } from '@/hooks/use-catalog';
import { requireSupabase, WEEKDAY_NAMES } from '@/lib/api';
import { formatRpcError } from '@/lib/errors';
import type { OperatingHoursRow, PaymentMethodRow, ServiceRow } from '@/lib/types';
import { OwnerLayout } from '@/pages/owner/OwnerLayout';

const ALLOWED_QR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_QR_RAW_BYTES = 2 * 1024 * 1024;
const MAX_QR_DATA_URL_LEN = 450_000;

async function reencodeQrToPngDataUrl(file: File): Promise<string> {
  if (!ALLOWED_QR_TYPES.has(file.type)) {
    throw new Error('Only PNG, JPEG, or WebP images are allowed.');
  }
  if (file.size > MAX_QR_RAW_BYTES) {
    throw new Error('Image must be smaller than 2 MB.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });
    const maxDim = 512;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl.startsWith('data:image/png;base64,') || dataUrl.length > MAX_QR_DATA_URL_LEN) {
      throw new Error('Re-encoded QR image exceeds 450 KB limit. Try a smaller image.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

type SettingsTab = 'rules' | 'hours' | 'bays' | 'services' | 'payments';

export function OwnerSettingsPage() {
  const { data: catalog } = useCatalog();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<SettingsTab>('rules');
  const [saving, setSaving] = useState(false);

  // Shop rules state
  const [timezone, setTimezone] = useState('Asia/Manila');
  const [turnaround, setTurnaround] = useState(15);
  const [cancelCutoff, setCancelCutoff] = useState(120);
  const [lateGrace, setLateGrace] = useState(15);
  const [reminderLead, setReminderLead] = useState(60);

  // Operating hours state
  const [hoursDraft, setHoursDraft] = useState<OperatingHoursRow[]>([]);

  // Bays & Vehicle types
  const [newBayName, setNewBayName] = useState('');
  const [newTypeName, setNewTypeName] = useState('');
  const [newMethodName, setNewMethodName] = useState('');

  // Service editor state
  const [editingService, setEditingService] = useState<ServiceRow | null>(null);
  const [svcName, setSvcName] = useState('');
  const [svcKind, setSvcKind] = useState<'package' | 'addon'>('package');
  const [svcInclusions, setSvcInclusions] = useState('');
  const [svcActive, setSvcActive] = useState(true);
  const [svcPrices, setSvcPrices] = useState<Record<string, { price: string; duration: string }>>({});

  const { data: paymentMethods = [] } = useQuery({
    queryKey: ['owner-payment-methods'],
    queryFn: async () => {
      const client = requireSupabase();
      const { data, error } = await client.from('payment_methods').select('*').order('name');
      if (error) throw error;
      return (data ?? []) as PaymentMethodRow[];
    },
  });

  useEffect(() => {
    if (!catalog) return;
    if (catalog.settings) {
      setTimezone(catalog.settings.timezone);
      setTurnaround(catalog.settings.turnaround_minutes);
      setCancelCutoff(catalog.settings.cancel_cutoff_minutes);
      setLateGrace(catalog.settings.late_grace_minutes);
      setReminderLead(catalog.settings.reminder_lead_minutes);
    }
    if (catalog.hours.length > 0) {
      setHoursDraft(catalog.hours);
    } else {
      setHoursDraft(
        [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
          weekday,
          opens_at: '07:00:00',
          closes_at: '19:00:00',
          is_closed: false,
        })),
      );
    }
  }, [catalog]);

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['public-catalog'] });
    await queryClient.invalidateQueries({ queryKey: ['owner-payment-methods'] });
  };

  const saveRules = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('upsert_shop_settings', {
        p_timezone: timezone,
        p_turnaround_minutes: Number(turnaround),
        p_cancel_cutoff_minutes: Number(cancelCutoff),
        p_late_grace_minutes: Number(lateGrace),
        p_reminder_lead_minutes: Number(reminderLead),
        p_reason: 'Updated from owner settings',
      });
      if (error) throw error;
      await refreshAll();
      pushToast({ title: 'Shop rules saved', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Could not save rules', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  const saveHours = async () => {
    setSaving(true);
    try {
      const client = requireSupabase();
      const payload = hoursDraft.map((h) => ({
        weekday: h.weekday,
        is_closed: h.is_closed,
        opens_at: h.is_closed ? null : (h.opens_at ?? '07:00').slice(0, 5),
        closes_at: h.is_closed ? null : (h.closes_at ?? '19:00').slice(0, 5),
      }));
      const { error } = await client.rpc('upsert_operating_hours', {
        p_hours: payload,
        p_reason: 'Updated operating hours',
      });
      if (error) throw error;
      await refreshAll();
      pushToast({ title: 'Operating hours saved', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Could not save hours', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  const addOrToggleBay = async (name: string, isActive: boolean, bayId?: string) => {
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('upsert_bay', {
        p_name: name,
        p_is_active: isActive,
        p_bay_id: bayId ?? null,
        p_reason: bayId ? 'Toggled bay status' : 'Added wash bay',
      });
      if (error) throw error;
      setNewBayName('');
      await refreshAll();
      pushToast({ title: bayId ? 'Bay updated' : 'Bay added', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Bay update failed', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  const addOrToggleVehicleType = async (name: string, isActive: boolean, vehicleTypeId?: string) => {
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('upsert_vehicle_type', {
        p_name: name,
        p_is_active: isActive,
        p_vehicle_type_id: vehicleTypeId ?? null,
        p_reason: vehicleTypeId ? 'Updated vehicle type' : 'Added vehicle type',
      });
      if (error) throw error;
      setNewTypeName('');
      await refreshAll();
      pushToast({ title: vehicleTypeId ? 'Vehicle type updated' : 'Vehicle type added', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Update failed', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  const addOrTogglePaymentMethod = async (
    name: string,
    isActive: boolean,
    methodId?: string,
    qrOpts?: { qrImageData?: string; clearQr?: boolean; reason?: string },
  ) => {
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('upsert_payment_method', {
        p_name: name,
        p_is_active: isActive,
        p_method_id: methodId ?? null,
        p_reason: qrOpts?.reason ?? (methodId ? 'Updated payment method' : 'Added payment method'),
        p_qr_image_data: qrOpts?.qrImageData ?? null,
        p_clear_qr: qrOpts?.clearQr ?? false,
      });
      if (error) throw error;
      setNewMethodName('');
      await refreshAll();
      pushToast({ title: 'Payment methods updated', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Update failed', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  const handleQrFileSelected = async (pm: PaymentMethodRow, file: File | undefined) => {
    if (!file) return;
    try {
      const pngDataUrl = await reencodeQrToPngDataUrl(file);
      await addOrTogglePaymentMethod(pm.name, pm.is_active, pm.method_id, {
        qrImageData: pngDataUrl,
        reason: `Uploaded QR image for ${pm.name}`,
      });
    } catch (err) {
      pushToast({
        title: 'Invalid QR image',
        description: err instanceof Error ? err.message : 'Could not process image.',
        tone: 'negative',
      });
    }
  };

  const startEditService = (svc: ServiceRow) => {
    setEditingService(svc);
    setSvcName(svc.name);
    setSvcKind(svc.kind);
    setSvcInclusions(svc.inclusions);
    setSvcActive(svc.is_active);
    const map: Record<string, { price: string; duration: string }> = {};
    for (const vt of catalog?.vehicleTypes ?? []) {
      const existing = catalog?.prices.find(
        (p) => p.service_id === svc.service_id && p.vehicle_type_id === vt.vehicle_type_id,
      );
      map[vt.vehicle_type_id] = {
        price: existing ? String(Number(existing.price)) : '',
        duration: existing ? String(existing.duration_minutes) : '',
      };
    }
    setSvcPrices(map);
  };

  const resetServiceForm = () => {
    setEditingService(null);
    setSvcName('');
    setSvcKind('package');
    setSvcInclusions('');
    setSvcActive(true);
    setSvcPrices({});
  };

  const saveService = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const client = requireSupabase();
      const pricesPayload = Object.entries(svcPrices)
        .filter(([, val]) => val.price !== '' && val.duration !== '')
        .map(([vehicle_type_id, val]) => ({
          vehicle_type_id,
          price: Number(val.price),
          duration_minutes: Number(val.duration),
        }));

      const { error } = await client.rpc('upsert_service', {
        p_name: svcName.trim(),
        p_kind: svcKind,
        p_inclusions: svcInclusions.trim(),
        p_is_active: svcActive,
        p_prices: pricesPayload,
        p_service_id: editingService?.service_id ?? null,
        p_reason: editingService ? 'Updated service from owner catalog' : 'Created service',
      });
      if (error) throw error;
      await refreshAll();
      resetServiceForm();
      pushToast({ title: editingService ? 'Service updated' : 'Service added', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Could not save service', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <OwnerLayout>
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-[30px] font-medium tracking-[-0.02em]">
            Shop and catalog
          </h1>
          <p className="text-[14px] text-ink-secondary">
            Every change logs to the audit trail without altering historical tickets or receipts.
          </p>
        </div>

        {/* Section tabs */}
        <div className="inline-flex flex-wrap gap-1.5 rounded-full border border-hairline bg-surface p-1.5 shadow-[var(--shadow-sm)]">
          {(
            [
              ['rules', 'Shop rules'],
              ['hours', 'Operating hours'],
              ['bays', 'Bays and vehicle sizes'],
              ['services', 'Services and prices'],
              ['payments', 'Payment methods'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={
                tab === key
                  ? 'rounded-full bg-accent px-4 py-1.5 text-[13px] font-medium text-accent-foreground shadow-[var(--shadow-sm)] cursor-pointer transition-colors duration-150'
                  : 'rounded-full px-4 py-1.5 text-[13px] font-medium text-ink-secondary hover:bg-raised/60 hover:text-ink cursor-pointer transition-colors duration-150'
              }
            >
              {label}
            </button>
          ))}
        </div>

        {/* 1. Shop rules */}
        {tab === 'rules' && (
          <form
            onSubmit={saveRules}
            className="max-w-[560px] rounded-[22px] border border-hairline bg-surface p-6 space-y-4 shadow-[var(--shadow-sm)]"
          >
            <div className="space-y-1.5">
              <Label htmlFor="set-tz">Shop timezone</Label>
              <Input id="set-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="set-turn">Bay turnaround (min)</Label>
                <Input
                  id="set-turn"
                  type="number"
                  min={0}
                  value={turnaround}
                  onChange={(e) => setTurnaround(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-cutoff">Cancel/reschedule cutoff (min)</Label>
                <Input
                  id="set-cutoff"
                  type="number"
                  min={0}
                  value={cancelCutoff}
                  onChange={(e) => setCancelCutoff(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-grace">Late-arrival grace (min)</Label>
                <Input
                  id="set-grace"
                  type="number"
                  min={0}
                  value={lateGrace}
                  onChange={(e) => setLateGrace(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-rem">Reminder lead time (min)</Label>
                <Input
                  id="set-rem"
                  type="number"
                  min={0}
                  value={reminderLead}
                  onChange={(e) => setReminderLead(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
            </div>

            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              Save shop rules
            </Button>
          </form>
        )}

        {/* 2. Operating hours */}
        {tab === 'hours' && (
          <div className="max-w-[680px] rounded-[14px] border border-hairline bg-surface p-6 space-y-4 shadow-[var(--shadow-sm)]">
            <div className="divide-y divide-hairline">
              {hoursDraft.map((row, idx) => (
                <div
                  key={row.weekday}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0"
                >
                  <span className="w-28 text-[14px] font-medium text-ink">
                    {WEEKDAY_NAMES[row.weekday]}
                  </span>

                  <label className="inline-flex items-center gap-2 text-[13px] text-ink-secondary">
                    <input
                      type="checkbox"
                      checked={row.is_closed}
                      onChange={(e) =>
                        setHoursDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, is_closed: e.target.checked } : item,
                          ),
                        )
                      }
                      className="size-4 accent-[var(--accent)]"
                    />
                    Closed
                  </label>

                  <div className="flex items-center gap-2">
                    <Input
                      type="time"
                      disabled={row.is_closed}
                      value={(row.opens_at ?? '07:00').slice(0, 5)}
                      onChange={(e) =>
                        setHoursDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, opens_at: e.target.value } : item,
                          ),
                        )
                      }
                      className="w-32 font-mono"
                    />
                    <span className="text-ink-muted">to</span>
                    <Input
                      type="time"
                      disabled={row.is_closed}
                      value={(row.closes_at ?? '19:00').slice(0, 5)}
                      onChange={(e) =>
                        setHoursDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, closes_at: e.target.value } : item,
                          ),
                        )
                      }
                      className="w-32 font-mono"
                    />
                  </div>
                </div>
              ))}
            </div>

            <Button variant="primary" onClick={saveHours} disabled={saving}>
              Save operating hours
            </Button>
          </div>
        )}

        {/* 3. Bays & Vehicle Types */}
        {tab === 'bays' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-[14px] border border-hairline bg-surface p-5 space-y-4">
              <h2 className="font-display text-[18px] font-medium text-ink">Wash bays</h2>
              <div className="flex gap-2">
                <Input
                  value={newBayName}
                  onChange={(e) => setNewBayName(e.target.value)}
                  placeholder="Bay 4"
                />
                <Button
                  variant="primary"
                  disabled={!newBayName.trim() || saving}
                  onClick={() => void addOrToggleBay(newBayName.trim(), true)}
                >
                  <Plus />
                  Add
                </Button>
              </div>
              <div className="divide-y divide-hairline">
                {(catalog?.bays ?? []).map((bay) => (
                  <div key={bay.bay_id} className="flex items-center justify-between py-2.5">
                    <span className={bay.is_active ? 'text-ink font-medium' : 'text-ink-muted line-through'}>
                      {bay.name}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={saving}
                      onClick={() => void addOrToggleBay(bay.name, !bay.is_active, bay.bay_id)}
                    >
                      {bay.is_active ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-[14px] border border-hairline bg-surface p-5 space-y-4">
              <h2 className="font-display text-[18px] font-medium text-ink">Vehicle sizes</h2>
              <div className="flex gap-2">
                <Input
                  value={newTypeName}
                  onChange={(e) => setNewTypeName(e.target.value)}
                  placeholder="Van or Pickup"
                />
                <Button
                  variant="primary"
                  disabled={!newTypeName.trim() || saving}
                  onClick={() => void addOrToggleVehicleType(newTypeName.trim(), true)}
                >
                  <Plus />
                  Add
                </Button>
              </div>
              <div className="divide-y divide-hairline">
                {(catalog?.vehicleTypes ?? []).map((vt) => (
                  <div key={vt.vehicle_type_id} className="flex items-center justify-between py-2.5">
                    <span className={vt.is_active ? 'text-ink font-medium' : 'text-ink-muted line-through'}>
                      {vt.name}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={saving}
                      onClick={() =>
                        void addOrToggleVehicleType(vt.name, !vt.is_active, vt.vehicle_type_id)
                      }
                    >
                      {vt.is_active ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 4. Services & Pricing Matrix */}
        {tab === 'services' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            <form
              onSubmit={saveService}
              className="lg:col-span-5 rounded-[14px] border border-hairline bg-surface p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[18px] font-medium text-ink">
                  {editingService ? 'Edit service' : 'Add service'}
                </h2>
                {editingService && (
                  <button
                    type="button"
                    onClick={resetServiceForm}
                    className="text-[12px] text-ink-muted hover:text-ink"
                  >
                    New service
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="svc-name">Service name</Label>
                <Input
                  id="svc-name"
                  required
                  value={svcName}
                  onChange={(e) => setSvcName(e.target.value)}
                  placeholder="Full Wash & Vacuum"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="svc-kind">Type</Label>
                  <select
                    id="svc-kind"
                    value={svcKind}
                    onChange={(e) => setSvcKind(e.target.value as 'package' | 'addon')}
                    className="flex h-10 w-full rounded-[9px] border border-hairline bg-surface px-3 text-[14px]"
                  >
                    <option value="package">Package</option>
                    <option value="addon">Add-on</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-[14px]">
                    <input
                      type="checkbox"
                      checked={svcActive}
                      onChange={(e) => setSvcActive(e.target.checked)}
                      className="size-4 accent-[var(--accent)]"
                    />
                    Active on menu
                  </label>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="svc-inc">Inclusions (separate steps with commas)</Label>
                <Input
                  id="svc-inc"
                  required
                  value={svcInclusions}
                  onChange={(e) => setSvcInclusions(e.target.value)}
                  placeholder="Pre-rinse, Snow foam wash, Vacuum, Tire black"
                />
              </div>

              <div className="space-y-2 border-t border-hairline pt-3">
                <p className="text-[13px] font-medium text-ink-secondary">
                  Price (PHP) and duration (min) by vehicle size
                </p>
                {(catalog?.vehicleTypes ?? []).map((vt) => (
                  <div key={vt.vehicle_type_id} className="grid grid-cols-12 items-center gap-2">
                    <span className="col-span-4 text-[13px] text-ink truncate">{vt.name}</span>
                    <Input
                      type="number"
                      min={0}
                      step="1"
                      placeholder="Price"
                      value={svcPrices[vt.vehicle_type_id]?.price ?? ''}
                      onChange={(e) =>
                        setSvcPrices((prev) => ({
                          ...prev,
                          [vt.vehicle_type_id]: {
                            price: e.target.value,
                            duration: prev[vt.vehicle_type_id]?.duration ?? '',
                          },
                        }))
                      }
                      className="col-span-4 h-9 font-mono"
                    />
                    <Input
                      type="number"
                      min={5}
                      step="5"
                      placeholder="Min"
                      value={svcPrices[vt.vehicle_type_id]?.duration ?? ''}
                      onChange={(e) =>
                        setSvcPrices((prev) => ({
                          ...prev,
                          [vt.vehicle_type_id]: {
                            price: prev[vt.vehicle_type_id]?.price ?? '',
                            duration: e.target.value,
                          },
                        }))
                      }
                      className="col-span-4 h-9 font-mono"
                    />
                  </div>
                ))}
              </div>

              <Button type="submit" variant="primary" className="w-full" disabled={saving}>
                {editingService ? 'Update service' : 'Save service'}
              </Button>
            </form>

            <div className="lg:col-span-7 space-y-2.5">
              {(catalog?.services ?? []).map((svc) => (
                <div
                  key={svc.service_id}
                  className="flex items-start justify-between gap-4 rounded-[12px] border border-hairline bg-surface p-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={svc.is_active ? 'font-medium text-ink' : 'text-ink-muted line-through'}>
                        {svc.name}
                      </span>
                      <span className="rounded-[5px] bg-raised px-1.5 py-0.5 text-[11px] text-ink-secondary">
                        {svc.kind === 'package' ? 'Package' : 'Add-on'}
                      </span>
                    </div>
                    <p className="text-[13px] text-ink-secondary">{svc.inclusions}</p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => startEditService(svc)}>
                    Edit
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. Payment methods */}
        {tab === 'payments' && (
          <div className="max-w-[560px] rounded-[14px] border border-hairline bg-surface p-5 space-y-4">
            <h2 className="font-display text-[18px] font-medium text-ink">Payment methods</h2>
            <div className="flex gap-2">
              <Input
                value={newMethodName}
                onChange={(e) => setNewMethodName(e.target.value)}
                placeholder="GCash, Maya, Card"
              />
              <Button
                variant="primary"
                disabled={!newMethodName.trim() || saving}
                onClick={() => void addOrTogglePaymentMethod(newMethodName.trim(), true)}
              >
                <Plus />
                Add
              </Button>
            </div>
            <div className="divide-y divide-hairline">
              {paymentMethods.map((pm) => {
                const isCash = pm.name.trim().toLowerCase() === 'cash';
                return (
                  <div key={pm.method_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="flex items-center gap-3">
                      {!isCash && pm.qr_image_data && (
                        <img
                          src={pm.qr_image_data}
                          alt={`${pm.name} QR`}
                          className="h-10 w-10 rounded-[6px] border border-hairline bg-white object-contain p-0.5"
                        />
                      )}
                      <span className={pm.is_active ? 'font-medium text-ink' : 'text-ink-muted line-through'}>
                        {pm.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {!isCash && (
                        <>
                          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-hairline bg-page px-2.5 text-[12px] font-medium text-ink-secondary hover:text-ink">
                            <Upload className="size-3.5" />
                            <span>{pm.qr_image_data ? 'Replace QR' : 'Upload QR'}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="sr-only"
                              disabled={saving}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                void handleQrFileSelected(pm, file);
                              }}
                            />
                          </label>
                          {pm.qr_image_data && (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={saving}
                              aria-label={`Remove QR for ${pm.name}`}
                              onClick={() =>
                                void addOrTogglePaymentMethod(pm.name, pm.is_active, pm.method_id, {
                                  clearQr: true,
                                  reason: `Removed QR image for ${pm.name}`,
                                })
                              }
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={() => void addOrTogglePaymentMethod(pm.name, !pm.is_active, pm.method_id)}
                      >
                        {pm.is_active ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </OwnerLayout>
  );
}
