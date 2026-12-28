import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, CheckCircle2, Clock, Download, IndianRupee, Percent, Search, ShieldCheck, Wallet } from 'lucide-react';
import { COLLECTIONS } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import { settleRideEscrow } from '../services/adminActions';
import { VEHICLE_CATEGORY_LABELS, type AdminSettlementDoc } from '../types/schema';
import { mapDriverWallet, mapPassengerWallet, resolveAdminWalletTotals } from '../utils/converters';
import { exportCsv, formatINR, formatIST, formatISTDateKey, truncateId } from '../utils/formatters';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { KpiCard } from '../components/ui/KpiCard';
import { SettlementStatusPill } from '../components/ui/StatusPill';
import { useToast } from '../components/ui/ToastProvider';

const PIE_COLORS = ['#0F172A', '#FACC15', '#10B981', '#0284C7', '#8B5CF6'];

export function AnalyticsPage() {
  const { user, isAdmin } = useAuth();
  const { settlements, rides, usersById, driversById, appSettings, adminEscrowWallet } = useData();
  const { notify } = useToast();
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const passengerWalletsStream = useCollectionStream(COLLECTIONS.passengerWallets, mapPassengerWallet, {
    maxDocs: 500,
  });
  const driverWalletsStream = useCollectionStream(COLLECTIONS.driverWallets, mapDriverWallet, {
    maxDocs: 500,
  });

  const [statusFilter, setStatusFilter] = useState<'all' | AdminSettlementDoc['settlementStatus']>('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [queryText, setQueryText] = useState('');

  const walletSummary = useMemo(() => {
    const totalCustomerWallets = passengerWalletsStream.data.reduce((s, w) => s + w.balance, 0);
    const totalDriverWallets = driverWalletsStream.data.reduce((s, w) => s + w.availableBalance, 0);
    const pendingCashCommissionDue = driverWalletsStream.data.reduce(
      (s, w) => s + w.pendingCashCommissionDue,
      0,
    );
    const walletTotals = resolveAdminWalletTotals(adminEscrowWallet, settlements);
    const awaitingAcceptCount = rides.filter(
      (r) => r.status === 'REQUESTED' || r.status === 'SEARCHING_DRIVER',
    ).length;
    const inTripCount = rides.filter(
      (r) =>
        r.status === 'ACCEPTED' ||
        r.status === 'DRIVER_ARRIVING' ||
        r.status === 'ARRIVED' ||
        r.status === 'IN_PROGRESS',
    ).length;
    const settledCount = settlements.filter((s) => s.settlementStatus === 'settled').length;

    return {
      totalCustomerWallets,
      totalDriverWallets,
      pendingCashCommissionDue,
      totalAdminCommission: walletTotals.totalCommissionEarned,
      commissionBalance: walletTotals.commissionBalance,
      heldEscrow: walletTotals.heldBalance,
      totalWalletBalance: walletTotals.totalWalletBalance,
      settledDriverTotal: walletTotals.totalSettledToDrivers,
      awaitingAcceptCount,
      inTripCount,
      heldCount: walletTotals.heldSettlements.length,
      settledCount,
    };
  }, [passengerWalletsStream.data, driverWalletsStream.data, settlements, rides, adminEscrowWallet]);

  const handleSettle = async (s: AdminSettlementDoc) => {
    if (!user) return;
    setSettlingId(s.rideId);
    try {
      await settleRideEscrow({
        rideId: s.rideId,
        adminUid: user.uid,
        commissionPercent: s.adminCommissionPercent || appSettings.defaultCommissionPercent,
      });
      notify(`Settled ride ${truncateId(s.rideId)}: payout released to driver wallet.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Settlement failed.', 'error');
    } finally {
      setSettlingId(null);
    }
  };

  const filteredSettlements = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return settlements.filter((s) => {
      if (statusFilter !== 'all' && s.settlementStatus !== statusFilter) return false;
      if (methodFilter !== 'all' && s.paymentMethod.toLowerCase() !== methodFilter) return false;
      if (!q) return true;
      const pName = usersById.get(s.passengerId)?.fullName ?? '';
      const dName = s.driverId ? (driversById.get(s.driverId)?.fullName ?? '') : '';
      return (
        s.rideId.toLowerCase().includes(q) ||
        pName.toLowerCase().includes(q) ||
        dName.toLowerCase().includes(q)
      );
    });
  }, [settlements, statusFilter, methodFilter, queryText, usersById, driversById]);

  const dailySeries = useMemo(() => {
    const buckets = new Map<string, { day: string; gross: number; commission: number }>();
    const source = settlements.length > 0 ? settlements : [];
    for (const s of source) {
      if (s.settlementStatus === 'refunded' || !s.createdAt) continue;
      const key = formatISTDateKey(s.createdAt);
      const cur = buckets.get(key) ?? { day: key, gross: 0, commission: 0 };
      cur.gross = Math.round((cur.gross + s.grossFare) * 100) / 100;
      cur.commission = Math.round((cur.commission + s.adminCommissionAmount) * 100) / 100;
      buckets.set(key, cur);
    }
    if (buckets.size === 0) {
      for (const r of rides) {
        if (!r.createdAt || r.status === 'CANCELLED') continue;
        const key = formatISTDateKey(r.createdAt);
        const cur = buckets.get(key) ?? { day: key, gross: 0, commission: 0 };
        cur.gross = Math.round((cur.gross + r.fare.displayFare) * 100) / 100;
        cur.commission = Math.round((cur.commission + r.fare.platformCommission) * 100) / 100;
        buckets.set(key, cur);
      }
    }
    return Array.from(buckets.values())
      .sort((a, b) => a.day.localeCompare(b.day))
      .slice(-14);
  }, [settlements, rides]);

  const categorySeries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rides) {
      const label = VEHICLE_CATEGORY_LABELS[r.vehicleCategory] ?? r.vehicleCategory;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, value]) => ({ name, value }));
  }, [rides]);

  const columns: ColumnDef<AdminSettlementDoc>[] = [
    {
      key: 'rideId',
      header: 'Ride ID',
      sortValue: (s) => s.rideId,
      render: (s) => <span className="font-mono text-xs font-bold">{truncateId(s.rideId, 12)}</span>,
    },
    {
      key: 'passenger',
      header: 'Passenger',
      sortValue: (s) => usersById.get(s.passengerId)?.fullName ?? s.passengerId,
      render: (s) => usersById.get(s.passengerId)?.fullName ?? truncateId(s.passengerId, 10),
    },
    {
      key: 'driver',
      header: 'Driver',
      sortValue: (s) => (s.driverId ? (driversById.get(s.driverId)?.fullName ?? s.driverId) : ''),
      render: (s) =>
        s.driverId ? (driversById.get(s.driverId)?.fullName ?? truncateId(s.driverId, 10)) : '—',
    },
    {
      key: 'grossFare',
      header: 'Gross Fare',
      align: 'right',
      sortType: 'number',
      sortValue: (s) => s.grossFare,
      render: (s) => <span className="font-semibold tabular-nums">{formatINR(s.grossFare, true)}</span>,
    },
    {
      key: 'paymentMethod',
      header: 'Method',
      sortValue: (s) => s.paymentMethod,
      render: (s) => (
        <span className="rounded-md bg-surface-muted px-2 py-0.5 text-xs font-bold uppercase text-ink-secondary">
          {s.paymentMethod}
        </span>
      ),
    },
    {
      key: 'adminCommission',
      header: '5% Admin',
      align: 'right',
      sortType: 'number',
      sortValue: (s) => s.adminCommissionAmount,
      render: (s) => (
        <span className="font-bold text-emerald-700 tabular-nums">
          {formatINR(s.adminCommissionAmount, true)}
        </span>
      ),
    },
    {
      key: 'driverPayout',
      header: '95% Driver',
      align: 'right',
      sortType: 'number',
      sortValue: (s) => s.driverEarningsAmount,
      render: (s) => (
        <span className="font-semibold text-ink tabular-nums">
          {formatINR(s.driverEarningsAmount, true)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (s) => s.settlementStatus,
      render: (s) => <SettlementStatusPill status={s.settlementStatus} />,
    },
    {
      key: 'createdAt',
      header: 'Timestamp (IST)',
      sortType: 'number',
      sortValue: (s) => s.createdAt?.getTime() ?? 0,
      render: (s) => <span className="whitespace-nowrap text-xs text-ink-secondary">{formatIST(s.createdAt)}</span>,
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (s) => {
        if (s.settlementStatus !== 'pending_ride_completion') {
          return <span className="text-xs text-ink-muted">—</span>;
        }
        if (!isAdmin) {
          return (
            <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Admin
            </span>
          );
        }
        return (
          <button
            type="button"
            disabled={settlingId === s.rideId || !s.driverId}
            onClick={() => handleSettle(s)}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {settlingId === s.rideId ? 'Paying…' : 'Pay Driver'}
          </button>
        );
      },
    },
  ];

  const handleExport = () => {
    exportCsv(
      `buggyride-settlements-${formatISTDateKey(new Date())}.csv`,
      [
        'Ride ID',
        'Passenger',
        'Driver',
        'Gross Fare (INR)',
        'Commission %',
        'Admin 5% (INR)',
        'Driver 95% (INR)',
        'Payment Method',
        'Settlement Status',
        'Commission Collected',
        'Timestamp (IST)',
      ],
      filteredSettlements.map((s) => [
        s.rideId,
        usersById.get(s.passengerId)?.fullName ?? s.passengerId,
        s.driverId ? (driversById.get(s.driverId)?.fullName ?? s.driverId) : '',
        s.grossFare.toFixed(2),
        s.adminCommissionPercent,
        s.adminCommissionAmount.toFixed(2),
        s.driverEarningsAmount.toFixed(2),
        s.paymentMethod,
        s.settlementStatus,
        s.commissionCollected ? 'Yes' : 'No',
        formatIST(s.createdAt),
      ]),
    );
  };

  return (
    <div className="space-y-6">
      {(passengerWalletsStream.error || driverWalletsStream.error) && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {passengerWalletsStream.error && <p><strong>passengerWallets:</strong> {passengerWalletsStream.error}</p>}
          {driverWalletsStream.error && <p><strong>driverWallets:</strong> {driverWalletsStream.error}</p>}
        </div>
      )}
      {/* Live 5-Step Payment Flow */}
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-ink">How Ride Payments Work</h2>
            <p className="text-xs text-ink-muted">
              Check balance → Hold fare → Ride happens → Pay driver → Keep platform fee
            </p>
          </div>
          <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-bold text-navy">
            {appSettings.enforceWalletEscrow ? 'Hold Fare On' : 'Hold Fare Off'} • +
            {formatINR(appSettings.minWalletBufferInr)} Extra balance • {appSettings.defaultCommissionPercent}% Fee
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
          {[
            {
              step: '1. Check Balance',
              value: `Fare + ${formatINR(appSettings.minWalletBufferInr)}`,
              sub: 'Must be in wallet to book',
              tone: 'border-slate-200 bg-slate-50',
            },
            {
              step: '2. Money on Hold',
              value: formatINR(walletSummary.heldEscrow, true),
              sub: `${walletSummary.heldCount} on hold • ${walletSummary.awaitingAcceptCount} waiting for driver`,
              tone: 'border-amber-200 bg-amber-50',
            },
            {
              step: '3. Active Rides',
              value: `${walletSummary.inTripCount} ${walletSummary.inTripCount === 1 ? 'ride' : 'rides'}`,
              sub: 'Accepted, on the way, or started',
              tone: 'border-sky-200 bg-sky-50',
            },
            {
              step: '4. Paid to Driver',
              value: formatINR(walletSummary.settledDriverTotal, true),
              sub: `${100 - appSettings.defaultCommissionPercent}% paid (${walletSummary.settledCount} completed)`,
              tone: 'border-emerald-200 bg-emerald-50',
            },
            {
              step: '5. Platform Fee',
              value: formatINR(walletSummary.totalAdminCommission, true),
              sub: `${appSettings.defaultCommissionPercent}% kept by admin`,
              tone: 'border-indigo-200 bg-indigo-50',
            },
          ].map((item, idx, arr) => (
            <div key={item.step} className="relative flex items-center gap-2">
              <div className={`w-full rounded-xl border p-3 ${item.tone}`}>
                <p className="text-[10px] font-bold uppercase tracking-wide text-ink-secondary">
                  {item.step}
                </p>
                <p className="mt-1 text-base font-extrabold text-ink tabular-nums">{item.value}</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">{item.sub}</p>
              </div>
              {idx < arr.length - 1 && (
                <ArrowRight
                  className="hidden h-4 w-4 shrink-0 text-ink-muted md:block"
                  aria-hidden="true"
                />
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Wallet Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard
          label="Admin Wallet (Total)"
          value={formatINR(walletSummary.totalWalletBalance, true)}
          sublabel={`On hold ${formatINR(walletSummary.heldEscrow, true)} + Earned ${formatINR(walletSummary.commissionBalance, true)}`}
          icon={Wallet}
          accent="brand"
        />
        <KpiCard
          label="Customer Wallets"
          value={formatINR(walletSummary.totalCustomerWallets, true)}
          sublabel={`${passengerWalletsStream.data.length} customers`}
          icon={Wallet}
          accent="sky"
        />
        <KpiCard
          label="Driver Wallets"
          value={formatINR(walletSummary.totalDriverWallets, true)}
          sublabel={`${driverWalletsStream.data.length} drivers`}
          icon={IndianRupee}
          accent="navy"
        />
        <KpiCard
          label={`Your Fee (${appSettings.defaultCommissionPercent}%)`}
          value={formatINR(walletSummary.totalAdminCommission, true)}
          sublabel="Total earned so far"
          icon={Percent}
          accent="emerald"
        />
        <KpiCard
          label="Cash Fee Owed"
          value={formatINR(walletSummary.pendingCashCommissionDue, true)}
          sublabel="Fee owed from cash rides"
          icon={Clock}
          accent="amber"
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs xl:col-span-3">
          <h2 className="text-base font-extrabold text-ink">
            Daily Revenue &amp; {appSettings.defaultCommissionPercent}% Commission
          </h2>
          <p className="text-xs text-ink-muted">Last 14 active IST days</p>
          <div className="mt-4 h-72">
            {dailySeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                No revenue history yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailySeries} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val: number) => formatINR(val, true)}
                    contentStyle={{ borderRadius: '0.75rem', borderColor: '#E2E8F0', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="gross"
                    name="Gross Fare"
                    stroke="#0F172A"
                    fill="#FACC15"
                    fillOpacity={0.35}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="commission"
                    name="5% Commission"
                    stroke="#059669"
                    fill="#10B981"
                    fillOpacity={0.25}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs xl:col-span-2">
          <h2 className="text-base font-extrabold text-ink">Rides by Category</h2>
          <p className="text-xs text-ink-muted">Distribution across synced rides</p>
          <div className="mt-4 h-72">
            {categorySeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                No rides yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categorySeries}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={92}
                    paddingAngle={3}
                  >
                    {categorySeries.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      {/* Settlement Ledger */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-ink">5% / 95% Payment Split</h2>
            <p className="text-xs text-ink-muted">How each ride fare was split between driver and admin</p>
          </div>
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
            <label htmlFor="ledger-search" className="visually-hidden">
              Search settlements
            </label>
            <input
              id="ledger-search"
              type="search"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search Ride ID, passenger, or driver…"
              className="w-full rounded-xl border border-line bg-canvas py-2 pl-9 pr-3 text-sm text-ink"
            />
          </div>
          <div>
            <label htmlFor="ledger-status" className="visually-hidden">
              Filter by settlement status
            </label>
            <select
              id="ledger-status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | AdminSettlementDoc['settlementStatus'])
              }
              className="rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
            >
              <option value="all">All Statuses</option>
              <option value="pending_ride_completion">Waiting for Ride to Finish</option>
              <option value="settled">Paid</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
          <div>
            <label htmlFor="ledger-method" className="visually-hidden">
              Filter by payment method
            </label>
            <select
              id="ledger-method"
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
          </div>
        </search>

        <DataTable
          caption="Admin 5% and Driver 95% settlement ledger"
          rows={filteredSettlements}
          columns={columns}
          getRowKey={(s) => s.settlementId}
          defaultSortKey="createdAt"
          defaultSortDir="desc"
          emptyTitle="No settlement records yet"
          emptyDescription="Completed and active ride settlements will stream here in real time."
        />
      </section>
    </div>
  );
}
