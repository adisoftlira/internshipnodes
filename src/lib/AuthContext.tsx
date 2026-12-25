import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { callApi } from './api';
import { supabase, supabaseConfigured } from './supabase';
import { clearPrivateOfflineData } from './offlineDb';

export type AccountRole = 'student' | 'hostSupervisor' | 'universityCoordinator' | 'institutionAdmin' | 'platformAdmin';
export type AccountStatus = 'active' | 'suspended' | 'pending' | 'rejected';
export type UserProfile = {
  uid: string;
  supabaseUid?: string;
  displayName?: string;
  email?: string;
  phone?: string;
  town?: string;
  region?: string;
  position?: string;
  contactEmail?: string;
  organizationName?: string;
  organizationType?: string;
  organizationAddress?: string;
  organizationDescription?: string;
  organizationWebsite?: string;
  organizationOfficialPhone?: string;
  organizationRegistrationNumber?: string;
  internsPerCycle?: string;
  namedSupervisorsAvailable?: string;
  placementAreas?: string;
  institutionName?: string;
  institutionType?: string;
  institutionAddress?: string;
  department?: string;
  institutionWebsite?: string;
  officialInstitutionalEmail?: string;
  accreditationDetails?: string;
  facultiesParticipating?: string;
  studentsExpectedOnPlacement?: string;
  course?: string;
  studyYear?: string;
  graduationYear?: string;
  skillsAndInterests?: string;
  preferredInternshipField?: string;
  preferredInternshipLocation?: string;
  biography?: string;
  education?: string;
  experience?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
  githubUrl?: string;
  profilePictureUrl?: string | null;
  directoryVisible?: boolean;
  directoryVisibility?: Record<string, boolean>;
  requestedRole?: AccountRole;
  termsAccepted?: boolean;
  privacyAccepted?: boolean;
  institutionId?: string;
  organizationId?: string;
  protectedAdmin?: boolean;
  role: AccountRole;
  status: AccountStatus;
  profileRevision?: number;
  createdAt?: string | null;
};

type AuthState = {
  configured: boolean;
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  error: string;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({
  configured: false,
  loading: false,
  user: null,
  profile: null,
  error: '',
  refreshProfile: async () => undefined,
  signOut: async () => undefined,
});

type WhoAmI = { user: { id: string; email: string }; profile: UserProfile };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(!supabaseConfigured);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const profileRequest = useRef<Promise<WhoAmI> | null>(null);
  const lastProfileRefresh = useRef(0);
  const previousUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setSessionLoaded(true);
      setLoading(false);
      return;
    }
    let mounted = true;
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT' && previousUserId.current) void clearPrivateOfflineData(previousUserId.current);
      previousUserId.current = nextSession?.user?.id ?? null;
      setSession(nextSession);
      setProfile(null);
      setError('');
      setLoading(Boolean(nextSession));
    });
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!mounted) return;
      if (sessionError) setError('We could not keep you signed in. Please sign in again.');
      setSession(data.session);
      previousUserId.current = data.session?.user?.id ?? null;
      setSessionLoaded(true);
    }).catch(() => {
      if (!mounted) return;
      setSession(null);
      setSessionLoaded(true);
      setLoading(false);
      setError('We could not keep you signed in. Please sign in again.');
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const refreshProfile = useCallback(async () => {
    const { data, error: sessionError } = await supabase?.auth.getSession() ?? { data: { session: null }, error: null };
    if (sessionError) throw sessionError;
    const token = data.session?.access_token;
    if (!token) {
      setProfile(null);
      return;
    }
    if (!profileRequest.current) profileRequest.current = callApi<WhoAmI>('whoAmI', {}, token).finally(() => { profileRequest.current = null; });
    const result = await profileRequest.current;
    lastProfileRefresh.current = Date.now();
    setProfile(result.profile);
    setError(statusMessage(result.profile.status));
  }, []);

  useEffect(() => {
    if (!session?.access_token) return;
    const handleFocus = () => {
      if (Date.now() - lastProfileRefresh.current < 30_000) return;
      void refreshProfile().catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : 'Your account permissions could not be refreshed.');
      });
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refreshProfile, session?.access_token]);

  useEffect(() => {
    const current = ++sequence.current;
    if (!sessionLoaded) return;
    if (!session?.access_token) {
      setProfile(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    if (!profileRequest.current) profileRequest.current = callApi<WhoAmI>('whoAmI', {}, session.access_token).finally(() => { profileRequest.current = null; });
    const request = profileRequest.current;
    void request.then((result) => {
      if (!active || current !== sequence.current) return;
      lastProfileRefresh.current = Date.now();
      setProfile(result.profile);
      if (result.profile.status !== 'active') setError(statusMessage(result.profile.status));
    }).catch((cause: unknown) => {
      if (!active || current !== sequence.current) return;
      setProfile(null);
      const status = typeof cause === 'object' && cause && 'status' in cause ? Number(cause.status) : 0;
      setError(status === 401 || status === 403
        ? 'This account is not linked to an active InternshipNode profile. Contact the platform team for help.'
        : cause instanceof Error ? cause.message : 'Your account profile could not be loaded. Try again.');
    }).finally(() => {
      if (active && current === sequence.current) setLoading(false);
    });
    return () => { active = false; };
  }, [session?.access_token, sessionLoaded]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    const departingUserId = session?.user?.id;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      setError('Sign out failed. Please try again.');
      throw new Error('Sign out failed. Please try again.');
    }
    if (departingUserId) await clearPrivateOfflineData(departingUserId);
    setSession(null);
    setProfile(null);
    setError('');
  }, [session?.user?.id]);

  const value = useMemo(() => ({
    configured: supabaseConfigured,
    loading: loading || !sessionLoaded,
    user: session?.user ?? null,
    profile,
    error,
    refreshProfile,
    signOut,
  }), [loading, sessionLoaded, session, profile, error, refreshProfile, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

function statusMessage(status: AccountStatus) {
  if (status === 'pending') return 'Your registration is awaiting administrator review.';
  if (status === 'rejected') return 'Your registration was not approved. Contact the platform team for assistance.';
  if (status === 'suspended') return 'This account is suspended. Contact the platform team for assistance.';
  return '';
}
