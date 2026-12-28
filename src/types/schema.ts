export type UserRole = 'passenger' | 'driver' | 'admin' | 'support';

export type VehicleCategory = 'auto' | 'car_mini' | 'car_sedan' | 'car_suv' | 'bike';

export type DriverVerificationStatus =
  | 'not_submitted'
  | 'pending_review'
  | 'approved'
  | 'rejected';

export type RideStatus =
  | 'REQUESTED'
  | 'SEARCHING_DRIVER'
  | 'ACCEPTED'
  | 'DRIVER_ARRIVING'
  | 'ARRIVED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_DRIVER_FOUND'
  | 'EXPIRED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_COMPLETED';

export const ACTIVE_RIDE_STATUSES: ReadonlySet<RideStatus> = new Set([
  'REQUESTED',
  'SEARCHING_DRIVER',
  'ACCEPTED',
  'DRIVER_ARRIVING',
  'ARRIVED',
  'IN_PROGRESS',
]);

export const TERMINAL_RIDE_STATUSES: ReadonlySet<RideStatus> = new Set([
  'COMPLETED',
  'CANCELLED',
  'NO_DRIVER_FOUND',
  'EXPIRED',
  'PAYMENT_COMPLETED',
]);

export const VEHICLE_CATEGORY_LABELS: Record<VehicleCategory, string> = {
  auto: 'Auto',
  car_mini: 'Car Mini',
  car_sedan: 'Car Sedan',
  car_suv: 'Car SUV',
  bike: 'Bike',
};

export type PaymentMethod = 'wallet' | 'cash' | 'upi' | 'card';
export type TicketStatus = 'pending' | 'in_progress' | 'resolved';

export interface GeoPointLite {
  address: string;
  lat: number | null;
  lng: number | null;
}

