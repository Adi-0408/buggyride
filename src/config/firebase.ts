import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyCy_Pw7P-nB2cpWkKV1IGmHoR9bB-AMtAo',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'buggi-c7fa3.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'buggi-c7fa3',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'buggi-c7fa3.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '772483888756',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:772483888756:web:d5b782f5fd1b94ddcc4321',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-KMJX49HWZY',
};

export const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

/**
 * Canonical Firestore collection & subcollection names matched directly
 * against package:buggi_ride (lib/core/constants/firestore_collections.dart).
 */
export const COLLECTIONS = {
  users: 'users',
  drivers: 'drivers',
  vehicles: 'vehicles',
  rides: 'rides',
  rideRequests: 'rideRequests',
  driverLocations: 'driverLocations',
  payments: 'payments',
  wallets: 'wallets',
  passengerWallets: 'passengerWallets',
  driverWallets: 'driverWallets',
  adminWallet: 'adminWallet',
  transactions: 'transactions',
  walletTransactions: 'walletTransactions',
  ridePayments: 'ridePayments',
  adminSettlement: 'adminSettlement',
  withdrawalRequests: 'withdrawalRequests',
  refundRequests: 'refundRequests',
  ratings: 'ratings',
  notifications: 'notifications',
  supportTickets: 'supportTickets',
  sosAlerts: 'sosAlerts',
  promoCodes: 'promoCodes',
  fareSettings: 'fareSettings',
  appSettings: 'appSettings',
  auditLogs: 'auditLogs',
  // Subcollections under supportTickets/{ticketId}
  messagesSub: 'messages',
  internalNotesSub: 'internalNotes',
} as const;

export const APP_SETTINGS_PRIMARY_DOC = 'general';
export const APP_SETTINGS_FALLBACK_DOC = 'global';
export const ADMIN_ESCROW_DOC = 'escrow';
export const DEFAULT_COMMISSION_PERCENT = 5.0;
export const DEFAULT_MIN_WALLET_BUFFER_INR = 15;
export const GPS_STALE_THRESHOLD_MS = 2 * 60 * 1000;
