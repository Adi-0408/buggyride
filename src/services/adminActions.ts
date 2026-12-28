import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ADMIN_ESCROW_DOC,
  APP_SETTINGS_PRIMARY_DOC,
  COLLECTIONS,
  db,
  DEFAULT_COMMISSION_PERCENT,
  DEFAULT_MIN_WALLET_BUFFER_INR,
} from '../config/firebase';
import { computeCommissionSplit, resolveRideWalletDebitMode } from '../utils/converters';
import type {
  DriverVerificationStatus,
  FareSettingDoc,
  PromoCodeDoc,
  RefundRequestDoc,
  TicketStatus,
  UserRole,
  VehicleCategory,
  WithdrawalRequestDoc,
} from '../types/schema';

function normalizeFirestoreError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  if (code === 'permission-denied') {
    return 'Firestore permission denied. Verify your admin role and existing firestore.rules allow this write.';
  }
  if (code === 'not-found') {
    return 'Target Firestore document was not found.';
  }
  if (err instanceof Error) return err.message;
  return 'Unexpected Firestore error.';
}

async function writeAuditLog(
  action: string,
  targetCollection: string,
  targetId: string,
  actorUid: string,
  summary: string,
  metadata?: Record<string, unknown>,
) {
  try {
    await addDoc(collection(db, COLLECTIONS.auditLogs), {
      action,
      targetCollection,
      targetId,
      actorUid,
      summary,
      metadata: metadata ?? null,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Audit log is non-blocking so strict rules never break primary operations.
  }
}

export async function reviewDriverKyc(params: {
  driverId: string;
  status: Extract<DriverVerificationStatus, 'approved' | 'rejected'>;
  adminUid: string;
  reason?: string;
}) {
  const { driverId, status, adminUid, reason } = params;
  const isApproved = status === 'approved';
  try {
    const patch: Record<string, unknown> = {
      verificationStatus: status,
      verifiedByAdminId: adminUid,
      verifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      rejectionReason: isApproved ? null : (reason?.trim() || 'Documents require re-verification.'),
    };

    await setDoc(doc(db, COLLECTIONS.drivers, driverId), patch, { merge: true });

    // Match APK side-effect: notify driver in notifications collection
    await addDoc(collection(db, COLLECTIONS.notifications), {
      userId: driverId,
      title: isApproved ? 'KYC Approved!' : 'KYC Update Required',
      body: isApproved
        ? 'Congratulations! Your documents have been approved by BuggyRide Admin. You can now go online and accept rides.'
        : `Your KYC submission was rejected: ${reason?.trim() || 'Please re-verify documents'}. Please update your documents.`,
      type: isApproved ? 'kyc_approved' : 'kyc_rejected',
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    await writeAuditLog(
      isApproved ? 'kyc_approved' : 'kyc_rejected',
      COLLECTIONS.drivers,
      driverId,
      adminUid,
      isApproved ? `Approved KYC for driver ${driverId}` : `Rejected KYC for driver ${driverId}: ${reason ?? ''}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function toggleUserSuspension(params: {
  uid: string;
  isSuspended: boolean;
  reason?: string;
  adminUid: string;
}) {
  const { uid, isSuspended, reason, adminUid } = params;
  try {
    await setDoc(
      doc(db, COLLECTIONS.users, uid),
      {
        isSuspended,
        suspensionReason: isSuspended ? reason?.trim() || 'Suspended by admin' : null,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    await writeAuditLog(
      isSuspended ? 'user_suspended' : 'user_unsuspended',
      COLLECTIONS.users,
      uid,
      adminUid,
      `${isSuspended ? 'Suspended' : 'Unsuspended'} user ${uid}`,
      reason ? { reason } : undefined,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function cancelRide(params: {
  rideId: string;
  driverId: string | null;
  reason: string;
  adminUid: string;
  refundToPassengerWallet?: boolean;
}) {
  const { rideId, driverId, reason, adminUid, refundToPassengerWallet = true } = params;
  const rideRef = doc(db, COLLECTIONS.rides, rideId);
  const settlementRef = doc(db, COLLECTIONS.adminSettlement, rideId);
  const escrowRef = doc(db, COLLECTIONS.adminWallet, ADMIN_ESCROW_DOC);

  try {
    let refundedAmount = 0;
    await runTransaction(db, async (tx) => {
      const rideSnap = await tx.get(rideRef);
      const rideData = (rideSnap.data() ?? {}) as Record<string, unknown>;
      const settlementSnap = await tx.get(settlementRef);
      const settlementData = (settlementSnap.data() ?? {}) as Record<string, unknown>;

      const fareObj = (rideData.fare as Record<string, unknown> | undefined) ?? {};
      const grossFare = Number(
        settlementData.grossFare ?? fareObj.finalFare ?? fareObj.estimatedFare ?? 0,
      );
      const passengerId = String(rideData.passengerId ?? settlementData.passengerId ?? '');
      const paymentMethod = String(rideData.paymentMethod ?? settlementData.paymentMethod ?? 'wallet').toLowerCase();
      const settlementStatus = String(
        settlementData.settlementStatus ?? rideData.settlementStatus ?? '',
      ).toLowerCase();
      const shouldRefund =
        refundToPassengerWallet &&
        passengerId.length > 0 &&
        grossFare > 0 &&
        paymentMethod === 'wallet' &&
        (settlementStatus === 'held_by_admin' || settlementStatus === 'pending_ride_completion');

      const escrowSnap = shouldRefund ? await tx.get(escrowRef) : null;
      const pwRef = shouldRefund ? doc(db, COLLECTIONS.passengerWallets, passengerId) : null;
      const wRef = shouldRefund ? doc(db, COLLECTIONS.wallets, passengerId) : null;
      const pwSnap = pwRef ? await tx.get(pwRef) : null;
      const wSnap = wRef ? await tx.get(wRef) : null;

      tx.set(
        rideRef,
        {
          status: 'CANCELLED',
          cancellationReason: reason.trim() || 'Cancelled by admin command center',
          ...(shouldRefund
            ? { paymentStatus: 'refunded', settlementStatus: 'refunded' }
            : {}),
          timestamps: { cancelledAt: serverTimestamp() },
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      if (shouldRefund && pwRef && wRef && pwSnap && wSnap && escrowSnap) {
        refundedAmount = Math.round(grossFare * 100) / 100;
        const curPwBal = Number(pwSnap.data()?.balance ?? 0);
        const curPwRef = Number(pwSnap.data()?.totalRefunded ?? 0);
        tx.set(
          pwRef,
          {
            userId: passengerId,
            balance: Math.round((curPwBal + refundedAmount) * 100) / 100,
            totalRefunded: Math.round((curPwRef + refundedAmount) * 100) / 100,
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        const curWBal = Number(wSnap.data()?.availableBalance ?? 0);
        tx.set(
          wRef,
          {
            userId: passengerId,
            role: 'passenger',
            availableBalance: Math.round((curWBal + refundedAmount) * 100) / 100,
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        const curHeld = Number(escrowSnap.data()?.heldBalance ?? 0);
        const curTotalRef = Number(escrowSnap.data()?.totalRefunded ?? 0);
        tx.set(
          escrowRef,
          {
            heldBalance: Math.max(0, Math.round((curHeld - refundedAmount) * 100) / 100),
            totalRefunded: Math.round((curTotalRef + refundedAmount) * 100) / 100,
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        tx.set(
          settlementRef,
          {
            rideId,
            settlementStatus: 'refunded',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        const txnPayload = {
          userId: passengerId,
          passengerId,
          rideId,
          title: 'Escrow Refund — Ride Cancelled',
          description: `Full held fare ₹${refundedAmount.toFixed(2)} returned from Admin Escrow`,
          amount: refundedAmount,
          type: 'credit',
          direction: 'credit',
          paymentMethod: 'wallet',
          status: 'completed',
          transactionStatus: 'completed',
          createdAt: serverTimestamp(),
        };
        tx.set(doc(collection(db, COLLECTIONS.transactions)), txnPayload);
        tx.set(doc(collection(db, COLLECTIONS.walletTransactions)), txnPayload);
      }
    });

    if (driverId) {
      await setDoc(
        doc(db, COLLECTIONS.drivers, driverId),
        { activeRideId: null, updatedAt: serverTimestamp() },
        { merge: true },
      ).catch(() => {});
      await setDoc(
        doc(db, COLLECTIONS.driverLocations, driverId),
        { activeRideId: null, isAvailable: true, updatedAt: serverTimestamp() },
        { merge: true },
      ).catch(() => {});
    }

    await writeAuditLog(
      refundedAmount > 0 ? 'ride_cancelled_refunded' : 'ride_cancelled',
      COLLECTIONS.rides,
      rideId,
      adminUid,
      refundedAmount > 0
        ? `Cancelled ride ${rideId} and refunded ₹${refundedAmount.toFixed(2)} from Admin Escrow`
        : `Cancelled ride ${rideId}: ${reason}`,
      driverId ? { driverId, refundedAmount } : { refundedAmount },
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

/**
 * Atomically completes the Escrow Release step of the workflow:
 * Admin Escrow Wallet -> Driver Wallet (95% net) + Admin Commission (5%).
 * Safe against double-settlement (checks settlementStatus === 'settled').
 */
export async function settleRideEscrow(params: {
  rideId: string;
  adminUid: string;
  commissionPercent?: number;
}) {
  const { rideId, adminUid, commissionPercent = DEFAULT_COMMISSION_PERCENT } = params;
  const rideRef = doc(db, COLLECTIONS.rides, rideId);
  const settlementRef = doc(db, COLLECTIONS.adminSettlement, rideId);
  const escrowRef = doc(db, COLLECTIONS.adminWallet, ADMIN_ESCROW_DOC);

  try {
    let summary = '';
    await runTransaction(db, async (tx) => {
      const rideSnap = await tx.get(rideRef);
      const sSnap = await tx.get(settlementRef);
      if (!rideSnap.exists() && !sSnap.exists()) {
        throw new Error(`Ride or settlement document "${rideId}" not found.`);
      }
      const rData = (rideSnap.data() ?? {}) as Record<string, unknown>;
      const sData = (sSnap.data() ?? {}) as Record<string, unknown>;

      const currentStatus = String(sData.settlementStatus ?? rData.settlementStatus ?? '').toLowerCase();
      if (currentStatus === 'settled') {
        throw new Error('This ride is already settled.');
      }
      if (currentStatus === 'refunded') {
        throw new Error('This ride was refunded and cannot be settled.');
      }

      const driverId = String(rData.driverId ?? sData.driverId ?? '');
      if (!driverId) {
        throw new Error('Cannot settle ride without an assigned driver.');
      }
      const passengerId = String(rData.passengerId ?? sData.passengerId ?? '');
      const fareObj = (rData.fare as Record<string, unknown> | undefined) ?? {};
      const grossFare = Number(
        sData.grossFare ?? fareObj.finalFare ?? fareObj.estimatedFare ?? 0,
      );
      if (!Number.isFinite(grossFare) || grossFare <= 0) {
        throw new Error('Ride fare must be greater than ₹0 to settle.');
      }

      const pct = Number(sData.adminCommissionPercent ?? commissionPercent);
      const split = computeCommissionSplit(grossFare, pct);
      const paymentMethod = String(sData.paymentMethod ?? rData.paymentMethod ?? 'wallet').toLowerCase();

      const debitMode = resolveRideWalletDebitMode({
        paymentMethod,
        rideSettlementStatus: String(rData.settlementStatus ?? ''),
        settlementDocStatus: String(sData.settlementStatus ?? ''),
        ridePaymentStatus: String(rData.paymentStatus ?? ''),
        commissionCollected: Boolean(sData.commissionCollected),
      });
      const isCash = debitMode === 'cash_commission_due';

      const dwRef = doc(db, COLLECTIONS.driverWallets, driverId);
      const wRef = doc(db, COLLECTIONS.wallets, driverId);
      const pwRef = passengerId ? doc(db, COLLECTIONS.passengerWallets, passengerId) : null;
      const pwMirrorRef = passengerId ? doc(db, COLLECTIONS.wallets, passengerId) : null;

      if (debitMode === 'debit_customer_now' && !passengerId) {
        throw new Error('Cannot auto-deduct ride fare: customer ID is missing.');
      }

      const [dwSnap, wSnap, escrowSnap, pwSnap, pwMirrorSnap] = await Promise.all([
        tx.get(dwRef),
        tx.get(wRef),
        tx.get(escrowRef),
        debitMode === 'debit_customer_now' && pwRef ? tx.get(pwRef) : Promise.resolve(null),
        debitMode === 'debit_customer_now' && pwMirrorRef
          ? tx.get(pwMirrorRef)
          : Promise.resolve(null),
      ]);

      // Auto-deduct customer wallet right when the ride finishes if it wasn't held earlier.
      if (debitMode === 'debit_customer_now' && pwRef && pwMirrorRef) {
        const curPwBal = Number(pwSnap?.data()?.balance ?? 0);
        const curPwSpent = Number(pwSnap?.data()?.totalSpent ?? 0);
        if (curPwBal < grossFare) {
          throw new Error(
            `Customer wallet balance (₹${curPwBal.toFixed(2)}) is too low for the ride fare (₹${grossFare.toFixed(2)}).`,
          );
        }
        const nextPwBal = Math.round((curPwBal - grossFare) * 100) / 100;
        tx.set(
          pwRef,
          {
            userId: passengerId,
            balance: nextPwBal,
            totalSpent: Math.round((curPwSpent + grossFare) * 100) / 100,
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        const curMirrorBal = Number(pwMirrorSnap?.data()?.availableBalance ?? curPwBal);
        tx.set(
          pwMirrorRef,
          {
            userId: passengerId,
            role: 'passenger',
            availableBalance: Math.max(0, Math.round((curMirrorBal - grossFare) * 100) / 100),
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        const customerTxn = {
          userId: passengerId,
          passengerId,
          driverId,
          rideId,
          title: 'Ride Fare Paid',
          description: `Auto-deducted after ride finished (ride ${rideId})`,
          amount: grossFare,
          type: 'debit',
          direction: 'debit',
          paymentMethod: 'wallet',
          status: 'completed',
          transactionStatus: 'completed',
          createdAt: serverTimestamp(),
        };
        tx.set(doc(collection(db, COLLECTIONS.transactions)), customerTxn);
        tx.set(doc(collection(db, COLLECTIONS.walletTransactions)), customerTxn);
      }

      const curDwAvail = Number(dwSnap.data()?.availableBalance ?? 0);
      const curDwTotal = Number(dwSnap.data()?.totalEarnings ?? dwSnap.data()?.totalEarned ?? 0);
      const curDwToday = Number(dwSnap.data()?.todayEarned ?? 0);
      const curDwWeek = Number(dwSnap.data()?.weeklyEarned ?? 0);
      const curPendingCash = Number(dwSnap.data()?.pendingCashCommissionDue ?? 0);

      // For wallet/UPI/online rides, full 95% goes to Driver Wallet.
      // For cash rides, driver already holds cash so 5% fee is recorded as owed.
      const nextDwAvail = isCash
        ? curDwAvail
        : Math.round((curDwAvail + split.driverEarnings) * 100) / 100;
      const nextPendingCash = isCash
        ? Math.round((curPendingCash + split.adminCommission) * 100) / 100
        : curPendingCash;

      tx.set(
        dwRef,
        {
          driverId,
          availableBalance: nextDwAvail,
          totalEarnings: Math.round((curDwTotal + split.driverEarnings) * 100) / 100,
          totalEarned: Math.round((curDwTotal + split.driverEarnings) * 100) / 100,
          todayEarned: Math.round((curDwToday + split.driverEarnings) * 100) / 100,
          weeklyEarned: Math.round((curDwWeek + split.driverEarnings) * 100) / 100,
          pendingCashCommissionDue: nextPendingCash,
          currency: 'INR',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      const curWAvail = Number(wSnap.data()?.availableBalance ?? 0);
      const curWTotal = Number(wSnap.data()?.totalEarned ?? 0);
      tx.set(
        wRef,
        {
          userId: driverId,
          role: 'driver',
          availableBalance: isCash
            ? curWAvail
            : Math.round((curWAvail + split.driverEarnings) * 100) / 100,
          totalEarned: Math.round((curWTotal + split.driverEarnings) * 100) / 100,
          pendingCashCommissionDue: nextPendingCash,
          currency: 'INR',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      const eData = escrowSnap.data() ?? {};
      const curHeld = Number(eData.heldBalance ?? 0);
      const curCommBal = Number(eData.commissionBalance ?? 0);
      const curCollected = Number(eData.totalCollected ?? 0);
      const curSettledToDrv = Number(eData.totalSettledToDrivers ?? 0);
      const curCommEarned = Number(eData.totalCommissionEarned ?? 0);

      const nextHeld =
        debitMode === 'release_from_hold'
          ? Math.max(0, Math.round((curHeld - grossFare) * 100) / 100)
          : curHeld;
      const nextCollected =
        debitMode === 'debit_customer_now' || debitMode === 'already_paid_online'
          ? Math.round((curCollected + grossFare) * 100) / 100
          : curCollected;

      tx.set(
        escrowRef,
        {
          heldBalance: nextHeld,
          commissionBalance: Math.round((curCommBal + (isCash ? 0 : split.adminCommission)) * 100) / 100,
          totalCollected: nextCollected,
          totalSettledToDrivers: Math.round((curSettledToDrv + split.driverEarnings) * 100) / 100,
          totalCommissionEarned: Math.round((curCommEarned + split.adminCommission) * 100) / 100,
          currency: 'INR',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      tx.set(
        settlementRef,
        {
          rideId,
          passengerId,
          driverId,
          grossFare,
          adminCommissionPercent: pct,
          adminCommissionAmount: split.adminCommission,
          driverEarningsAmount: split.driverEarnings,
          paymentMethod,
          settlementStatus: 'settled',
          commissionCollected: !isCash,
          settledAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      tx.set(
        rideRef,
        {
          status: 'COMPLETED',
          paymentStatus: 'paid',
          settlementStatus: 'settled',
          fare: {
            ...fareObj,
            finalFare: grossFare,
            platformCommission: split.adminCommission,
            driverNetEarnings: split.driverEarnings,
          },
          timestamps: {
            ...((rData.timestamps as Record<string, unknown> | undefined) ?? {}),
            completedAt: serverTimestamp(),
          },
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      const drvTxn = {
        userId: driverId,
        driverId,
        passengerId: passengerId || null,
        rideId,
        title: isCash ? 'Cash Ride (Fee Due)' : `Ride Payment (${100 - pct}% Driver Share)`,
        description: `Fare ₹${grossFare.toFixed(2)} − Fee ${pct}% (₹${split.adminCommission.toFixed(2)}) = ₹${split.driverEarnings.toFixed(2)}`,
        amount: split.driverEarnings,
        type: 'credit',
        direction: 'credit',
        paymentMethod,
        status: 'completed',
        transactionStatus: 'completed',
        createdAt: serverTimestamp(),
      };
      tx.set(doc(collection(db, COLLECTIONS.transactions)), drvTxn);
      tx.set(doc(collection(db, COLLECTIONS.walletTransactions)), drvTxn);

      const commTxn = {
        userId: 'admin_escrow',
        driverId,
        passengerId: passengerId || null,
        rideId,
        title: `Your Fee (${pct}%)`,
        description: `Earned from finished ride ${rideId}`,
        amount: split.adminCommission,
        type: 'credit',
        direction: 'credit',
        paymentMethod,
        status: isCash ? 'pending' : 'completed',
        transactionStatus: isCash ? 'pending' : 'completed',
        createdAt: serverTimestamp(),
      };
      tx.set(doc(collection(db, COLLECTIONS.transactions)), commTxn);

      summary = `Settled ride ${rideId}: ₹${split.driverEarnings.toFixed(2)} to driver, ₹${split.adminCommission.toFixed(2)} (${pct}%) admin commission`;
    });

    await writeAuditLog('ride_escrow_settled', COLLECTIONS.adminSettlement, rideId, adminUid, summary);
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

/**
 * Admin wallet top-up / adjustment for customer passengerWallets + wallets
 * (useful for testing the ₹10–₹15 extra buffer requirement and support credits).
 */
export async function adjustPassengerWallet(params: {
  userId: string;
  amount: number;
  direction: 'credit' | 'debit';
  reason: string;
  adminUid: string;
}) {
  const { userId, amount, direction, reason, adminUid } = params;
  const safeAmt = Math.round(Math.max(0, amount) * 100) / 100;
  if (safeAmt <= 0) throw new Error('Adjustment amount must be greater than ₹0.');

  const pwRef = doc(db, COLLECTIONS.passengerWallets, userId);
  const wRef = doc(db, COLLECTIONS.wallets, userId);

  try {
    let newBalance = 0;
    await runTransaction(db, async (tx) => {
      const [pwSnap, wSnap] = await Promise.all([tx.get(pwRef), tx.get(wRef)]);
      const curPw = Number(pwSnap.data()?.balance ?? 0);
      const curRecharged = Number(pwSnap.data()?.totalRecharged ?? 0);
      const curSpent = Number(pwSnap.data()?.totalSpent ?? 0);

      if (direction === 'debit' && curPw < safeAmt) {
        throw new Error(`Insufficient balance (current ₹${curPw.toFixed(2)}).`);
      }

      newBalance =
        direction === 'credit'
          ? Math.round((curPw + safeAmt) * 100) / 100
          : Math.round((curPw - safeAmt) * 100) / 100;

      tx.set(
        pwRef,
        {
          userId,
          balance: newBalance,
          totalRecharged:
            direction === 'credit' ? Math.round((curRecharged + safeAmt) * 100) / 100 : curRecharged,
          totalSpent:
            direction === 'debit' ? Math.round((curSpent + safeAmt) * 100) / 100 : curSpent,
          currency: 'INR',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      const curW = Number(wSnap.data()?.availableBalance ?? curPw);
      tx.set(
        wRef,
        {
          userId,
          role: 'passenger',
          availableBalance:
            direction === 'credit'
              ? Math.round((curW + safeAmt) * 100) / 100
              : Math.max(0, Math.round((curW - safeAmt) * 100) / 100),
          currency: 'INR',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      const txnPayload = {
        userId,
        passengerId: userId,
        title: direction === 'credit' ? 'Admin Wallet Top-Up' : 'Admin Wallet Adjustment (Debit)',
        description: reason.trim() || 'Manual adjustment by admin',
        amount: safeAmt,
        type: direction,
        direction,
        paymentMethod: 'wallet',
        status: 'completed',
        transactionStatus: 'completed',
        createdAt: serverTimestamp(),
      };
      tx.set(doc(collection(db, COLLECTIONS.transactions)), txnPayload);
      tx.set(doc(collection(db, COLLECTIONS.walletTransactions)), txnPayload);
    });

    await writeAuditLog(
      `passenger_wallet_${direction}`,
      COLLECTIONS.passengerWallets,
      userId,
      adminUid,
      `${direction === 'credit' ? 'Credited' : 'Debited'} ₹${safeAmt.toFixed(2)} for ${userId} (new balance ₹${newBalance.toFixed(2)})`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function initializeAdminEscrowWallet(adminUid: string) {
  try {
    await setDoc(
      doc(db, COLLECTIONS.adminWallet, ADMIN_ESCROW_DOC),
      {
        heldBalance: 0,
        commissionBalance: 0,
        totalCollected: 0,
        totalSettledToDrivers: 0,
        totalCommissionEarned: 0,
        totalRefunded: 0,
        currency: 'INR',
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    await writeAuditLog(
      'admin_escrow_initialized',
      COLLECTIONS.adminWallet,
      ADMIN_ESCROW_DOC,
      adminUid,
      'Initialized adminWallet/escrow document',
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function processWithdrawalRequest(params: {
  request: WithdrawalRequestDoc;
  action: 'approved' | 'paid' | 'rejected';
  adminUid: string;
  adminNote?: string;
}) {
  const { request, action, adminUid, adminNote } = params;
  const reqRef = doc(db, COLLECTIONS.withdrawalRequests, request.requestId);

  try {
    if (action === 'paid') {
      const driverWalletRef = doc(db, COLLECTIONS.driverWallets, request.driverId);
      const walletRef = doc(db, COLLECTIONS.wallets, request.driverId);
      const txnRef = doc(collection(db, COLLECTIONS.transactions));
      const wTxnRef = doc(collection(db, COLLECTIONS.walletTransactions));

      await runTransaction(db, async (tx) => {
        const [reqSnap, dwSnap, wSnap] = await Promise.all([
          tx.get(reqRef),
          tx.get(driverWalletRef),
          tx.get(walletRef),
        ]);
        const curReqStatus = String(reqSnap.data()?.status ?? '').toLowerCase();
        if (curReqStatus === 'paid' || curReqStatus === 'rejected') {
          throw new Error(`Withdrawal request is already ${curReqStatus}.`);
        }
        const curAvail = Number(dwSnap.data()?.availableBalance ?? 0);
        if (curAvail < request.amount) {
          throw new Error(
            `Insufficient driver wallet balance (available ₹${curAvail.toFixed(2)}, requested ₹${request.amount.toFixed(2)}).`,
          );
        }
        const curWithdrawn = Number(dwSnap.data()?.totalWithdrawn ?? 0);
        const nextAvail = Math.max(0, Math.round((curAvail - request.amount) * 100) / 100);
        const nextWithdrawn = Math.round((curWithdrawn + request.amount) * 100) / 100;

        tx.update(reqRef, {
          status: 'paid',
          adminNote: adminNote?.trim() || 'Marked paid by admin',
          processedByAdminId: adminUid,
          updatedAt: serverTimestamp(),
          paidAt: serverTimestamp(),
        });

        tx.set(
          driverWalletRef,
          {
            driverId: request.driverId,
            availableBalance: nextAvail,
            totalWithdrawn: nextWithdrawn,
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        const curWAvail = Number(wSnap.data()?.availableBalance ?? curAvail);
        const curWWithdrawn = Number(wSnap.data()?.totalWithdrawn ?? curWithdrawn);
        tx.set(
          walletRef,
          {
            userId: request.driverId,
            role: 'driver',
            availableBalance: Math.max(0, Math.round((curWAvail - request.amount) * 100) / 100),
            totalWithdrawn: Math.round((curWWithdrawn + request.amount) * 100) / 100,
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        const txnPayload = {
          userId: request.driverId,
          driverId: request.driverId,
          title: 'Driver Withdrawal Payout',
          description: `Payout via ${request.payoutMethod.toUpperCase()} (${request.requestId})`,
          amount: request.amount,
          type: 'debit',
          direction: 'debit',
          paymentMethod: request.payoutMethod,
          status: 'completed',
          transactionStatus: 'completed',
          createdAt: serverTimestamp(),
        };
        tx.set(txnRef, txnPayload);
        tx.set(wTxnRef, txnPayload);
      });
    } else {
      await updateDoc(reqRef, {
        status: action,
        adminNote: adminNote?.trim() || null,
        processedByAdminId: adminUid,
        updatedAt: serverTimestamp(),
      });
    }

    await writeAuditLog(
      `withdrawal_${action}`,
      COLLECTIONS.withdrawalRequests,
      request.requestId,
      adminUid,
      `Marked withdrawal ${request.requestId} (${request.amount} INR) as ${action}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function processRefundRequest(params: {
  request: RefundRequestDoc;
  action: 'approved' | 'completed' | 'rejected';
  staffUid: string;
  staffNote?: string;
}) {
  const { request, action, staffUid, staffNote } = params;
  const reqRef = doc(db, COLLECTIONS.refundRequests, request.id);

  try {
    if (action === 'completed') {
      if (!request.passengerId) {
        throw new Error('Cannot credit refund wallet: refund request is missing passengerId.');
      }
      const pwRef = doc(db, COLLECTIONS.passengerWallets, request.passengerId);
      const wRef = doc(db, COLLECTIONS.wallets, request.passengerId);
      const escrowRef = doc(db, COLLECTIONS.adminWallet, ADMIN_ESCROW_DOC);
      const txnRef = doc(collection(db, COLLECTIONS.transactions));
      const wTxnRef = doc(collection(db, COLLECTIONS.walletTransactions));

      await runTransaction(db, async (tx) => {
        const [reqSnap, pwSnap, wSnap, escrowSnap] = await Promise.all([
          tx.get(reqRef),
          tx.get(pwRef),
          tx.get(wRef),
          tx.get(escrowRef),
        ]);
        const curStatus = String(reqSnap.data()?.status ?? '').toLowerCase();
        if (curStatus === 'completed' || curStatus === 'refunded' || curStatus === 'rejected') {
          throw new Error(`Refund request is already ${curStatus}.`);
        }
        const curBal = Number(pwSnap.data()?.balance ?? 0);
        const curRef = Number(pwSnap.data()?.totalRefunded ?? 0);

        tx.update(reqRef, {
          status: 'completed',
          processedByStaffId: staffUid,
          staffNote: staffNote?.trim() || 'Refund credited to wallet',
          updatedAt: serverTimestamp(),
        });

        tx.set(
          pwRef,
          {
            userId: request.passengerId,
            balance: Math.round((curBal + request.amount) * 100) / 100,
            totalRefunded: Math.round((curRef + request.amount) * 100) / 100,
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        const curWBal = Number(wSnap.data()?.availableBalance ?? curBal);
        tx.set(
          wRef,
          {
            userId: request.passengerId,
            role: 'passenger',
            availableBalance: Math.round((curWBal + request.amount) * 100) / 100,
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        const curHeld = Number(escrowSnap.data()?.heldBalance ?? 0);
        const curTotalRef = Number(escrowSnap.data()?.totalRefunded ?? 0);
        tx.set(
          escrowRef,
          {
            heldBalance: Math.max(0, Math.round((curHeld - request.amount) * 100) / 100),
            totalRefunded: Math.round((curTotalRef + request.amount) * 100) / 100,
            currency: 'INR',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        const txnPayload = {
          userId: request.passengerId,
          passengerId: request.passengerId,
          rideId: request.rideId || null,
          title: 'Ride Refund Credit',
          description: request.reason || `Refund for ride ${request.rideId}`,
          amount: request.amount,
          type: 'credit',
          direction: 'credit',
          paymentMethod: 'wallet',
          status: 'completed',
          transactionStatus: 'completed',
          createdAt: serverTimestamp(),
        };
        tx.set(txnRef, txnPayload);
        tx.set(wTxnRef, txnPayload);

        if (request.rideId) {
          tx.set(
            doc(db, COLLECTIONS.rides, request.rideId),
            {
              paymentStatus: 'refunded',
              settlementStatus: 'refunded',
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
          tx.set(
            doc(db, COLLECTIONS.adminSettlement, request.rideId),
            {
              settlementStatus: 'refunded',
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
        }
      });
    } else {
      await updateDoc(reqRef, {
        status: action,
        processedByStaffId: staffUid,
        staffNote: staffNote?.trim() || null,
        updatedAt: serverTimestamp(),
      });
    }

    await writeAuditLog(
      `refund_${action}`,
      COLLECTIONS.refundRequests,
      request.id,
      staffUid,
      `Marked refund ${request.id} (${request.amount} INR) as ${action}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function updateUserRole(params: {
  uid: string;
  role: UserRole;
  backfillCreatedAt: boolean;
  adminUid: string;
}) {
  try {
    const patch: Record<string, unknown> = {
      role: params.role,
      updatedAt: serverTimestamp(),
    };
    if (params.backfillCreatedAt) {
      patch.createdAt = serverTimestamp();
    }
    await setDoc(doc(db, COLLECTIONS.users, params.uid), patch, { merge: true });
    await writeAuditLog(
      'user_role_updated',
      COLLECTIONS.users,
      params.uid,
      params.adminUid,
      `Updated role for ${params.uid} to "${params.role}"${params.backfillCreatedAt ? ' and set createdAt' : ''}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

const DEFAULT_FARE_SEED: Array<{
  category: VehicleCategory;
  displayName: string;
  baseFare: number;
  perKmRate: number;
  perMinuteRate: number;
  waitingPerMinuteRate: number;
  minimumFare: number;
}> = [
  { category: 'bike', displayName: 'Bike', baseFare: 20, perKmRate: 7, perMinuteRate: 1, waitingPerMinuteRate: 1.5, minimumFare: 25 },
  { category: 'auto', displayName: 'Auto', baseFare: 25, perKmRate: 11, perMinuteRate: 1.5, waitingPerMinuteRate: 2, minimumFare: 30 },
  { category: 'car_mini', displayName: 'Car Mini', baseFare: 40, perKmRate: 13, perMinuteRate: 1.5, waitingPerMinuteRate: 2, minimumFare: 50 },
  { category: 'car_sedan', displayName: 'Car Sedan', baseFare: 50, perKmRate: 15, perMinuteRate: 2, waitingPerMinuteRate: 2.5, minimumFare: 65 },
  { category: 'car_suv', displayName: 'Car SUV', baseFare: 70, perKmRate: 19, perMinuteRate: 2.5, waitingPerMinuteRate: 3, minimumFare: 90 },
];

export async function seedDefaultPlatformConfig(adminUid: string) {
  try {
    await setDoc(
      doc(db, COLLECTIONS.appSettings, APP_SETTINGS_PRIMARY_DOC),
      {
        maintenanceMode: false,
        supportRefundCapInr: 500,
        sosHelpline: '112',
        minWalletBufferInr: DEFAULT_MIN_WALLET_BUFFER_INR,
        enforceWalletEscrow: true,
        defaultCommissionPercent: DEFAULT_COMMISSION_PERCENT,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    await setDoc(
      doc(db, COLLECTIONS.adminWallet, ADMIN_ESCROW_DOC),
      {
        heldBalance: 0,
        commissionBalance: 0,
        totalCollected: 0,
        totalSettledToDrivers: 0,
        totalCommissionEarned: 0,
        totalRefunded: 0,
        currency: 'INR',
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    await Promise.all(
      DEFAULT_FARE_SEED.map((f) =>
        setDoc(
          doc(db, COLLECTIONS.fareSettings, f.category),
          {
            categoryId: f.category,
            displayName: f.displayName,
            baseFare: f.baseFare,
            perKmRate: f.perKmRate,
            perMinuteRate: f.perMinuteRate,
            waitingPerMinuteRate: f.waitingPerMinuteRate,
            minimumFare: f.minimumFare,
            platformCommissionPercent: DEFAULT_COMMISSION_PERCENT,
            isEnabled: true,
            updatedByAdminId: adminUid,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      ),
    );

    await writeAuditLog(
      'baseline_config_seeded',
      COLLECTIONS.appSettings,
      APP_SETTINGS_PRIMARY_DOC,
      adminUid,
      'Seeded appSettings/general, adminWallet/escrow, and 5 fareSettings (5% commission)',
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function upsertVehicle(params: {
  vehicleId: string;
  data: {
    driverId: string;
    category: VehicleCategory;
    make: string;
    model: string;
    year: number | null;
    color: string;
    plateNumber: string;
    rcNumber: string;
    isActive: boolean;
  };
  adminUid: string;
}) {
  try {
    await setDoc(
      doc(db, COLLECTIONS.vehicles, params.vehicleId),
      {
        vehicleId: params.vehicleId,
        ...params.data,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    await writeAuditLog(
      'vehicle_updated',
      COLLECTIONS.vehicles,
      params.vehicleId,
      params.adminUid,
      `Updated vehicle ${params.data.plateNumber || params.vehicleId}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function toggleVehicleActive(vehicleId: string, isActive: boolean, adminUid: string) {
  try {
    await setDoc(
      doc(db, COLLECTIONS.vehicles, vehicleId),
      { isActive, updatedAt: serverTimestamp() },
      { merge: true },
    );
    await writeAuditLog(
      isActive ? 'vehicle_activated' : 'vehicle_deactivated',
      COLLECTIONS.vehicles,
      vehicleId,
      adminUid,
      `${isActive ? 'Activated' : 'Deactivated'} vehicle ${vehicleId}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function upsertFareSetting(fare: FareSettingDoc, adminUid: string) {
  try {
    // Write canonical APK keys + additive minimumFare
    await setDoc(
      doc(db, COLLECTIONS.fareSettings, fare.category),
      {
        categoryId: fare.category,
        displayName: fare.displayName,
        baseFare: fare.baseFare,
        perKmRate: fare.perKmRate,
        perMinuteRate: fare.perMinuteRate,
        waitingPerMinuteRate: fare.waitingPerMinuteRate,
        minimumFare: fare.minimumFare,
        platformCommissionPercent: fare.platformCommissionPercent,
        isEnabled: fare.isEnabled,
        updatedByAdminId: adminUid,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    await writeAuditLog(
      'fare_updated',
      COLLECTIONS.fareSettings,
      fare.category,
      adminUid,
      `Updated fare rule for ${fare.displayName} (base ₹${fare.baseFare}, ₹${fare.perKmRate}/km, ${fare.platformCommissionPercent}%)`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function upsertPromoCode(
  promo: Omit<PromoCodeDoc, 'createdAt' | 'updatedAt'>,
  adminUid: string,
) {
  const code = promo.code.trim().toUpperCase();
  if (!code) throw new Error('Promo code cannot be empty.');
  try {
    await setDoc(
      doc(db, COLLECTIONS.promoCodes, code),
      {
        code,
        title: promo.title.trim(),
        description: promo.description.trim(),
        discountType: promo.discountType,
        discountValue: promo.discountValue,
        maxDiscountAmount: promo.maxDiscountAmount,
        minRideFare: promo.minRideFare,
        isActive: promo.isActive,
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      },
      { merge: true },
    );
    await writeAuditLog(
      'promo_saved',
      COLLECTIONS.promoCodes,
      code,
      adminUid,
      `Saved promo code ${code} (${promo.isActive ? 'active' : 'inactive'})`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function togglePromoCode(code: string, isActive: boolean, adminUid: string) {
  try {
    await setDoc(
      doc(db, COLLECTIONS.promoCodes, code.toUpperCase()),
      { isActive, updatedAt: serverTimestamp() },
      { merge: true },
    );
    await writeAuditLog(
      isActive ? 'promo_enabled' : 'promo_disabled',
      COLLECTIONS.promoCodes,
      code,
      adminUid,
      `${isActive ? 'Enabled' : 'Disabled'} promo ${code}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function toggleRatingFlag(ratingId: string, isFlagged: boolean, actorUid: string) {
  try {
    await updateDoc(doc(db, COLLECTIONS.ratings, ratingId), {
      isFlagged,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      isFlagged ? 'rating_flagged' : 'rating_unflagged',
      COLLECTIONS.ratings,
      ratingId,
      actorUid,
      `${isFlagged ? 'Flagged' : 'Cleared flag on'} rating ${ratingId}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function removeRating(ratingId: string, actorUid: string) {
  try {
    await deleteDoc(doc(db, COLLECTIONS.ratings, ratingId));
    await writeAuditLog(
      'rating_deleted',
      COLLECTIONS.ratings,
      ratingId,
      actorUid,
      `Deleted rating ${ratingId}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function updateTicketStatus(ticketId: string, status: TicketStatus, actorUid: string) {
  try {
    await updateDoc(doc(db, COLLECTIONS.supportTickets, ticketId), {
      status,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      'ticket_status_updated',
      COLLECTIONS.supportTickets,
      ticketId,
      actorUid,
      `Updated ticket ${ticketId} status to ${status}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function sendTicketMessage(params: {
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string;
}) {
  const { ticketId, senderId, senderName, senderRole, text } = params;
  const trimmed = text.trim();
  if (!trimmed) return;
  try {
    const ticketRef = doc(db, COLLECTIONS.supportTickets, ticketId);
    await addDoc(collection(ticketRef, COLLECTIONS.messagesSub), {
      senderId,
      senderName,
      senderRole,
      text: trimmed,
      createdAt: serverTimestamp(),
    });
    await updateDoc(ticketRef, { updatedAt: serverTimestamp() });
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function addTicketInternalNote(params: {
  ticketId: string;
  staffId: string;
  note: string;
}) {
  const trimmed = params.note.trim();
  if (!trimmed) return;
  try {
    const ticketRef = doc(db, COLLECTIONS.supportTickets, params.ticketId);
    await addDoc(collection(ticketRef, COLLECTIONS.internalNotesSub), {
      staffId: params.staffId,
      note: trimmed,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function resolveSosAlert(
  alertId: string,
  status: 'acknowledged' | 'resolved',
  actorUid: string,
) {
  try {
    await updateDoc(doc(db, COLLECTIONS.sosAlerts, alertId), {
      status,
      resolvedByStaffId: status === 'resolved' ? actorUid : null,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      `sos_${status}`,
      COLLECTIONS.sosAlerts,
      alertId,
      actorUid,
      `Marked SOS alert ${alertId} as ${status}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function sendBroadcastNotification(params: {
  audienceTarget: 'broadcast_all' | 'broadcast_passengers' | 'broadcast_drivers';
  title: string;
  body: string;
  adminUid: string;
}) {
  try {
    const ref = await addDoc(collection(db, COLLECTIONS.notifications), {
      userId: params.audienceTarget,
      title: params.title.trim(),
      body: params.body.trim(),
      type: 'Admin',
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      'broadcast_sent',
      COLLECTIONS.notifications,
      ref.id,
      params.adminUid,
      `Broadcast to ${params.audienceTarget}: ${params.title.trim()}`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}

export async function updateAppSettings(
  patch: {
    maintenanceMode: boolean;
    supportRefundCapInr: number;
    sosHelpline: string;
    minWalletBufferInr: number;
    enforceWalletEscrow: boolean;
    defaultCommissionPercent: number;
  },
  adminUid: string,
) {
  try {
    // Primary APK document: appSettings/general
    await setDoc(
      doc(db, COLLECTIONS.appSettings, APP_SETTINGS_PRIMARY_DOC),
      {
        maintenanceMode: patch.maintenanceMode,
        supportRefundCapInr: patch.supportRefundCapInr,
        sosHelpline: patch.sosHelpline.trim() || '112',
        minWalletBufferInr: Math.max(0, patch.minWalletBufferInr),
        enforceWalletEscrow: patch.enforceWalletEscrow,
        defaultCommissionPercent: Math.min(100, Math.max(0, patch.defaultCommissionPercent)),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    await writeAuditLog(
      'settings_updated',
      COLLECTIONS.appSettings,
      APP_SETTINGS_PRIMARY_DOC,
      adminUid,
      `Updated appSettings/${APP_SETTINGS_PRIMARY_DOC} (buffer=₹${patch.minWalletBufferInr}, escrow=${patch.enforceWalletEscrow}, comm=${patch.defaultCommissionPercent}%, maintenance=${patch.maintenanceMode})`,
    );
  } catch (err) {
    throw new Error(normalizeFirestoreError(err));
  }
}
