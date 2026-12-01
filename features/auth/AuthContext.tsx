// ==============================================================================
// Resonira CRM: Authentication & Role Management Context
// Strictly authenticates via Supabase Auth JWT (no hardcoded credentials).
// ==============================================================================

import React, { createContext, useContext, useState, useEffect } from 'react';
import { Profile, UserRole } from '@/lib/supabase/types';
import { supabase, isConfigured } from '@/lib/supabase/client';

interface AuthContextType {
  user: any | null;
  profile: Profile | null;
  role: UserRole;
  isAdmin: boolean;
  isAgent: boolean;
  isLoading: boolean;
  signIn: (email: string, password?: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  role: 'agent',
  isAdmin: false,
  isAgent: true,
  isLoading: true,
  signIn: async () => ({}),
  signOut: async () => {},
});

async function loadUserProfile(userId: string, email?: string): Promise<Profile> {
  const { data: userProfile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (userProfile) {
    return userProfile as Profile;
  }

  return {
    id: userId,
    email: email || '',
    full_name: email ? email.split('@')[0] : 'Agent',
    role: 'agent',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<any | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    async function checkSession() {
      try {
        if (isConfigured) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.user) {
            setUser(session.user);
            const loaded = await loadUserProfile(session.user.id, session.user.email);
            setProfile(loaded);
          }
        }
      } catch (err) {
        console.warn('Auth session check notice:', err);
      } finally {
        setIsLoading(false);
      }
    }

    checkSession();

    if (isConfigured) {
      const { data: authListener } = supabase.auth.onAuthStateChange(async (_event, session) => {
        if (session?.user) {
          setUser(session.user);
          const loaded = await loadUserProfile(session.user.id, session.user.email);
          setProfile(loaded);
        } else {
          setUser(null);
          setProfile(null);
        }
      });
      return () => {
        authListener.subscription.unsubscribe();
      };
    }
  }, []);

  const signIn = async (email: string, password = '') => {
    if (!isConfigured) {
      return { error: 'Supabase is not configured. Check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.' };
    }

    setIsLoading(true);
    const cleanEmail = email.trim().toLowerCase();

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error || !data?.user) {
        return { error: error?.message || 'Invalid email or password' };
      }

      setUser(data.user);
      const loaded = await loadUserProfile(data.user.id, data.user.email);
      setProfile(loaded);
      return {};
    } catch (err: any) {
      return { error: err?.message || 'Login failed' };
    } finally {
      setIsLoading(false);
    }
  };

  const signOut = async () => {
    if (isConfigured) {
      try {
        await supabase.auth.signOut();
      } catch {}
    }
    setUser(null);
    setProfile(null);
  };

  const role: UserRole = profile?.role || 'agent';
  const isAdmin = role === 'admin';
  const isAgent = role === 'agent';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role,
        isAdmin,
        isAgent,
        isLoading,
        signIn,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
