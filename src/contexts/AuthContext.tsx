import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, COLLECTIONS, db } from '../config/firebase';
import { mapUser } from '../utils/converters';
import type { UserDoc, UserRole } from '../types/schema';

interface AuthContextValue {
  user: User | null;
  profile: UserDoc | null;
  role: Extract<UserRole, 'admin' | 'support'> | null;
  isAdmin: boolean;
  isSupport: boolean;
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  logOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function friendlyAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many failed sign-in attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This staff account has been disabled in Firebase Authentication.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication.';
    default:
      if (err instanceof Error && err.message) return err.message;
      return 'Unable to sign in. Please verify your credentials.';
  }
}

async function resolveStaffAccess(firebaseUser: User): Promise<{
  allowed: boolean;
  role: Extract<UserRole, 'admin' | 'support'> | null;
  profile: UserDoc | null;
  reason?: string;
}> {
  let claimAdmin = false;
  let claimStaff = false;

  try {
    const token = await firebaseUser.getIdTokenResult();
    claimAdmin = token.claims.admin === true;
    claimStaff = token.claims.staff === true;
  } catch {
    // Continue and verify via Firestore users/{uid}
  }

  let profile: UserDoc | null = null;
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.users, firebaseUser.uid));
    if (snap.exists()) {
      profile = mapUser(snap.id, snap.data() as Record<string, unknown>);
    }
  } catch (err) {
    if (!claimAdmin && !claimStaff) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'permission-denied') {
        return {
          allowed: false,
          role: null,
          profile: null,
          reason:
            'Permission denied reading users/{uid}. Confirm this account has admin/support privileges in Firestore or custom claims.',
        };
      }
      return {
        allowed: false,
        role: null,
        profile: null,
        reason: 'Could not verify your staff role from Firestore. Please retry.',
      };
    }
  }

  if (profile?.isSuspended) {
    return {
      allowed: false,
      role: null,
      profile: null,
      reason: `This account is suspended${profile.suspensionReason ? `: ${profile.suspensionReason}` : '.'}`,
    };
  }

  if (claimAdmin || profile?.role === 'admin') {
    return { allowed: true, role: 'admin', profile };
  }
  if (claimStaff || profile?.role === 'support') {
    return { allowed: true, role: 'support', profile };
  }

  return {
    allowed: false,
    role: null,
    profile: null,
    reason: `Access denied. Only "admin" or "support" staff accounts may access BuggyRide Command Center (detected role: "${profile?.role ?? 'none'}").`,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserDoc | null>(null);
  const [role, setRole] = useState<Extract<UserRole, 'admin' | 'support'> | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        if (!cancelled) {
          setUser(null);
          setProfile(null);
          setRole(null);
          setLoading(false);
        }
        return;
      }

      const check = await resolveStaffAccess(firebaseUser);
      if (cancelled) return;

      if (!check.allowed) {
        setAuthError(check.reason ?? 'Access denied.');
        setUser(null);
        setProfile(null);
        setRole(null);
        setLoading(false);
        await signOut(auth).catch(() => {});
        return;
      }

      setAuthError(null);
      setUser(firebaseUser);
      setProfile(check.profile);
      setRole(check.role);
      setLoading(false);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      const check = await resolveStaffAccess(cred.user);
      if (!check.allowed) {
        await signOut(auth).catch(() => {});
        const msg = check.reason ?? 'Access denied.';
        setAuthError(msg);
        setLoading(false);
        throw new Error(msg);
      }
      setUser(cred.user);
      setProfile(check.profile);
      setRole(check.role);
      setLoading(false);
    } catch (err) {
      const msg = friendlyAuthError(err);
      setAuthError(msg);
      setLoading(false);
      throw new Error(msg);
    }
  }, []);

  const logOut = useCallback(async () => {
    await signOut(auth);
    setUser(null);
    setProfile(null);
    setRole(null);
    setAuthError(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      role,
      isAdmin: role === 'admin',
      isSupport: role === 'support',
      loading,
      authError,
      clearAuthError,
      signIn,
      logOut,
    }),
    [user, profile, role, loading, authError, clearAuthError, signIn, logOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
