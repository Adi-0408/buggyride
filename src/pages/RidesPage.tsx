import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Download, Search, XCircle } from 'lucide-react';
import { COLLECTIONS } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import { cancelRide, settleRideEscrow } from '../services/adminActions';
import {
  ACTIVE_RIDE_STATUSES,
  VEHICLE_CATEGORY_LABELS,
  type RideDoc,
} from '../types/schema';
import { sortByTimestampDesc, toDate, toNumber, toString } from '../utils/converters';
import { exportCsv, formatINR, formatIST, formatISTDateKey, truncateId } from '../utils/formatters';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { Drawer } from '../components/ui/Drawer';
import { RideStatusPill, SettlementStatusPill } from '../components/ui/StatusPill';
import { Tabs } from '../components/ui/Tabs';
import { useToast } from '../components/ui/ToastProvider';

interface RideRequestRecord {
  id: string;
  passengerName: string;
  driverId: string;
  status: string;
  estimatedFare: number;
  pickupAddress: string;
  dropAddress: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

function mapRideRequest(id: string, d: Record<string, unknown>): RideRequestRecord {
  const pickup = (d.pickup as Record<string, unknown> | undefined) ?? {};
  const drop = (d.drop as Record<string, unknown> | undefined) ?? {};
  return {
    id,
    passengerName: toString(d.passengerName ?? d.passengerId, '—'),
    driverId: toString(d.driverId ?? d.targetDriverId, '—'),
    status: toString(d.status, 'pending'),
    estimatedFare: toNumber(d.estimatedFare ?? d.fare, 0),
    pickupAddress: toString(pickup.address ?? d.pickupAddress, '—'),
    dropAddress: toString(drop.address ?? d.dropAddress, '—'),
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function RidesPage() {
  const { user, isAdmin } = useAuth();
  const { rides, appSettings } = useData();
  const rideRequestsStream = useCollectionStream(COLLECTIONS.rideRequests, mapRideRequest, {
    maxDocs: 200,
  });
  const sortedRideRequests = useMemo(
    () => sortByTimestampDesc(rideRequestsStream.data),
    [rideRequestsStream.data],
  );
  const { notify } = useToast();

  const [tab, setTab] = useState<'rides' | 'requests'>('rides');

  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [selectedRide, setSelectedRide] = useState<RideDoc | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [settling, setSettling] = useState(false);
  const [refundOnCancel, setRefundOnCancel] = useState(true);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return rides.filter((r) => {
      if (statusFilter === 'active' && !ACTIVE_RIDE_STATUSES.has(r.status)) return false;
      else if (statusFilter !== 'all' && statusFilter !== 'active' && r.status !== statusFilter) {
        return false;
      }
      if (methodFilter !== 'all' && r.paymentMethod !== methodFilter) return false;
      if (!q) return true;
      return (
        r.rideId.toLowerCase().includes(q) ||
        r.passengerName.toLowerCase().includes(q) ||
        r.driverName.toLowerCase().includes(q) ||
        r.pickup.address.toLowerCase().includes(q) ||
        r.drop.address.toLowerCase().includes(q)
      );
    });
  }, [rides, searchText, statusFilter, methodFilter]);

  const handleCancel = async (ride: RideDoc) => {
    if (!user) return;
    setCancelling(true);
    try {
      await cancelRide({
        rideId: ride.rideId,
        driverId: ride.driverId,
        reason: 'Cancelled from Ride Management drawer',
        adminUid: user.uid,
        refundToPassengerWallet: refundOnCancel,
      });
      notify(
        `Ride ${truncateId(ride.rideId)} cancelled${refundOnCancel && ride.paymentMethod === 'wallet' ? ' & escrow refunded' : ''}.`,
        'success',
      );
      setSelectedRide(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to cancel ride.', 'error');
    } finally {
      setCancelling(false);
    }
  };

  const handleSettle = async (ride: RideDoc) => {
    if (!user) return;
    setSettling(true);
    try {
      await settleRideEscrow({
        rideId: ride.rideId,
        adminUid: user.uid,
        commissionPercent: appSettings.defaultCommissionPercent,
      });
      notify(
        `Ride ${truncateId(ride.rideId)} completed & settled (${100 - appSettings.defaultCommissionPercent}% driver / ${appSettings.defaultCommissionPercent}% admin).`,
        'success',
      );
      setSelectedRide(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Escrow settlement failed.', 'error');
    } finally {
      setSettling(false);
    }
  };

  const handleExport = () => {
    exportCsv(
      `buggyride-rides-${formatISTDateKey(new Date())}.csv`,
      [
        'Ride ID',
        'Status',
        'Passenger',
        'Driver',
        'Category',
        'Pickup',
        'Drop',
        'Distance (km)',
        'Duration (min)',
        'Fare (INR)',
        'Payment Method',
        'Payment Status',
        'Settlement Status',
        'Created At (IST)',
      ],
      filtered.map((r) => [
        r.rideId,
        r.status,
        r.passengerName,
        r.driverName,
        VEHICLE_CATEGORY_LABELS[r.vehicleCategory],
        r.pickup.address,
        r.drop.address,
        r.distanceKm,
        r.durationMinutes,
        r.fare.displayFare.toFixed(2),
        r.paymentMethod,
        r.paymentStatus,
        r.settlementStatus,
        formatIST(r.createdAt),
      ]),
    );
  };

  const columns: ColumnDef<RideDoc>[] = [
    {
      key: 'rideId',
      header: 'Ride ID',
      sortValue: (r) => r.rideId,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-bold text-ink">{truncateId(r.rideId, 12)}</p>
          <p className="text-[11px] text-ink-muted">{VEHICLE_CATEGORY_LABELS[r.vehicleCategory]}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.status,
      render: (r) => <RideStatusPill status={r.status} />,
    },
    {
      key: 'parties',
      header: 'Passenger / Driver',
      sortValue: (r) => r.passengerName,
      render: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-ink">{r.passengerName}</p>
          <p className="text-ink-muted">{r.driverName}</p>
        </div>
      ),
    },
    {
      key: 'route',
      header: 'Route',
      render: (r) => (
        <div className="max-w-[260px] text-xs">
          <p className="truncate text-ink" title={r.pickup.address}>
            <span className="font-bold text-emerald-700">P:</span> {r.pickup.address}
          </p>
          <p className="truncate text-ink-secondary" title={r.drop.address}>
            <span className="font-bold text-rose-700">D:</span> {r.drop.address}
          </p>
        </div>
      ),
    },
    {
      key: 'fare',
      header: 'Fare',
      align: 'right',
      sortType: 'number',
      sortValue: (r) => r.fare.displayFare,
      render: (r) => (
        <div className="text-right">
          <p className="font-bold text-ink tabular-nums">{formatINR(r.fare.displayFare, true)}</p>
          <p className="text-[10px] uppercase text-ink-muted">{r.paymentMethod}</p>
        </div>
      ),
    },
    {
      key: 'settlement',
      header: 'Settlement',
      sortValue: (r) => r.settlementStatus,
      render: (r) => <SettlementStatusPill status={r.settlementStatus} />,
    },
    {
      key: 'createdAt',
      header: 'Requested (IST)',
      sortType: 'number',
      sortValue: (r) => r.createdAt?.getTime() ?? 0,
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-secondary">{formatIST(r.createdAt)}</span>
      ),
    },
  ];

  const timelineItems = selectedRide
    ? [
        { label: 'Requested', time: selectedRide.timestamps.requestedAt ?? selectedRide.createdAt },
        { label: 'Accepted', time: selectedRide.timestamps.acceptedAt },
        { label: 'Arrived', time: selectedRide.timestamps.arrivedAt },
        { label: 'Started', time: selectedRide.timestamps.startedAt },
        { label: 'Completed', time: selectedRide.timestamps.completedAt },
        { label: 'Cancelled', time: selectedRide.timestamps.cancelledAt },
      ].filter((item) => item.time !== null)
    : [];

  const requestColumns: ColumnDef<RideRequestRecord>[] = [
    {
      key: 'id',
      header: 'Request ID',
      sortValue: (r) => r.id,
      render: (r) => <span className="font-mono text-xs font-bold text-ink">{truncateId(r.id, 14)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.status,
      render: (r) => (
        <span className="rounded bg-surface-muted px-2 py-0.5 text-xs font-bold uppercase text-ink-secondary">
          {r.status}
        </span>
      ),
    },
    {
      key: 'passenger',
      header: 'Passenger / Target Driver',
      sortValue: (r) => r.passengerName,
      render: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-ink">{r.passengerName}</p>
          <p className="font-mono text-[11px] text-ink-muted">
            Driver: {r.driverId === '—' ? '—' : truncateId(r.driverId, 12)}
          </p>
        </div>
      ),
    },
    {
      key: 'route',
      header: 'Route',
      render: (r) => (
        <div className="max-w-[260px] text-xs">
          <p className="truncate text-ink">{r.pickupAddress}</p>
          <p className="truncate text-ink-secondary">{r.dropAddress}</p>
        </div>
      ),
    },
    {
      key: 'fare',
      header: 'Est. Fare',
      align: 'right',
      sortType: 'number',
      sortValue: (r) => r.estimatedFare,
      render: (r) => (
        <span className="font-bold text-ink tabular-nums">{formatINR(r.estimatedFare, true)}</span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Created (IST)',
      sortType: 'number',
      sortValue: (r) => r.createdAt?.getTime() ?? r.updatedAt?.getTime() ?? 0,
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-secondary">
          {formatIST(r.createdAt ?? r.updatedAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-surface px-4 pt-2 shadow-xs">
        <Tabs<'rides' | 'requests'>
          label="Rides and ride requests"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'rides', label: 'Rides', count: rides.length },
            { id: 'requests', label: 'Ride Requests', count: rideRequestsStream.data.length },
          ]}
        />
      </div>

      {tab === 'requests' ? (
        <div className="space-y-3">
          {rideRequestsStream.error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"
            >
              Could not load ride requests: {rideRequestsStream.error}
            </div>
          )}
          <p className="text-xs text-ink-secondary">
            Incoming ride requests sent from the mobile app.
          </p>
          <DataTable
            caption="Read-only rideRequests collection table"
            rows={sortedRideRequests}
            columns={requestColumns}
            getRowKey={(r) => r.id}
            defaultSortKey="createdAt"
            defaultSortDir="desc"
          />
        </div>
      ) : (
        <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-secondary">
          Click any ride row to inspect full fare breakdown and timeline.
        </p>
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3.5 py-2 text-xs font-bold text-brand hover:bg-navy-light"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export CSV
        </button>
      </div>

      <search className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <label htmlFor="rides-search" className="visually-hidden">
            Search rides
          </label>
          <input
            id="rides-search"
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search Ride ID, passenger, driver, or address…"
            className="w-full rounded-xl border border-line bg-canvas py-2 pl-9 pr-3 text-sm text-ink"
          />
        </div>
        <label htmlFor="rides-status" className="visually-hidden">
          Filter ride status
        </label>
        <select
          id="rides-status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active Now</option>
          <option value="COMPLETED">Completed</option>
          <option value="PAYMENT_COMPLETED">Payment Completed</option>
          <option value="PAYMENT_PENDING">Payment Pending</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="ACCEPTED">Accepted</option>
          <option value="SEARCHING_DRIVER">Searching Driver</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="NO_DRIVER_FOUND">No Driver Found</option>
          <option value="EXPIRED">Expired</option>
        </select>
        <label htmlFor="rides-method" className="visually-hidden">
          Filter payment method
        </label>
        <select
          id="rides-method"
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
        >
          <option value="all">All Methods</option>
          <option value="wallet">Wallet</option>
          <option value="upi">UPI</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
        </select>
      </search>

      <DataTable
        caption="Ride management table"
        rows={filtered}
        columns={columns}
        getRowKey={(r) => r.rideId}
        onRowClick={setSelectedRide}
        defaultSortKey="createdAt"
        defaultSortDir="desc"
      />

      <Drawer
        open={Boolean(selectedRide)}
        onClose={() => setSelectedRide(null)}
        title={selectedRide ? `Ride #${truncateId(selectedRide.rideId, 14)}` : 'Ride Details'}
        subtitle={selectedRide ? formatIST(selectedRide.createdAt) : undefined}
        footer={
          selectedRide && isAdmin ? (
            <div className="space-y-2.5">
              {selectedRide.driverId &&
                selectedRide.settlementStatus !== 'settled' &&
                selectedRide.settlementStatus !== 'refunded' &&
                selectedRide.status !== 'CANCELLED' && (
                  <button
                    type="button"
                    disabled={settling || cancelling}
                    onClick={() => handleSettle(selectedRide)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {settling
                      ? 'Paying Driver…'
                      : `Finish & Pay Driver (${100 - appSettings.defaultCommissionPercent}% Driver / ${appSettings.defaultCommissionPercent}% Fee)`}
                  </button>
                )}
              {ACTIVE_RIDE_STATUSES.has(selectedRide.status) && (
                <>
                  {selectedRide.paymentMethod === 'wallet' && (
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-secondary">
                      <input
                        type="checkbox"
                        checked={refundOnCancel}
                        onChange={(e) => setRefundOnCancel(e.target.checked)}
                        className="h-4 w-4 accent-navy"
                      />
                      Return held fare to the customer&apos;s wallet
                    </label>
                  )}
                  <button
                    type="button"
                    disabled={cancelling || settling}
                    onClick={() => handleCancel(selectedRide)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    {cancelling ? 'Cancelling…' : 'Cancel Active Ride'}
                  </button>
                </>
              )}
            </div>
          ) : undefined
        }
      >
        {selectedRide && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <RideStatusPill status={selectedRide.status} />
              <SettlementStatusPill status={selectedRide.settlementStatus} />
              {selectedRide.otp && (
                <span className="rounded-full bg-brand px-2.5 py-0.5 font-mono text-xs font-extrabold text-navy">
                  OTP: {selectedRide.otp}
                </span>
              )}
            </div>

            <div className="space-y-2 rounded-xl border border-line bg-canvas p-3.5 text-xs">
              <p>
                <strong className="text-emerald-700">Pickup:</strong> {selectedRide.pickup.address}
              </p>
              <p>
                <strong className="text-rose-700">Drop:</strong> {selectedRide.drop.address}
              </p>
              <p className="text-ink-secondary">
                {selectedRide.distanceKm.toFixed(2)} km • {selectedRide.durationMinutes} min •{' '}
                {VEHICLE_CATEGORY_LABELS[selectedRide.vehicleCategory]}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-line p-3">
                <p className="text-ink-muted">Passenger</p>
                <p className="mt-0.5 font-bold text-ink">{selectedRide.passengerName}</p>
                <p className="text-ink-secondary">{selectedRide.passengerPhone || '—'}</p>
              </div>
              <div className="rounded-xl border border-line p-3">
                <p className="text-ink-muted">Driver</p>
                <p className="mt-0.5 font-bold text-ink">{selectedRide.driverName}</p>
                <p className="text-ink-secondary">{selectedRide.driverPhone || '—'}</p>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-4 text-xs">
              <h2 className="mb-2.5 font-extrabold uppercase tracking-wide text-ink-muted">
                Fare Breakdown ({selectedRide.paymentMethod.toUpperCase()} • {selectedRide.paymentStatus})
              </h2>
              <dl className="space-y-1.5">
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Base Fare</dt>
                  <dd className="tabular-nums font-medium">{formatINR(selectedRide.fare.baseFare, true)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Distance Fare</dt>
                  <dd className="tabular-nums font-medium">{formatINR(selectedRide.fare.distanceFare, true)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Duration Fare</dt>
                  <dd className="tabular-nums font-medium">{formatINR(selectedRide.fare.durationFare, true)}</dd>
                </div>
                {selectedRide.fare.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <dt>Discount {selectedRide.promoCode ? `(${selectedRide.promoCode})` : ''}</dt>
                    <dd className="tabular-nums font-semibold">
                      −{formatINR(selectedRide.fare.discountAmount, true)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-line pt-2 text-sm font-extrabold text-ink">
                  <dt>{selectedRide.fare.finalFare !== null ? 'Final Fare' : 'Estimated Fare'}</dt>
                  <dd className="tabular-nums">{formatINR(selectedRide.fare.displayFare, true)}</dd>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <dt>5% Admin Fee</dt>
                  <dd className="tabular-nums font-bold">
                    {formatINR(selectedRide.fare.platformCommission, true)}
                  </dd>
                </div>
                <div className="flex justify-between text-ink-secondary">
                  <dt>95% Driver Share</dt>
                  <dd className="tabular-nums font-semibold">
                    {formatINR(selectedRide.fare.driverNetEarnings, true)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="space-y-2">
              <h2 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Ride Timeline (IST)
              </h2>
              <ol className="space-y-2 border-l-2 border-brand pl-4 text-xs">
                {timelineItems.map((item) => (
                  <li key={item.label}>
                    <p className="font-bold text-ink">{item.label}</p>
                    <p className="text-ink-muted">{formatIST(item.time)}</p>
                  </li>
                ))}
              </ol>
              {selectedRide.cancellationReason && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  <strong>Cancellation reason:</strong> {selectedRide.cancellationReason}
                </p>
              )}
            </div>
          </div>
        )}
      </Drawer>
        </>
      )}
    </div>
  );
}
