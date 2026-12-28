import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  type QueryConstraint,
} from 'firebase/firestore';
import {
  ADMIN_ESCROW_DOC,
  APP_SETTINGS_FALLBACK_DOC,
  APP_SETTINGS_PRIMARY_DOC,
  COLLECTIONS,
  db,
} from '../config/firebase';
import {
  mapAdminEscrowWallet,
  mapAdminSettlement,
  mapAppSettings,
  mapDriver,
  mapDriverLocation,
  mapFareSetting,
  mapRide,
  mapSosAlert,
  mapSupportTicket,
  mapUser,
  shouldAutoSettleRide,
  sortByTimestampDesc,
} from '../utils/converters';
import { settleRideEscrow } from '../services/adminActions';
import {
  ACTIVE_RIDE_STATUSES,
  type AdminEscrowWalletDoc,
  type AdminSettlementDoc,
  type AppSettingsDoc,
  type DriverDoc,
  type DriverLocationDoc,
  type FareSettingDoc,
  type LiveDriverRecord,
  type LiveDriverState,
  type RideDoc,
  type SosAlertDoc,
  type SupportTicketDoc,
  type UserDoc,
} from '../types/schema';
import { useAuth } from './AuthContext';

export interface FleetCounts {
  total: number;
  onlineAvailable: number;
  onTrip: number;
  offline: number;
  staleGps: number;
}

interface DataContextValue {
  users: UserDoc[];
  passengers: UserDoc[];
  drivers: DriverDoc[];
  driverLocations: DriverLocationDoc[];
  rides: RideDoc[];
  activeRides: RideDoc[];
  settlements: AdminSettlementDoc[];
  sosAlerts: SosAlertDoc[];
  activeSosAlerts: SosAlertDoc[];
  supportTickets: SupportTicketDoc[];
  fareSettings: FareSettingDoc[];
  appSettings: AppSettingsDoc;
  adminEscrowWallet: AdminEscrowWalletDoc;
  usersById: Map<string, UserDoc>;
  driversById: Map<string, DriverDoc>;
  locationsByDriverId: Map<string, DriverLocationDoc>;
  ridesById: Map<string, RideDoc>;
  liveDrivers: LiveDriverRecord[];
  fleetCounts: FleetCounts;
  pendingKycCount: number;
  openTicketsCount: number;
  missingRoleUsersCount: number;
  lastGpsPacketAt: Date | null;
  lastSyncAt: Date | null;
  syncState: 'live' | 'syncing' | 'error';
  errors: Record<string, string>;
  autoSettleState: {
    active: boolean;
    processedCount: number;
    failed: Record<string, string>;
  };
  nowMs: number;
}

const DataContext = createContext<DataContextValue | null>(null);

