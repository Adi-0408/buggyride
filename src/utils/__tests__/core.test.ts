import { describe, expect, it } from 'vitest';
import {
  checkWalletBookingEligibility,
  computeCommissionSplit,
  mapAdminEscrowWallet,
  mapAppSettings,
  mapDriverLocation,
  mapDriverWallet,
  mapFareSetting,
  mapRide,
  mapUser,
  normalizeHeading,
  resolveAdminWalletTotals,
  resolveRideWalletDebitMode,
  shouldAutoSettleRide,
  sortByTimestampDesc,
} from '../converters';
import { buildCsvContent, formatINR, formatIST, safeCsvCell } from '../formatters';

describe('computeCommissionSplit', () => {
  it('computes exact 5% admin / 95% driver split', () => {
    expect(computeCommissionSplit(200)).toEqual({
      adminCommission: 10,
      driverEarnings: 190,
    });
    expect(computeCommissionSplit(149.5)).toEqual({
      adminCommission: 7.48,
      driverEarnings: 142.02,
    });
  });

  it('guards against zero, negative, and NaN fares', () => {
    expect(computeCommissionSplit(0)).toEqual({ adminCommission: 0, driverEarnings: 0 });
    expect(computeCommissionSplit(-50)).toEqual({ adminCommission: 0, driverEarnings: 0 });
    expect(computeCommissionSplit(Number.NaN)).toEqual({ adminCommission: 0, driverEarnings: 0 });
  });
});

