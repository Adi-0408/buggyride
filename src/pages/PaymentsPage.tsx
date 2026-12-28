import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  RefreshCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { COLLECTIONS } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import { processRefundRequest, processWithdrawalRequest } from '../services/adminActions';
import type { RefundRequestDoc, TransactionDoc, WithdrawalRequestDoc } from '../types/schema';
import {
  mapRefundRequest,
  mapTransaction,
  mapWithdrawalRequest,
  sortByTimestampDesc,
  toDate,
  toNumber,
  toString,
} from '../utils/converters';
import { formatINR, formatIST, truncateId } from '../utils/formatters';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { StatusPill } from '../components/ui/StatusPill';
import { Tabs } from '../components/ui/Tabs';
import { useToast } from '../components/ui/ToastProvider';

type PayTab =
  | 'transactions'
  | 'wallet_ledger'
  | 'withdrawals'
  | 'refunds'
  | 'payments'
  | 'ride_payments';

interface RawPaymentRecord {
  id: string;
  rideId: string;
  userId: string;
  amount: number;
  method: string;
  status: string;
  createdAt: Date | null;
  updatedAt: Date | null;
  rawSummary: string;
}

function mapRawPayment(id: string, d: Record<string, unknown>): RawPaymentRecord {
  const keys = Object.keys(d).slice(0, 6).join(', ');
  return {
    id,
    rideId: toString(d.rideId, '—'),
    userId: toString(d.userId ?? d.passengerId ?? d.driverId, '—'),
    amount: toNumber(d.amount ?? d.finalFare ?? d.totalAmount, 0),
    method: toString(d.paymentMethod ?? d.method ?? d.gateway, '—'),
    status: toString(d.status ?? d.paymentStatus, 'unknown'),
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
    rawSummary: keys || 'empty document',
  };
}

