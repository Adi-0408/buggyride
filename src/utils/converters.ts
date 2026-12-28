import {
  DEFAULT_COMMISSION_PERCENT,
  DEFAULT_MIN_WALLET_BUFFER_INR,
  GPS_STALE_THRESHOLD_MS,
} from '../config/firebase';
import type {
  AdminEscrowWalletDoc,
  AdminSettlementDoc,
  AppSettingsDoc,
  AuditLogDoc,
  DriverDoc,
  DriverLocationDoc,
  DriverVerificationStatus,
  DriverWalletDoc,
  FareSettingDoc,
  NotificationDoc,
  PassengerWalletDoc,
  PaymentMethod,
  PromoCodeDoc,
  RatingDoc,
  RefundRequestDoc,
  RideDoc,
  RideStatus,
  SosAlertDoc,
  SupportTicketDoc,
  TicketInternalNoteDoc,
  TicketMessageDoc,
  TicketStatus,
  TransactionDoc,
  UserDoc,
  UserRole,
  VehicleCategory,
  VehicleDoc,
  WalletDoc,
  WithdrawalRequestDoc,
} from '../types/schema';

type RawDoc = Record<string, unknown>;

export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'object' && value !== null) {
    const maybe = value as { toDate?: () => Date; seconds?: number; nanoseconds?: number };
    if (typeof maybe.toDate === 'function') {
      const d = maybe.toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof maybe.seconds === 'number') {
      const ms = maybe.seconds * 1000 + Math.round((maybe.nanoseconds ?? 0) / 1e6);
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function toString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

export function toNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function toBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

export function parseRole(value: unknown): UserRole {
  switch (toString(value).toLowerCase()) {
    case 'driver':
      return 'driver';
    case 'admin':
      return 'admin';
    case 'support':
      return 'support';
    default:
      return 'passenger';
  }
}

export function parseVehicleCategory(value: unknown): VehicleCategory {
  const s = toString(value).toLowerCase().trim();
  if (s === 'bike') return 'bike';
  if (s === 'auto') return 'auto';
  if (s === 'car_mini' || s === 'carmini') return 'car_mini';
  if (s === 'car_suv' || s === 'carsuv') return 'car_suv';
  return 'car_sedan';
}

export function parseVerificationStatus(value: unknown): DriverVerificationStatus {
  const s = toString(value).toLowerCase().trim();
  if (s === 'pending_review' || s === 'pendingreview') return 'pending_review';
  if (s === 'approved') return 'approved';
  if (s === 'rejected') return 'rejected';
  return 'not_submitted';
}

const VALID_RIDE_STATUSES = new Set<RideStatus>([
  'REQUESTED',
  'SEARCHING_DRIVER',
  'ACCEPTED',
  'DRIVER_ARRIVING',
  'ARRIVED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'NO_DRIVER_FOUND',
  'EXPIRED',
  'PAYMENT_PENDING',
  'PAYMENT_COMPLETED',
]);

export function parseRideStatus(value: unknown): RideStatus {
  const s = toString(value).toUpperCase().trim() as RideStatus;
  return VALID_RIDE_STATUSES.has(s) ? s : 'REQUESTED';
}

export function parsePaymentMethod(value: unknown): PaymentMethod {
  const s = toString(value).toLowerCase().trim();
  if (s === 'wallet') return 'wallet';
  if (s === 'cash') return 'cash';
  if (s === 'card' || s === 'debitcard' || s === 'debit_card' || s === 'creditcard' || s === 'credit_card') {
    return 'card';
  }
  return 'upi';
}

export function parseTicketStatus(value: unknown): TicketStatus {
  const s = toString(value).toLowerCase().trim();
  if (s === 'in_progress' || s === 'inprogress') return 'in_progress';
  if (s === 'resolved' || s === 'closed') return 'resolved';
  return 'pending';
}

/**
 * Deterministic 5% Admin Commission / 95% Driver Earnings split (INR, 2-decimal safe),
 * mirrored exactly from Flutter WalletSettlementService.computeCommissionSplit().
 */
export function computeCommissionSplit(
  grossFare: number,
  commissionPercent = DEFAULT_COMMISSION_PERCENT,
): { adminCommission: number; driverEarnings: number } {
  const safeFare = Number.isFinite(grossFare) && grossFare > 0 ? grossFare : 0;
  const safePct = Number.isFinite(commissionPercent)
    ? Math.min(Math.max(commissionPercent, 0), 100)
    : DEFAULT_COMMISSION_PERCENT;
  const adminCommission = Math.round(safeFare * safePct) / 100;
  const driverEarnings = Math.round(Math.max(0, safeFare - adminCommission) * 100) / 100;
  return { adminCommission, driverEarnings };
}

export function normalizeHeading(value: unknown): number {
  const n = toNumber(value, 0);
  if (!Number.isFinite(n)) return 0;
  return ((n % 360) + 360) % 360;
}

export function sortByTimestampDesc<T extends { createdAt: Date | null; updatedAt?: Date | null }>(
  items: T[],
): T[] {
  return [...items].sort((a, b) => {
    const ta = a.createdAt?.getTime() ?? a.updatedAt?.getTime() ?? 0;
    const tb = b.createdAt?.getTime() ?? b.updatedAt?.getTime() ?? 0;
    return tb - ta;
  });
}

export function resolveAdminWalletTotals(
  escrow: AdminEscrowWalletDoc,
  settlements: AdminSettlementDoc[],
): {
  heldBalance: number;
  commissionBalance: number;
  totalCollected: number;
  totalSettledToDrivers: number;
  totalCommissionEarned: number;
  totalRefunded: number;
  totalWalletBalance: number;
  heldSettlements: AdminSettlementDoc[];
} {
  const heldSettlements = settlements.filter(
    (s) => s.settlementStatus === 'pending_ride_completion',
  );
  if (escrow.exists) {
    const heldBalance = Math.max(0, escrow.heldBalance);
    const commissionBalance = Math.max(0, escrow.commissionBalance);
    return {
      heldSettlements,
      heldBalance,
      commissionBalance,
      totalCollected: Math.max(0, escrow.totalCollected),
      totalSettledToDrivers: Math.max(0, escrow.totalSettledToDrivers),
      totalCommissionEarned: Math.max(0, escrow.totalCommissionEarned),
      totalRefunded: Math.max(0, escrow.totalRefunded),
      totalWalletBalance: Math.round((heldBalance + commissionBalance) * 100) / 100,
    };
  }

  // Only count SETTLED rides as available/earned commission — never pending unsettled rides.
  const settled = settlements.filter((s) => s.settlementStatus === 'settled');
  const refunded = settlements.filter((s) => s.settlementStatus === 'refunded');
  const heldBalance =
    Math.round(heldSettlements.reduce((sum, s) => sum + s.grossFare, 0) * 100) / 100;
  const commissionBalance =
    Math.round(settled.reduce((sum, s) => sum + s.adminCommissionAmount, 0) * 100) / 100;
  const totalSettledToDrivers =
    Math.round(settled.reduce((sum, s) => sum + s.driverEarningsAmount, 0) * 100) / 100;
  const totalRefunded =
    Math.round(refunded.reduce((sum, s) => sum + s.grossFare, 0) * 100) / 100;
  const totalCollected =
    Math.round(settlements.reduce((sum, s) => sum + s.grossFare, 0) * 100) / 100;

  return {
    heldSettlements,
    heldBalance,
    commissionBalance,
    totalCollected,
    totalSettledToDrivers,
    totalCommissionEarned: commissionBalance,
    totalRefunded,
    totalWalletBalance: Math.round((heldBalance + commissionBalance) * 100) / 100,
  };
}

export function mapUser(id: string, d: RawDoc): UserDoc {
  const roleRaw = toNullableString(d.role);
  const normalized = roleRaw?.toLowerCase() ?? '';
  const hasMissingRole = !['passenger', 'driver', 'admin', 'support'].includes(normalized);
  return {
    uid: toString(d.uid, id),
    role: parseRole(d.role),
    roleRaw,
    hasMissingRole,
    fullName: toNullableString(d.fullName) ?? 'BuggyRide User',
    phone: toString(d.phone),
    email: toString(d.email),
    photoUrl: toNullableString(d.photoUrl),
    city: toString(d.city, '—'),
    isSuspended: toBool(d.isSuspended, false),
    suspensionReason: toNullableString(d.suspensionReason),
    ratingAvg: toNumber(d.ratingAvg, 5.0),
    ratingCount: Math.round(toNumber(d.ratingCount, 0)),
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapDriver(id: string, d: RawDoc): DriverDoc {
  const docs = (d.documents as RawDoc | undefined) ?? {};
  const payout = (d.payoutAccount as RawDoc | undefined) ?? {};
  const stats = (d.stats as RawDoc | undefined) ?? {};
  return {
    driverId: toString(d.driverId, id),
    userId: toString(d.userId, id),
    fullName: toNullableString(d.fullName) ?? 'Driver Partner',
    phone: toString(d.phone),
    email: toString(d.email),
    photoUrl: toNullableString(d.photoUrl),
    city: toString(d.city, '—'),
    vehicleId: toNullableString(d.vehicleId),
    vehicleCategory: parseVehicleCategory(d.vehicleCategory),
    vehicleMakeModel: toNullableString(d.vehicleMakeModel) ?? 'Pending Vehicle',
    plateNumber: toString(d.plateNumber),
    vehicleColor: toString(d.vehicleColor),
    verificationStatus: parseVerificationStatus(d.verificationStatus),
    rejectionReason: toNullableString(d.rejectionReason),
    verifiedByAdminId: toNullableString(d.verifiedByAdminId),
    verifiedAt: toDate(d.verifiedAt),
    isOnline: toBool(d.isOnline, false),
    activeRideId: toNullableString(d.activeRideId),
    documents: {
      dlNumber: toString(docs.dlNumber),
      dlExpiry: toNullableString(docs.dlExpiry),
      dlFrontUrl: toNullableString(docs.dlFrontUrl),
      dlBackUrl: toNullableString(docs.dlBackUrl),
      selfieUrl: toNullableString(docs.selfieUrl),
      rcDocUrl: toNullableString(docs.rcDocUrl),
      insuranceDocUrl: toNullableString(docs.insuranceDocUrl),
      aadhaarDocUrl: toNullableString(docs.aadhaarDocUrl),
      otherDocUrl: toNullableString(docs.otherDocUrl ?? docs.permitDocUrl),
    },
    payoutAccount: {
      upiId: toNullableString(payout.upiId),
      bankLast4: toNullableString(payout.bankLast4),
      beneficiaryName: toNullableString(payout.beneficiaryName),
    },
    ratingAvg: toNumber(stats.ratingAvg ?? d.ratingAvg, 5.0),
    totalRides: Math.round(toNumber(stats.totalRides ?? d.totalRides, 0)),
    acceptanceRate: Math.round(toNumber(stats.acceptanceRate, 100)),
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapDriverLocation(id: string, d: RawDoc, nowMs = Date.now()): DriverLocationDoc | null {
  const lat = toNullableNumber(d.lat);
  const lng = toNullableNumber(d.lng);
  if (lat === null || lng === null || (lat === 0 && lng === 0)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  const isOnline = toBool(d.isOnline, false);
  const activeRideId = toNullableString(d.activeRideId);
  const updatedAt = toDate(d.updatedAt);
  const ageMs = updatedAt ? Math.max(0, nowMs - updatedAt.getTime()) : Number.POSITIVE_INFINITY;
  const isStale = isOnline && ageMs > GPS_STALE_THRESHOLD_MS;

  return {
    driverId: toString(d.driverId, id),
    lat,
    lng,
    heading: normalizeHeading(d.heading),
    speedKmh: toNullableNumber(d.speedKmh ?? d.speed),
    isOnline,
    isAvailable: d.isAvailable !== undefined ? toBool(d.isAvailable, true) : activeRideId === null,
    activeRideId,
    vehicleCategory: parseVehicleCategory(d.vehicleCategory),
    updatedAt,
    isStale,
    ageMs,
  };
}

export function mapVehicle(id: string, d: RawDoc): VehicleDoc {
  return {
    vehicleId: toString(d.vehicleId, id),
    driverId: toString(d.driverId),
    category: parseVehicleCategory(d.category),
    make: toString(d.make),
    model: toString(d.model),
    year: toNullableNumber(d.year),
    color: toString(d.color),
    plateNumber: toString(d.plateNumber),
    rcNumber: toString(d.rcNumber),
    rcDocUrl: toNullableString(d.rcDocUrl),
    insuranceDocUrl: toNullableString(d.insuranceDocUrl),
    isActive: d.isActive !== undefined ? toBool(d.isActive, true) : true,
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapRide(id: string, d: RawDoc): RideDoc {
  const pickupRaw = (d.pickup as RawDoc | undefined) ?? {};
  const dropRaw = (d.drop as RawDoc | undefined) ?? {};
  const fareRaw = (d.fare as RawDoc | undefined) ?? {};
  const tsRaw = (d.timestamps as RawDoc | undefined) ?? {};

  const estimatedFare = toNumber(fareRaw.estimatedFare ?? d.estimatedFare, 0);
  const finalFare = toNullableNumber(fareRaw.finalFare ?? d.finalFare);
  const displayFare = finalFare !== null && finalFare > 0 ? finalFare : estimatedFare;
  const split = computeCommissionSplit(displayFare);

  const paymentStatusRaw = toString(d.paymentStatus).toLowerCase();
  const paymentStatus =
    paymentStatusRaw === 'paid' || paymentStatusRaw === 'refunded'
      ? (paymentStatusRaw as 'paid' | 'refunded')
      : 'pending';

  const settlementRaw = toString(d.settlementStatus).toLowerCase();
  const settlementStatus =
    settlementRaw === 'settled' || settlementRaw === 'refunded' || settlementRaw === 'held_by_admin'
      ? (settlementRaw as 'settled' | 'refunded' | 'held_by_admin')
      : 'pending_ride_completion';

  return {
    rideId: toString(d.rideId, id),
    passengerId: toString(d.passengerId),
    passengerName: toNullableString(d.passengerName) ?? 'Passenger',
    passengerPhone: toString(d.passengerPhone),
    driverId: toNullableString(d.driverId),
    driverName: toNullableString(d.driverName) ?? 'Unassigned',
    driverPhone: toString(d.driverPhone),
    vehicleCategory: parseVehicleCategory(d.vehicleCategory),
    status: parseRideStatus(d.status),
    pickup: {
      address: toNullableString(pickupRaw.address) ?? 'Pickup location',
      lat: toNullableNumber(pickupRaw.lat),
      lng: toNullableNumber(pickupRaw.lng),
    },
    drop: {
      address: toNullableString(dropRaw.address) ?? 'Drop location',
      lat: toNullableNumber(dropRaw.lat),
      lng: toNullableNumber(dropRaw.lng),
    },
    distanceKm: toNumber(d.distanceKm, 0),
    durationMinutes: Math.round(toNumber(d.durationMinutes, 0)),
    fare: {
      baseFare: toNumber(fareRaw.baseFare, 0),
      distanceFare: toNumber(fareRaw.distanceFare, 0),
      durationFare: toNumber(fareRaw.durationFare, 0),
      discountAmount: toNumber(fareRaw.discountAmount, 0),
      platformCommission: toNumber(fareRaw.platformCommission, split.adminCommission),
      driverNetEarnings: toNumber(fareRaw.driverNetEarnings, split.driverEarnings),
      estimatedFare,
      finalFare,
      displayFare,
      currency: toString(fareRaw.currency, 'INR'),
    },
    paymentMethod: parsePaymentMethod(d.paymentMethod),
    paymentStatus,
    settlementStatus,
    promoCode: toNullableString(d.promoCode),
    otp: toNullableString(d.otp),
    cancellationReason: toNullableString(d.cancellationReason ?? d.cancelReason),
    timestamps: {
      requestedAt: toDate(tsRaw.requestedAt ?? d.createdAt),
      acceptedAt: toDate(tsRaw.acceptedAt),
      arrivedAt: toDate(tsRaw.arrivedAt),
      startedAt: toDate(tsRaw.startedAt),
      completedAt: toDate(tsRaw.completedAt),
      cancelledAt: toDate(tsRaw.cancelledAt),
    },
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapWallet(id: string, d: RawDoc): WalletDoc {
  return {
    userId: toString(d.userId, id),
    role: toString(d.role).toLowerCase() === 'driver' ? 'driver' : 'passenger',
    availableBalance: toNumber(d.availableBalance ?? d.balance, 0),
    pendingCashCommissionDue: toNumber(d.pendingCashCommissionDue, 0),
    totalEarned: toNumber(d.totalEarned ?? d.totalEarnings, 0),
    totalWithdrawn: toNumber(d.totalWithdrawn, 0),
    currency: toString(d.currency, 'INR'),
  };
}

export function mapPassengerWallet(id: string, d: RawDoc): PassengerWalletDoc {
  return {
    userId: toString(d.userId, id),
    balance: toNumber(d.balance ?? d.availableBalance, 0),
    totalRecharged: toNumber(d.totalRecharged, 0),
    totalSpent: toNumber(d.totalSpent, 0),
    totalRefunded: toNumber(d.totalRefunded, 0),
    currency: toString(d.currency, 'INR'),
  };
}

export function mapDriverWallet(id: string, d: RawDoc): DriverWalletDoc {
  return {
    driverId: toString(d.driverId, id),
    availableBalance: toNumber(d.availableBalance, 0),
    pendingBalance: toNumber(d.pendingBalance, 0),
    totalEarned: toNumber(d.totalEarnings ?? d.totalEarned, 0),
    totalWithdrawn: toNumber(d.totalWithdrawn, 0),
    pendingCashCommissionDue: toNumber(d.pendingCashCommissionDue, 0),
    todayEarned: toNumber(d.todayEarned, 0),
    weeklyEarned: toNumber(d.weeklyEarned, 0),
    currency: toString(d.currency, 'INR'),
  };
}

export function mapTransaction(id: string, d: RawDoc): TransactionDoc {
  const dirRaw = toString(d.direction ?? d.type).toLowerCase();
  const statusRaw = toString(d.transactionStatus ?? d.status).toLowerCase();
  const status =
    statusRaw === 'pending' || statusRaw === 'failed'
      ? (statusRaw as 'pending' | 'failed')
      : 'completed';
  return {
    id,
    userId: toString(d.userId ?? d.passengerId ?? d.driverId),
    passengerId: toNullableString(d.passengerId),
    driverId: toNullableString(d.driverId),
    rideId: toNullableString(d.rideId),
    title: toNullableString(d.title ?? d.category) ?? 'Transaction',
    description: toString(d.description),
    amount: toNumber(d.amount, 0),
    direction: dirRaw === 'debit' ? 'debit' : 'credit',
    paymentMethod: toString(d.paymentMethod, 'wallet'),
    status,
    createdAt: toDate(d.createdAt),
  };
}

export function mapAdminSettlement(id: string, d: RawDoc): AdminSettlementDoc {
  const grossFare = toNumber(d.grossFare, 0);
  const pct = toNumber(d.adminCommissionPercent, DEFAULT_COMMISSION_PERCENT);
  const split = computeCommissionSplit(grossFare, pct);
  const rawStatus = toString(d.settlementStatus).toLowerCase();
  const settlementStatus: AdminSettlementDoc['settlementStatus'] =
    rawStatus === 'settled'
      ? 'settled'
      : rawStatus === 'refunded'
        ? 'refunded'
        : 'pending_ride_completion';

  return {
    settlementId: id,
    rideId: toString(d.rideId, id),
    passengerId: toString(d.passengerId),
    driverId: toNullableString(d.driverId),
    grossFare,
    adminCommissionPercent: pct,
    adminCommissionAmount: toNumber(d.adminCommissionAmount, split.adminCommission),
    driverEarningsAmount: toNumber(d.driverEarningsAmount, split.driverEarnings),
    paymentMethod: toString(d.paymentMethod, 'cash'),
    settlementStatus,
    commissionCollected: toBool(d.commissionCollected, false),
    createdAt: toDate(d.createdAt),
    settledAt: toDate(d.settledAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapWithdrawalRequest(id: string, d: RawDoc): WithdrawalRequestDoc {
  const st = toString(d.status).toLowerCase();
  const status: WithdrawalRequestDoc['status'] =
    st === 'approved' || st === 'paid' || st === 'rejected' ? st : 'pending';
  return {
    requestId: id,
    driverId: toString(d.driverId),
    amount: toNumber(d.amount, 0),
    payoutMethod: toString(d.payoutMethod, 'upi'),
    status,
    payoutDetails:
      typeof d.payoutDetails === 'object' && d.payoutDetails !== null
        ? (d.payoutDetails as Record<string, unknown>)
        : {},
    adminNote: toNullableString(d.adminNote),
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapRefundRequest(id: string, d: RawDoc): RefundRequestDoc {
  const st = toString(d.status).toLowerCase();
  let status: RefundRequestDoc['status'] = 'requested';
  if (st === 'approved') status = 'approved';
  else if (st === 'completed' || st === 'paid' || st === 'refunded') status = 'completed';
  else if (st === 'rejected' || st === 'denied') status = 'rejected';

  return {
    id,
    rideId: toString(d.rideId),
    passengerId: toNullableString(d.passengerId ?? d.userId),
    passengerName: toNullableString(d.passengerName) ?? 'Passenger',
    amount: toNumber(d.amount, 0),
    reason: toString(d.reason),
    status,
    paymentMethod: toString(d.paymentMethod, 'wallet'),
    staffNote: toNullableString(d.staffNote),
    processedByStaffId: toNullableString(d.processedByStaffId),
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapRating(id: string, d: RawDoc): RatingDoc {
  return {
    id,
    rideId: toString(d.rideId),
    fromName: toNullableString(d.fromName) ?? 'User',
    toName: toNullableString(d.toName) ?? 'Partner',
    stars: Math.min(5, Math.max(1, Math.round(toNumber(d.stars, 5)))),
    comment: toString(d.comment),
    isFlagged: toBool(d.isFlagged, false),
    createdAt: toDate(d.createdAt),
  };
}

export function mapSupportTicket(id: string, d: RawDoc): SupportTicketDoc {
  return {
    ticketId: id,
    userName: toNullableString(d.userName) ?? 'User',
    createdByUserId: toNullableString(d.createdByUserId),
    createdByRole: parseRole(d.createdByRole),
    category: toString(d.category, 'passenger_complaint'),
    status: parseTicketStatus(d.status),
    priority: toString(d.priority, 'Medium'),
    subject: toNullableString(d.subject) ?? 'Support Request',
    description: toString(d.description),
    rideId: toNullableString(d.rideId),
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapTicketMessage(id: string, d: RawDoc): TicketMessageDoc {
  return {
    id,
    senderId: toString(d.senderId),
    senderName: toNullableString(d.senderName) ?? 'User',
    senderRole: toString(d.senderRole, 'passenger'),
    text: toString(d.text),
    createdAt: toDate(d.createdAt),
  };
}

export function mapTicketInternalNote(id: string, d: RawDoc): TicketInternalNoteDoc {
  return {
    id,
    staffId: toString(d.staffId),
    note: toString(d.note),
    createdAt: toDate(d.createdAt),
  };
}

export function mapSosAlert(id: string, d: RawDoc): SosAlertDoc {
  const st = toString(d.status).toLowerCase();
  const status: SosAlertDoc['status'] =
    st === 'resolved' || st === 'closed'
      ? 'resolved'
      : st === 'acknowledged' || st === 'investigating'
        ? 'acknowledged'
        : 'active';
  return {
    alertId: id,
    rideId: toString(d.rideId),
    triggeredByName: toNullableString(d.triggeredByName) ?? 'User',
    triggeredByRole: parseRole(d.triggeredByRole),
    locationText: toNullableString(d.locationText) ?? 'Unknown location',
    lat: toNullableNumber(d.lat),
    lng: toNullableNumber(d.lng),
    status,
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapPromoCode(id: string, d: RawDoc): PromoCodeDoc {
  return {
    code: toString(d.code, id).toUpperCase(),
    title: toNullableString(d.title) ?? id,
    description: toString(d.description),
    discountType: toString(d.discountType).toLowerCase() === 'flat' ? 'flat' : 'percentage',
    discountValue: toNumber(d.discountValue, 0),
    maxDiscountAmount: toNumber(d.maxDiscountAmount, 0),
    minRideFare: toNumber(d.minRideFare, 0),
    isActive: d.isActive !== undefined ? toBool(d.isActive, true) : true,
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapFareSetting(id: string, d: RawDoc): FareSettingDoc {
  const category = parseVehicleCategory(d.categoryId ?? d.category ?? id);
  return {
    category,
    displayName: toNullableString(d.displayName) ?? category.replace('_', ' ').toUpperCase(),
    baseFare: toNumber(d.baseFare, 30),
    // Read canonical APK field names first, with prompt/legacy fallbacks
    perKmRate: toNumber(d.perKmRate ?? d.perKmCharge ?? d.perKm, 12),
    perMinuteRate: toNumber(d.perMinuteRate ?? d.perMinuteCharge ?? d.perMin, 1.5),
    waitingPerMinuteRate: toNumber(d.waitingPerMinuteRate ?? d.waitingChargePerMin, 2),
    minimumFare: toNumber(d.minimumFare ?? d.minFare, 30),
    platformCommissionPercent: toNumber(
      d.platformCommissionPercent ?? d.commissionPercent,
      DEFAULT_COMMISSION_PERCENT,
    ),
    isEnabled: d.isEnabled !== undefined ? toBool(d.isEnabled, true) : true,
    updatedByAdminId: toNullableString(d.updatedByAdminId),
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapNotification(id: string, d: RawDoc): NotificationDoc {
  const userId = toString(d.userId);
  return {
    id,
    userId,
    title: toString(d.title),
    body: toString(d.body),
    type: toString(d.type, 'General'),
    isRead: toBool(d.isRead, false),
    isBroadcast: userId.startsWith('broadcast_'),
    createdAt: toDate(d.createdAt),
  };
}

export function mapAppSettings(
  d: RawDoc | null,
  sourceDoc: AppSettingsDoc['sourceDoc'],
): AppSettingsDoc {
  if (!d) {
    return {
      maintenanceMode: false,
      supportRefundCapInr: 500,
      sosHelpline: '112',
      minWalletBufferInr: DEFAULT_MIN_WALLET_BUFFER_INR,
      enforceWalletEscrow: true,
      defaultCommissionPercent: DEFAULT_COMMISSION_PERCENT,
      sourceDoc: 'default',
      updatedAt: null,
    };
  }
  return {
    maintenanceMode: toBool(d.maintenanceMode, false),
    supportRefundCapInr: toNumber(d.supportRefundCapInr, 500),
    sosHelpline: toNullableString(d.sosHelpline) ?? '112',
    minWalletBufferInr: Math.max(
      0,
      toNumber(d.minWalletBufferInr ?? d.walletBufferInr, DEFAULT_MIN_WALLET_BUFFER_INR),
    ),
    enforceWalletEscrow:
      d.enforceWalletEscrow !== undefined ? toBool(d.enforceWalletEscrow, true) : true,
    defaultCommissionPercent: Math.min(
      100,
      Math.max(
        0,
        toNumber(
          d.defaultCommissionPercent ?? d.adminCommissionPercent,
          DEFAULT_COMMISSION_PERCENT,
        ),
      ),
    ),
    sourceDoc,
    updatedAt: toDate(d.updatedAt),
  };
}

export function mapAdminEscrowWallet(d: RawDoc | null): AdminEscrowWalletDoc {
  if (!d) {
    return {
      heldBalance: 0,
      commissionBalance: 0,
      totalCollected: 0,
      totalSettledToDrivers: 0,
      totalCommissionEarned: 0,
      totalRefunded: 0,
      currency: 'INR',
      exists: false,
      updatedAt: null,
    };
  }
  return {
    heldBalance: toNumber(d.heldBalance ?? d.escrowHeldBalance, 0),
    commissionBalance: toNumber(d.commissionBalance ?? d.availableBalance, 0),
    totalCollected: toNumber(d.totalCollected ?? d.totalHeld, 0),
    totalSettledToDrivers: toNumber(d.totalSettledToDrivers ?? d.totalReleasedToDrivers, 0),
    totalCommissionEarned: toNumber(d.totalCommissionEarned ?? d.totalAdminCommission, 0),
    totalRefunded: toNumber(d.totalRefunded, 0),
    currency: toString(d.currency, 'INR'),
    exists: true,
    updatedAt: toDate(d.updatedAt),
  };
}

/**
 * Checks whether a customer wallet balance satisfies fare + mandatory extra buffer (e.g. ₹10–₹15).
 */
export function checkWalletBookingEligibility(
  walletBalance: number,
  estimatedFare: number,
  minBufferInr = DEFAULT_MIN_WALLET_BUFFER_INR,
): {
  eligible: boolean;
  requiredAmount: number;
  shortfall: number;
  extraAboveFare: number;
} {
  const safeBalance = Number.isFinite(walletBalance) ? Math.max(0, walletBalance) : 0;
  const safeFare = Number.isFinite(estimatedFare) ? Math.max(0, estimatedFare) : 0;
  const safeBuffer = Number.isFinite(minBufferInr) ? Math.max(0, minBufferInr) : 0;
  const requiredAmount = Math.round((safeFare + safeBuffer) * 100) / 100;
  const shortfall = Math.round(Math.max(0, requiredAmount - safeBalance) * 100) / 100;
  const extraAboveFare = Math.round((safeBalance - safeFare) * 100) / 100;
  return {
    eligible: safeBalance >= requiredAmount,
    requiredAmount,
    shortfall,
    extraAboveFare,
  };
}

export type RideWalletDebitMode =
  | 'debit_customer_now'
  | 'release_from_hold'
  | 'already_paid_online'
  | 'cash_commission_due';

/**
 * Returns true when a finished ride still needs automatic payout/fee processing.
 */
export function shouldAutoSettleRide(
  ride: RideDoc,
  settlementDocStatus?: string | null,
): boolean {
  if (ride.status !== 'COMPLETED' && ride.status !== 'PAYMENT_COMPLETED') return false;
  if (!ride.driverId) return false;
  if (!Number.isFinite(ride.fare.displayFare) || ride.fare.displayFare <= 0) return false;
  const rideSt = String(ride.settlementStatus ?? '').toLowerCase();
  const docSt = String(settlementDocStatus ?? '').toLowerCase();
  if (rideSt === 'settled' || rideSt === 'refunded') return false;
  if (docSt === 'settled' || docSt === 'refunded') return false;
  return true;
}

/**
 * Decides how customer money is handled when finishing a ride so a ride is never
 * double-charged and never completed for free.
 */
export function resolveRideWalletDebitMode(params: {
  paymentMethod: string;
  rideSettlementStatus?: string | null;
  settlementDocStatus?: string | null;
  ridePaymentStatus?: string | null;
  commissionCollected?: boolean;
}): RideWalletDebitMode {
  const method = String(params.paymentMethod ?? 'wallet').toLowerCase();
  const rideSt = String(params.rideSettlementStatus ?? '').toLowerCase();
  const docSt = String(params.settlementDocStatus ?? '').toLowerCase();
  const paySt = String(params.ridePaymentStatus ?? '').toLowerCase();

  if (method === 'cash') return 'cash_commission_due';
  if (rideSt === 'held_by_admin' || docSt === 'held_by_admin') return 'release_from_hold';
  if (method === 'wallet') {
    if (paySt === 'paid' || params.commissionCollected) return 'already_paid_online';
    return 'debit_customer_now';
  }
  return 'already_paid_online';
}

export function mapAuditLog(id: string, d: RawDoc): AuditLogDoc {
  return {
    id,
    action: toString(d.action),
    targetCollection: toString(d.targetCollection),
    targetId: toString(d.targetId),
    actorUid: toString(d.actorUid),
    summary: toString(d.summary),
    metadata:
      typeof d.metadata === 'object' && d.metadata !== null
        ? (d.metadata as Record<string, unknown>)
        : undefined,
    createdAt: toDate(d.createdAt),
  };
}
