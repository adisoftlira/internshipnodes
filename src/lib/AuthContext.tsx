import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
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
  error: string;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({
  configured: false,
  loading: false,
  user: null,
  profile: null,
  error: '',
  refreshProfile: async () => undefined,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(firebaseConfigured);
  const [error, setError] = useState('');

  async function refreshProfile() {
    if (!auth?.currentUser || !db || !functions) {
      setProfile(null);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const ensureProfile = httpsCallable(functions, 'ensureMyProfile');
      await ensureProfile();
      const snapshot = await getDoc(doc(db, 'users', auth.currentUser.uid));
      if (!snapshot.exists()) throw new Error('Your account profile is not ready. Sign out and try again shortly.');
      const nextProfile = { uid: snapshot.id, ...snapshot.data() } as UserProfile;
      setProfile(nextProfile);
      if (nextProfile.status !== 'active') setError('This account is not active. Contact the platform team for assistance.');
    } catch (cause) {
      setProfile(null);
      setError(cause instanceof Error ? cause.message : 'We could not load your account profile. Try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }
    return onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setProfile(null);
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
    // refreshProfile intentionally reads the current Firebase user from Auth.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo(() => ({ configured: firebaseConfigured, loading, user, profile, error, refreshProfile }), [loading, user, profile, error]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
