import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, setMemoryToken } from '../lib/api.ts';
import type { UserProfile } from '../types/library.ts';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  adminInitialized: boolean;
  requiresPasscode: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    studentId: string;
    department: string;
    collegeName: string;
  }) => Promise<UserProfile>;
  bootstrapAdmin: (payload: {
    fullName: string;
    email: string;
    password: string;
    department?: string;
    collegeName?: string;
    passcode?: string;
  }) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setUserDirect: (user: UserProfile) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [adminInitialized, setAdminInitialized] = useState(true);
  const [requiresPasscode, setRequiresPasscode] = useState(false);

  const hydrate = useCallback(async () => {
    try {
      const status = await api.authStatus();
      setAdminInitialized(status.adminInitialized);
      setRequiresPasscode(status.requiresPasscode);
    } catch {
      // ignore status error
    }

    try {
      const { user: currentUser } = await api.me();
      setUser(currentUser);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login({ email, password });
    setMemoryToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      password: string;
      studentId: string;
      department: string;
      collegeName: string;
    }) => {
      const res = await api.register(payload);
      setMemoryToken(res.token);
      setUser(res.user);
      return res.user;
    },
    []
  );

  const bootstrapAdmin = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      password: string;
      department?: string;
      collegeName?: string;
      passcode?: string;
    }) => {
      const res = await api.bootstrapAdmin(payload);
      setMemoryToken(res.token);
      setUser(res.user);
      setAdminInitialized(true);
      return res.user;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setMemoryToken(null);
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const { user: currentUser } = await api.me();
    setUser(currentUser);
  }, []);

  const setUserDirect = useCallback((next: UserProfile) => {
    setUser(next);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        adminInitialized,
        requiresPasscode,
        login,
        register,
        bootstrapAdmin,
        logout,
        refreshUser,
        setUserDirect,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
