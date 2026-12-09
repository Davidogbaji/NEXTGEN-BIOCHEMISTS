import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase, supabaseConfigError } from '../lib/supabase';
import type { Profile, UserRole } from '../types/database';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  role: UserRole | null;
  loading: boolean;
  configured: boolean;
  configError: string | null;
  profileError: string | null;
  signIn: (
    email: string,
    password: string,
  ) => Promise<{ error: string | null; role?: UserRole | null; profileError?: string | null }>;
  signUp: (params: {
    email: string;
    password: string;
    fullName: string;
    studentCode?: string;
  }) => Promise<{ error: string | null; needsEmailVerification?: boolean }>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(
    async (authUser: User): Promise<{ profile: Profile | null; error: string | null }> => {
      setProfileError(null);
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .maybeSingle();

      if (error) {
        console.error('Error loading user profile:', error);
        setProfile(null);
        setProfileError(error.message);
        return { profile: null, error: error.message };
      }

      if (data) {
        const loaded = data as Profile;
        setProfile(loaded);
        return { profile: loaded, error: null };
      }

      // Self-heal missing profile row (e.g. if user registered before SQL triggers were installed)
      const fallbackName =
        String(authUser.user_metadata?.full_name ?? '').trim() ||
        (authUser.email ? authUser.email.split('@')[0] : 'Student');
      const rawCode = String(authUser.user_metadata?.student_code ?? '').trim();

      const { data: created, error: createErr } = await supabase
        .from('profiles')
        .insert({
          id: authUser.id,
          email: authUser.email ?? `${authUser.id}@nextgenbiochemists.local`,
          full_name: fallbackName,
          role: 'student',
          student_code: rawCode || null,
        })
        .select('*')
        .single();

      if (createErr) {
        console.error('Failed to auto-create profile:', createErr);
        const msg = `Profile row missing and auto-creation failed (${createErr.message}). Please ensure migrations 0001–0003 have been run in Supabase SQL Editor.`;
        setProfile(null);
        setProfileError(msg);
        return { profile: null, error: msg };
      }

      const createdProfile = created as Profile;
      setProfile(createdProfile);
      return { profile: createdProfile, error: null };
    },
    [],
  );

  const refreshProfile = useCallback(async () => {
    if (user) {
      await fetchProfile(user);
    }
  }, [fetchProfile, user]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        setUser(data.session?.user ?? null);
        if (data.session?.user) {
          await fetchProfile(data.session.user);
        }
      })
      .catch((err) => {
        console.error('Error restoring session:', err);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        setLoading(true);
        fetchProfile(nextSession.user).finally(() => {
          if (mounted) setLoading(false);
        });
      } else {
        setProfile(null);
        setProfileError(null);
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) {
      return { error: error.message, role: null, profileError: null };
    }
    if (!data.user) {
      return { error: null, role: null, profileError: null };
    }
    const { profile: loadedProfile, error: profErr } = await fetchProfile(data.user);
    return { error: null, role: loadedProfile?.role ?? null, profileError: profErr };
  };

  const signUp = async (params: {
    email: string;
    password: string;
    fullName: string;
    studentCode?: string;
  }) => {
    const { data, error } = await supabase.auth.signUp({
      email: params.email.trim().toLowerCase(),
      password: params.password,
      options: {
        data: {
          full_name: params.fullName.trim(),
          student_code: params.studentCode?.trim() || null,
        },
      },
    });
    if (error) {
      return { error: error.message };
    }
    return {
      error: null,
      needsEmailVerification: !data.session,
    };
  };

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/login`,
    });
    return { error: error ? error.message : null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setProfileError(null);
    setSession(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        role: profile?.role ?? null,
        loading,
        configured: isSupabaseConfigured,
        configError: supabaseConfigError,
        profileError,
        signIn,
        signUp,
        resetPassword,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
