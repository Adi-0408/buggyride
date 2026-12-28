import { useMemo, useState, type FormEvent } from 'react';
import { Car, CheckCircle2, Edit3, ExternalLink, Search, XCircle } from 'lucide-react';
import { COLLECTIONS } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import { toggleVehicleActive, upsertVehicle } from '../services/adminActions';
import {
  VEHICLE_CATEGORY_LABELS,
  type VehicleCategory,
  type VehicleDoc,
} from '../types/schema';
import { mapVehicle } from '../utils/converters';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { StatusPill } from '../components/ui/StatusPill';
import { useToast } from '../components/ui/ToastProvider';

type SimpleVehicleType = 'auto' | 'car';

function isCarCategory(cat: VehicleCategory): boolean {
  return cat === 'car_mini' || cat === 'car_sedan' || cat === 'car_suv';
}

function getSimpleCategoryLabel(cat: VehicleCategory): string {
  if (cat === 'auto') return 'Auto';
  if (isCarCategory(cat)) return 'Car';
  return VEHICLE_CATEGORY_LABELS[cat];
}

export function VehiclesPage() {
  const { user, isAdmin } = useAuth();
  const { driversById } = useData();
  const vehiclesStream = useCollectionStream(COLLECTIONS.vehicles, mapVehicle, { maxDocs: 500 });
  const { notify } = useToast();

  const [categoryFilter, setCategoryFilter] = useState<'all' | SimpleVehicleType>('all');
  const [searchText, setSearchText] = useState('');
  const [editing, setEditing] = useState<VehicleDoc | null>(null);
  const [saving, setSaving] = useState(false);

  const [formState, setFormState] = useState({
    category: 'auto' as SimpleVehicleType,
    make: '',
    model: '',
    year: '',
    color: '',
    plateNumber: '',
    rcNumber: '',
    isActive: true,
  });

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return vehiclesStream.data.filter((v) => {
      if (categoryFilter === 'auto' && v.category !== 'auto') return false;
      if (categoryFilter === 'car' && !isCarCategory(v.category)) return false;
      if (!q) return true;
      const dName = driversById.get(v.driverId)?.fullName ?? '';
      return (
        v.plateNumber.toLowerCase().includes(q) ||
        v.make.toLowerCase().includes(q) ||
        v.model.toLowerCase().includes(q) ||
        v.rcNumber.toLowerCase().includes(q) ||
        dName.toLowerCase().includes(q)
      );
    });
  }, [vehiclesStream.data, categoryFilter, searchText, driversById]);

  const openEdit = (v: VehicleDoc) => {
    setFormState({
      category: v.category === 'auto' ? 'auto' : 'car',
      make: v.make,
      model: v.model,
      year: v.year ? String(v.year) : '',
      color: v.color,
      plateNumber: v.plateNumber,
      rcNumber: v.rcNumber,
      isActive: v.isActive,
    });
    setEditing(v);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing || !user) return;
    setSaving(true);
    try {
      const firestoreCategory: VehicleCategory =
        formState.category === 'auto'
          ? 'auto'
          : isCarCategory(editing.category)
            ? editing.category
            : 'car_sedan';
      await upsertVehicle({
        vehicleId: editing.vehicleId,
        adminUid: user.uid,
        data: {
          driverId: editing.driverId,
          category: firestoreCategory,
          make: formState.make.trim(),
          model: formState.model.trim(),
          year: formState.year ? Number(formState.year) : null,
          color: formState.color.trim(),
          plateNumber: formState.plateNumber.trim().toUpperCase(),
          rcNumber: formState.rcNumber.trim().toUpperCase(),
          isActive: formState.isActive,
        },
      });
      notify(`Vehicle ${formState.plateNumber} updated.`, 'success');
      setEditing(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update vehicle.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (v: VehicleDoc) => {
    if (!user) return;
    try {
      await toggleVehicleActive(v.vehicleId, !v.isActive, user.uid);
      notify(`Vehicle ${v.plateNumber || v.vehicleId} ${!v.isActive ? 'activated' : 'deactivated'}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to toggle vehicle.', 'error');
    }
  };

  const columns: ColumnDef<VehicleDoc>[] = [
    {
      key: 'plate',
      header: 'Plate Number',
      sortValue: (v) => v.plateNumber,
      render: (v) => (
        <div>
          <p className="font-mono text-xs font-bold text-ink">{v.plateNumber || '—'}</p>
          <p className="text-[11px] text-ink-muted">RC: {v.rcNumber || '—'}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      sortValue: (v) => getSimpleCategoryLabel(v.category),
      render: (v) => (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-soft px-2 py-0.5 text-xs font-bold text-navy">
          <Car className="h-3.5 w-3.5" aria-hidden="true" />
          {getSimpleCategoryLabel(v.category)}
        </span>
      ),
    },
    {
      key: 'model',
      header: 'Make & Model',
      sortValue: (v) => `${v.make} ${v.model}`,
      render: (v) => (
        <div className="text-xs">
          <p className="font-semibold text-ink">
            {v.make || '—'} {v.model}
          </p>
          <p className="text-ink-muted">
            {v.year ?? '—'} • {v.color || '—'}
          </p>
        </div>
      ),
    },
    {
      key: 'driver',
      header: 'Assigned Driver',
      sortValue: (v) => driversById.get(v.driverId)?.fullName ?? v.driverId,
      render: (v) => driversById.get(v.driverId)?.fullName ?? v.driverId,
    },
    {
      key: 'docs',
      header: 'Documents',
      render: (v) => (
        <div className="flex flex-wrap gap-2 text-xs">
          {v.rcDocUrl ? (
            <a
              href={v.rcDocUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
            >
              RC <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : (
            <span className="text-ink-muted">No RC</span>
          )}
          {v.insuranceDocUrl ? (
            <a
              href={v.insuranceDocUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
            >
              Ins <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : (
            <span className="text-ink-muted">No Ins</span>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (v) => (v.isActive ? 1 : 0),
      sortType: 'number',
      render: (v) =>
        v.isActive ? (
          <StatusPill label="Active" tone="emerald" icon={CheckCircle2} />
        ) : (
          <StatusPill label="Inactive" tone="rose" icon={XCircle} />
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (v) =>
        isAdmin ? (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => openEdit(v)}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-muted"
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => handleToggle(v)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                v.isActive
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {v.isActive ? 'Disable' : 'Enable'}
            </button>
          </div>
        ) : (
          <span className="text-xs text-ink-muted">Read-only</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <search className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <label htmlFor="vehicle-search" className="visually-hidden">
            Search vehicles
          </label>
          <input
            id="vehicle-search"
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search plate, make, model, RC number, or driver…"
            className="w-full rounded-xl border border-line bg-canvas py-2 pl-9 pr-3 text-sm text-ink"
          />
        </div>
        <label htmlFor="vehicle-cat" className="visually-hidden">
          Filter category
        </label>
        <select
          id="vehicle-cat"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | SimpleVehicleType)}
          className="rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
        >
          <option value="all">All Categories ({vehiclesStream.data.length})</option>
          <option value="auto">Auto</option>
          <option value="car">Car</option>
        </select>
      </search>

      {vehiclesStream.error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {vehiclesStream.error}
        </div>
      )}

      <DataTable
        caption="Registered fleet vehicles and categories"
        rows={filtered}
        columns={columns}
        getRowKey={(v) => v.vehicleId}
      />

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit Vehicle Details"
        subtitle={editing?.vehicleId}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="vehicle-edit-form"
              disabled={saving}
              className="rounded-xl bg-navy px-4 py-2 text-sm font-bold text-brand disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </>
        }
      >
        <form id="vehicle-edit-form" onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="veh-cat" className="mb-1 block text-xs font-bold text-ink">
              Category
            </label>
            <select
              id="veh-cat"
              value={formState.category}
              onChange={(e) =>
                setFormState((s) => ({ ...s, category: e.target.value as SimpleVehicleType }))
              }
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
            >
              <option value="auto">Auto</option>
              <option value="car">Car</option>
            </select>
          </div>
          <div>
            <label htmlFor="veh-plate" className="mb-1 block text-xs font-bold text-ink">
              Plate Number
            </label>
            <input
              id="veh-plate"
              type="text"
              required
              value={formState.plateNumber}
              onChange={(e) => setFormState((s) => ({ ...s, plateNumber: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm uppercase text-ink"
            />
          </div>
          <div>
            <label htmlFor="veh-make" className="mb-1 block text-xs font-bold text-ink">
              Make
            </label>
            <input
              id="veh-make"
              type="text"
              value={formState.make}
              onChange={(e) => setFormState((s) => ({ ...s, make: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>
          <div>
            <label htmlFor="veh-model" className="mb-1 block text-xs font-bold text-ink">
              Model
            </label>
            <input
              id="veh-model"
              type="text"
              value={formState.model}
              onChange={(e) => setFormState((s) => ({ ...s, model: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>
          <div>
            <label htmlFor="veh-year" className="mb-1 block text-xs font-bold text-ink">
              Year
            </label>
            <input
              id="veh-year"
              type="number"
              min="1995"
              max="2030"
              value={formState.year}
              onChange={(e) => setFormState((s) => ({ ...s, year: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>
          <div>
            <label htmlFor="veh-color" className="mb-1 block text-xs font-bold text-ink">
              Color
            </label>
            <input
              id="veh-color"
              type="text"
              value={formState.color}
              onChange={(e) => setFormState((s) => ({ ...s, color: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="veh-rc" className="mb-1 block text-xs font-bold text-ink">
              RC Number
            </label>
            <input
              id="veh-rc"
              type="text"
              value={formState.rcNumber}
              onChange={(e) => setFormState((s) => ({ ...s, rcNumber: e.target.value }))}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm uppercase text-ink"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink sm:col-span-2">
            <input
              type="checkbox"
              checked={formState.isActive}
              onChange={(e) => setFormState((s) => ({ ...s, isActive: e.target.checked }))}
              className="h-4 w-4 accent-navy"
            />
            Vehicle Active
          </label>
        </form>
      </Modal>
    </div>
  );
}