const DEFAULT_SETTINGS: AppSettingsDoc = mapAppSettings(null, 'default');
const DEFAULT_ESCROW: AdminEscrowWalletDoc = mapAdminEscrowWallet(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const { user, isAdmin } = useAuth();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const autoInFlightRef = useRef<Set<string>>(new Set());
  const autoFailedRef = useRef<Record<string, string>>({});
  const [autoProcessedCount, setAutoProcessedCount] = useState(0);
  const [autoFailed, setAutoFailed] = useState<Record<string, string>>({});
  const [users, setUsers] = useState<UserDoc[]>([]);
  const [drivers, setDrivers] = useState<DriverDoc[]>([]);
  const [rawLocations, setRawLocations] = useState<Array<{ id: string; data: Record<string, unknown> }>>([]);
  const [rides, setRides] = useState<RideDoc[]>([]);
  const [settlements, setSettlements] = useState<AdminSettlementDoc[]>([]);
  const [sosAlerts, setSosAlerts] = useState<SosAlertDoc[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicketDoc[]>([]);
  const [fareSettings, setFareSettings] = useState<FareSettingDoc[]>([]);
  const [generalSettings, setGeneralSettings] = useState<Record<string, unknown> | null>(null);
  const [globalSettings, setGlobalSettings] = useState<Record<string, unknown> | null>(null);
  const [rawEscrowWallet, setRawEscrowWallet] = useState<Record<string, unknown> | null>(null);
  const [lastGpsPacketAt, setLastGpsPacketAt] = useState<Date | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [loadedKeys, setLoadedKeys] = useState<Set<string>>(() => new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Periodic clock tick so GPS stale badges update automatically even without new packets.
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!user) {
      setUsers([]);
      setDrivers([]);
      setRawLocations([]);
      setRides([]);
      setSettlements([]);
      setSosAlerts([]);
      setSupportTickets([]);
      setFareSettings([]);
      setGeneralSettings(null);
      setGlobalSettings(null);
      setRawEscrowWallet(null);
      setLoadedKeys(new Set());
      setErrors({});
      return;
    }

    const markLoaded = (key: string) => {
      setLastSyncAt(new Date());
      setLoadedKeys((prev) => {
        if (prev.has(key)) return prev;
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      setErrors((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    };

    const markError = (key: string, err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      setErrors((prev) => ({ ...prev, [key]: msg }));
    };

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, COLLECTIONS.users), limit(500)),
        (snap) => {
          setUsers(snap.docs.map((d) => mapUser(d.id, d.data() as Record<string, unknown>)));
          markLoaded('users');
        },
        (err) => markError('users', err),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, COLLECTIONS.drivers), limit(500)),
        (snap) => {
          setDrivers(snap.docs.map((d) => mapDriver(d.id, d.data() as Record<string, unknown>)));
          markLoaded('drivers');
        },
        (err) => markError('drivers', err),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, COLLECTIONS.driverLocations), limit(500)),
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            data: d.data() as Record<string, unknown>,
          }));
          setRawLocations(rows);
          setLastGpsPacketAt(new Date());
          markLoaded('driverLocations');
        },
        (err) => markError('driverLocations', err),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, COLLECTIONS.rides), limit(500)),
        (snap) => {
          setRides(
            sortByTimestampDesc(
              snap.docs.map((d) => mapRide(d.id, d.data() as Record<string, unknown>)),
            ),
          );
          markLoaded('rides');
        },
        (err) => markError('rides', err),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, COLLECTIONS.adminSettlement), limit(500)),
        (snap) => {
          setSettlements(
            sortByTimestampDesc(
              snap.docs.map((d) => mapAdminSettlement(d.id, d.data() as Record<string, unknown>)),
            ),
          );
          markLoaded('adminSettlement');
        },
        (err) => markError('adminSettlement', err),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, COLLECTIONS.sosAlerts), limit(100)),
        (snap) => {
          setSosAlerts(
            sortByTimestampDesc(
              snap.docs.map((d) => mapSosAlert(d.id, d.data() as Record<string, unknown>)),
            ),
          );
          markLoaded('sosAlerts');
        },
        (err) => markError('sosAlerts', err),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, COLLECTIONS.supportTickets), limit(200)),
        (snap) => {
          setSupportTickets(
            sortByTimestampDesc(
              snap.docs.map((d) => mapSupportTicket(d.id, d.data() as Record<string, unknown>)),
            ),
          );
          markLoaded('supportTickets');
        },
        (err) => markError('supportTickets', err),
      ),
    );

    unsubs.push(
      onSnapshot(
        collection(db, COLLECTIONS.fareSettings),
        (snap) => {
          setFareSettings(
            snap.docs.map((d) => mapFareSetting(d.id, d.data() as Record<string, unknown>)),
          );
          markLoaded('fareSettings');
        },
        (err) => markError('fareSettings', err),
      ),
    );

    // Primary APK settings document: appSettings/general
    unsubs.push(
      onSnapshot(
        doc(db, COLLECTIONS.appSettings, APP_SETTINGS_PRIMARY_DOC),
        (snap) => {
          setGeneralSettings(snap.exists() ? (snap.data() as Record<string, unknown>) : null);
          markLoaded('appSettings');
        },
        (err) => markError('appSettings', err),
      ),
    );

    // Read fallback if legacy/prompt document appSettings/global exists
    unsubs.push(
      onSnapshot(
        doc(db, COLLECTIONS.appSettings, APP_SETTINGS_FALLBACK_DOC),
        (snap) => {
          setGlobalSettings(snap.exists() ? (snap.data() as Record<string, unknown>) : null);
        },
        () => {
          // Optional fallback — ignore permission/read errors silently.
        },
      ),
    );

    // Admin Escrow Wallet (holds deducted customer ride fares until completion)
    unsubs.push(
      onSnapshot(
        doc(db, COLLECTIONS.adminWallet, ADMIN_ESCROW_DOC),
        (snap) => {
          setRawEscrowWallet(snap.exists() ? (snap.data() as Record<string, unknown>) : null);
          markLoaded('adminWallet');
        },
        (err) => markError('adminWallet', err),
      ),
    );

    return () => {
      for (const u of unsubs) u();
    };
  }, [user]);

  const driverLocations = useMemo(() => {
    const out: DriverLocationDoc[] = [];
    for (const row of rawLocations) {
      const mapped = mapDriverLocation(row.id, row.data, nowMs);
      if (mapped) out.push(mapped);
    }
    return out;
  }, [rawLocations, nowMs]);

  const value = useMemo<DataContextValue>(() => {
    const usersById = new Map<string, UserDoc>();
    for (const u of users) usersById.set(u.uid, u);

    const passengers = users.filter((u) => !u.hasMissingRole && u.role === 'passenger');
    const missingRoleUsersCount = users.filter((u) => u.hasMissingRole).length;

    const driversById = new Map<string, DriverDoc>();
    for (const d of drivers) driversById.set(d.driverId, d);

    const locationsByDriverId = new Map<string, DriverLocationDoc>();
    for (const loc of driverLocations) locationsByDriverId.set(loc.driverId, loc);

    const ridesById = new Map<string, RideDoc>();
    for (const r of rides) ridesById.set(r.rideId, r);

    const activeRides = rides.filter((r) => ACTIVE_RIDE_STATUSES.has(r.status));
    const activeRideByDriverId = new Map<string, RideDoc>();
    for (const r of activeRides) {
      if (r.driverId && !activeRideByDriverId.has(r.driverId)) {
        activeRideByDriverId.set(r.driverId, r);
      }
    }

    const liveDrivers: LiveDriverRecord[] = [];
    const seenDriverIds = new Set<string>();

    for (const d of drivers) {
      seenDriverIds.add(d.driverId);
      const loc = locationsByDriverId.get(d.driverId) ?? null;
      const activeRide =
        (loc?.activeRideId ? ridesById.get(loc.activeRideId) : undefined) ??
        (d.activeRideId ? ridesById.get(d.activeRideId) : undefined) ??
        activeRideByDriverId.get(d.driverId) ??
        null;

      const isOnline = loc ? loc.isOnline : d.isOnline;
      const isBusy =
        isOnline &&
        ((loc && !loc.isAvailable) ||
          Boolean(loc?.activeRideId) ||
          Boolean(d.activeRideId) ||
          (activeRide !== null && ACTIVE_RIDE_STATUSES.has(activeRide.status)));

      const state: LiveDriverState = !isOnline
        ? 'offline'
        : isBusy
          ? 'on_trip'
          : 'online_available';

      liveDrivers.push({
        driver: d,
        location: loc,
        state,
        activeRide,
        isStaleGps: Boolean(isOnline && loc?.isStale),
      });
    }

    // Include orphan driverLocations docs that don't have a drivers/{driverId} doc yet
    for (const loc of driverLocations) {
      if (seenDriverIds.has(loc.driverId)) continue;
      const activeRide =
        (loc.activeRideId ? ridesById.get(loc.activeRideId) : undefined) ??
        activeRideByDriverId.get(loc.driverId) ??
        null;
      const state: LiveDriverState = !loc.isOnline
        ? 'offline'
        : !loc.isAvailable || Boolean(loc.activeRideId) || Boolean(activeRide)
          ? 'on_trip'
          : 'online_available';

      liveDrivers.push({
        driver: {
          driverId: loc.driverId,
          userId: loc.driverId,
          fullName: `Driver ${loc.driverId.slice(0, 6)}`,
          phone: '',
          email: '',
          photoUrl: null,
          city: '—',
          vehicleId: null,
          vehicleCategory: loc.vehicleCategory,
          vehicleMakeModel: 'Unlinked Vehicle',
          plateNumber: '—',
          vehicleColor: '',
          verificationStatus: 'not_submitted',
          rejectionReason: null,
          verifiedByAdminId: null,
          verifiedAt: null,
          isOnline: loc.isOnline,
          activeRideId: loc.activeRideId,
          documents: {
            dlNumber: '',
            dlExpiry: null,
            dlFrontUrl: null,
            dlBackUrl: null,
            selfieUrl: null,
            rcDocUrl: null,
            insuranceDocUrl: null,
            aadhaarDocUrl: null,
            otherDocUrl: null,
          },
          payoutAccount: { upiId: null, bankLast4: null, beneficiaryName: null },
          ratingAvg: 5,
          totalRides: 0,
          acceptanceRate: 100,
          createdAt: null,
          updatedAt: loc.updatedAt,
        },
        location: loc,
        state,
        activeRide,
        isStaleGps: loc.isStale,
      });
    }

    const fleetCounts: FleetCounts = {
      total: liveDrivers.length,
      onlineAvailable: 0,
      onTrip: 0,
      offline: 0,
      staleGps: 0,
    };
    for (const item of liveDrivers) {
      if (item.state === 'online_available') fleetCounts.onlineAvailable += 1;
      else if (item.state === 'on_trip') fleetCounts.onTrip += 1;
      else fleetCounts.offline += 1;
      if (item.isStaleGps) fleetCounts.staleGps += 1;
    }

    const pendingKycCount = drivers.filter((d) => d.verificationStatus === 'pending_review').length;
    const activeSosAlerts = sosAlerts.filter((a) => a.status !== 'resolved');
    const openTicketsCount = supportTickets.filter((t) => t.status !== 'resolved').length;

    const appSettings = generalSettings
      ? mapAppSettings(generalSettings, 'general')
      : globalSettings
        ? mapAppSettings(globalSettings, 'global')
        : DEFAULT_SETTINGS;

    const adminEscrowWallet = rawEscrowWallet
      ? mapAdminEscrowWallet(rawEscrowWallet)
      : DEFAULT_ESCROW;

    const errorCount = Object.keys(errors).length;
    const syncState: DataContextValue['syncState'] =
      errorCount > 0 && loadedKeys.size === 0
        ? 'error'
        : loadedKeys.size >= 4
          ? 'live'
          : 'syncing';

    return {
      users,
      passengers,
      drivers,
      driverLocations,
      rides,
      activeRides,
      settlements,
      sosAlerts,
      activeSosAlerts,
      supportTickets,
      fareSettings,
      appSettings,
      adminEscrowWallet,
      usersById,
      driversById,
      locationsByDriverId,
      ridesById,
      liveDrivers,
      fleetCounts,
      pendingKycCount,
      openTicketsCount,
      missingRoleUsersCount,
      lastGpsPacketAt,
      lastSyncAt,
      syncState,
      errors,
      autoSettleState: {
        active: Boolean(user && isAdmin),
        processedCount: autoProcessedCount,
        failed: autoFailed,
      },
      nowMs,
    };
  }, [
    users,
    drivers,
    driverLocations,
    rides,
    settlements,
    sosAlerts,
    supportTickets,
    fareSettings,
    generalSettings,
    globalSettings,
    rawEscrowWallet,
    lastGpsPacketAt,
    lastSyncAt,
    loadedKeys,
    errors,
    user,
    isAdmin,
    autoProcessedCount,
    autoFailed,
    nowMs,
  ]);

  // Automatically deduct customer fare (if not already held), pay driver, and keep fee
  // whenever a ride finishes while an admin has the panel open.
  useEffect(() => {
    if (!user || !isAdmin || rides.length === 0) return;
    const settlementByRideId = new Map<string, AdminSettlementDoc>();
    for (const s of settlements) settlementByRideId.set(s.rideId, s);

    const pendingFinished = rides.filter((r) =>
      shouldAutoSettleRide(r, settlementByRideId.get(r.rideId)?.settlementStatus),
    );
    if (pendingFinished.length === 0) return;

    const commissionPct = value.appSettings.defaultCommissionPercent;
    for (const r of pendingFinished) {
      if (autoInFlightRef.current.has(r.rideId)) continue;
      if (autoFailedRef.current[r.rideId]) continue;
      autoInFlightRef.current.add(r.rideId);
      settleRideEscrow({
        rideId: r.rideId,
        adminUid: user.uid,
        commissionPercent: commissionPct,
      })
        .then(() => {
          setAutoProcessedCount((c) => c + 1);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          const lower = msg.toLowerCase();
          if (lower.includes('already settled') || lower.includes('refunded')) {
            return;
          }
          autoFailedRef.current[r.rideId] = msg;
          setAutoFailed({ ...autoFailedRef.current });
        })
        .finally(() => {
          autoInFlightRef.current.delete(r.rideId);
        });
    }
  }, [user, isAdmin, rides, settlements, value.appSettings.defaultCommissionPercent]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used inside DataProvider');
  return ctx;
}

