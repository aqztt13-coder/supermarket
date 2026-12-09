import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type {
  AuthSessionResponse,
  AuthStatusResponse,
  StoreSettings,
  UserProfile,
} from '../../shared/types/domain';
import type { InitialAdminSetupInput, LoginInput } from '../../shared/validation/auth.schema';
import { apiRequest, setAuthToken } from '../api/httpClient';

interface AuthContextValue {
  bootstrapping: boolean;
  bootstrapError: string | null;
  status: AuthStatusResponse | null;
  user: UserProfile | null;
  store: StoreSettings | null;
  pendingRecoveryKey: string | null;
  clearPendingRecoveryKey: () => void;
  refreshStatus: () => Promise<void>;
  refreshMe: () => Promise<void>;
  setupInitialAdmin: (input: InitialAdminSetupInput) => Promise<void>;
  login: (input: LoginInput) => Promise<void>;
  logout: () => Promise<void>;
  updateLocalStore: (store: StoreSettings) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [store, setStore] = useState<StoreSettings | null>(null);
  const [pendingRecoveryKey, setPendingRecoveryKey] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    setBootstrapping(true);
    setBootstrapError(null);
    try {
      const nextStatus = await apiRequest<AuthStatusResponse>('/api/auth/status');
      setStatus(nextStatus);
    } catch (error) {
      setBootstrapError(
        error instanceof Error ? error.message : 'تعذر تحميل حالة الخادم المحلي.'
      );
    } finally {
      setBootstrapping(false);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: UserProfile; store: StoreSettings }>('/api/auth/me');
      setUser(data.user);
      setStore(data.store);
    } catch {
      // Session invalidation handled on next user action
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const applySession = useCallback((session: AuthSessionResponse) => {
    setAuthToken(session.token);
    setUser(session.user);
    setStore(session.store);
    if (session.recoveryKey) {
      setPendingRecoveryKey(session.recoveryKey);
    }
    setStatus((prev) => ({
      needsInitialSetup: false,
      storeName: session.store.storeName,
      databaseReady: true,
      driverName: prev?.driverName ?? 'node-sqlite',
    }));
  }, []);

  const setupInitialAdmin = useCallback(
    async (input: InitialAdminSetupInput) => {
      const session = await apiRequest<AuthSessionResponse>('/api/auth/setup', {
        method: 'POST',
        body: input,
      });
      applySession(session);
    },
    [applySession]
  );

  const login = useCallback(
    async (input: LoginInput) => {
      const session = await apiRequest<AuthSessionResponse>('/api/auth/login', {
        method: 'POST',
        body: input,
      });
      applySession(session);
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Proceed with local sign-out even if server session already expired
    } finally {
      setAuthToken(null);
      setUser(null);
      setPendingRecoveryKey(null);
    }
  }, []);

  const updateLocalStore = useCallback((updated: StoreSettings) => {
    setStore(updated);
    setStatus((prev) => (prev ? { ...prev, storeName: updated.storeName } : prev));
  }, []);

  const clearPendingRecoveryKey = useCallback(() => {
    setPendingRecoveryKey(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        bootstrapping,
        bootstrapError,
        status,
        user,
        store,
        pendingRecoveryKey,
        clearPendingRecoveryKey,
        refreshStatus,
        refreshMe,
        setupInitialAdmin,
        login,
        logout,
        updateLocalStore,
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
