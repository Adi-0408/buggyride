import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  ExternalLink,
  FileText,
  Search,
  ShieldCheck,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { COLLECTIONS } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useCollectionStream, useData } from '../contexts/DataContext';
import { reviewDriverKyc, toggleUserSuspension } from '../services/adminActions';
import { VEHICLE_CATEGORY_LABELS, type DriverDoc } from '../types/schema';
import { mapDriverWallet } from '../utils/converters';
import { formatINR, formatIST } from '../utils/formatters';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { KycStatusPill, StatusPill } from '../components/ui/StatusPill';
import { Tabs } from '../components/ui/Tabs';
import { useToast } from '../components/ui/ToastProvider';

type KycTab = 'pending_review' | 'approved' | 'rejected' | 'all';

interface DriversPageProps {
  defaultTab?: KycTab;
}

export function DriversPage({ defaultTab = 'all' }: DriversPageProps) {
  const { user, isAdmin } = useAuth();
  const { drivers, locationsByDriverId, usersById } = useData();
  const driverWalletsStream = useCollectionStream(COLLECTIONS.driverWallets, mapDriverWallet, {
    maxDocs: 500,
  });
  const { notify } = useToast();

  const [tab, setTab] = useState<KycTab>(defaultTab);
  const [onlineFilter, setOnlineFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedDriver, setSelectedDriver] = useState<DriverDoc | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  const walletByDriverId = useMemo(() => {
    const map = new Map<string, { avail: number; cashDue: number }>();
    for (const w of driverWalletsStream.data) {
      map.set(w.driverId, { avail: w.availableBalance, cashDue: w.pendingCashCommissionDue });
    }
    return map;
  }, [driverWalletsStream.data]);

  const counts = useMemo(() => {
    const out = { pending_review: 0, approved: 0, rejected: 0, all: drivers.length };
    for (const d of drivers) {
      if (d.verificationStatus === 'pending_review') out.pending_review += 1;
      else if (d.verificationStatus === 'approved') out.approved += 1;
      else if (d.verificationStatus === 'rejected') out.rejected += 1;
    }
    return out;
  }, [drivers]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return drivers.filter((d) => {
      if (tab !== 'all' && d.verificationStatus !== tab) return false;
      const isOnline = locationsByDriverId.get(d.driverId)?.isOnline ?? d.isOnline;
      if (onlineFilter === 'online' && !isOnline) return false;
      if (onlineFilter === 'offline' && isOnline) return false;
      if (!q) return true;
      return (
        d.fullName.toLowerCase().includes(q) ||
        d.phone.toLowerCase().includes(q) ||
        d.plateNumber.toLowerCase().includes(q) ||
        d.city.toLowerCase().includes(q) ||
        d.documents.dlNumber.toLowerCase().includes(q)
      );
    });
  }, [drivers, tab, onlineFilter, searchText, locationsByDriverId]);

  const handleReview = async (status: 'approved' | 'rejected') => {
    if (!selectedDriver || !user) return;
    if (status === 'rejected' && !rejectReason.trim()) {
      notify('Please enter a rejection reason before rejecting KYC.', 'error');
      return;
    }
    setProcessing(true);
    try {
      await reviewDriverKyc({
        driverId: selectedDriver.driverId,
        status,
        adminUid: user.uid,
        reason: rejectReason,
      });
      notify(
        `${selectedDriver.fullName} KYC ${status === 'approved' ? 'approved' : 'rejected'} and driver notified.`,
        'success',
      );
      setSelectedDriver(null);
      setRejectReason('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'KYC update failed.', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const columns: ColumnDef<DriverDoc>[] = [
    {
      key: 'name',
      header: 'Driver',
      sortValue: (d) => d.fullName,
      render: (d) => (
        <div className="min-w-0">
          <p className="font-bold text-ink">{d.fullName}</p>
          <p className="text-xs text-ink-muted">{d.phone || d.email || d.driverId}</p>
        </div>
      ),
    },
    {
      key: 'vehicle',
      header: 'Vehicle',
      sortValue: (d) => d.plateNumber,
      render: (d) => (
        <div className="text-xs">
          <p className="font-semibold text-ink">
            {VEHICLE_CATEGORY_LABELS[d.vehicleCategory]} • {d.plateNumber || 'Pending'}
          </p>
          <p className="text-ink-muted">{d.vehicleMakeModel}</p>
        </div>
      ),
    },
    {
      key: 'city',
      header: 'City',
      sortValue: (d) => d.city,
      render: (d) => d.city,
    },
    {
      key: 'presence',
      header: 'Presence',
      sortValue: (d) => ((locationsByDriverId.get(d.driverId)?.isOnline ?? d.isOnline) ? 1 : 0),
      sortType: 'number',
      render: (d) => {
        const isOnline = locationsByDriverId.get(d.driverId)?.isOnline ?? d.isOnline;
        return isOnline ? (
          <StatusPill label="Online" tone="emerald" icon={Wifi} />
        ) : (
          <StatusPill label="Offline" tone="slate" icon={WifiOff} />
        );
      },
    },
    {
      key: 'wallet',
      header: 'Wallet / Cash Due',
      align: 'right',
      sortType: 'number',
      sortValue: (d) => walletByDriverId.get(d.driverId)?.avail ?? 0,
      render: (d) => {
        const w = walletByDriverId.get(d.driverId);
        return (
          <div className="text-right text-xs tabular-nums">
            <p className="font-bold text-emerald-700">{formatINR(w?.avail ?? 0, true)}</p>
            {(w?.cashDue ?? 0) > 0 && (
              <p className="text-[11px] font-semibold text-amber-800">
                Due {formatINR(w!.cashDue, true)}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'kyc',
      header: 'KYC Status',
      sortValue: (d) => d.verificationStatus,
      render: (d) => <KycStatusPill status={d.verificationStatus} />,
    },
    {
      key: 'updatedAt',
      header: 'Updated (IST)',
      sortType: 'number',
      sortValue: (d) => d.updatedAt?.getTime() ?? d.createdAt?.getTime() ?? 0,
      render: (d) => (
        <span className="whitespace-nowrap text-xs text-ink-secondary">
          {formatIST(d.updatedAt ?? d.createdAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Review',
      align: 'right',
      render: (d) => {
        const linkedUser = usersById.get(d.userId || d.driverId);
        const isSuspended = linkedUser?.isSuspended ?? false;
        return (
          <div className="flex flex-wrap justify-end gap-1.5">
            {isAdmin && (
              <button
                type="button"
                onClick={async () => {
                  if (!user) return;
                  try {
                    await toggleUserSuspension({
                      uid: d.userId || d.driverId,
                      isSuspended: !isSuspended,
                      reason: !isSuspended ? 'Suspended from Drivers directory' : '',
                      adminUid: user.uid,
                    });
                    notify(`${d.fullName} ${!isSuspended ? 'suspended' : 'unsuspended'}.`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Suspension update failed.', 'error');
                  }
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                  isSuspended
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                }`}
              >
                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                {isSuspended ? 'Restore' : 'Suspend'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setRejectReason(d.rejectionReason ?? '');
                setSelectedDriver(d);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-3 py-1.5 text-xs font-bold text-brand hover:bg-navy-light"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              View KYC
            </button>
          </div>
        );
      },
    },
  ];

  const docEntries = selectedDriver
    ? [
        { label: 'Driving License (Front)', url: selectedDriver.documents.dlFrontUrl },
        { label: 'Driving License (Back)', url: selectedDriver.documents.dlBackUrl },
        { label: 'Driver Selfie', url: selectedDriver.documents.selfieUrl },
        { label: 'Registration Certificate (RC)', url: selectedDriver.documents.rcDocUrl },
        { label: 'Insurance Certificate', url: selectedDriver.documents.insuranceDocUrl },
        { label: 'Aadhaar Card', url: selectedDriver.documents.aadhaarDocUrl },
        { label: 'Permit / Other Document', url: selectedDriver.documents.otherDocUrl },
      ]
    : [];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-surface px-4 pt-2 shadow-xs">
        <Tabs<KycTab>
          label="Driver KYC status filters"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'pending_review', label: 'Pending Review', count: counts.pending_review },
            { id: 'approved', label: 'Approved', count: counts.approved },
            { id: 'rejected', label: 'Rejected', count: counts.rejected },
            { id: 'all', label: 'All Drivers', count: counts.all },
          ]}
        />
      </div>

      <search className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <label htmlFor="driver-search" className="visually-hidden">
            Search drivers
          </label>
          <input
            id="driver-search"
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search driver name, phone, plate, DL number, or city…"
            className="w-full rounded-xl border border-line bg-canvas py-2 pl-9 pr-3 text-sm text-ink"
          />
        </div>
        <div className="flex gap-1.5">
          {(['all', 'online', 'offline'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={onlineFilter === k}
              onClick={() => setOnlineFilter(k)}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold capitalize ${
                onlineFilter === k
                  ? 'border-navy bg-navy text-brand'
                  : 'border-line bg-canvas text-ink-secondary hover:bg-surface-muted'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </search>

      {driverWalletsStream.error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <strong>driverWallets:</strong> {driverWalletsStream.error}
        </div>
      )}

      <DataTable
        caption="Drivers directory and KYC verification queue"
        rows={filtered}
        columns={columns}
        getRowKey={(d) => d.driverId}
        defaultSortKey="updatedAt"
        defaultSortDir="desc"
      />

      {/* Document Viewer & KYC Approval Modal */}
      <Modal
        open={Boolean(selectedDriver)}
        onClose={() => setSelectedDriver(null)}
        title={selectedDriver ? `${selectedDriver.fullName} — KYC Review` : 'KYC Review'}
        subtitle={
          selectedDriver
            ? `${VEHICLE_CATEGORY_LABELS[selectedDriver.vehicleCategory]} • ${selectedDriver.plateNumber || 'No plate'} • DL: ${selectedDriver.documents.dlNumber || 'Not provided'}`
            : undefined
        }
        size="xl"
        footer={
          isAdmin ? (
            <>
              <button
                type="button"
                onClick={() => setSelectedDriver(null)}
                className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-muted"
              >
                Close
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => handleReview('rejected')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" aria-hidden="true" />
                Reject KYC
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => handleReview('approved')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Approve KYC
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Admin role required to approve or reject KYC.
            </span>
          )
        }
      >
        {selectedDriver && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 rounded-xl bg-canvas p-4 text-xs sm:grid-cols-3">
              <div>
                <p className="text-ink-muted">Status</p>
                <div className="mt-1">
                  <KycStatusPill status={selectedDriver.verificationStatus} />
                </div>
              </div>
              <div>
                <p className="text-ink-muted">DL Expiry</p>
                <p className="mt-1 font-bold text-ink">{selectedDriver.documents.dlExpiry || '—'}</p>
              </div>
              <div>
                <p className="text-ink-muted">Payout Account</p>
                <p className="mt-1 font-bold text-ink">
                  {selectedDriver.payoutAccount.upiId ||
                    (selectedDriver.payoutAccount.bankLast4
                      ? `Bank •••• ${selectedDriver.payoutAccount.bankLast4}`
                      : 'Not configured')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {docEntries.map((doc) => (
                <div
                  key={doc.label}
                  className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface"
                >
                  <div className="flex items-center justify-between border-b border-line bg-canvas px-3 py-2">
                    <span className="text-xs font-bold text-ink">{doc.label}</span>
                    {doc.url && (
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline"
                      >
                        Open
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  {doc.url ? (
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block aspect-[4/3] bg-slate-100"
                    >
                      <img
                        src={doc.url}
                        alt={doc.label}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </a>
                  ) : (
                    <div className="flex aspect-[4/3] items-center justify-center bg-slate-50 text-xs text-ink-muted">
                      Not uploaded
                    </div>
                  )}
                </div>
              ))}
            </div>

            {isAdmin && (
              <div>
                <label htmlFor="kyc-reject-reason" className="mb-1 block text-xs font-bold text-ink">
                  Rejection Reason (required if rejecting)
                </label>
                <textarea
                  id="kyc-reject-reason"
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g., Blurry DL back image or expired insurance certificate…"
                  className="w-full rounded-xl border border-line bg-canvas p-3 text-sm text-ink"
                />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
