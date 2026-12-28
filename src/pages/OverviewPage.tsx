import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  IndianRupee,
  Percent,
  Route as RouteIcon,
  ShieldAlert,
  UserCheck,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useData } from '../contexts/DataContext';
import { KpiCard } from '../components/ui/KpiCard';
import { RideStatusPill } from '../components/ui/StatusPill';
import { formatINR, formatIST, truncateId } from '../utils/formatters';
import { resolveAdminWalletTotals } from '../utils/converters';

export function OverviewPage() {
  const navigate = useNavigate();
  const {
    passengers,
    drivers,
    fleetCounts,
    rides,
    activeRides,
    settlements,
    pendingKycCount,
    activeSosAlerts,
    openTicketsCount,
    missingRoleUsersCount,
    appSettings,
    adminEscrowWallet,
    errors,
  } = useData();

  const metrics = useMemo(() => {
    const completed = rides.filter(
      (r) => r.status === 'COMPLETED' || r.status === 'PAYMENT_COMPLETED',
    );
    const cancelled = rides.filter(
      (r) => r.status === 'CANCELLED' || r.status === 'NO_DRIVER_FOUND' || r.status === 'EXPIRED',
    );

    const grossFromSettlements = settlements
      .filter((s) => s.settlementStatus !== 'refunded')
      .reduce((acc, s) => acc + s.grossFare, 0);
    const grossFromRides = completed.reduce((acc, r) => acc + r.fare.displayFare, 0);
    const grossRevenue = settlements.length > 0 ? grossFromSettlements : grossFromRides;

    const walletTotals = resolveAdminWalletTotals(adminEscrowWallet, settlements);
    const pendingRideEscrowFallback =
      !adminEscrowWallet.exists && settlements.length === 0
        ? rides
            .filter((r) => r.settlementStatus === 'held_by_admin')
            .reduce((acc, r) => acc + r.fare.displayFare, 0)
        : 0;

    return {
      completedCount: completed.length,
      cancelledCount: cancelled.length,
      grossRevenue,
      commissionEarned: walletTotals.totalCommissionEarned,
      pendingEscrow: walletTotals.heldBalance || pendingRideEscrowFallback,
    };
  }, [rides, settlements, adminEscrowWallet]);

  const fleetChartData = useMemo(
    () => [
      { name: 'Online Free', count: fleetCounts.onlineAvailable, fill: '#10B981' },
      { name: 'On Trip', count: fleetCounts.onTrip, fill: '#0284C7' },
      { name: 'Offline', count: fleetCounts.offline, fill: '#94A3B8' },
      { name: 'Stale GPS', count: fleetCounts.staleGps, fill: '#F59E0B' },
    ],
    [fleetCounts],
  );

  const errorEntries = Object.entries(errors);

  return (
    <div className="space-y-6">
      {errorEntries.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900"
        >
          <p className="font-bold">Some Firestore streams reported an error:</p>
          <ul className="mt-1 list-disc pl-5">
            {errorEntries.map(([key, msg]) => (
              <li key={key}>
                <strong>{key}</strong>: {msg}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Live Admin Wallet Banner Card */}
      <section className="overflow-hidden rounded-2xl bg-navy p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand text-navy">
              <Wallet className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-brand">
                Admin Wallet
              </p>
              <p className="text-2xl font-extrabold tabular-nums sm:text-3xl">
                {formatINR(metrics.commissionEarned + metrics.pendingEscrow, true)}
              </p>
              <p className="text-xs text-slate-300 tabular-nums">
                Your Earnings:{' '}
                <strong className="text-emerald-300">
                  {formatINR(metrics.commissionEarned, true)}
                </strong>{' '}
                • On Hold:{' '}
                <strong className="text-brand">{formatINR(metrics.pendingEscrow, true)}</strong> •
                Extra balance rule: {formatINR(appSettings.minWalletBufferInr)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/admin-wallet')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-xs font-bold text-navy hover:bg-brand-hover"
          >
            Open Admin Wallet
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Alert Banners */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {pendingKycCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-brand-soft px-4 py-3.5">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-navy text-brand">
                <UserCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-navy">
                  {pendingKycCount} Driver KYC Review{pendingKycCount > 1 ? 's' : ''} Pending
                </p>
                <p className="text-xs text-ink-secondary">
                  Verify DL, RC, Insurance, Selfie &amp; Aadhaar documents to activate drivers.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/kyc-queue')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3.5 py-2 text-xs font-bold text-brand hover:bg-navy-light"
            >
              Review Queue
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {activeSosAlerts.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3.5">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600 text-white">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-rose-900">
                  {activeSosAlerts.length} Live SOS Safety Alert
                  {activeSosAlerts.length > 1 ? 's' : ''}
                </p>
                <p className="text-xs text-rose-800">
                  {activeSosAlerts[0].triggeredByName} • {activeSosAlerts[0].locationText}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/complaints')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              Open SOS Desk
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
        {missingRoleUsersCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3.5">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-navy">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-amber-950">
                  {missingRoleUsersCount} User{missingRoleUsersCount > 1 ? 's' : ''} Missing a Role
                </p>
                <p className="text-xs text-amber-900">
                  Check and fix incomplete accounts in Customers.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/passengers')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3.5 py-2 text-xs font-bold text-brand hover:bg-navy-light"
            >
              Check Users
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* 12 Real-Time KPI Cards */}
      <section aria-label="Key performance metrics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Total Passengers"
            value={passengers.length}
            sublabel="Registered riders"
            icon={Users}
            accent="navy"
            onClick={() => navigate('/passengers')}
          />
          <KpiCard
            label="Total Drivers"
            value={drivers.length}
            sublabel={`${pendingKycCount} pending KYC`}
            icon={UserCheck}
            accent="slate"
            onClick={() => navigate('/drivers')}
          />
          <KpiCard
            label="Online Drivers"
            value={fleetCounts.onlineAvailable + fleetCounts.onTrip}
            sublabel={`${fleetCounts.onlineAvailable} free • ${fleetCounts.onTrip} on trip`}
            icon={Wifi}
            accent="emerald"
            onClick={() => navigate('/live-monitor')}
          />
          <KpiCard
            label="Offline Drivers"
            value={fleetCounts.offline}
            sublabel={fleetCounts.staleGps > 0 ? `${fleetCounts.staleGps} stale GPS alerts` : 'No stale online GPS'}
            icon={WifiOff}
            accent="slate"
            onClick={() => navigate('/live-monitor')}
          />
          <KpiCard
            label="Total Rides"
            value={rides.length}
            sublabel="Up to 500 latest rides"
            icon={RouteIcon}
            accent="navy"
            onClick={() => navigate('/rides')}
          />
          <KpiCard
            label="Ongoing Rides"
            value={activeRides.length}
            sublabel="Happening right now"
            icon={Activity}
            accent="sky"
            onClick={() => navigate('/live-monitor')}
          />
          <KpiCard
            label="Completed Rides"
            value={metrics.completedCount}
            sublabel="Finished & paid trips"
            icon={CheckCircle2}
            accent="emerald"
            onClick={() => navigate('/rides')}
          />
          <KpiCard
            label="Cancelled Rides"
            value={metrics.cancelledCount}
            sublabel="Cancelled / expired / no driver"
            icon={XCircle}
            accent="rose"
            onClick={() => navigate('/rides')}
          />
          <KpiCard
            label="Total Ride Sales"
            value={formatINR(metrics.grossRevenue)}
            sublabel="All paid fares"
            icon={IndianRupee}
            accent="brand"
            onClick={() => navigate('/analytics')}
          />
          <KpiCard
            label={`Your Fee (${appSettings.defaultCommissionPercent}%)`}
            value={formatINR(metrics.commissionEarned, true)}
            sublabel="Earned from finished rides"
            icon={Percent}
            accent="emerald"
            onClick={() => navigate('/analytics')}
          />
          <KpiCard
            label="Money on Hold"
            value={formatINR(metrics.pendingEscrow, true)}
            sublabel={`Extra balance rule: ${formatINR(appSettings.minWalletBufferInr)}`}
            icon={Clock}
            accent="amber"
            onClick={() => navigate('/analytics')}
          />
          <KpiCard
            label="Open Support Tickets"
            value={openTicketsCount}
            sublabel={`${activeSosAlerts.length} active SOS alerts`}
            icon={AlertTriangle}
            accent={openTicketsCount > 0 ? 'amber' : 'slate'}
            onClick={() => navigate('/complaints')}
          />
        </div>
      </section>

      {/* Bottom grid: Fleet Status Chart + Recent Rides */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs xl:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-ink">Driver Status</h2>
              <p className="text-xs text-ink-muted">Who is online, busy, or offline</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/live-monitor')}
              className="text-xs font-bold text-ink underline decoration-brand decoration-2 underline-offset-4 hover:text-ink-secondary"
            >
              Open Map
            </button>
          </div>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={fleetChartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '0.75rem',
                    borderColor: '#E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                  {fleetChartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs xl:col-span-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-ink">Recent Rides</h2>
              <p className="text-xs text-ink-muted">Latest live Firestore trip updates</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/rides')}
              className="text-xs font-bold text-ink underline decoration-brand decoration-2 underline-offset-4 hover:text-ink-secondary"
            >
              View All
            </button>
          </div>
          <div className="mt-4 divide-y divide-line">
            {rides.slice(0, 6).length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-muted">
                No rides found yet in Firestore.
              </p>
            ) : (
              rides.slice(0, 6).map((r) => (
                <div
                  key={r.rideId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-ink">
                        #{truncateId(r.rideId, 10)}
                      </span>
                      <RideStatusPill status={r.status} />
                    </div>
                    <p className="mt-1 truncate text-ink-secondary">
                      {r.passengerName} → {r.driverName} • {r.pickup.address}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-ink tabular-nums">
                      {formatINR(r.fare.displayFare)}
                    </p>
                    <p className="text-[11px] text-ink-muted">{formatIST(r.createdAt)}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
