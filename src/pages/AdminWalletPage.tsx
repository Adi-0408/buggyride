import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Lock,
  Percent,
  RefreshCcw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { COLLECTIONS } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import { initializeAdminEscrowWallet, settleRideEscrow } from '../services/adminActions';
import type { AdminSettlementDoc, TransactionDoc } from '../types/schema';
import { mapTransaction, resolveAdminWalletTotals, sortByTimestampDesc } from '../utils/converters';
import { formatINR, formatIST, truncateId } from '../utils/formatters';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { KpiCard } from '../components/ui/KpiCard';
import { SettlementStatusPill, StatusPill } from '../components/ui/StatusPill';
import { useToast } from '../components/ui/ToastProvider';

export function AdminWalletPage() {
  const { user, isAdmin } = useAuth();
  const { adminEscrowWallet, settlements, appSettings, driversById, usersById, autoSettleState } =
    useData();
  const txnsStream = useCollectionStream(COLLECTIONS.transactions, mapTransaction, {
    maxDocs: 300,
  });
  const { notify } = useToast();

  const [initBusy, setInitBusy] = useState(false);
  const [settlingId, setSettlingId] = useState<string | null>(null);

  const computed = useMemo(
    () => resolveAdminWalletTotals(adminEscrowWallet, settlements),
    [adminEscrowWallet, settlements],
  );

  const adminTxns = useMemo(
    () =>
      sortByTimestampDesc(
        txnsStream.data.filter(
          (t) =>
            t.userId === 'admin_escrow' ||
            t.title.toLowerCase().includes('commission') ||
            t.title.toLowerCase().includes('escrow'),
        ),
      ),
    [txnsStream.data],
  );

  const handleInit = async () => {
    if (!user) return;
    setInitBusy(true);
    try {
      await initializeAdminEscrowWallet(user.uid);
      notify('Admin Wallet is ready.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not set up wallet.', 'error');
    } finally {
      setInitBusy(false);
    }
  };

  const handleSettle = async (s: AdminSettlementDoc) => {
    if (!user) return;
    setSettlingId(s.rideId);
    try {
      await settleRideEscrow({
        rideId: s.rideId,
        adminUid: user.uid,
        commissionPercent: s.adminCommissionPercent || appSettings.defaultCommissionPercent,
      });
      notify(`Ride ${truncateId(s.rideId)} finished — driver paid from Admin Wallet.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not pay driver.', 'error');
    } finally {
      setSettlingId(null);
    }
  };

  const heldColumns: ColumnDef<AdminSettlementDoc>[] = [
    {
      key: 'rideId',
      header: 'Ride ID',
      sortValue: (s) => s.rideId,
      render: (s) => <span className="font-mono text-xs font-bold">{truncateId(s.rideId, 12)}</span>,
    },
    {
      key: 'parties',
      header: 'Customer → Rider',
      render: (s) => (
        <span className="text-xs">
          {usersById.get(s.passengerId)?.fullName ?? truncateId(s.passengerId, 8)} →{' '}
          {s.driverId ? (driversById.get(s.driverId)?.fullName ?? truncateId(s.driverId, 8)) : 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'grossFare',
      header: 'Money on Hold',
      align: 'right',
      sortType: 'number',
      sortValue: (s) => s.grossFare,
      render: (s) => <span className="font-bold text-amber-800 tabular-nums">{formatINR(s.grossFare, true)}</span>,
    },
    {
      key: 'split',
      header: 'How It Splits',
      align: 'right',
      render: (s) => (
        <span className="text-xs text-ink-secondary tabular-nums">
          Driver {formatINR(s.driverEarningsAmount, true)} • Your fee{' '}
          <strong className="text-emerald-700">{formatINR(s.adminCommissionAmount, true)}</strong>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (s) => <SettlementStatusPill status={s.settlementStatus} />,
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (s) =>
        isAdmin ? (
          <button
            type="button"
            disabled={!s.driverId || settlingId === s.rideId}
            onClick={() => handleSettle(s)}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {settlingId === s.rideId ? 'Paying…' : 'Pay Driver'}
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Admin
          </span>
        ),
    },
  ];

  const txnColumns: ColumnDef<TransactionDoc>[] = [
    {
      key: 'title',
      header: 'Entry',
      sortValue: (t) => t.title,
      render: (t) => (
        <div>
          <p className="font-bold text-ink">{t.title}</p>
          <p className="text-xs text-ink-muted">{t.description || t.id}</p>
        </div>
      ),
    },
    {
      key: 'direction',
      header: 'Flow',
      render: (t) =>
        t.direction === 'credit' ? (
          <StatusPill label="Money In" tone="emerald" icon={ArrowDownLeft} />
        ) : (
          <StatusPill label="Money Out" tone="rose" icon={ArrowUpRight} />
        ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      sortType: 'number',
      sortValue: (t) => t.amount,
      render: (t) => (
        <span className="font-bold text-ink tabular-nums">{formatINR(t.amount, true)}</span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Timestamp (IST)',
      sortType: 'number',
      sortValue: (t) => t.createdAt?.getTime() ?? 0,
      render: (t) => (
        <span className="whitespace-nowrap text-xs text-ink-secondary">{formatIST(t.createdAt)}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Hero Admin Wallet Card */}
      <section className="overflow-hidden rounded-3xl bg-navy p-6 text-white shadow-xl sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-brand text-navy">
                <Wallet className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-brand">
                  Admin Wallet
                </p>
                <p className="text-[11px] text-slate-400">
                  {adminEscrowWallet.exists
                    ? 'Money on hold for rides + your earnings'
                    : 'Not set up yet'}
                </p>
              </div>
            </div>
            <div className="pt-2 text-4xl font-extrabold tracking-tight tabular-nums sm:text-5xl">
              {formatINR(computed.totalWalletBalance, true)}
            </div>
            <p className="text-xs text-slate-300">
              Total money: Your Earnings + Money on Hold • Updated:{' '}
              {formatIST(adminEscrowWallet.updatedAt)}
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 sm:items-end">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-200">
                  Your Earnings
                </p>
                <p className="mt-1 text-xl font-extrabold text-emerald-300 tabular-nums">
                  {formatINR(computed.commissionBalance, true)}
                </p>
              </div>
              <div className="rounded-2xl border border-brand/30 bg-brand/15 px-4 py-3">
                <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-brand">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  On Hold (Active Rides)
                </p>
                <p className="mt-1 text-xl font-extrabold text-brand tabular-nums">
                  {formatINR(computed.heldBalance, true)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 font-semibold text-emerald-200">
                {autoSettleState.active ? 'Auto-pay: ON' : 'Auto-pay: Admin only'}
              </span>
              <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 font-semibold text-slate-200">
                Extra balance needed: {formatINR(appSettings.minWalletBufferInr)}
              </span>
              <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 font-semibold text-slate-200">
                Your fee: {appSettings.defaultCommissionPercent}%
              </span>
              {isAdmin && !adminEscrowWallet.exists && (
                <button
                  type="button"
                  disabled={initBusy}
                  onClick={handleInit}
                  className="rounded-full bg-brand px-4 py-1.5 font-bold text-navy hover:bg-brand-hover disabled:opacity-50"
                >
                  {initBusy ? 'Setting up…' : 'Set Up Wallet'}
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Breakdown Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Money Received"
          value={formatINR(computed.totalCollected, true)}
          sublabel="Paid by customers"
          icon={ArrowDownLeft}
          accent="sky"
        />
        <KpiCard
          label="Paid to Drivers"
          value={formatINR(computed.totalSettledToDrivers, true)}
          sublabel={`${100 - appSettings.defaultCommissionPercent}% driver share`}
          icon={ArrowUpRight}
          accent="navy"
        />
        <KpiCard
          label={`Your Fee Earned (${appSettings.defaultCommissionPercent}%)`}
          value={formatINR(computed.totalCommissionEarned, true)}
          sublabel="Your profit"
          icon={Percent}
          accent="emerald"
        />
        <KpiCard
          label="Refunded"
          value={formatINR(computed.totalRefunded, true)}
          sublabel="Returned to customers"
          icon={RefreshCcw}
          accent="rose"
        />
      </div>

      {/* Currently Held Ride Money */}
      {Object.keys(autoSettleState.failed).length > 0 && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
          <p className="font-bold">Some finished rides could not be auto-paid:</p>
          <ul className="mt-1 list-disc pl-5">
            {Object.entries(autoSettleState.failed).map(([rideId, msg]) => (
              <li key={rideId}>
                <strong className="font-mono">{truncateId(rideId, 12)}</strong>: {msg}
              </li>
            ))}
          </ul>
        </div>
      )}
      {txnsStream.error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          Could not load payment history: {txnsStream.error}
        </div>
      )}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-extrabold text-ink">Money on Hold (Ongoing Rides)</h2>
          <p className="text-xs text-ink-muted">
            When a rider finishes a ride, the fare is taken automatically — the driver gets{' '}
            <strong>{100 - appSettings.defaultCommissionPercent}%</strong> and you keep{' '}
            <strong>{appSettings.defaultCommissionPercent}%</strong>. Only use{' '}
            <strong>Pay Driver</strong> if a payment got stuck.
          </p>
        </div>
        <DataTable
          caption="Ongoing rides with money on hold"
          rows={computed.heldSettlements}
          columns={heldColumns}
          getRowKey={(s) => s.settlementId}
          emptyTitle="No money on hold right now"
          emptyDescription="All finished rides are paid automatically while this panel is open."
        />
      </section>

      {/* Admin Wallet History */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-extrabold text-ink">Payment History</h2>
          <p className="text-xs text-ink-muted">
            All fees earned, driver payouts, and refunds
          </p>
        </div>
        <DataTable
          caption="Admin wallet payment history"
          rows={adminTxns}
          columns={txnColumns}
          getRowKey={(t) => t.id}
          defaultSortKey="createdAt"
          defaultSortDir="desc"
          emptyTitle="No payments yet"
          emptyDescription="Fee earnings and ride payouts will show up here automatically."
        />
      </section>
    </div>
  );
}