describe('formatters (INR & IST)', () => {
  it('formats INR with ₹ symbol and Indian grouping', () => {
    expect(formatINR(125000)).toContain('₹');
    expect(formatINR(125000)).toContain('1,25,000');
  });

  it('formats timestamps in IST as DD MMM YYYY, hh:mm A', () => {
    // 2026-12-25T07:35:00Z === 25 Dec 2026, 01:05 PM IST
    const d = new Date('2026-12-25T07:35:00Z');
    expect(formatIST(d)).toBe('25 Dec 2026, 01:05 PM');
    expect(formatIST(null)).toBe('—');
  });

  it('escapes formula injection in CSV cells and prepends BOM', () => {
    expect(safeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(safeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""');
    const csv = buildCsvContent(['Fare'], [['₹100']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
  });
});

describe('nullable schema converters', () => {
  it('reads both totalEarned and totalEarnings in driverWallets', () => {
    expect(mapDriverWallet('d1', { totalEarnings: 5400, availableBalance: 800 }).totalEarned).toBe(5400);
    expect(mapDriverWallet('d2', { totalEarned: 3200 }).totalEarned).toBe(3200);
  });

  it('falls back from finalFare to estimatedFare on rides', () => {
    const r1 = mapRide('r1', { fare: { estimatedFare: 120, finalFare: 145 } });
    expect(r1.fare.displayFare).toBe(145);
    const r2 = mapRide('r2', { fare: { estimatedFare: 120 } });
    expect(r2.fare.displayFare).toBe(120);
  });

  it('defaults missing heading and flags stale online GPS (>2m)', () => {
    const now = Date.now();
    const fresh = mapDriverLocation(
      'drv1',
      { lat: 18.52, lng: 73.85, isOnline: true, updatedAt: new Date(now - 30_000) },
      now,
    );
    expect(fresh?.heading).toBe(0);
    expect(fresh?.isStale).toBe(false);

    const stale = mapDriverLocation(
      'drv2',
      { lat: 18.52, lng: 73.85, isOnline: true, updatedAt: new Date(now - 180_000) },
      now,
    );
    expect(stale?.isStale).toBe(true);
    expect(normalizeHeading(-30)).toBe(330);
    expect(normalizeHeading(400)).toBe(40);
  });

  it('maps canonical APK fareSettings field names and fallbacks', () => {
    const f1 = mapFareSetting('auto', {
      baseFare: 25,
      perKmRate: 11,
      perMinuteRate: 1.5,
      waitingPerMinuteRate: 2,
      platformCommissionPercent: 5,
    });
    expect(f1.perKmRate).toBe(11);
    expect(f1.platformCommissionPercent).toBe(5);

    const f2 = mapFareSetting('car_mini', {
      baseFare: 40,
      perKmCharge: 14,
      commissionPercent: 8,
    });
    expect(f2.perKmRate).toBe(14);
    expect(f2.platformCommissionPercent).toBe(8);
  });

  it('validates customer wallet extra buffer (₹10–₹15) before booking', () => {
    expect(checkWalletBookingEligibility(115, 100, 15)).toEqual({
      eligible: true,
      requiredAmount: 115,
      shortfall: 0,
      extraAboveFare: 15,
    });
    expect(checkWalletBookingEligibility(110, 100, 15)).toEqual({
      eligible: false,
      requiredAmount: 115,
      shortfall: 5,
      extraAboveFare: 10,
    });
    expect(checkWalletBookingEligibility(110, 100, 10).eligible).toBe(true);
  });

  it('maps appSettings buffer/escrow fields and adminWallet/escrow defaults safely', () => {
    const s = mapAppSettings({ minWalletBufferInr: 12, enforceWalletEscrow: true }, 'general');
    expect(s.minWalletBufferInr).toBe(12);
    expect(s.enforceWalletEscrow).toBe(true);
    expect(s.defaultCommissionPercent).toBe(5);

    const e = mapAdminEscrowWallet({ heldBalance: 350, totalCommissionEarned: 45 });
    expect(e.exists).toBe(true);
    expect(e.heldBalance).toBe(350);
    expect(e.totalCommissionEarned).toBe(45);
  });

  it('classifies missing and unknown user roles without silently treating them as valid passengers', () => {
    const valid = mapUser('u1', { role: 'passenger', fullName: 'A' });
    expect(valid.role).toBe('passenger');
    expect(valid.roleRaw).toBe('passenger');
    expect(valid.hasMissingRole).toBe(false);

    const missing = mapUser('u2', { fullName: 'B' });
    expect(missing.roleRaw).toBeNull();
    expect(missing.hasMissingRole).toBe(true);

    const unknown = mapUser('u3', { role: 'rider', fullName: 'C' });
    expect(unknown.roleRaw).toBe('rider');
    expect(unknown.hasMissingRole).toBe(true);
  });

  it('resolves admin wallet totals without double-counting pending settlements', () => {
    const settlements = [
      {
        settlementId: 's1',
        rideId: 'r1',
        passengerId: 'p1',
        driverId: 'd1',
        grossFare: 200,
        adminCommissionPercent: 5,
        adminCommissionAmount: 10,
        driverEarningsAmount: 190,
        paymentMethod: 'wallet',
        settlementStatus: 'settled' as const,
        commissionCollected: true,
        createdAt: null,
        settledAt: null,
        updatedAt: null,
      },
      {
        settlementId: 's2',
        rideId: 'r2',
        passengerId: 'p2',
        driverId: 'd2',
        grossFare: 100,
        adminCommissionPercent: 5,
        adminCommissionAmount: 5,
        driverEarningsAmount: 95,
        paymentMethod: 'wallet',
        settlementStatus: 'pending_ride_completion' as const,
        commissionCollected: false,
        createdAt: null,
        settledAt: null,
        updatedAt: null,
      },
    ];

    // Fallback (escrow doc missing): excludes pending ₹5 commission from earned/available
    const fallback = resolveAdminWalletTotals(mapAdminEscrowWallet(null), settlements);
    expect(fallback.heldBalance).toBe(100);
    expect(fallback.commissionBalance).toBe(10);
    expect(fallback.totalCommissionEarned).toBe(10);
    expect(fallback.totalWalletBalance).toBe(110);

    // Existing escrow doc: uses exact doc values directly
    const exact = resolveAdminWalletTotals(
      mapAdminEscrowWallet({
        heldBalance: 80,
        commissionBalance: 12,
        totalCommissionEarned: 15,
        totalCollected: 300,
        totalSettledToDrivers: 190,
        totalRefunded: 20,
      }),
      settlements,
    );
    expect(exact.heldBalance).toBe(80);
    expect(exact.commissionBalance).toBe(12);
    expect(exact.totalCommissionEarned).toBe(15);
    expect(exact.totalWalletBalance).toBe(92);
  });

  it('sorts records descending using updatedAt fallback without dropping missing createdAt docs', () => {
    const t1 = new Date('2026-12-20T10:00:00Z');
    const t2 = new Date('2026-12-25T10:00:00Z');
    const t3 = new Date('2026-12-22T10:00:00Z');
    const sorted = sortByTimestampDesc([
      { id: 'missing-both', createdAt: null, updatedAt: null },
      { id: 'old', createdAt: t1, updatedAt: null },
      { id: 'updated-only', createdAt: null, updatedAt: t3 },
      { id: 'newest', createdAt: t2, updatedAt: null },
    ]);
    expect(sorted.map((x) => x.id)).toEqual(['newest', 'updated-only', 'old', 'missing-both']);
  });

  it('auto-settles finished unsettled rides with a driver and skips already paid or active rides', () => {
    const base = mapRide('r1', {
      driverId: 'drv1',
      status: 'COMPLETED',
      settlementStatus: 'pending_ride_completion',
      fare: { finalFare: 120 },
    });
    expect(shouldAutoSettleRide(base)).toBe(true);
    expect(shouldAutoSettleRide(base, 'settled')).toBe(false);
    expect(shouldAutoSettleRide(base, 'refunded')).toBe(false);

    const active = mapRide('r2', { driverId: 'drv1', status: 'IN_PROGRESS', fare: { estimatedFare: 100 } });
    expect(shouldAutoSettleRide(active)).toBe(false);

    const noDriver = mapRide('r3', { status: 'COMPLETED', fare: { finalFare: 100 } });
    expect(shouldAutoSettleRide(noDriver)).toBe(false);
  });

  it('picks the right wallet debit mode so rides are never double-charged or free', () => {
    expect(
      resolveRideWalletDebitMode({ paymentMethod: 'wallet', ridePaymentStatus: 'pending' }),
    ).toBe('debit_customer_now');
    expect(
      resolveRideWalletDebitMode({
        paymentMethod: 'wallet',
        rideSettlementStatus: 'held_by_admin',
        ridePaymentStatus: 'pending',
      }),
    ).toBe('release_from_hold');
    expect(
      resolveRideWalletDebitMode({ paymentMethod: 'wallet', ridePaymentStatus: 'paid' }),
    ).toBe('already_paid_online');
    expect(resolveRideWalletDebitMode({ paymentMethod: 'cash' })).toBe('cash_commission_due');
    expect(resolveRideWalletDebitMode({ paymentMethod: 'upi' })).toBe('already_paid_online');
  });
});
