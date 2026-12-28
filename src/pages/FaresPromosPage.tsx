import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, Plus, Save, Sparkles, Tag, XCircle } from 'lucide-react';
import { COLLECTIONS } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import {
  seedDefaultPlatformConfig,
  togglePromoCode,
  upsertFareSetting,
  upsertPromoCode,
} from '../services/adminActions';
import {
  VEHICLE_CATEGORY_LABELS,
  type FareSettingDoc,
  type PromoCodeDoc,
  type VehicleCategory,
} from '../types/schema';
import { computeCommissionSplit, mapPromoCode } from '../utils/converters';
import { formatINR } from '../utils/formatters';
import { Modal } from '../components/ui/Modal';
import { StatusPill } from '../components/ui/StatusPill';
import { Tabs } from '../components/ui/Tabs';
import { useToast } from '../components/ui/ToastProvider';

const ALL_CATEGORIES: VehicleCategory[] = ['auto', 'car_mini', 'car_sedan', 'car_suv', 'bike'];

export function FaresPromosPage({ defaultTab = 'fares' }: { defaultTab?: 'fares' | 'promos' }) {
  const { user, isAdmin } = useAuth();
  const { fareSettings } = useData();
  const promosStream = useCollectionStream(COLLECTIONS.promoCodes, mapPromoCode, { maxDocs: 200 });
  const { notify } = useToast();

  const [tab, setTab] = useState<'fares' | 'promos'>(defaultTab);
  const [seeding, setSeeding] = useState(false);
  const [editingFare, setEditingFare] = useState<FareSettingDoc | null>(null);
  const [savingFare, setSavingFare] = useState(false);

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  const handleSeedDefaults = async () => {
    if (!user) return;
    setSeeding(true);
    try {
      await seedDefaultPlatformConfig(user.uid);
      notify('Saved default 5% prices for all 5 vehicle types.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save default prices.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const [promoModalOpen, setPromoModalOpen] = useState(false);
  const [promoForm, setPromoForm] = useState({
    code: '',
    title: '',
    description: '',
    discountType: 'percentage' as 'percentage' | 'flat',
    discountValue: '10',
    maxDiscountAmount: '50',
    minRideFare: '100',
    isActive: true,
  });
  const [savingPromo, setSavingPromo] = useState(false);

  const fareByCat = useMemo(() => {
    const map = new Map<VehicleCategory, FareSettingDoc>();
    for (const f of fareSettings) map.set(f.category, f);
    return map;
  }, [fareSettings]);

  const resolvedFares = ALL_CATEGORIES.map(
    (cat): FareSettingDoc =>
      fareByCat.get(cat) ?? {
        category: cat,
        displayName: VEHICLE_CATEGORY_LABELS[cat],
        baseFare: cat === 'bike' ? 20 : cat === 'auto' ? 25 : 40,
        perKmRate: cat === 'bike' ? 7 : cat === 'auto' ? 11 : 15,
        perMinuteRate: 1.5,
        waitingPerMinuteRate: 2,
        minimumFare: cat === 'bike' ? 25 : 30,
        platformCommissionPercent: 5,
        isEnabled: true,
        updatedByAdminId: null,
        updatedAt: null,
      },
  );

  const handleSaveFare = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingFare || !user) return;
    setSavingFare(true);
    try {
      await upsertFareSetting(editingFare, user.uid);
      notify(`Saved ${editingFare.displayName} prices.`, 'success');
      setEditingFare(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save fare rule.', 'error');
    } finally {
      setSavingFare(false);
    }
  };

  const openNewPromo = () => {
    setPromoForm({
      code: '',
      title: '',
      description: '',
      discountType: 'percentage',
      discountValue: '15',
      maxDiscountAmount: '60',
      minRideFare: '100',
      isActive: true,
    });
    setPromoModalOpen(true);
  };

  const openEditPromo = (p: PromoCodeDoc) => {
    setPromoForm({
      code: p.code,
      title: p.title,
      description: p.description,
      discountType: p.discountType,
      discountValue: String(p.discountValue),
      maxDiscountAmount: String(p.maxDiscountAmount),
      minRideFare: String(p.minRideFare),
      isActive: p.isActive,
    });
    setPromoModalOpen(true);
  };

  const handleSavePromo = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingPromo(true);
    try {
      await upsertPromoCode(
        {
          code: promoForm.code,
          title: promoForm.title,
          description: promoForm.description,
          discountType: promoForm.discountType,
          discountValue: Number(promoForm.discountValue),
          maxDiscountAmount: Number(promoForm.maxDiscountAmount),
          minRideFare: Number(promoForm.minRideFare),
          isActive: promoForm.isActive,
        },
        user.uid,
      );
      notify(`Promo code ${promoForm.code.toUpperCase()} saved.`, 'success');
      setPromoModalOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save promo code.', 'error');
    } finally {
      setSavingPromo(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-line bg-surface px-4 pt-2 shadow-xs">
        <Tabs<'fares' | 'promos'>
          label="Fares and promotions"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'fares', label: 'Fare Settings', count: resolvedFares.length },
            { id: 'promos', label: 'Promo Codes', count: promosStream.data.length },
          ]}
        />
      </div>

      {tab === 'fares' ? (
        <div className="space-y-4">
          {fareSettings.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <p>
                  <strong>Default prices are not saved yet.</strong> Without saved prices, the
                  mobile app may charge a <strong>20%</strong> fee instead of <strong>5%</strong>.
                  Save all 5 vehicle types to lock in 5%.
                </p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleSeedDefaults}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3.5 py-2 text-xs font-bold text-brand hover:bg-navy-light disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {seeding ? 'Saving…' : 'Save 5% Default Prices'}
                </button>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {resolvedFares.map((f) => {
            const sampleGross = Math.max(f.minimumFare, f.baseFare + f.perKmRate * 6 + f.perMinuteRate * 15);
            const split = computeCommissionSplit(sampleGross, f.platformCommissionPercent);
            return (
              <div
                key={f.category}
                className="flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-ink">{f.displayName}</h2>
                    <p className="text-[11px] text-ink-muted">Vehicle pricing</p>
                  </div>
                  {f.isEnabled ? (
                    <StatusPill label="Enabled" tone="emerald" icon={CheckCircle2} />
                  ) : (
                    <StatusPill label="Disabled" tone="rose" icon={XCircle} />
                  )}
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-canvas p-2.5">
                    <dt className="text-ink-muted">Base Fare</dt>
                    <dd className="mt-0.5 text-sm font-bold text-ink tabular-nums">
                      {formatINR(f.baseFare, true)}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-canvas p-2.5">
                    <dt className="text-ink-muted">Per km</dt>
                    <dd className="mt-0.5 text-sm font-bold text-ink tabular-nums">
                      {formatINR(f.perKmRate, true)}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-canvas p-2.5">
                    <dt className="text-ink-muted">Per min</dt>
                    <dd className="mt-0.5 text-sm font-bold text-ink tabular-nums">
                      {formatINR(f.perMinuteRate, true)}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-canvas p-2.5">
                    <dt className="text-ink-muted">Your Fee</dt>
                    <dd className="mt-0.5 text-sm font-bold text-emerald-700 tabular-nums">
                      {f.platformCommissionPercent}%
                    </dd>
                  </div>
                </dl>

                <p className="mt-3 text-[11px] text-ink-secondary">
                  Min fare: <strong>{formatINR(f.minimumFare)}</strong> • Waiting:{' '}
                  <strong>{formatINR(f.waitingPerMinuteRate, true)}/min</strong>
                  <br />
                  Sample 6 km / 15 min: <strong>{formatINR(sampleGross, true)}</strong> (Admin{' '}
                  {formatINR(split.adminCommission, true)} / Driver{' '}
                  {formatINR(split.driverEarnings, true)})
                </p>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setEditingFare({ ...f })}
                    className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-navy px-3 py-2 text-xs font-bold text-brand hover:bg-navy-light"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit Fare Rule
                  </button>
                )}
              </div>
            );
          })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {promosStream.error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"
            >
              Failed to load discount codes: {promosStream.error}
            </div>
          )}
          <div className="flex items-center justify-between">
            <p className="text-xs text-ink-secondary">
              Create discount codes customers can use when booking a ride.
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={openNewPromo}
                className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3.5 py-2 text-xs font-bold text-brand hover:bg-navy-light"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Promo Code
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {promosStream.data.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-line-strong bg-surface p-10 text-center text-sm text-ink-muted">
                No promo codes found yet.
              </div>
            ) : (
              promosStream.data.map((p) => (
                <div
                  key={p.code}
                  className="flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1 font-mono text-xs font-extrabold text-navy">
                      <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                      {p.code}
                    </span>
                    {p.isActive ? (
                      <StatusPill label="Active" tone="emerald" icon={CheckCircle2} />
                    ) : (
                      <StatusPill label="Inactive" tone="slate" icon={XCircle} />
                    )}
                  </div>
                  <h3 className="mt-3 text-sm font-bold text-ink">{p.title}</h3>
                  <p className="mt-1 text-xs text-ink-secondary">{p.description || '—'}</p>
                  <p className="mt-3 text-xs font-semibold text-ink tabular-nums">
                    {p.discountType === 'flat'
                      ? `${formatINR(p.discountValue)} off`
                      : `${p.discountValue}% off`}{' '}
                    • Max {formatINR(p.maxDiscountAmount)} • Min fare {formatINR(p.minRideFare)}
                  </p>
                  {isAdmin && (
                    <div className="mt-4 flex gap-2">
                      <button
                        type="button"
                        onClick={() => openEditPromo(p)}
                        className="flex-1 rounded-xl border border-line bg-canvas px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!user) return;
                          try {
                            await togglePromoCode(p.code, !p.isActive, user.uid);
                            notify(`Promo ${p.code} ${!p.isActive ? 'enabled' : 'disabled'}.`, 'success');
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Update failed.', 'error');
                          }
                        }}
                        className="flex-1 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted"
                      >
                        {p.isActive ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Fare Edit Modal */}
      <Modal
        open={Boolean(editingFare)}
        onClose={() => setEditingFare(null)}
        title={editingFare ? `Edit ${editingFare.displayName} Fare Rule` : 'Edit Fare Rule'}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingFare(null)}
              className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="fare-edit-form"
              disabled={savingFare}
              className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-4 py-2 text-sm font-bold text-brand disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {savingFare ? 'Saving…' : 'Save Fare Rule'}
            </button>
          </>
        }
      >
        {editingFare && (
          <form id="fare-edit-form" onSubmit={handleSaveFare} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fare-base" className="mb-1 block text-xs font-bold text-ink">
                Base Fare (₹)
              </label>
              <input
                id="fare-base"
                type="number"
                step="0.5"
                min="0"
                required
                value={editingFare.baseFare}
                onChange={(e) => setEditingFare({ ...editingFare, baseFare: Number(e.target.value) })}
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="fare-km" className="mb-1 block text-xs font-bold text-ink">
                Per km Rate (₹)
              </label>
              <input
                id="fare-km"
                type="number"
                step="0.5"
                min="0"
                required
                value={editingFare.perKmRate}
                onChange={(e) => setEditingFare({ ...editingFare, perKmRate: Number(e.target.value) })}
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="fare-min" className="mb-1 block text-xs font-bold text-ink">
                Per Minute Rate (₹)
              </label>
              <input
                id="fare-min"
                type="number"
                step="0.25"
                min="0"
                required
                value={editingFare.perMinuteRate}
                onChange={(e) => setEditingFare({ ...editingFare, perMinuteRate: Number(e.target.value) })}
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="fare-wait" className="mb-1 block text-xs font-bold text-ink">
                Waiting / Min (₹)
              </label>
              <input
                id="fare-wait"
                type="number"
                step="0.25"
                min="0"
                required
                value={editingFare.waitingPerMinuteRate}
                onChange={(e) =>
                  setEditingFare({ ...editingFare, waitingPerMinuteRate: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="fare-minimum" className="mb-1 block text-xs font-bold text-ink">
                Minimum Fare (₹)
              </label>
              <input
                id="fare-minimum"
                type="number"
                step="1"
                min="0"
                required
                value={editingFare.minimumFare}
                onChange={(e) => setEditingFare({ ...editingFare, minimumFare: Number(e.target.value) })}
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="fare-comm" className="mb-1 block text-xs font-bold text-ink">
                Commission (%)
              </label>
              <input
                id="fare-comm"
                type="number"
                step="0.5"
                min="0"
                max="50"
                required
                value={editingFare.platformCommissionPercent}
                onChange={(e) =>
                  setEditingFare({
                    ...editingFare,
                    platformCommissionPercent: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink sm:col-span-2">
              <input
                type="checkbox"
                checked={editingFare.isEnabled}
                onChange={(e) => setEditingFare({ ...editingFare, isEnabled: e.target.checked })}
                className="h-4 w-4 accent-navy"
              />
              Enable category for bookings
            </label>
          </form>
        )}
      </Modal>

      {/* Promo Create/Edit Modal */}
      <Modal
        open={promoModalOpen}
        onClose={() => setPromoModalOpen(false)}
        title="Save Promo Code"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setPromoModalOpen(false)}
              className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="promo-form"
              disabled={savingPromo}
              className="rounded-xl bg-navy px-4 py-2 text-sm font-bold text-brand disabled:opacity-50"
            >
              {savingPromo ? 'Saving…' : 'Save Promo'}
            </button>
          </>
        }
      >
        <form id="promo-form" onSubmit={handleSavePromo} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="promo-code" className="mb-1 block text-xs font-bold text-ink">
              Code
            </label>
            <input
              id="promo-code"
              type="text"
              required
              value={promoForm.code}
              onChange={(e) => setPromoForm((s) => ({ ...s, code: e.target.value.toUpperCase() }))}
              placeholder="BUGGY15"
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 font-mono text-sm uppercase"
            />
          </div>
          <div>
            <label htmlFor="promo-type" className="mb-1 block text-xs font-bold text-ink">
              Discount Type
            </label>
            <select
              id="promo-type"
              value={promoForm.discountType}
              onChange={(e) =>
                setPromoForm((s) => ({
                  ...s,
                  discountType: e.target.value as 'percentage' | 'flat',
                }))
              }
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
            >
              <option value="percentage">Percentage (%)</option>
              <option value="flat">Flat (₹)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="promo-title" className="mb-1 block text-xs font-bold text-ink">
              Title
            </label>
            <input
              id="promo-title"
              type="text"
              required
              value={promoForm.title}
              onChange={(e) => setPromoForm((s) => ({ ...s, title: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="promo-desc" className="mb-1 block text-xs font-bold text-ink">
              Description
            </label>
            <textarea
              id="promo-desc"
              rows={2}
              value={promoForm.description}
              onChange={(e) => setPromoForm((s) => ({ ...s, description: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="promo-val" className="mb-1 block text-xs font-bold text-ink">
              Discount Value
            </label>
            <input
              id="promo-val"
              type="number"
              min="1"
              required
              value={promoForm.discountValue}
              onChange={(e) => setPromoForm((s) => ({ ...s, discountValue: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="promo-max" className="mb-1 block text-xs font-bold text-ink">
              Max Discount (₹)
            </label>
            <input
              id="promo-max"
              type="number"
              min="0"
              required
              value={promoForm.maxDiscountAmount}
              onChange={(e) => setPromoForm((s) => ({ ...s, maxDiscountAmount: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="promo-min" className="mb-1 block text-xs font-bold text-ink">
              Min Ride Fare (₹)
            </label>
            <input
              id="promo-min"
              type="number"
              min="0"
              required
              value={promoForm.minRideFare}
              onChange={(e) => setPromoForm((s) => ({ ...s, minRideFare: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              checked={promoForm.isActive}
              onChange={(e) => setPromoForm((s) => ({ ...s, isActive: e.target.checked }))}
              className="h-4 w-4 accent-navy"
            />
            Active
          </label>
        </form>
      </Modal>
    </div>
  );
}