/**
 * Reusable real-time Firestore collection hook for feature-scoped pages
 * so secondary collections only consume Spark Plan read quota when visited.
 */
export function useCollectionStream<T>(
  collectionPath: string,
  mapper: (id: string, data: Record<string, unknown>) => T,
  options?: {
    orderByField?: string;
    orderDirection?: 'asc' | 'desc';
    maxDocs?: number;
    enabled?: boolean;
  },
): { data: T[]; loading: boolean; error: string | null } {
  const { user } = useAuth();
  const enabled = options?.enabled ?? true;
  const orderByField = options?.orderByField;
  const orderDirection = options?.orderDirection ?? 'desc';
  const maxDocs = options?.maxDocs ?? 200;

  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(Boolean(user && enabled));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !enabled || !collectionPath) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const constraints: QueryConstraint[] = [];
    if (orderByField) constraints.push(orderBy(orderByField, orderDirection));
    if (maxDocs > 0) constraints.push(limit(maxDocs));

    const q = query(collection(db, collectionPath), ...constraints);
    const unsub = onSnapshot(
      q,
      (snap) => {
        setData(snap.docs.map((d) => mapper(d.id, d.data() as Record<string, unknown>)));
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      },
    );
    return unsub;
  }, [user, enabled, collectionPath, orderByField, orderDirection, maxDocs, mapper]);

  return { data, loading, error };
}