export interface UserDoc {
  uid: string;
  role: UserRole;
  roleRaw: string | null;
  hasMissingRole: boolean;
  fullName: string;
  phone: string;
  email: string;
  photoUrl: string | null;
  city: string;
  isSuspended: boolean;
  suspensionReason: string | null;
  ratingAvg: number;
  ratingCount: number;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface DriverDocuments {
  dlNumber: string;
  dlExpiry: string | null;
  dlFrontUrl: string | null;
  dlBackUrl: string | null;
  selfieUrl: string | null;
  rcDocUrl: string | null;
  insuranceDocUrl: string | null;
  aadhaarDocUrl: string | null;
  otherDocUrl: string | null;
}

export interface DriverPayoutAccount {
  upiId: string | null;
  bankLast4: string | null;
  beneficiaryName: string | null;
}

export interface DriverDoc {
  driverId: string;
  userId: string;
  fullName: string;
  phone: string;
  email: string;
  photoUrl: string | null;
  city: string;
  vehicleId: string | null;
  vehicleCategory: VehicleCategory;
  vehicleMakeModel: string;
  plateNumber: string;
  vehicleColor: string;
  verificationStatus: DriverVerificationStatus;
  rejectionReason: string | null;
  verifiedByAdminId: string | null;
  verifiedAt: Date | null;
  isOnline: boolean;
  activeRideId: string | null;
  documents: DriverDocuments;
  payoutAccount: DriverPayoutAccount;
  ratingAvg: number;
  totalRides: number;
  acceptanceRate: number;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface DriverLocationDoc {
  driverId: string;
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number | null;
  isOnline: boolean;
  isAvailable: boolean;
  activeRideId: string | null;
  vehicleCategory: VehicleCategory;
  updatedAt: Date | null;
  isStale: boolean;
  ageMs: number;
}

export interface VehicleDoc {
  vehicleId: string;
  driverId: string;
  category: VehicleCategory;
  make: string;
  model: string;
  year: number | null;
  color: string;
  plateNumber: string;
  rcNumber: string;
  rcDocUrl: string | null;
  insuranceDocUrl: string | null;
  isActive: boolean;
  updatedAt: Date | null;
}

export interface RideFare {
  baseFare: number;
  distanceFare: number;
  durationFare: number;
  discountAmount: number;
  platformCommission: number;
  driverNetEarnings: number;
  estimatedFare: number;
  finalFare: number | null;
  displayFare: number;
  currency: string;
}

export interface RideTimestamps {
  requestedAt: Date | null;
  acceptedAt: Date | null;
  arrivedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
}

export interface RideDoc {
  rideId: string;
  passengerId: string;
  passengerName: string;
  passengerPhone: string;
  driverId: string | null;
  driverName: string;
  driverPhone: string;
  vehicleCategory: VehicleCategory;
  status: RideStatus;
  pickup: GeoPointLite;
  drop: GeoPointLite;
  distanceKm: number;
  durationMinutes: number;
  fare: RideFare;
  paymentMethod: PaymentMethod;
  paymentStatus: 'pending' | 'paid' | 'refunded';
  settlementStatus: 'held_by_admin' | 'settled' | 'refunded' | 'pending_ride_completion';
  promoCode: string | null;
  otp: string | null;
  cancellationReason: string | null;
  timestamps: RideTimestamps;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface WalletDoc {
  userId: string;
  role: 'passenger' | 'driver';
  availableBalance: number;
  pendingCashCommissionDue: number;
  totalEarned: number;
  totalWithdrawn: number;
  currency: string;
}

export interface PassengerWalletDoc {
  userId: string;
  balance: number;
  totalRecharged: number;
  totalSpent: number;
  totalRefunded: number;
  currency: string;
}

export interface DriverWalletDoc {
  driverId: string;
  availableBalance: number;
  pendingBalance: number;
  totalEarned: number;
  totalWithdrawn: number;
  pendingCashCommissionDue: number;
  todayEarned: number;
  weeklyEarned: number;
  currency: string;
}

export interface TransactionDoc {
  id: string;
  userId: string;
  passengerId: string | null;
  driverId: string | null;
  rideId: string | null;
  title: string;
  description: string;
  amount: number;
  direction: 'credit' | 'debit';
  paymentMethod: string;
  status: 'completed' | 'pending' | 'failed';
  createdAt: Date | null;
}

export interface AdminSettlementDoc {
  settlementId: string;
  rideId: string;
  passengerId: string;
  driverId: string | null;
  grossFare: number;
  adminCommissionPercent: number;
  adminCommissionAmount: number;
  driverEarningsAmount: number;
  paymentMethod: string;
  settlementStatus: 'pending_ride_completion' | 'settled' | 'refunded';
  commissionCollected: boolean;
  createdAt: Date | null;
  settledAt: Date | null;
  updatedAt: Date | null;
}

export interface WithdrawalRequestDoc {
  requestId: string;
  driverId: string;
  amount: number;
  payoutMethod: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  payoutDetails: Record<string, unknown>;
  adminNote: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface RefundRequestDoc {
  id: string;
  rideId: string;
  passengerId: string | null;
  passengerName: string;
  amount: number;
  reason: string;
  status: 'requested' | 'approved' | 'completed' | 'rejected';
  paymentMethod: string;
  staffNote: string | null;
  processedByStaffId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface RatingDoc {
  id: string;
  rideId: string;
  fromName: string;
  toName: string;
  stars: number;
  comment: string;
  isFlagged: boolean;
  createdAt: Date | null;
}

export interface SupportTicketDoc {
  ticketId: string;
  userName: string;
  createdByUserId: string | null;
  createdByRole: UserRole;
  category: string;
  status: TicketStatus;
  priority: string;
  subject: string;
  description: string;
  rideId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface TicketMessageDoc {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string;
  createdAt: Date | null;
}

export interface TicketInternalNoteDoc {
  id: string;
  staffId: string;
  note: string;
  createdAt: Date | null;
}

export interface SosAlertDoc {
  alertId: string;
  rideId: string;
  triggeredByName: string;
  triggeredByRole: UserRole;
  locationText: string;
  lat: number | null;
  lng: number | null;
  status: 'active' | 'acknowledged' | 'resolved';
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface PromoCodeDoc {
  code: string;
  title: string;
  description: string;
  discountType: 'percentage' | 'flat';
  discountValue: number;
  maxDiscountAmount: number;
  minRideFare: number;
  isActive: boolean;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface FareSettingDoc {
  category: VehicleCategory;
  displayName: string;
  baseFare: number;
  perKmRate: number;
  perMinuteRate: number;
  waitingPerMinuteRate: number;
  minimumFare: number;
  platformCommissionPercent: number;
  isEnabled: boolean;
  updatedByAdminId: string | null;
  updatedAt: Date | null;
}

export interface NotificationDoc {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: string;
  isRead: boolean;
  isBroadcast: boolean;
  createdAt: Date | null;
}

export interface AppSettingsDoc {
  maintenanceMode: boolean;
  supportRefundCapInr: number;
  sosHelpline: string;
  minWalletBufferInr: number;
  enforceWalletEscrow: boolean;
  defaultCommissionPercent: number;
  sourceDoc: 'general' | 'global' | 'default';
  updatedAt: Date | null;
}

export interface AdminEscrowWalletDoc {
  heldBalance: number;
  commissionBalance: number;
  totalCollected: number;
  totalSettledToDrivers: number;
  totalCommissionEarned: number;
  totalRefunded: number;
  currency: string;
  exists: boolean;
  updatedAt: Date | null;
}

export interface AuditLogDoc {
  id: string;
  action: string;
  targetCollection: string;
  targetId: string;
  actorUid: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: Date | null;
}

export type LiveDriverState = 'online_available' | 'on_trip' | 'offline';

export interface LiveDriverRecord {
  driver: DriverDoc;
  location: DriverLocationDoc | null;
  state: LiveDriverState;
  activeRide: RideDoc | null;
  isStaleGps: boolean;
}
