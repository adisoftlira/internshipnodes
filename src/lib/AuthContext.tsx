import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onIdTokenChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, firebaseConfigured, functions } from './firebase';

export type AccountRole = 'student' | 'hostSupervisor' | 'universityCoordinator' | 'platformAdmin';
export type AccountStatus = 'active' | 'suspended' | 'pending';
export type UserProfile = {
  uid: string;
  displayName?: string;
  email?: string;
  institutionId?: string;
  organizationId?: string;
  role: AccountRole;
  status: AccountStatus;
  createdAt?: unknown;
};

type AuthState = {
  configured: boolean;
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  error: string;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({
  configured: false,
  loading: false,
  user: null,
  profile: null,
  isAdmin: false,
  error: '',
  refreshProfile: async () => undefined,
});

function hasAdminClaim(value: unknown): boolean {
  return value === true;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(firebaseConfigured);
  const [error, setError] = useState('');

  const refreshProfile = useCallback(async () => {
    const currentUser = auth?.currentUser;
    if (!currentUser || !db || !functions) {
      setProfile(null);
      setIsAdmin(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const tokenResult = await currentUser.getIdTokenResult();
      const adminClaim = hasAdminClaim(tokenResult.claims.admin);
      const ensureProfile = httpsCallable(functions, 'ensureMyProfile');
      await ensureProfile();
      const snapshot = await getDoc(doc(db, 'users', currentUser.uid));
      if (!snapshot.exists()) throw new Error('Your account profile is not ready. Sign out and try again shortly.');
      const nextProfile = { uid: snapshot.id, ...snapshot.data() } as UserProfile;
      setProfile(nextProfile);
      setIsAdmin(adminClaim && nextProfile.role === 'platformAdmin' && nextProfile.status === 'active');
      if (nextProfile.status !== 'active') setError('This account is not active. Contact the platform team for assistance.');
    } catch (cause) {
      setProfile(null);
      setIsAdmin(false);
      setError(cause instanceof Error ? cause.message : 'We could not load your account profile. Try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }
    return onIdTokenChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setProfile(null);
      setIsAdmin(false);
      setError('');
      if (!nextUser) {
        setLoading(false);
        return;
      }
      if (!nextUser.emailVerified) {
        setLoading(false);
        setError('Verify your email address before accessing account features.');
        return;
      }
      await refreshProfile();
    });
  }, [refreshProfile]);

  const value = useMemo(() => ({ configured: firebaseConfigured, loading, user, profile, isAdmin, error, refreshProfile }), [loading, user, profile, isAdmin, error, refreshProfile]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