export function PaymentsPage({ defaultTab = 'transactions' }: { defaultTab?: PayTab }) {
  const { user, isAdmin, isSupport } = useAuth();
  const { driversById, appSettings } = useData();
  const { notify } = useToast();

  const [tab, setTab] = useState<PayTab>(defaultTab);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  const txnsStream = useCollectionStream(COLLECTIONS.transactions, mapTransaction, {
    maxDocs: 300,
  });
  const walletTxnsStream = useCollectionStream(COLLECTIONS.walletTransactions, mapTransaction, {
    maxDocs: 300,
  });
  const withdrawalsStream = useCollectionStream(
    COLLECTIONS.withdrawalRequests,
    mapWithdrawalRequest,
    { maxDocs: 200 },
  );
  const refundsStream = useCollectionStream(COLLECTIONS.refundRequests, mapRefundRequest, {
    maxDocs: 200,
  });
  const paymentsStream = useCollectionStream(COLLECTIONS.payments, mapRawPayment, {
    maxDocs: 200,
  });
  const ridePaymentsStream = useCollectionStream(COLLECTIONS.ridePayments, mapRawPayment, {
    maxDocs: 200,
  });

  const sortedTxns = useMemo(() => sortByTimestampDesc(txnsStream.data), [txnsStream.data]);
  const sortedWalletTxns = useMemo(
    () => sortByTimestampDesc(walletTxnsStream.data),
    [walletTxnsStream.data],
  );
  const sortedWithdrawals = useMemo(
    () => sortByTimestampDesc(withdrawalsStream.data),
    [withdrawalsStream.data],
  );
  const sortedRefunds = useMemo(() => sortByTimestampDesc(refundsStream.data), [refundsStream.data]);
  const sortedPayments = useMemo(
    () => sortByTimestampDesc(paymentsStream.data),
    [paymentsStream.data],
  );
  const sortedRidePayments = useMemo(
    () => sortByTimestampDesc(ridePaymentsStream.data),
    [ridePaymentsStream.data],
  );

  const rawPaymentColumns: ColumnDef<RawPaymentRecord>[] = [
    {
      key: 'id',
      header: 'Document ID',
      sortValue: (p) => p.id,
      render: (p) => (
        <div>
          <p className="font-mono text-xs font-bold text-ink">{truncateId(p.id, 14)}</p>
          <p className="text-[11px] text-ink-muted">Details: {p.rawSummary}</p>
        </div>
      ),
    },
    {
      key: 'rideId',
      header: 'Ride / User',
      sortValue: (p) => p.rideId,
      render: (p) => (
        <div className="font-mono text-[11px] text-ink-secondary">
          <p>Ride: {p.rideId === '—' ? '—' : truncateId(p.rideId, 12)}</p>
          <p>User: {p.userId === '—' ? '—' : truncateId(p.userId, 12)}</p>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      sortType: 'number',
      sortValue: (p) => p.amount,
      render: (p) => <span className="font-bold text-ink tabular-nums">{formatINR(p.amount, true)}</span>,
    },
    {
      key: 'method',
      header: 'Method',
      sortValue: (p) => p.method,
      render: (p) => (
        <span className="rounded bg-surface-muted px-2 py-0.5 text-xs font-bold uppercase text-ink-secondary">
          {p.method}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (p) => p.status,
      render: (p) => (
        <span className="rounded bg-surface-muted px-2 py-0.5 text-xs font-semibold capitalize text-ink">
          {p.status}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Date (IST)',
      sortType: 'number',
      sortValue: (p) => p.createdAt?.getTime() ?? p.updatedAt?.getTime() ?? 0,
      render: (p) => (
        <span className="whitespace-nowrap text-xs text-ink-secondary">
          {formatIST(p.createdAt ?? p.updatedAt)}
        </span>
      ),
    },
  ];

  const activeError =
    tab === 'transactions'
      ? txnsStream.error
      : tab === 'wallet_ledger'
        ? walletTxnsStream.error
        : tab === 'withdrawals'
          ? withdrawalsStream.error
          : tab === 'refunds'
            ? refundsStream.error
            : tab === 'payments'
              ? paymentsStream.error
              : ridePaymentsStream.error;

  const pendingWithdrawals = useMemo(
    () => withdrawalsStream.data.filter((w) => w.status === 'pending' || w.status === 'approved').length,
    [withdrawalsStream.data],
  );
  const pendingRefunds = useMemo(
    () => refundsStream.data.filter((r) => r.status === 'requested' || r.status === 'approved').length,
    [refundsStream.data],
  );

  const handleWithdrawal = async (
    req: WithdrawalRequestDoc,
    action: 'approved' | 'paid' | 'rejected',
  ) => {
    if (!user) return;
    setBusyId(req.requestId);
    try {
      await processWithdrawalRequest({ request: req, action, adminUid: user.uid });
      notify(`Withdrawal ${truncateId(req.requestId)} marked as ${action}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Withdrawal update failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRefund = async (
    req: RefundRequestDoc,
    action: 'approved' | 'completed' | 'rejected',
  ) => {
    if (!user) return;
    if (isSupport && action !== 'rejected' && req.amount > appSettings.supportRefundCapInr) {
      notify(
        `Support refund cap is ${formatINR(appSettings.supportRefundCapInr)}. Admin approval required.`,
        'error',
      );
      return;
    }
    setBusyId(req.id);
    try {
      await processRefundRequest({ request: req, action, staffUid: user.uid });
      notify(`Refund ${truncateId(req.id)} marked as ${action}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Refund update failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const txnColumns: ColumnDef<TransactionDoc>[] = [
    {
      key: 'title',
      header: 'Transaction',
      sortValue: (t) => t.title,
      render: (t) => (
        <div className="min-w-0">
          <p className="font-bold text-ink">{t.title}</p>
          <p className="truncate text-xs text-ink-muted">{t.description || t.id}</p>
        </div>
      ),
    },
    {
      key: 'direction',
      header: 'Type',
      sortValue: (t) => t.direction,
      render: (t) =>
        t.direction === 'credit' ? (
          <StatusPill label="Credit" tone="emerald" icon={ArrowDownLeft} />
        ) : (
          <StatusPill label="Debit" tone="rose" icon={ArrowUpRight} />
        ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      sortType: 'number',
      sortValue: (t) => t.amount,
      render: (t) => (
        <span
          className={`font-bold tabular-nums ${
            t.direction === 'credit' ? 'text-emerald-700' : 'text-rose-700'
          }`}
        >
          {t.direction === 'credit' ? '+' : '−'}
          {formatINR(t.amount, true)}
        </span>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      sortValue: (t) => t.paymentMethod,
      render: (t) => (
        <span className="rounded bg-surface-muted px-2 py-0.5 text-xs font-bold uppercase text-ink-secondary">
          {t.paymentMethod}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (t) => t.status,
      render: (t) =>
        t.status === 'completed' ? (
          <StatusPill label="Completed" tone="emerald" icon={CheckCircle2} />
        ) : t.status === 'failed' ? (
          <StatusPill label="Failed" tone="rose" icon={XCircle} />
        ) : (
          <StatusPill label="Pending" tone="amber" icon={Clock} />
        ),
    },
    {
      key: 'createdAt',
      header: 'Date (IST)',
      sortType: 'number',
      sortValue: (t) => t.createdAt?.getTime() ?? 0,
      render: (t) => <span className="whitespace-nowrap text-xs text-ink-secondary">{formatIST(t.createdAt)}</span>,
    },
  ];

  const withdrawalColumns: ColumnDef<WithdrawalRequestDoc>[] = [
    {
      key: 'driver',
      header: 'Driver',
      sortValue: (w) => driversById.get(w.driverId)?.fullName ?? w.driverId,
      render: (w) => (
        <div>
          <p className="font-bold text-ink">
            {driversById.get(w.driverId)?.fullName ?? truncateId(w.driverId, 12)}
          </p>
          <p className="text-[11px] uppercase text-ink-muted">{w.payoutMethod}</p>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      sortType: 'number',
      sortValue: (w) => w.amount,
      render: (w) => <span className="font-extrabold text-ink tabular-nums">{formatINR(w.amount, true)}</span>,
    },
    {
      key: 'details',
      header: 'Payout Details',
      render: (w) => (
        <span className="text-xs text-ink-secondary">
          {String(w.payoutDetails.upiId ?? w.payoutDetails.accountNumber ?? JSON.stringify(w.payoutDetails))}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (w) => w.status,
      render: (w) =>
        w.status === 'paid' ? (
          <StatusPill label="Paid" tone="emerald" icon={CheckCircle2} />
        ) : w.status === 'approved' ? (
          <StatusPill label="Approved" tone="sky" icon={CheckCircle2} />
        ) : w.status === 'rejected' ? (
          <StatusPill label="Rejected" tone="rose" icon={XCircle} />
        ) : (
          <StatusPill label="Pending" tone="amber" icon={Clock} />
        ),
    },
    {
      key: 'createdAt',
      header: 'Requested (IST)',
      sortType: 'number',
      sortValue: (w) => w.createdAt?.getTime() ?? 0,
      render: (w) => <span className="whitespace-nowrap text-xs text-ink-secondary">{formatIST(w.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (w) => {
        if (!isAdmin) return <span className="text-xs text-ink-muted">Admin only</span>;
        if (w.status === 'paid' || w.status === 'rejected') {
          return <span className="text-xs text-ink-muted">Finalized</span>;
        }
        const isBusy = busyId === w.requestId;
        return (
          <div className="flex flex-wrap justify-end gap-1.5">
            {w.status === 'pending' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleWithdrawal(w, 'approved')}
                className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
              >
                Approve
              </button>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleWithdrawal(w, 'paid')}
              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Mark Paid
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleWithdrawal(w, 'rejected')}
              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
            >
              Reject
            </button>
          </div>
        );
      },
    },
  ];

  const refundColumns: ColumnDef<RefundRequestDoc>[] = [
    {
      key: 'passenger',
      header: 'Passenger / Ride',
      sortValue: (r) => r.passengerName,
      render: (r) => (
        <div>
          <p className="font-bold text-ink">{r.passengerName}</p>
          <p className="font-mono text-[11px] text-ink-muted">Ride #{truncateId(r.rideId, 12)}</p>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Refund Amount',
      align: 'right',
      sortType: 'number',
      sortValue: (r) => r.amount,
      render: (r) => <span className="font-extrabold text-ink tabular-nums">{formatINR(r.amount, true)}</span>,
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (r) => <p className="max-w-[240px] truncate text-xs text-ink-secondary">{r.reason || '—'}</p>,
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.status,
      render: (r) =>
        r.status === 'completed' ? (
          <StatusPill label="Refunded" tone="emerald" icon={RefreshCcw} />
        ) : r.status === 'approved' ? (
          <StatusPill label="Approved" tone="sky" icon={CheckCircle2} />
        ) : r.status === 'rejected' ? (
          <StatusPill label="Rejected" tone="rose" icon={XCircle} />
        ) : (
          <StatusPill label="Requested" tone="amber" icon={Clock} />
        ),
    },
    {
      key: 'createdAt',
      header: 'Date (IST)',
      sortType: 'number',
      sortValue: (r) => r.createdAt?.getTime() ?? 0,
      render: (r) => <span className="whitespace-nowrap text-xs text-ink-secondary">{formatIST(r.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => {
        if (r.status === 'completed' || r.status === 'rejected') {
          return <span className="text-xs text-ink-muted">Closed</span>;
        }
        const exceedsCap = isSupport && r.amount > appSettings.supportRefundCapInr;
        const isBusy = busyId === r.id;
        return (
          <div className="flex flex-wrap justify-end gap-1.5">
            {exceedsCap ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900">
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                Exceeds ₹{appSettings.supportRefundCapInr} cap
              </span>
            ) : (
              <>
                {r.status === 'requested' && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRefund(r, 'approved')}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
                  >
                    Approve
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRefund(r, 'completed')}
                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Mark Refunded
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleRefund(r, 'rejected')}
              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
            >
              Reject
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-surface px-4 pt-2 shadow-xs">
        <Tabs<PayTab>
          label="Payment and refund sections"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'transactions', label: 'All Payments', count: txnsStream.data.length },
            { id: 'wallet_ledger', label: 'Wallet History', count: walletTxnsStream.data.length },
            { id: 'withdrawals', label: 'Driver Payouts', count: pendingWithdrawals },
            { id: 'refunds', label: 'Refunds', count: pendingRefunds },
            { id: 'payments', label: 'App Payments', count: paymentsStream.data.length },
            { id: 'ride_payments', label: 'Ride Payments', count: ridePaymentsStream.data.length },
          ]}
        />
      </div>

      {activeError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"
        >
          Could not load {tab.replace('_', ' ')}: {activeError}
        </div>
      )}

      {isSupport && tab === 'refunds' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
          Support staff can approve refunds up to{' '}
          <strong>{formatINR(appSettings.supportRefundCapInr)}</strong>. Larger refunds need an{' '}
          <strong>admin</strong>.
        </div>
      )}

      {tab === 'transactions' && (
        <DataTable
          caption="Platform transactions stream"
          rows={sortedTxns}
          columns={txnColumns}
          getRowKey={(t) => t.id}
          defaultSortKey="createdAt"
          defaultSortDir="desc"
        />
      )}
      {tab === 'wallet_ledger' && (
        <DataTable
          caption="Wallet transactions ledger"
          rows={sortedWalletTxns}
          columns={txnColumns}
          getRowKey={(t) => t.id}
          defaultSortKey="createdAt"
          defaultSortDir="desc"
        />
      )}
      {tab === 'withdrawals' && (
        <DataTable
          caption="Driver withdrawal requests"
          rows={sortedWithdrawals}
          columns={withdrawalColumns}
          getRowKey={(w) => w.requestId}
          defaultSortKey="createdAt"
          defaultSortDir="desc"
        />
      )}
      {tab === 'refunds' && (
        <DataTable
          caption="Passenger refund requests"
          rows={sortedRefunds}
          columns={refundColumns}
          getRowKey={(r) => r.id}
          defaultSortKey="createdAt"
          defaultSortDir="desc"
        />
      )}
      {tab === 'payments' && (
        <DataTable
          caption="Read-only payments collection inspector"
          rows={sortedPayments}
          columns={rawPaymentColumns}
          getRowKey={(p) => p.id}
          defaultSortKey="createdAt"
          defaultSortDir="desc"
        />
      )}
      {tab === 'ride_payments' && (
        <DataTable
          caption="Read-only ridePayments collection inspector"
          rows={sortedRidePayments}
          columns={rawPaymentColumns}
          getRowKey={(p) => p.id}
          defaultSortKey="createdAt"
          defaultSortDir="desc"
        />
      )}
    </div>
  );
}
