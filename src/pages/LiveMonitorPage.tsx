import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Car,
  Copy,
  ExternalLink,
  MapPin,
  Navigation,
  Phone,
  Search,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { cancelRide } from '../services/adminActions';
import { VEHICLE_CATEGORY_LABELS, type LiveDriverRecord, type RideDoc } from '../types/schema';
import {
  formatINR,
  formatIST,
  formatMinutesStale,
  formatRelativeTime,
  truncateId,
} from '../utils/formatters';
import { LiveFleetMap } from '../components/live/LiveFleetMap';
import { FleetStatePill, RideStatusPill, StatusPill } from '../components/ui/StatusPill';
import { Tabs } from '../components/ui/Tabs';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../components/ui/ToastProvider';

type SidebarTab = 'drivers' | 'rides';
type DriverFilter = 'all' | 'online_available' | 'on_trip' | 'offline' | 'stale';

export function LiveMonitorPage() {
  const { user, isAdmin } = useAuth();
  const {
    liveDrivers,
    fleetCounts,
    activeRides,
    lastGpsPacketAt,
    ridesById,
    nowMs,
  } = useData();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [tab, setTab] = useState<SidebarTab>('drivers');
  const [driverFilter, setDriverFilter] = useState<DriverFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showOffline, setShowOffline] = useState(true);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [selectedRideId, setSelectedRideId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<RideDoc | null>(null);
  const [cancelReason, setCancelReason] = useState('Cancelled by dispatch admin');
  const [refundOnCancel, setRefundOnCancel] = useState(true);
  const [cancelling, setCancelling] = useState(false);

  const selectedDriver: LiveDriverRecord | null = useMemo(
    () => liveDrivers.find((d) => d.driver.driverId === selectedDriverId) ?? null,
    [liveDrivers, selectedDriverId],
  );

  const selectedRide: RideDoc | null = useMemo(() => {
    if (selectedRideId) return ridesById.get(selectedRideId) ?? null;
    if (selectedDriver?.activeRide) return selectedDriver.activeRide;
    return null;
  }, [selectedRideId, selectedDriver, ridesById]);

  const filteredDrivers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveDrivers
      .filter((rec) => {
        if (driverFilter === 'stale') return rec.isStaleGps;
        if (driverFilter !== 'all' && rec.state !== driverFilter) return false;
        if (!q) return true;
        return (
          rec.driver.fullName.toLowerCase().includes(q) ||
          rec.driver.plateNumber.toLowerCase().includes(q) ||
          rec.driver.phone.toLowerCase().includes(q) ||
          rec.driver.city.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const rank = { on_trip: 0, online_available: 1, offline: 2 };
        if (rank[a.state] !== rank[b.state]) return rank[a.state] - rank[b.state];
        return a.driver.fullName.localeCompare(b.driver.fullName);
      });
  }, [liveDrivers, driverFilter, searchQuery]);

  const filteredRides = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeRides;
    return activeRides.filter(
      (r) =>
        r.rideId.toLowerCase().includes(q) ||
        r.passengerName.toLowerCase().includes(q) ||
        r.driverName.toLowerCase().includes(q) ||
        r.pickup.address.toLowerCase().includes(q) ||
        r.drop.address.toLowerCase().includes(q),
    );
  }, [activeRides, searchQuery]);

  const handleSelectDriver = (driverId: string) => {
    setSelectedDriverId(driverId);
    const rec = liveDrivers.find((d) => d.driver.driverId === driverId);
    setSelectedRideId(rec?.activeRide?.rideId ?? null);
  };

  const handleSelectRide = (ride: RideDoc) => {
    setSelectedRideId(ride.rideId);
    setSelectedDriverId(ride.driverId ?? null);
  };

  const handleClearSelection = () => {
    setSelectedDriverId(null);
    setSelectedRideId(null);
  };

  const handleCopyCoords = async (lat: number, lng: number) => {
    try {
      await navigator.clipboard.writeText(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
      notify('Coordinates copied to clipboard.', 'success');
    } catch {
      notify('Could not copy coordinates.', 'error');
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || !user) return;
    setCancelling(true);
    try {
      await cancelRide({
        rideId: cancelTarget.rideId,
        driverId: cancelTarget.driverId,
        reason: cancelReason,
        adminUid: user.uid,
        refundToPassengerWallet: refundOnCancel,
      });
      notify(
        `Ride ${truncateId(cancelTarget.rideId)} cancelled${refundOnCancel && cancelTarget.paymentMethod === 'wallet' ? ' & escrow refunded' : ''}.`,
        'success',
      );
      setCancelTarget(null);
      setSelectedRideId(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to cancel ride.', 'error');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="flex h-[calc(100dvh-61px)] min-h-[600px] flex-col overflow-hidden">
      {/* Top Live Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-ink tabular-nums">
            <Car className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
            <span>Total</span>
            <span className="rounded bg-white px-1.5 py-0.5">{fleetCounts.total}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 tabular-nums">
            <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Online &amp; Free</span>
            <span className="rounded bg-white px-1.5 py-0.5">{fleetCounts.onlineAvailable}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-900 tabular-nums">
            <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
            <span>On Active Ride</span>
            <span className="rounded bg-brand px-1.5 py-0.5 text-navy">{fleetCounts.onTrip}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 tabular-nums">
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Offline</span>
            <span className="rounded bg-white px-1.5 py-0.5">{fleetCounts.offline}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-brand-soft px-3 py-1.5 text-xs font-bold text-navy tabular-nums">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Active Rides</span>
            <span className="rounded bg-navy px-1.5 py-0.5 text-brand">{activeRides.length}</span>
          </div>
          {fleetCounts.staleGps > 0 && (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 tabular-nums">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Stale GPS</span>
              <span className="rounded bg-white px-1.5 py-0.5">{fleetCounts.staleGps}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-secondary">
            <input
              type="checkbox"
              checked={showOffline}
              onChange={(e) => setShowOffline(e.target.checked)}
              className="h-4 w-4 rounded accent-navy"
            />
            Show Offline Drivers
          </label>
          <span className="text-[11px] font-medium text-ink-muted tabular-nums">
            Last GPS: {lastGpsPacketAt ? formatRelativeTime(lastGpsPacketAt, nowMs) : 'Waiting…'}
          </span>
        </div>
      </div>

      {/* Split-View Body */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left Fleet & Rides Sidebar */}
        <aside
          aria-label="Live fleet and active rides list"
          className="flex h-[320px] w-full shrink-0 flex-col border-b border-line bg-surface lg:h-full lg:w-[370px] lg:border-b-0 lg:border-r"
        >
          <div className="px-3 pt-2">
            <Tabs<SidebarTab>
              label="Live monitor views"
              compact
              value={tab}
              onChange={setTab}
              options={[
                { id: 'drivers', label: 'Drivers', count: liveDrivers.length },
                { id: 'rides', label: 'Active Rides', count: activeRides.length },
              ]}
            />
          </div>

          <search className="border-b border-line p-3">
            <label htmlFor="live-search" className="visually-hidden">
              Search drivers or rides
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                id="live-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  tab === 'drivers' ? 'Search name, plate, phone, city…' : 'Search ride ID, passenger, address…'
                }
                className="w-full rounded-xl border border-line bg-canvas py-2 pl-9 pr-3 text-xs text-ink placeholder:text-ink-muted"
              />
            </div>

            {tab === 'drivers' && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All'],
                    ['online_available', 'Online'],
                    ['on_trip', 'On Trip'],
                    ['offline', 'Offline'],
                    ['stale', 'Stale GPS'],
                  ] as Array<[DriverFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={driverFilter === key}
                    onClick={() => setDriverFilter(key)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                      driverFilter === key
                        ? 'border-navy bg-navy text-brand'
                        : 'border-line bg-surface text-ink-secondary hover:bg-surface-muted'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </search>

          <div className="flex-1 overflow-y-auto divide-y divide-line">
            {tab === 'drivers' ? (
              filteredDrivers.length === 0 ? (
                <div className="p-6 text-center text-xs text-ink-muted">
                  No drivers match this filter.
                </div>
              ) : (
                filteredDrivers.map((rec) => {
                  const selected = rec.driver.driverId === selectedDriverId;
                  return (
                    <div
                      key={rec.driver.driverId}
                      className={`p-3 transition ${selected ? 'bg-brand-soft/60' : 'hover:bg-canvas'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink">
                            {rec.driver.fullName}
                          </p>
                          <p className="truncate text-xs text-ink-secondary">
                            {rec.driver.phone || 'No phone'} • {rec.driver.city}
                          </p>
                        </div>
                        <FleetStatePill state={rec.state} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-ink-secondary">
                          <span className="rounded bg-surface-muted px-1.5 py-0.5 text-ink">
                            {VEHICLE_CATEGORY_LABELS[rec.driver.vehicleCategory]}
                          </span>
                          <span>{rec.driver.plateNumber || 'No plate'}</span>
                          {rec.isStaleGps && rec.location && (
                            <StatusPill
                              label={`GPS stale (${formatMinutesStale(rec.location.ageMs)})`}
                              tone="amber"
                              icon={AlertTriangle}
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectDriver(rec.driver.driverId)}
                          className="rounded-lg bg-navy px-2.5 py-1 text-[11px] font-bold text-brand hover:bg-navy-light"
                        >
                          Locate on Map
                        </button>
                      </div>
                    </div>
                  );
                })
              )
            ) : filteredRides.length === 0 ? (
              <div className="p-6 text-center text-xs text-ink-muted">
                No active rides right now.
              </div>
            ) : (
              filteredRides.map((ride) => {
                const selected = ride.rideId === selectedRideId;
                return (
                  <div
                    key={ride.rideId}
                    className={`p-3 transition ${selected ? 'bg-brand-soft/60' : 'hover:bg-canvas'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-bold text-ink">
                          #{truncateId(ride.rideId, 12)}
                        </p>
                        <p className="truncate text-xs text-ink-secondary">
                          {ride.passengerName} ({ride.passengerPhone || '—'})
                        </p>
                      </div>
                      <RideStatusPill status={ride.status} />
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[11px] text-ink-secondary">
                      <strong className="text-emerald-700">P:</strong> {ride.pickup.address} →{' '}
                      <strong className="text-rose-700">D:</strong> {ride.drop.address}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                        <span className="tabular-nums text-ink">{formatINR(ride.fare.displayFare)}</span>
                        <span className="rounded bg-surface-muted px-1.5 py-0.5 uppercase text-ink-secondary">
                          {ride.paymentMethod}
                        </span>
                        <span className="truncate text-ink-muted">{ride.driverName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectRide(ride)}
                        className="rounded-lg bg-navy px-2.5 py-1 text-[11px] font-bold text-brand hover:bg-navy-light"
                      >
                        Track on Map
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Map Canvas + Non-Blocking Floating Inspector */}
        <div className="relative min-h-[360px] flex-1">
          <LiveFleetMap
            drivers={liveDrivers}
            showOffline={showOffline}
            selectedDriverId={selectedDriverId}
            selectedRide={selectedRide}
            onSelectDriver={handleSelectDriver}
          />

          {(selectedDriver || selectedRide) && (
            <section
              aria-label="Live inspector"
              className="absolute bottom-3 right-3 z-[401] max-h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto rounded-2xl border border-line bg-surface shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2 border-b border-line bg-navy px-4 py-3 text-white">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-extrabold">
                    {selectedDriver
                      ? selectedDriver.driver.fullName
                      : selectedRide
                        ? `Ride #${truncateId(selectedRide.rideId, 12)}`
                        : 'Inspector'}
                  </h2>
                  <p className="truncate text-[11px] text-slate-300">
                    {selectedDriver
                      ? `${VEHICLE_CATEGORY_LABELS[selectedDriver.driver.vehicleCategory]} • ${selectedDriver.driver.plateNumber || 'No plate'}`
                      : selectedRide?.passengerName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  aria-label="Close inspector"
                  className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-3 p-4 text-xs">
                {selectedDriver && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <FleetStatePill state={selectedDriver.state} />
                      {selectedDriver.isStaleGps && selectedDriver.location && (
                        <StatusPill
                          label={`GPS stale (${formatMinutesStale(selectedDriver.location.ageMs)})`}
                          tone="amber"
                          icon={AlertTriangle}
                        />
                      )}
                    </div>
                    {selectedDriver.location ? (
                      <div className="grid grid-cols-2 gap-2 rounded-xl bg-canvas p-2.5 text-[11px]">
                        <div>
                          <p className="text-ink-muted">Coordinates</p>
                          <p className="font-mono font-semibold text-ink tabular-nums">
                            {selectedDriver.location.lat.toFixed(5)},{' '}
                            {selectedDriver.location.lng.toFixed(5)}
                          </p>
                        </div>
                        <div>
                          <p className="text-ink-muted">Heading / Speed</p>
                          <p className="font-semibold text-ink tabular-nums">
                            {Math.round(selectedDriver.location.heading)}°
                            {selectedDriver.location.speedKmh !== null
                              ? ` • ${Math.round(selectedDriver.location.speedKmh)} km/h`
                              : ''}
                          </p>
                        </div>
                        <div className="col-span-2">
                          <p className="text-ink-muted">Last GPS Packet</p>
                          <p className="font-semibold text-ink">
                            {formatIST(selectedDriver.location.updatedAt)} (
                            {formatRelativeTime(selectedDriver.location.updatedAt, nowMs)})
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-900">
                        No GPS coordinates reported yet for this driver.
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {selectedDriver.driver.phone && (
                        <a
                          href={`tel:${selectedDriver.driver.phone}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-semibold text-ink hover:bg-surface-muted"
                        >
                          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                          Call Driver
                        </a>
                      )}
                      {selectedDriver.location && (
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyCoords(
                              selectedDriver.location!.lat,
                              selectedDriver.location!.lng,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-semibold text-ink hover:bg-surface-muted"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Copy GPS
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => navigate('/drivers')}
                        className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-semibold text-ink hover:bg-surface-muted"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        Profile
                      </button>
                    </div>
                  </div>
                )}

                {selectedRide && (
                  <div className="space-y-2 border-t border-line pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-ink">
                        Ride #{truncateId(selectedRide.rideId, 12)}
                      </span>
                      <RideStatusPill status={selectedRide.status} />
                    </div>
                    <div className="space-y-1 text-[11px] text-ink-secondary">
                      <p>
                        <strong className="text-emerald-700">Pickup:</strong>{' '}
                        {selectedRide.pickup.address}
                      </p>
                      <p>
                        <strong className="text-rose-700">Drop:</strong> {selectedRide.drop.address}
                      </p>
                      <p>
                        <strong>Passenger:</strong> {selectedRide.passengerName}{' '}
                        {selectedRide.passengerPhone ? `(${selectedRide.passengerPhone})` : ''}
                      </p>
                      <p>
                        <strong>Fare:</strong>{' '}
                        <span className="font-bold text-ink tabular-nums">
                          {formatINR(selectedRide.fare.displayFare)}
                        </span>{' '}
                        ({selectedRide.paymentMethod.toUpperCase()})
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedRide.passengerPhone && (
                        <a
                          href={`tel:${selectedRide.passengerPhone}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-semibold text-ink hover:bg-surface-muted"
                        >
                          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                          Call Passenger
                        </a>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelReason('Cancelled by dispatch admin');
                            setCancelTarget(selectedRide);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          Cancel Ride
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Cancel Ride Confirmation Dialog */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel Active Ride"
        subtitle={cancelTarget ? `Ride #${cancelTarget.rideId}` : undefined}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCancelTarget(null)}
              className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-muted"
              autoFocus
            >
              Keep Ride
            </button>
            <button
              type="button"
              disabled={cancelling}
              onClick={handleConfirmCancel}
              className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {cancelling ? 'Cancelling…' : 'Confirm Cancel'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-ink-secondary">
            This will mark the ride as <strong>CANCELLED</strong> and release the assigned driver
            back to available status.
          </p>
          <div>
            <label htmlFor="cancel-ride-reason" className="mb-1 block text-xs font-semibold text-ink">
              Cancellation reason
            </label>
            <textarea
              id="cancel-ride-reason"
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full rounded-xl border border-line bg-canvas p-2.5 text-sm text-ink"
            />
          </div>
          {cancelTarget?.paymentMethod === 'wallet' && (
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
        </div>
      </Modal>
    </div>
  );
}
