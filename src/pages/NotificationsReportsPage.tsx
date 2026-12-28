import { useMemo, useState, type FormEvent } from 'react';
import { Bell, Download, FileSpreadsheet, Send, ShieldCheck } from 'lucide-react';
import { COLLECTIONS } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import { sendBroadcastNotification } from '../services/adminActions';
import { VEHICLE_CATEGORY_LABELS } from '../types/schema';
import { mapNotification, mapTransaction, sortByTimestampDesc } from '../utils/converters';
import { exportCsv, formatIST, formatISTDateKey } from '../utils/formatters';
import { useToast } from '../components/ui/ToastProvider';

export function NotificationsReportsPage() {
  const { user, isAdmin } = useAuth();
  const { rides, settlements, usersById, driversById } = useData();
  const notificationsStream = useCollectionStream(COLLECTIONS.notifications, mapNotification, {
    maxDocs: 150,
  });
  const txnsStream = useCollectionStream(COLLECTIONS.transactions, mapTransaction, {
    maxDocs: 500,
  });
  const sortedNotifications = useMemo(
    () => sortByTimestampDesc(notificationsStream.data),
    [notificationsStream.data],
  );
  const sortedTxns = useMemo(() => sortByTimestampDesc(txnsStream.data), [txnsStream.data]);
  const { notify } = useToast();

  const [target, setTarget] = useState<'broadcast_all' | 'broadcast_passengers' | 'broadcast_drivers'>(
    'broadcast_all',
  );
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  const handleBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !title.trim() || !body.trim()) return;
    setSending(true);
    try {
      await sendBroadcastNotification({
        audienceTarget: target,
        title,
        body,
        adminUid: user.uid,
      });
      notify(`Broadcast sent to ${target}.`, 'success');
      setTitle('');
      setBody('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Broadcast failed.', 'error');
    } finally {
      setSending(false);
    }
  };

  const today = formatISTDateKey(new Date());

  const exportRides = () => {
    exportCsv(
      `buggyride-rides-${today}.csv`,
      [
        'Ride ID',
        'Status',
        'Passenger',
        'Driver',
        'Category',
        'Pickup',
        'Drop',
        'Fare (INR)',
        '5% Commission (INR)',
        '95% Driver Net (INR)',
        'Payment Method',
        'Settlement Status',
        'Created At (IST)',
      ],
      rides.map((r) => [
        r.rideId,
        r.status,
        r.passengerName,
        r.driverName,
        VEHICLE_CATEGORY_LABELS[r.vehicleCategory],
        r.pickup.address,
        r.drop.address,
        r.fare.displayFare.toFixed(2),
        r.fare.platformCommission.toFixed(2),
        r.fare.driverNetEarnings.toFixed(2),
        r.paymentMethod,
        r.settlementStatus,
        formatIST(r.createdAt),
      ]),
    );
  };

  const exportSettlements = () => {
    exportCsv(
      `buggyride-settlements-${today}.csv`,
      [
        'Ride ID',
        'Passenger',
        'Driver',
        'Gross Fare (INR)',
        'Admin 5% (INR)',
        'Driver 95% (INR)',
        'Payment Method',
        'Settlement Status',
        'Created At (IST)',
      ],
      settlements.map((s) => [
        s.rideId,
        usersById.get(s.passengerId)?.fullName ?? s.passengerId,
        s.driverId ? (driversById.get(s.driverId)?.fullName ?? s.driverId) : '',
        s.grossFare.toFixed(2),
        s.adminCommissionAmount.toFixed(2),
        s.driverEarningsAmount.toFixed(2),
        s.paymentMethod,
        s.settlementStatus,
        formatIST(s.createdAt),
      ]),
    );
  };

  const exportTransactions = () => {
    exportCsv(
      `buggyride-transactions-${today}.csv`,
      ['Transaction ID', 'Title', 'Description', 'Direction', 'Amount (INR)', 'Method', 'Status', 'Created At (IST)'],
      sortedTxns.map((t) => [
        t.id,
        t.title,
        t.description,
        t.direction,
        t.amount.toFixed(2),
        t.paymentMethod,
        t.status,
        formatIST(t.createdAt),
      ]),
    );
  };

  return (
    <div className="space-y-6">
      {(notificationsStream.error || txnsStream.error) && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {notificationsStream.error && <p><strong>notifications:</strong> {notificationsStream.error}</p>}
          {txnsStream.error && <p><strong>transactions:</strong> {txnsStream.error}</p>}
        </div>
      )}
      {/* CSV Export Center */}
      <section>
        <h2 className="mb-3 text-base font-extrabold text-ink">CSV Export Center</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-xs">
            <FileSpreadsheet className="h-7 w-7 text-emerald-600" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-extrabold text-ink">Rides Report</h3>
            <p className="mt-1 flex-1 text-xs text-ink-secondary">
              {rides.length} synced rides with INR fare breakdown and IST timestamps.
            </p>
            <button
              type="button"
              onClick={exportRides}
              className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-navy px-4 py-2 text-xs font-bold text-brand hover:bg-navy-light"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export Rides CSV
            </button>
          </div>

          <div className="flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-xs">
            <FileSpreadsheet className="h-7 w-7 text-sky-600" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-extrabold text-ink">5% / 95% Settlements</h3>
            <p className="mt-1 flex-1 text-xs text-ink-secondary">
              {settlements.length} ledger rows showing admin commission &amp; driver payouts.
            </p>
            <button
              type="button"
              onClick={exportSettlements}
              className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-navy px-4 py-2 text-xs font-bold text-brand hover:bg-navy-light"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export Settlements CSV
            </button>
          </div>

          <div className="flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-xs">
            <FileSpreadsheet className="h-7 w-7 text-amber-600" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-extrabold text-ink">Transactions Ledger</h3>
            <p className="mt-1 flex-1 text-xs text-ink-secondary">
              {txnsStream.data.length} wallet recharges, ride debits, payouts, and refunds.
            </p>
            <button
              type="button"
              onClick={exportTransactions}
              className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-navy px-4 py-2 text-xs font-bold text-brand hover:bg-navy-light"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export Transactions CSV
            </button>
          </div>
        </div>
      </section>

      {/* Broadcast Composer + Sent History */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs xl:col-span-2">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-navy" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-ink">Send Broadcast Notification</h2>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Writes to <code className="rounded bg-surface-muted px-1">notifications</code> with{' '}
            <code className="rounded bg-surface-muted px-1">type: &quot;Admin&quot;</code>.
          </p>

          {isAdmin ? (
            <form onSubmit={handleBroadcast} className="mt-4 space-y-4">
              <div>
                <label htmlFor="bc-audience" className="mb-1 block text-xs font-bold text-ink">
                  Target Audience
                </label>
                <select
                  id="bc-audience"
                  value={target}
                  onChange={(e) =>
                    setTarget(
                      e.target.value as
                        | 'broadcast_all'
                        | 'broadcast_passengers'
                        | 'broadcast_drivers',
                    )
                  }
                  className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
                >
                  <option value="broadcast_all">All Users (broadcast_all)</option>
                  <option value="broadcast_passengers">Passengers Only (broadcast_passengers)</option>
                  <option value="broadcast_drivers">Drivers Only (broadcast_drivers)</option>
                </select>
              </div>
              <div>
                <label htmlFor="bc-title" className="mb-1 block text-xs font-bold text-ink">
                  Title
                </label>
                <input
                  id="bc-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Monsoon Surge Incentive Active!"
                  className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
                />
              </div>
              <div>
                <label htmlFor="bc-body" className="mb-1 block text-xs font-bold text-ink">
                  Message
                </label>
                <textarea
                  id="bc-body"
                  rows={4}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write your announcement…"
                  className="w-full rounded-xl border border-line bg-canvas p-3 text-sm text-ink"
                />
              </div>
              <button
                type="submit"
                disabled={sending}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy px-4 py-2.5 text-sm font-bold text-brand hover:bg-navy-light disabled:opacity-50"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                {sending ? 'Sending…' : 'Send Broadcast'}
              </button>
            </form>
          ) : (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-surface-muted p-4 text-xs text-ink-secondary">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Only admin accounts can send broadcasts.
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs xl:col-span-3">
          <h2 className="text-base font-extrabold text-ink">Recent Notifications Log</h2>
          <p className="text-xs text-ink-muted">Live stream of latest 150 notifications</p>
          <div className="mt-4 max-h-[420px] divide-y divide-line overflow-y-auto">
            {sortedNotifications.length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-muted">No notifications sent yet.</p>
            ) : (
              sortedNotifications.map((n) => (
                <div key={n.id} className="py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-ink">{n.title}</p>
                    <span className="rounded-md bg-brand-soft px-2 py-0.5 font-mono text-[10px] font-bold text-navy">
                      {n.userId}
                    </span>
                  </div>
                  <p className="mt-1 text-ink-secondary">{n.body}</p>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    {n.type} • {formatIST(n.createdAt)}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
