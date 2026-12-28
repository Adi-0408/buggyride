import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Save, ShieldCheck, Sparkles, Wallet, Wrench } from 'lucide-react';
import { COLLECTIONS, firebaseConfig } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import { seedDefaultPlatformConfig, updateAppSettings } from '../services/adminActions';
import { mapAuditLog, sortByTimestampDesc } from '../utils/converters';
import { formatINR, formatIST, truncateId } from '../utils/formatters';
import { useToast } from '../components/ui/ToastProvider';

export function SettingsPage() {
  const { user, isAdmin, role } = useAuth();
  const { appSettings, adminEscrowWallet, fareSettings } = useData();
  const auditStream = useCollectionStream(COLLECTIONS.auditLogs, mapAuditLog, {
    maxDocs: 80,
  });
  const sortedAuditLogs = useMemo(() => sortByTimestampDesc(auditStream.data), [auditStream.data]);
  const { notify } = useToast();

  const [maintenanceMode, setMaintenanceMode] = useState(appSettings.maintenanceMode);
  const [refundCap, setRefundCap] = useState(String(appSettings.supportRefundCapInr));
  const [sosHelpline, setSosHelpline] = useState(appSettings.sosHelpline);
  const [minBuffer, setMinBuffer] = useState(String(appSettings.minWalletBufferInr));
  const [enforceEscrow, setEnforceEscrow] = useState(appSettings.enforceWalletEscrow);
  const [commissionPct, setCommissionPct] = useState(String(appSettings.defaultCommissionPercent));
  const [saving, setSaving] = useState(false);
  const [initBusy, setInitBusy] = useState(false);

  useEffect(() => {
    setMaintenanceMode(appSettings.maintenanceMode);
    setRefundCap(String(appSettings.supportRefundCapInr));
    setSosHelpline(appSettings.sosHelpline);
    setMinBuffer(String(appSettings.minWalletBufferInr));
    setEnforceEscrow(appSettings.enforceWalletEscrow);
    setCommissionPct(String(appSettings.defaultCommissionPercent));
  }, [
    appSettings.maintenanceMode,
    appSettings.supportRefundCapInr,
    appSettings.sosHelpline,
    appSettings.minWalletBufferInr,
    appSettings.enforceWalletEscrow,
    appSettings.defaultCommissionPercent,
  ]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      await updateAppSettings(
        {
          maintenanceMode,
          supportRefundCapInr: Math.max(0, Number(refundCap) || 0),
          sosHelpline,
          minWalletBufferInr: Math.max(0, Number(minBuffer) || 0),
          enforceWalletEscrow: enforceEscrow,
          defaultCommissionPercent: Math.min(100, Math.max(0, Number(commissionPct) || 5)),
        },
        user.uid,
      );
      notify('Settings saved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedBaseline = async () => {
    if (!user) return;
    setInitBusy(true);
    try {
      await seedDefaultPlatformConfig(user.uid);
      notify('Saved default prices, wallet, and app settings.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save default settings.', 'error');
    } finally {
      setInitBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs xl:col-span-2">
        <div className="flex items-center gap-2">
          <Wrench className="h-5 w-5 text-navy" aria-hidden="true" />
          <h2 className="text-base font-extrabold text-ink">App Settings</h2>
        </div>
        <p className="mt-1 text-xs text-ink-muted">
          Changes here sync live with the BuggyRide mobile app.
        </p>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-canvas p-3.5">
            <div>
              <p className="text-sm font-bold text-ink">Maintenance Mode</p>
              <p className="text-xs text-ink-muted">Temporarily pause new ride bookings</p>
            </div>
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={maintenanceMode}
              onChange={(e) => setMaintenanceMode(e.target.checked)}
              className="h-5 w-5 accent-navy"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-canvas p-3.5">
            <div>
              <p className="text-sm font-bold text-ink">Hold Fare Before Ride Starts</p>
              <p className="text-xs text-ink-muted">
                ON = hold money when booking. OFF = take money automatically after the ride finishes.
              </p>
            </div>
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={enforceEscrow}
              onChange={(e) => setEnforceEscrow(e.target.checked)}
              className="h-5 w-5 accent-navy"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="set-min-buffer" className="mb-1 block text-xs font-bold text-ink">
                Extra Wallet Balance Needed (₹)
              </label>
              <input
                id="set-min-buffer"
                type="number"
                min="0"
                step="1"
                disabled={!isAdmin}
                value={minBuffer}
                onChange={(e) => setMinBuffer(e.target.value)}
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink disabled:opacity-60"
              />
              <p className="mt-1 text-[11px] text-ink-muted">
                Extra money needed above the ride fare (₹10–₹15 recommended).
              </p>
            </div>
            <div>
              <label htmlFor="set-comm-pct" className="mb-1 block text-xs font-bold text-ink">
                Your Fee (%)
              </label>
              <input
                id="set-comm-pct"
                type="number"
                min="0"
                max="50"
                step="0.5"
                disabled={!isAdmin}
                value={commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink disabled:opacity-60"
              />
              <p className="mt-1 text-[11px] text-ink-muted">
                Your cut taken before paying the driver.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="set-refund-cap" className="mb-1 block text-xs font-bold text-ink">
              Max Refund for Support Staff (₹)
            </label>
            <input
              id="set-refund-cap"
              type="number"
              min="0"
              disabled={!isAdmin}
              value={refundCap}
              onChange={(e) => setRefundCap(e.target.value)}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="set-helpline" className="mb-1 block text-xs font-bold text-ink">
              SOS Emergency Helpline
            </label>
            <input
              id="set-helpline"
              type="tel"
              disabled={!isAdmin}
              value={sosHelpline}
              onChange={(e) => setSosHelpline(e.target.value)}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink disabled:opacity-60"
            />
          </div>

          {isAdmin ? (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy px-4 py-2.5 text-sm font-bold text-brand hover:bg-navy-light disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-surface-muted p-3 text-xs text-ink-secondary">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Admin role required to edit global settings.
            </div>
          )}
        </form>

        <div className="mt-5 rounded-xl border border-line bg-canvas p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-ink">
              <Wallet className="h-4 w-4 text-navy" aria-hidden="true" />
              Admin Wallet Setup
            </div>
            {isAdmin && (
              <button
                type="button"
                disabled={initBusy}
                onClick={handleSeedBaseline}
                className="inline-flex items-center gap-1 rounded-lg bg-navy px-2.5 py-1 text-[11px] font-bold text-brand hover:bg-navy-light disabled:opacity-50"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {initBusy
                  ? 'Saving…'
                  : !adminEscrowWallet.exists || appSettings.sourceDoc === 'default'
                    ? 'Set Up Default Prices & Settings'
                    : 'Fill Missing Prices / Settings'}
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-ink-muted">
            Vehicle prices set up: <strong>{fareSettings.length} / 5</strong> • App settings:{' '}
            <strong>{appSettings.sourceDoc === 'default' ? 'Not saved yet' : 'Saved'}</strong>
          </p>
          <dl className="mt-2.5 grid grid-cols-2 gap-2 tabular-nums">
            <div>
              <dt className="text-ink-muted">Money on Hold</dt>
              <dd className="font-bold text-ink">{formatINR(adminEscrowWallet.heldBalance, true)}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Your Earnings</dt>
              <dd className="font-bold text-emerald-700">
                {formatINR(adminEscrowWallet.totalCommissionEarned, true)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="mt-5 border-t border-line pt-4 text-xs text-ink-secondary">
          <p className="font-bold text-ink">Firebase Connection</p>
          <p className="mt-1">
            Project: <code className="font-mono">{firebaseConfig.projectId}</code>
          </p>
          <p>
            Signed in role: <strong className="uppercase">{role}</strong>
          </p>
          <p>Last updated: {formatIST(appSettings.updatedAt)}</p>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs xl:col-span-3">
        <h2 className="text-base font-extrabold text-ink">Activity History</h2>
        <p className="text-xs text-ink-muted">Recent changes made in this admin panel</p>
        {auditStream.error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800"
          >
            Could not load activity history: {auditStream.error}
          </div>
        )}
        <div className="mt-4 max-h-[500px] divide-y divide-line overflow-y-auto">
          {sortedAuditLogs.length === 0 ? (
            <p className="py-10 text-center text-xs text-ink-muted">
              No audit events recorded yet. Actions you perform will appear here.
            </p>
          ) : (
            sortedAuditLogs.map((log) => (
              <div key={log.id} className="py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded bg-brand-soft px-2 py-0.5 font-mono text-[10px] font-bold text-navy">
                    {log.action}
                  </span>
                  <span className="text-[11px] text-ink-muted">{formatIST(log.createdAt)}</span>
                </div>
                <p className="mt-1 font-medium text-ink">{log.summary}</p>
                <p className="mt-0.5 font-mono text-[10px] text-ink-muted">
                  {log.targetCollection}/{log.targetId} • by {truncateId(log.actorUid, 10)}
                </p>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
