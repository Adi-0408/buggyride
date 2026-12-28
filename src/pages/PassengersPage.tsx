import { useMemo, useState } from 'react';
import { AlertTriangle, Ban, CheckCircle2, Search, ShieldCheck, Star, UserCog, Wallet } from 'lucide-react';
import { COLLECTIONS } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import { adjustPassengerWallet, toggleUserSuspension, updateUserRole } from '../services/adminActions';
import type { UserDoc, UserRole } from '../types/schema';
import { mapPassengerWallet } from '../utils/converters';
import { formatINR, formatIST } from '../utils/formatters';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { StatusPill } from '../components/ui/StatusPill';
import { Tabs } from '../components/ui/Tabs';
import { useToast } from '../components/ui/ToastProvider';

type UsersTab = 'passengers' | 'missing_role' | 'all';

export function PassengersPage() {
  const { user, isAdmin } = useAuth();
  const { users, passengers, missingRoleUsersCount, rides, appSettings } = useData();
  const walletsStream = useCollectionStream(COLLECTIONS.passengerWallets, mapPassengerWallet, {
    maxDocs: 500,
  });
  const { notify } = useToast();

  const [tab, setTab] = useState<UsersTab>('passengers');
  const [searchText, setSearchText] = useState('');
  const [suspendFilter, setSuspendFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [targetUser, setTargetUser] = useState<UserDoc | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const [walletUser, setWalletUser] = useState<UserDoc | null>(null);
  const [walletDir, setWalletDir] = useState<'credit' | 'debit'>('credit');
  const [walletAmount, setWalletAmount] = useState('100');
  const [walletReason, setWalletReason] = useState('Wallet top-up by admin');
  const [adjusting, setAdjusting] = useState(false);

  const [roleUser, setRoleUser] = useState<UserDoc | null>(null);
  const [nextRole, setNextRole] = useState<UserRole>('passenger');
  const [backfillCreatedAt, setBackfillCreatedAt] = useState(false);
  const [savingRole, setSavingRole] = useState(false);

  const walletByUid = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of walletsStream.data) map.set(w.userId, w.balance);
    return map;
  }, [walletsStream.data]);

  const rideCountByUid = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rides) map.set(r.passengerId, (map.get(r.passengerId) ?? 0) + 1);
    return map;
  }, [rides]);

  const scopedUsers = useMemo(() => {
    if (tab === 'missing_role') return users.filter((u) => u.hasMissingRole);
    if (tab === 'all') return users;
    return passengers;
  }, [tab, users, passengers]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return scopedUsers.filter((p) => {
      if (suspendFilter === 'active' && p.isSuspended) return false;
      if (suspendFilter === 'suspended' && !p.isSuspended) return false;
      if (!q) return true;
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        p.uid.toLowerCase().includes(q) ||
        (p.roleRaw ?? '').toLowerCase().includes(q)
      );
    });
  }, [scopedUsers, searchText, suspendFilter]);

  const handleSaveRole = async () => {
    if (!roleUser || !user) return;
    setSavingRole(true);
    try {
      await updateUserRole({
        uid: roleUser.uid,
        role: nextRole,
        backfillCreatedAt,
        adminUid: user.uid,
      });
      notify(
        `Updated role for ${roleUser.fullName} to "${nextRole}"${backfillCreatedAt ? ' and backfilled createdAt' : ''}.`,
        'success',
      );
      setRoleUser(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update user role.', 'error');
    } finally {
      setSavingRole(false);
    }
  };

  const handleToggleConfirm = async () => {
    if (!targetUser || !user) return;
    setSaving(true);
    const nextState = !targetUser.isSuspended;
    try {
      await toggleUserSuspension({
        uid: targetUser.uid,
        isSuspended: nextState,
        reason,
        adminUid: user.uid,
      });
      notify(
        `${targetUser.fullName} ${nextState ? 'suspended' : 'unsuspended'}.`,
        'success',
      );
      setTargetUser(null);
      setReason('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update suspension.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleWalletAdjust = async () => {
    if (!walletUser || !user) return;
    setAdjusting(true);
    try {
      await adjustPassengerWallet({
        userId: walletUser.uid,
        amount: Number(walletAmount),
        direction: walletDir,
        reason: walletReason,
        adminUid: user.uid,
      });
      notify(
        `${walletDir === 'credit' ? 'Credited' : 'Debited'} ${formatINR(Number(walletAmount), true)} for ${walletUser.fullName}.`,
        'success',
      );
      setWalletUser(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Wallet adjustment failed.', 'error');
    } finally {
      setAdjusting(false);
    }
  };

  const columns: ColumnDef<UserDoc>[] = [
    {
      key: 'name',
      header: tab === 'passengers' ? 'Customer' : 'User',
      sortValue: (p) => p.fullName,
      render: (p) => (
        <div className="min-w-[160px] max-w-[240px]">
          <p className="truncate font-bold text-ink">{p.fullName}</p>
          <p className="truncate font-mono text-[11px] text-ink-muted" title={p.email || p.uid}>
            {p.email || p.uid}
          </p>
        </div>
      ),
    },
    ...(tab !== 'passengers'
      ? [
          {
            key: 'role',
            header: 'Role',
            sortValue: (p: UserDoc) => (p.hasMissingRole ? `!missing:${p.roleRaw ?? ''}` : p.role),
            render: (p: UserDoc) =>
              p.hasMissingRole ? (
                <StatusPill
                  label={p.roleRaw ? `Unknown: ${p.roleRaw}` : 'Missing Role'}
                  tone="amber"
                  icon={AlertTriangle}
                />
              ) : (
                <span className="inline-block whitespace-nowrap rounded-md bg-surface-muted px-2 py-0.5 text-xs font-bold uppercase text-ink-secondary">
                  {p.role}
                </span>
              ),
          } satisfies ColumnDef<UserDoc>,
        ]
      : []),
    {
      key: 'contact',
      header: 'Contact',
      sortValue: (p) => p.phone || p.city,
      render: (p) => {
        const hasPhone = Boolean(p.phone && p.phone !== '—');
        const hasCity = Boolean(p.city && p.city !== '—');
        if (!hasPhone && !hasCity) {
          return <span className="text-xs text-ink-muted">—</span>;
        }
        return (
          <div className="whitespace-nowrap text-xs">
            <p className="font-medium tabular-nums text-ink">{hasPhone ? p.phone : '—'}</p>
            {hasCity && <p className="text-[11px] text-ink-muted">{p.city}</p>}
          </div>
        );
      },
    },
    ...(tab !== 'missing_role'
      ? [
          {
            key: 'wallet',
            header: 'Wallet',
            align: 'right',
            sortType: 'number',
            sortValue: (p: UserDoc) => walletByUid.get(p.uid) ?? 0,
            render: (p: UserDoc) => {
              const isCustomer = !p.hasMissingRole && p.role === 'passenger';
              const bal = walletByUid.get(p.uid) ?? 0;
              if (!isCustomer && bal === 0) {
                return <span className="text-xs text-ink-muted">—</span>;
              }
              const ok = bal >= appSettings.minWalletBufferInr;
              return (
                <div className="flex flex-col items-end gap-0.5 whitespace-nowrap">
                  <span className="font-bold text-emerald-700 tabular-nums">
                    {formatINR(bal, true)}
                  </span>
                  {isCustomer &&
                    (ok ? (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Ready (≥₹{appSettings.minWalletBufferInr})
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-amber-700">
                        Low (&lt;₹{appSettings.minWalletBufferInr})
                      </span>
                    ))}
                </div>
              );
            },
          } satisfies ColumnDef<UserDoc>,
        ]
      : []),
    ...(tab === 'passengers'
      ? [
          {
            key: 'rides',
            header: 'Rides & Rating',
            align: 'center',
            sortType: 'number',
            sortValue: (p: UserDoc) => rideCountByUid.get(p.uid) ?? 0,
            render: (p: UserDoc) => {
              const count = rideCountByUid.get(p.uid) ?? 0;
              return (
                <div className="flex flex-col items-center whitespace-nowrap text-xs">
                  <span className="font-semibold tabular-nums text-ink">
                    {count} {count === 1 ? 'ride' : 'rides'}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-ink-muted tabular-nums">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-500" aria-hidden="true" />
                    {p.ratingAvg.toFixed(1)}
                  </span>
                </div>
              );
            },
          } satisfies ColumnDef<UserDoc>,
        ]
      : []),
    {
      key: 'status',
      header: 'Status',
      sortValue: (p) => (p.isSuspended ? 'suspended' : 'active'),
      render: (p) =>
        p.isSuspended ? (
          <StatusPill label="Suspended" tone="rose" icon={Ban} />
        ) : (
          <StatusPill label="Active" tone="emerald" icon={CheckCircle2} />
        ),
    },
    ...(tab !== 'passengers'
      ? [
          {
            key: 'joined',
            header: 'Joined',
            sortType: 'number',
            sortValue: (p: UserDoc) => p.createdAt?.getTime() ?? 0,
            render: (p: UserDoc) =>
              p.createdAt ? (
                <span className="whitespace-nowrap text-xs text-ink-secondary">
                  {formatIST(p.createdAt)}
                </span>
              ) : (
                <StatusPill label="No Join Date" tone="amber" icon={AlertTriangle} />
              ),
          } satisfies ColumnDef<UserDoc>,
        ]
      : []),
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      className: 'whitespace-nowrap',
      render: (p) =>
        isAdmin ? (
          <div className="flex flex-nowrap items-center justify-end gap-1.5 whitespace-nowrap">
            {tab !== 'passengers' && (
              <button
                type="button"
                onClick={() => {
                  setNextRole(p.hasMissingRole ? 'driver' : p.role);
                  setBackfillCreatedAt(!p.createdAt);
                  setRoleUser(p);
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                <UserCog className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Set Role
              </button>
            )}
            {tab !== 'missing_role' && (
              <button
                type="button"
                onClick={() => {
                  setWalletDir('credit');
                  setWalletAmount('100');
                  setWalletReason('Wallet top-up by admin');
                  setWalletUser(p);
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted"
              >
                <Wallet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Wallet
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setReason(p.suspensionReason ?? '');
                setTargetUser(p);
              }}
              className={`shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                p.isSuspended
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
              }`}
            >
              {p.isSuspended ? 'Unsuspend' : 'Suspend'}
            </button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-ink-muted">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Admin only
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-surface px-4 pt-2 shadow-xs">
        <Tabs<UsersTab>
          label="Users and passengers sections"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'passengers', label: 'Customers', count: passengers.length },
            { id: 'missing_role', label: 'Needs Role Fix', count: missingRoleUsersCount },
            { id: 'all', label: 'All Users', count: users.length },
          ]}
        />
      </div>

      {walletsStream.error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"
        >
          Could not load customer wallets: {walletsStream.error}
        </div>
      )}

      {tab === 'missing_role' && missingRoleUsersCount > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <strong>{missingRoleUsersCount}</strong> account(s) do not have a role yet. Click{' '}
          <strong>Set Role</strong> below to fix them (nothing is deleted automatically).
        </div>
      )}

      <search className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <label htmlFor="passenger-search" className="visually-hidden">
            Search users
          </label>
          <input
            id="passenger-search"
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search name, UID, phone, email, role, or city…"
            className="w-full rounded-xl border border-line bg-canvas py-2 pl-9 pr-3 text-sm text-ink"
          />
        </div>
        <label htmlFor="passenger-status" className="visually-hidden">
          Filter status
        </label>
        <select
          id="passenger-status"
          value={suspendFilter}
          onChange={(e) => setSuspendFilter(e.target.value as 'all' | 'active' | 'suspended')}
          className="rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
        >
          <option value="all">All Statuses ({scopedUsers.length})</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
      </search>

      <DataTable
        caption="Users and customers directory"
        rows={filtered}
        columns={columns}
        getRowKey={(p) => p.uid}
        defaultSortKey={tab === 'passengers' ? 'wallet' : 'joined'}
        defaultSortDir="desc"
        maxHeightClass="max-h-none"
      />

      <Modal
        open={Boolean(targetUser)}
        onClose={() => setTargetUser(null)}
        title={targetUser?.isSuspended ? 'Unsuspend Account' : 'Suspend Account'}
        subtitle={targetUser?.fullName}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setTargetUser(null)}
              className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-muted"
              autoFocus
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleToggleConfirm}
              className={`rounded-xl px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${
                targetUser?.isSuspended
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {saving
                ? 'Saving…'
                : targetUser?.isSuspended
                  ? 'Restore Account'
                  : 'Confirm Suspend'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-ink-secondary">
            {targetUser?.isSuspended
              ? 'This passenger will be able to sign in and book rides again.'
              : 'This sets users/{uid}.isSuspended = true immediately in Firestore.'}
          </p>
          {!targetUser?.isSuspended && (
            <div>
              <label htmlFor="suspension-reason" className="mb-1 block text-xs font-semibold text-ink">
                Suspension reason
              </label>
              <textarea
                id="suspension-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for suspension…"
                className="w-full rounded-xl border border-line bg-canvas p-2.5 text-sm text-ink"
              />
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(walletUser)}
        onClose={() => setWalletUser(null)}
        title="Adjust Customer Wallet"
        subtitle={
          walletUser
            ? `${walletUser.fullName} • Current: ${formatINR(walletByUid.get(walletUser.uid) ?? 0, true)}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setWalletUser(null)}
              className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={adjusting}
              onClick={handleWalletAdjust}
              className={`rounded-xl px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${
                walletDir === 'credit'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {adjusting ? 'Processing…' : walletDir === 'credit' ? 'Add Credit' : 'Deduct Debit'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-ink-secondary">
            To book a ride, the customer needs the ride fare +{' '}
            <strong>{formatINR(appSettings.minWalletBufferInr)}</strong> extra in their wallet.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(['credit', 'debit'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                aria-pressed={walletDir === dir}
                onClick={() => setWalletDir(dir)}
                className={`rounded-xl border px-3 py-2 text-xs font-bold capitalize ${
                  walletDir === dir
                    ? 'border-navy bg-navy text-brand'
                    : 'border-line bg-canvas text-ink-secondary'
                }`}
              >
                {dir === 'credit' ? '+ Credit (Top-Up)' : '− Debit'}
              </button>
            ))}
          </div>
          <div>
            <label htmlFor="pw-amount" className="mb-1 block text-xs font-bold text-ink">
              Amount (INR ₹)
            </label>
            <input
              id="pw-amount"
              type="number"
              min="1"
              step="1"
              value={walletAmount}
              onChange={(e) => setWalletAmount(e.target.value)}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>
          <div>
            <label htmlFor="pw-reason" className="mb-1 block text-xs font-bold text-ink">
              Reason
            </label>
            <input
              id="pw-reason"
              type="text"
              value={walletReason}
              onChange={(e) => setWalletReason(e.target.value)}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(roleUser)}
        onClose={() => setRoleUser(null)}
        title="Check & Fix User Role"
        subtitle={roleUser?.uid}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRoleUser(null)}
              className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingRole}
              onClick={handleSaveRole}
              className="rounded-xl bg-navy px-4 py-2 text-sm font-bold text-brand hover:bg-navy-light disabled:opacity-50"
            >
              {savingRole ? 'Saving…' : 'Save Role'}
            </button>
          </>
        }
      >
        {roleUser && (
          <div className="space-y-3 text-xs">
            <dl className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-canvas p-3">
              <div className="col-span-2">
                <dt className="text-ink-muted">UID</dt>
                <dd className="break-all font-mono font-bold text-ink">{roleUser.uid}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Name</dt>
                <dd className="font-semibold text-ink">{roleUser.fullName}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Current Role</dt>
                <dd className="font-mono font-semibold text-amber-800">
                  {roleUser.roleRaw ?? 'Not set'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Email</dt>
                <dd className="break-all text-ink">{roleUser.email || '—'}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Phone</dt>
                <dd className="text-ink">{roleUser.phone || '—'}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Joined</dt>
                <dd className="text-ink">{roleUser.createdAt ? formatIST(roleUser.createdAt) : 'No date'}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Last Updated</dt>
                <dd className="text-ink">{roleUser.updatedAt ? formatIST(roleUser.updatedAt) : 'No date'}</dd>
              </div>
            </dl>
            <div>
              <label htmlFor="repair-role" className="mb-1 block font-bold text-ink">
                Assign Role
              </label>
              <select
                id="repair-role"
                value={nextRole}
                onChange={(e) => setNextRole(e.target.value as UserRole)}
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink"
              >
                <option value="passenger">passenger</option>
                <option value="driver">driver</option>
                <option value="support">support</option>
                <option value="admin">admin</option>
              </select>
            </div>
            <label className="flex cursor-pointer items-center gap-2 font-semibold text-ink">
              <input
                type="checkbox"
                checked={backfillCreatedAt}
                onChange={(e) => setBackfillCreatedAt(e.target.checked)}
                className="h-4 w-4 accent-navy"
              />
              Add today&apos;s date as join date
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
}
