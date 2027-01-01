import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Car, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { CarModelDatalist } from '@/components/suki/car-model-datalist';
import { PlateBadge } from '@/components/suki/plate-badge';
import { PublicShell } from '@/components/suki/public-shell';
import { BlurFade } from '@/components/ui/blur-fade';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { useToast } from '@/components/ui/toast';
import { useCatalog } from '@/hooks/use-catalog';
import { requireSupabase } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';
import type { VehicleRow } from '@/lib/types';

export function VehiclesPage() {
  const { user } = useAuth();
  const { data: catalog } = useCatalog();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [searchParams] = useSearchParams();
  const isOnboarding = searchParams.get('onboarding') === '1';

  const activeTypes = (catalog?.vehicleTypes ?? []).filter((vt) => vt.is_active);
  const typeMap = new Map(activeTypes.map((vt) => [vt.vehicle_type_id, vt.name]));

  const { data: vehicles = [], isLoading } = useQuery({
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

  const [editing, setEditing] = useState<VehicleRow | null>(null);
  const [plate, setPlate] = useState('');
  const [model, setModel] = useState('');
  const [vehicleTypeId, setVehicleTypeId] = useState('');
  const [plateError, setPlateError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deactivating, setDeactivating] = useState<VehicleRow | null>(null);
  const [removing, setRemoving] = useState(false);

  const selectedTypeId = vehicleTypeId || activeTypes[0]?.vehicle_type_id || '';

  const resetForm = () => {
    setEditing(null);
    setPlate('');
    setModel('');
    setVehicleTypeId(activeTypes[0]?.vehicle_type_id ?? '');
  };

  const startEdit = (v: VehicleRow) => {
    setEditing(v);
    setPlate(v.plate_number);
    setModel(v.model);
    setVehicleTypeId(v.vehicle_type_id);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTypeId) return;
    setPlateError(null);
    const normalizedPlate = plate.trim().toUpperCase();
    const plateKey = normalizedPlate.replace(/[^A-Z0-9]/g, '');
    const isLocalDuplicate = vehicles.some(
      (v) =>
        v.plate_number.toUpperCase().replace(/[^A-Z0-9]/g, '') === plateKey &&
        v.vehicle_id !== editing?.vehicle_id,
    );
    if (isLocalDuplicate) {
      const msg = 'Plate number is already registered';
      setPlateError(msg);
      pushToast({ title: msg, tone: 'negative' });
      return;
    }

    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('save_customer_vehicle', {
        p_plate_number: normalizedPlate,
        p_model: model.trim(),
        p_vehicle_type_id: selectedTypeId,
        p_vehicle_id: editing?.vehicle_id ?? null,
      });
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ['my-vehicles'] });
      pushToast({
        title: editing ? 'Vehicle updated' : 'Vehicle saved',
        tone: 'positive',
      });
      resetForm();
    } catch (err) {
      const msg = formatRpcError(err);
      if (msg.toLowerCase().includes('plate')) {
        setPlateError(msg);
      }
      pushToast({
        title: 'Could not save vehicle',
        description: msg,
        tone: 'negative',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!deactivating) return;
    setRemoving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('deactivate_vehicle', {
        p_vehicle_id: deactivating.vehicle_id,
        p_reason: 'Removed by customer',
      });
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ['my-vehicles'] });
      pushToast({ title: 'Vehicle removed', tone: 'default' });
      setDeactivating(null);
    } catch (err) {
      pushToast({
        title: 'Could not remove vehicle',
        description: formatRpcError(err),
        tone: 'negative',
      });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <PublicShell>
      <main className="mx-auto max-w-[960px] px-4 py-7 sm:px-8 sm:py-10 space-y-7 sm:space-y-8">
        <BlurFade delay={0.04}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <h1 className="font-display text-[30px] sm:text-[38px] font-semibold leading-tight tracking-[-0.025em]">
                {isOnboarding && vehicles.length === 0 ? 'Add your first car' : 'My cars'}
              </h1>
              <p className="text-[15px] text-ink-secondary">
                Saved plates let you pick a wash package with exact pricing for your vehicle size.
              </p>
            </div>
            {vehicles.length > 0 && (
              <Link to="/bookings/new" className="w-full sm:w-auto">
                <ShimmerButton className="h-12 sm:h-11 w-full sm:w-auto">
                  Book a wash
                  <ArrowRight />
                </ShimmerButton>
              </Link>
            )}
          </div>
        </BlurFade>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
          {/* Add / Edit form */}
          <form
            onSubmit={handleSave}
            className="lg:col-span-5 rounded-[22px] border border-hairline bg-surface p-6 shadow-[var(--shadow-sm)] space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[18px] font-medium text-ink">
                {editing ? 'Edit vehicle' : 'Register a vehicle'}
              </h2>
              {editing && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[12px] text-ink-muted hover:text-ink"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="veh-plate">
                Plate number <span className="text-negative" aria-hidden="true">*</span>
              </Label>
              <Input
                id="veh-plate"
                required
                maxLength={20}
                value={plate}
                onChange={(e) => {
                  setPlate(e.target.value.toUpperCase());
                  if (plateError) setPlateError(null);
                }}
                aria-invalid={Boolean(plateError)}
                placeholder="NBC 4821"
                className={
                  plateError
                    ? 'font-mono uppercase border-negative focus:border-negative'
                    : 'font-mono uppercase'
                }
              />
              {plateError && (
                <p role="alert" className="text-[12px] text-negative">
                  {plateError}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="veh-model">Make and model</Label>
              <Input
                id="veh-model"
                list="car-models-list"
                required
                maxLength={100}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Toyota Vios 1.3 XLE"
              />
              <CarModelDatalist />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="veh-type">Vehicle size</Label>
              <select
                id="veh-type"
                value={selectedTypeId}
                onChange={(e) => setVehicleTypeId(e.target.value)}
                className="flex h-11 sm:h-10 w-full rounded-[12px] sm:rounded-[9px] border border-hairline bg-surface px-3.5 sm:px-3 text-[16px] sm:text-[14px] text-ink focus:border-accent focus:outline-none"
              >
                {activeTypes.map((vt) => (
                  <option key={vt.vehicle_type_id} value={vt.vehicle_type_id}>
                    {vt.name}
                  </option>
                ))}
              </select>
            </div>

            <Button type="submit" variant="primary" className="w-full" disabled={saving || !selectedTypeId}>
              {saving ? (
                <>
                  <Loader2 className="animate-spin" />
                  Saving
                </>
              ) : editing ? (
                'Update vehicle'
              ) : (
                <>
                  <Plus />
                  Save vehicle
                </>
              )}
            </Button>
          </form>

          {/* Saved list */}
          <div className="lg:col-span-7 space-y-3">
            {isLoading ? (
              <div className="h-32 rounded-[14px] border border-hairline bg-surface animate-pulse" />
            ) : vehicles.length === 0 ? (
              <div className="rounded-[14px] border border-hairline bg-surface p-8 text-center space-y-2">
                <Car className="mx-auto size-6 text-ink-muted stroke-[1.5]" />
                <p className="text-[15px] font-medium text-ink">No saved vehicles yet</p>
                <p className="text-[13px] text-ink-secondary">
                  Add your plate and model on the left so you can book your first wash bay.
                </p>
              </div>
            ) : (
              vehicles.map((veh) => (
                <div
                  key={veh.vehicle_id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-[20px] border border-hairline bg-surface p-4 sm:p-5 shadow-[var(--shadow-sm)]"
                >
                  <div className="space-y-1.5 min-w-0">
                    <PlateBadge plate={veh.plate_number} size="md" />
                    <p className="text-[15px] font-medium text-ink truncate">{veh.model}</p>
                    <p className="text-[13px] text-ink-secondary">
                      {typeMap.get(veh.vehicle_type_id) ?? 'Vehicle'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-0 border-hairline">
                    <Link to={`/bookings/new?vehicle=${veh.vehicle_id}`} className="flex-1 sm:flex-none">
                      <Button variant="secondary" size="sm" className="min-h-[42px] sm:min-h-0 w-full sm:w-auto rounded-full px-4">
                        Book wash
                      </Button>
                    </Link>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-10 sm:size-9 rounded-full"
                      onClick={() => startEdit(veh)}
                      aria-label={`Edit ${veh.plate_number}`}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-10 sm:size-9 rounded-full"
                      onClick={() => setDeactivating(veh)}
                      aria-label={`Remove ${veh.plate_number}`}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </main>

      <Dialog
        open={Boolean(deactivating)}
        onClose={() => setDeactivating(null)}
        title="Remove this vehicle"
        description="Past bookings and receipts for this plate stay intact, and you can add the plate again later."
      >
        <div className="space-y-4">
          {deactivating && (
            <div className="rounded-[10px] border border-hairline bg-page p-3.5 space-y-1">
              <PlateBadge plate={deactivating.plate_number} size="sm" />
              <p className="text-[14px] text-ink">{deactivating.model}</p>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeactivating(null)}>
              Keep vehicle
            </Button>
            <Button variant="destructive" onClick={handleRemove} disabled={removing}>
              {removing ? 'Removing' : 'Remove vehicle'}
            </Button>
          </div>
        </div>
      </Dialog>
    </PublicShell>
  );
}
