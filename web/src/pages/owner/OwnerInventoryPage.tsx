import { useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpDown,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { requireSupabase } from '@/lib/api';
import { formatRpcError } from '@/lib/errors';
import { formatManilaShortDate, formatManilaTime } from '@/lib/format';
import type { StockItemRow, StockMovementRow } from '@/lib/types';
import { cn } from '@/lib/utils';
import { OwnerLayout } from '@/pages/owner/OwnerLayout';

export function OwnerInventoryPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ['owner-inventory'],
    queryFn: async () => {
      const client = requireSupabase();
      const [itemsRes, movsRes] = await Promise.all([
        client.from('stock_items').select('*').order('name'),
        client
          .from('stock_movements')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(80),
      ]);
      if (itemsRes.error) throw itemsRes.error;
      return {
        items: (itemsRes.data ?? []) as StockItemRow[],
        movements: (movsRes.data ?? []) as StockMovementRow[],
      };
    },
  });

  // Add / Edit item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StockItemRow | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemUnit, setItemUnit] = useState('Liters');
  const [itemReorder, setItemReorder] = useState('2');
  const [itemCarsPerUnit, setItemCarsPerUnit] = useState('3');
  const [itemOpeningQty, setItemOpeningQty] = useState('0');
  const [itemReason, setItemReason] = useState('');

  // Remove confirmation dialog state
  const [removingItem, setRemovingItem] = useState<StockItemRow | null>(null);
  const [removeReason, setRemoveReason] = useState('');
  const [showRemoved, setShowRemoved] = useState(false);

  // Record movement (restock / adjust in / adjust out) state
  const [movItemId, setMovItemId] = useState('');
  const [movKind, setMovKind] = useState<'receipt' | 'adjust_in' | 'adjust_out'>('receipt');
  const [movQty, setMovQty] = useState('1');
  const [movReason, setMovReason] = useState('');
  const [saving, setSaving] = useState(false);

  const allItems = data?.items ?? [];
  const movements = data?.movements ?? [];

  const activeItems = useMemo(() => allItems.filter((i) => i.is_active), [allItems]);
  const removedItems = useMemo(() => allItems.filter((i) => !i.is_active), [allItems]);
  const itemNameMap = useMemo(() => new Map(allItems.map((i) => [i.item_id, i])), [allItems]);
  const itemHasMovements = useMemo(
    () => new Set(movements.map((m) => m.item_id)),
    [movements],
  );

  const selectedItem =
    activeItems.find((i) => i.item_id === movItemId) ?? activeItems[0] ?? null;
  const selectedItemId = selectedItem?.item_id ?? '';

  const invalidateInventory = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['owner-inventory'] }),
      queryClient.invalidateQueries({ queryKey: ['cashier-board'] }),
      queryClient.invalidateQueries({ queryKey: ['owner-report'] }),
    ]);
  };

  const openAddModal = () => {
    setEditingItem(null);
    setItemName('');
    setItemUnit('Liters');
    setItemReorder('2');
    setItemCarsPerUnit('3');
    setItemOpeningQty('5');
    setItemReason('');
    setItemModalOpen(true);
  };

  const openEditModal = (item: StockItemRow) => {
    setEditingItem(item);
    setItemName(item.name);
    setItemUnit(item.unit);
    setItemReorder(String(Number(item.reorder_level)));
    setItemCarsPerUnit(String(item.cars_per_unit ?? 3));
    setItemOpeningQty('0');
    setItemReason('');
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const client = requireSupabase();
      const { data: saved, error } = await client.rpc('upsert_stock_item', {
        p_name: itemName.trim(),
        p_unit: itemUnit.trim(),
        p_reorder_level: Number(itemReorder),
        p_is_active: editingItem ? editingItem.is_active : true,
        p_item_id: editingItem?.item_id ?? null,
        p_reason:
          itemReason.trim() ||
          (editingItem ? 'Updated stock item details' : 'Added stock item from owner inventory'),
        p_cars_per_unit: Math.max(1, Math.round(Number(itemCarsPerUnit) || 3)),
      });
      if (error) throw error;

      // When adding a new item with an opening stock quantity > 0, log its opening receipt
      const opening = Number(itemOpeningQty);
      if (!editingItem && saved?.item_id && Number.isFinite(opening) && opening > 0) {
        const { error: movErr } = await client.rpc('record_stock_movement', {
          p_item_id: saved.item_id,
          p_kind: 'receipt',
          p_quantity: opening,
          p_request_key: crypto.randomUUID(),
          p_reason: 'Opening stock balance',
        });
        if (movErr) throw movErr;
      }

      setItemModalOpen(false);
      await invalidateInventory();
      pushToast({
        title: editingItem ? 'Stock item updated' : 'Stock item added',
        tone: 'positive',
      });
    } catch (err) {
      pushToast({
        title: editingItem ? 'Could not update item' : 'Could not add item',
        description: formatRpcError(err),
        tone: 'negative',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveItem = async () => {
    if (!removingItem) return;
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('upsert_stock_item', {
        p_name: removingItem.name,
        p_unit: removingItem.unit,
        p_reorder_level: Number(removingItem.reorder_level),
        p_is_active: false,
        p_item_id: removingItem.item_id,
        p_reason: removeReason.trim() || 'Removed from active inventory by owner',
      });
      if (error) throw error;
      setRemovingItem(null);
      setRemoveReason('');
      await invalidateInventory();
      pushToast({
        title: `${removingItem.name} removed`,
        description: 'Hidden from the cashier supplies list. Historical ledger entries stay intact.',
        tone: 'default',
      });
    } catch (err) {
      pushToast({ title: 'Could not remove item', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreItem = async (item: StockItemRow) => {
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('upsert_stock_item', {
        p_name: item.name,
        p_unit: item.unit,
        p_reorder_level: Number(item.reorder_level),
        p_is_active: true,
        p_item_id: item.item_id,
        p_reason: 'Restored to active inventory by owner',
      });
      if (error) throw error;
      await invalidateInventory();
      pushToast({ title: `${item.name} restored`, tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Could not restore item', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  const handleRecordMovement = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedItemId) return;
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('record_stock_movement', {
        p_item_id: selectedItemId,
        p_kind: movKind,
        p_quantity: Number(movQty),
        p_request_key: crypto.randomUUID(),
        p_reason: movReason.trim() || (movKind === 'receipt' ? 'Supplier delivery' : null),
      });
      if (error) throw error;
      setMovQty('1');
      setMovReason('');
      await invalidateInventory();
      pushToast({ title: 'Stock balance updated', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Adjustment failed', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSaving(false);
    }
  };

  const parsedQty = Number(movQty);
  const currentOnHand = selectedItem ? Number(selectedItem.on_hand) : 0;
  const delta =
    Number.isFinite(parsedQty) && parsedQty > 0
      ? movKind === 'adjust_out'
        ? -parsedQty
        : parsedQty
      : 0;
  const projectedBalance = currentOnHand + delta;

  const editingUnitLocked = Boolean(
    editingItem && (itemHasMovements.has(editingItem.item_id) || Number(editingItem.on_hand) > 0),
  );

  return (
    <OwnerLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <h1 className="font-display text-[32px] font-semibold tracking-[-0.025em]">
              Cleaning supplies inventory
            </h1>
            <p className="text-[14px] text-ink-secondary">
              Add products, edit reorder thresholds, adjust stock counts, or remove discontinued
              items. Changes sync immediately to the cashier supplies view.
            </p>
          </div>
          <Button variant="primary" className="rounded-full px-5" onClick={openAddModal}>
            <Plus />
            Add supply item
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left: Active & Removed Stock Table + Recent Ledger */}
          <div className="lg:col-span-8 space-y-5">
            <div className="rounded-[20px] border border-hairline bg-surface overflow-x-auto shadow-[var(--shadow-sm)]">
              <table className="w-full text-left text-[14px]">
                <thead className="border-b border-hairline bg-page/70 text-[12px] text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-4 py-3 font-medium text-right">On hand</th>
                    <th className="px-4 py-3 font-medium text-right">Reorder at</th>
                    <th className="px-4 py-3 font-medium text-right">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {isLoading ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-ink-muted">
                        Loading inventory
                      </td>
                    </tr>
                  ) : activeItems.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-ink-secondary">
                        No active cleaning supplies. Click Add supply item above to create one.
                      </td>
                    </tr>
                  ) : (
                    activeItems.map((item) => {
                      const low = Number(item.on_hand) <= Number(item.reorder_level);
                      const isSelected = selectedItemId === item.item_id;
                      return (
                        <tr
                          key={item.item_id}
                          className={cn(
                            'transition-colors duration-150',
                            isSelected ? 'bg-raised/45' : 'hover:bg-page/50',
                          )}
                        >
                          <td className="px-4 py-3 font-medium text-ink">{item.name}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-ink">
                            {Number(item.on_hand).toFixed(2)} {item.unit}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-ink-muted">
                            {Number(item.reorder_level).toFixed(2)} {item.unit}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {low ? (
                              <span className="inline-flex items-center gap-1 text-[12px] font-medium text-warning">
                                <AlertTriangle className="size-3.5 stroke-[1.5]" />
                                Low stock
                              </span>
                            ) : (
                              <span className="text-[12px] text-positive">Healthy</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setMovItemId(item.item_id)}
                                title="Adjust stock quantity"
                              >
                                <ArrowUpDown />
                                <span className="hidden sm:inline">Adjust</span>
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => openEditModal(item)}
                                aria-label={`Edit ${item.name}`}
                                title="Edit item"
                              >
                                <Pencil />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => {
                                  setRemovingItem(item);
                                  setRemoveReason('');
                                }}
                                aria-label={`Remove ${item.name}`}
                                title="Remove item"
                              >
                                <Trash2 />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Removed / inactive items toggle */}
            {removedItems.length > 0 && (
              <div className="rounded-[14px] border border-hairline bg-surface/75 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-ink-secondary">
                    Removed items ({removedItems.length})
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowRemoved((prev) => !prev)}
                  >
                    {showRemoved ? 'Hide' : 'Show removed'}
                  </Button>
                </div>

                {showRemoved && (
                  <div className="divide-y divide-hairline border-t border-hairline pt-2">
                    {removedItems.map((item) => (
                      <div
                        key={item.item_id}
                        className="flex items-center justify-between gap-3 py-2.5 text-[14px]"
                      >
                        <div>
                          <p className="text-ink-muted line-through">{item.name}</p>
                          <p className="font-mono text-[12px] text-ink-muted tabular-nums">
                            {Number(item.on_hand).toFixed(2)} {item.unit} remaining
                          </p>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={saving}
                          onClick={() => void handleRestoreItem(item)}
                        >
                          <RotateCcw />
                          Restore
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Recent stock ledger movements */}
            <div className="rounded-[14px] border border-hairline bg-surface p-5 space-y-3">
              <h2 className="font-display text-[18px] font-medium text-ink">Recent movements</h2>
              {movements.length === 0 ? (
                <p className="text-[13px] text-ink-muted">No stock movements recorded yet.</p>
              ) : (
                <div className="divide-y divide-hairline text-[13px]">
                  {movements.slice(0, 15).map((m) => {
                    const item = itemNameMap.get(m.item_id);
                    const isIn = m.kind === 'receipt' || m.kind === 'adjust_in';
                    return (
                      <div key={m.movement_id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <p className="font-medium text-ink truncate">
                            {item?.name ?? 'Supply'} ·{' '}
                            <span className="capitalize">{m.kind.replace('_', ' ')}</span>
                          </p>
                          {m.reason && (
                            <p className="text-[12px] text-ink-muted truncate">{m.reason}</p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={
                              isIn
                                ? 'font-mono font-medium text-positive tabular-nums'
                                : 'font-mono font-medium text-ink tabular-nums'
                            }
                          >
                            {isIn ? '+' : '-'}
                            {Number(m.quantity).toFixed(2)} {item?.unit ?? ''}
                          </p>
                          <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                            {formatManilaShortDate(m.created_at)}, {formatManilaTime(m.created_at)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Adjust / Restock Stock Form */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20">
            <form
              onSubmit={handleRecordMovement}
              className="rounded-[14px] border border-hairline bg-surface p-5 space-y-4 shadow-[var(--shadow-sm)]"
            >
              <div className="space-y-0.5">
                <h2 className="font-display text-[18px] font-medium text-ink">
                  Adjust or restock quantity
                </h2>
                <p className="text-[13px] text-ink-secondary">
                  Log deliveries, count corrections, or damaged stock.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mov-item">Product</Label>
                <select
                  id="mov-item"
                  value={selectedItemId}
                  onChange={(e) => setMovItemId(e.target.value)}
                  className="flex h-10 w-full rounded-[9px] border border-hairline bg-surface px-3 text-[14px]"
                >
                  {activeItems.map((item) => (
                    <option key={item.item_id} value={item.item_id}>
                      {item.name} ({Number(item.on_hand).toFixed(2)} {item.unit})
                    </option>
                  ))}
                </select>
              </div>

              {/* Clean 3-way action selector */}
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['receipt', 'Restock +'],
                    ['adjust_in', 'Add +'],
                    ['adjust_out', 'Deduct -'],
                  ] as const
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setMovKind(kind)}
                    className={cn(
                      'rounded-[8px] border px-2 py-2 text-[12px] font-medium cursor-pointer transition-colors duration-150',
                      movKind === kind
                        ? 'border-ink/40 bg-raised text-ink'
                        : 'border-hairline bg-page text-ink-secondary hover:text-ink',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mov-qty">
                  Quantity {selectedItem ? `(${selectedItem.unit})` : ''}
                </Label>
                <Input
                  id="mov-qty"
                  type="number"
                  step="0.1"
                  min="0.01"
                  required
                  value={movQty}
                  onChange={(e) => setMovQty(e.target.value)}
                  className="font-mono"
                />
                {selectedItem && (
                  <p
                    className={cn(
                      'text-[12px] font-mono tabular-nums',
                      projectedBalance < 0 ? 'text-negative' : 'text-ink-muted',
                    )}
                  >
                    New balance: {projectedBalance.toFixed(2)} {selectedItem.unit}
                    {projectedBalance < 0 ? ' (cannot go below 0)' : ''}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mov-reason">
                  Reason {movKind !== 'receipt' ? '(required)' : '(optional)'}
                </Label>
                <Input
                  id="mov-reason"
                  required={movKind !== 'receipt'}
                  value={movReason}
                  onChange={(e) => setMovReason(e.target.value)}
                  placeholder={
                    movKind === 'receipt'
                      ? 'Supplier delivery'
                      : movKind === 'adjust_in'
                        ? 'Physical count surplus'
                        : 'Spill or physical count correction'
                  }
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                disabled={saving || !selectedItemId || projectedBalance < 0}
              >
                {saving ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Saving
                  </>
                ) : movKind === 'receipt' ? (
                  'Record restock'
                ) : movKind === 'adjust_in' ? (
                  'Add to stock'
                ) : (
                  'Deduct from stock'
                )}
              </Button>
            </form>
          </aside>
        </div>
      </div>

      {/* Add / Edit Supply Item Modal */}
      <Dialog
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? 'Edit supply item' : 'Add supply item'}
        description={
          editingItem
            ? 'Update the product name or low-stock reorder threshold.'
            : 'Add a new cleaning product to the shop inventory and cashier supplies list.'
        }
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="modal-si-name">Product name</Label>
            <Input
              id="modal-si-name"
              required
              maxLength={100}
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Ceramic Detail Spray"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="modal-si-unit">Unit</Label>
              <Input
                id="modal-si-unit"
                required
                maxLength={20}
                disabled={editingUnitLocked}
                value={itemUnit}
                onChange={(e) => setItemUnit(e.target.value)}
                placeholder="Liters, mL, pcs"
              />
              {editingUnitLocked && (
                <p className="text-[11px] text-ink-muted">Locked after movements exist</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="modal-si-reorder">Reorder level</Label>
              <Input
                id="modal-si-reorder"
                type="number"
                min={0}
                step="0.5"
                required
                value={itemReorder}
                onChange={(e) => setItemReorder(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="modal-si-cars-per-unit">Cars per 1 unit (usage limit)</Label>
            <Input
              id="modal-si-cars-per-unit"
              type="number"
              min={1}
              max={100}
              step="1"
              required
              value={itemCarsPerUnit}
              onChange={(e) => setItemCarsPerUnit(e.target.value)}
              className="font-mono"
            />
            <p className="text-[11.5px] text-ink-muted">
              Example: 3 means 1 unit (such as 1 towel) covers 3 cars before adding another is enabled.
            </p>
          </div>

          {!editingItem && (
            <div className="space-y-1.5">
              <Label htmlFor="modal-si-opening">Opening stock quantity</Label>
              <Input
                id="modal-si-opening"
                type="number"
                min={0}
                step="0.5"
                value={itemOpeningQty}
                onChange={(e) => setItemOpeningQty(e.target.value)}
                className="font-mono"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="modal-si-reason">Audit note (optional)</Label>
            <Input
              id="modal-si-reason"
              value={itemReason}
              onChange={(e) => setItemReason(e.target.value)}
              placeholder={editingItem ? 'Updated reorder threshold' : 'New supplier product'}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setItemModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving' : editingItem ? 'Save changes' : 'Add product'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Remove Supply Item Dialog */}
      <Dialog
        open={Boolean(removingItem)}
        onClose={() => setRemovingItem(null)}
        title="Remove supply item"
        description="This hides the item from active inventory and the cashier supplies list while preserving past usage records."
      >
        <div className="space-y-4">
          {removingItem && (
            <div className="rounded-[10px] border border-hairline bg-page p-3.5 text-[14px]">
              <p className="font-medium text-ink">{removingItem.name}</p>
              <p className="font-mono text-[12px] text-ink-muted tabular-nums mt-0.5">
                Current balance: {Number(removingItem.on_hand).toFixed(2)} {removingItem.unit}
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="remove-si-reason">Reason (optional)</Label>
            <Input
              id="remove-si-reason"
              value={removeReason}
              onChange={(e) => setRemoveReason(e.target.value)}
              placeholder="Discontinued or switched supplier"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRemovingItem(null)}>
              Keep item
            </Button>
            <Button variant="destructive" disabled={saving} onClick={() => void handleRemoveItem()}>
              {saving ? 'Removing' : 'Remove item'}
            </Button>
          </div>
        </div>
      </Dialog>
    </OwnerLayout>
  );
}
