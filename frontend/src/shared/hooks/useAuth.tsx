import {
  useState,
  useEffect,
  useCallback,
  createContext,
  useContext,
  ReactNode,
  type Dispatch,
  type SetStateAction,
} from 'react';

import { authAPI } from '../services/api';
import { getVerificationTimings } from '../components/verification/verificationMeta';
import { User, type VerificationTimings } from '../types';
import {
  setAccessToken,
  clearTokens,
  hasSessionHint,
  markSession,
} from '../utils/tokenStorage';
import { getDeviceId } from '../utils/device';

interface AuthContextType {
  user: User | null;
  setUser: Dispatch<SetStateAction<User | null>>;
  loading: boolean;
  login: (data: any) => Promise<{
    requires_2fa?: boolean;
    email?: string;
    verification?: VerificationTimings | null;
    user?: User;
  }>;
  verify2FALogin: (email: string, code: string, remember?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  isAuthenticated: boolean;
  viewMode: 'Admin' | 'Operator';
  setViewMode: (mode: 'Admin' | 'Operator') => void;
}

const AuthContext = createContext<AuthContextType | undefined>(
  undefined
);

/**
 * Get the login route based on the application
 * currently being used.
 */
function getCurrentLoginPath() {
  if (window.location.pathname.startsWith('/desktop')) {
    return '/desktop/login';
  }

  return '/login';
}

export function AuthProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const [viewMode, setViewModeState] = useState<
    'Admin' | 'Operator'
  >(() => {
    return (
      (localStorage.getItem('viewMode') as
        | 'Admin'
        | 'Operator') || 'Operator'
    );
  });

  const setViewMode = (mode: 'Admin' | 'Operator') => {
    setViewModeState(mode);
    localStorage.setItem('viewMode', mode);
  };

  const logout = useCallback(async () => {
    try {
      await authAPI.logout();
    } catch (error) {
      console.error('Logout failed:', error);
    } finally {
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        try {
          const { unsubscribeFromPush } = await import('../services/pushNotifications');
          await unsubscribeFromPush();
        } catch {
          /* best-effort */
        }
      }

      clearTokens();

      setUser(null);
      setViewModeState('Operator');

      // IMPORTANT:
      // Preserve the application the user is currently using.
      window.location.href = getCurrentLoginPath();
    }
  }, []);

  useEffect(() => {
    /*
     * The refresh token is an HttpOnly cookie, so there is no client-side token
     * to inspect. We only attempt a silent refresh when a session hint says a
     * session may exist; otherwise (logged out / first visit) we skip the
     * network round trip entirely so public pages like login render instantly.
     * A missing/expired cookie still just means "not signed in" — no redirect.
     */
    if (!hasSessionHint()) {
      clearTokens();
      setUser(null);
      setLoading(false);
      return;
    }

    authAPI
      .refresh()
      .then((res) => {
        setAccessToken(res.data.access);
        markSession();
        return authAPI.getProfile();
      })
      .then((res) => {
        setUser(res.data);
        // If the user has already granted push permission in a previous session,
        // silently re-subscribe so the backend has a current endpoint.
        // This runs only on the PWA (service worker required) and only when
        // permission was already granted — no prompt shown.
        if (
          res.data.receive_notifications &&
          'serviceWorker' in navigator &&
          'PushManager' in window &&
          Notification.permission === 'granted'
        ) {
          import('../services/pushNotifications').then(({ subscribeToPush }) => {
            subscribeToPush().catch(() => {/* best-effort */});
          });
        }
      })
      .catch(() => {
        // No refresh cookie / expired cookie: there is no session to restore.
        // Do NOT call logout() here — it hard-navigates to login, which would
        // hijack public pages like /forgot-password mid-flow.
        clearTokens();
        setUser(null);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  const login = async (data: any) => {
    // If credentials are wrong, this throws.
    // The LoginPage will catch the error.
    const deviceId = await getDeviceId();
    const client = window.location.pathname.startsWith('/desktop') ? 'desktop' : 'pwa';
    const response = await authAPI.login({ ...data, device_id: deviceId, client });

    // FR-2F-007 — If 2FA is required, do NOT set tokens yet.
    // Return the flag so the Login page can show the VerificationCodeModal.
    if (response.data.requires_2fa) {
      return {
        requires_2fa: true,
        email: response.data.email,
        verification: getVerificationTimings(response.data),
      };
    }

    // FR-LG-002 — `remember` goes to the backend, which decides how long the
    // HttpOnly refresh cookie lives. Only the short-lived access token comes
    // back in the body and is kept in memory.
    setAccessToken(response.data.access);
    markSession();

    // Always start in Operator mode.
    setViewMode('Operator');

    // Prefer the user returned by login (saves a round trip). Fall back to a
    // profile fetch for compatibility if an older backend omits it.
    const nextUser = response.data.user ?? (await authAPI.getProfile()).data;
    setUser(nextUser);

    return { user: nextUser };
  };

  const verify2FALogin = async (email: string, code: string, remember?: boolean) => {
    const deviceId = await getDeviceId();
    const client = window.location.pathname.startsWith('/desktop') ? 'desktop' : 'pwa';
    const response = await authAPI.verify2FALogin(email, code, deviceId, remember, client);
    setAccessToken(response.data.access);
    markSession();
    setViewMode('Operator');
    // Prefer the user returned by verify (saves a round trip); fall back for older backends.
    const nextUser = response.data.user ?? (await authAPI.getProfile()).data;
    setUser(nextUser);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        loading,
        login,
        verify2FALogin,
        logout,
        isAuthenticated: !!user,
        viewMode,
        setViewMode,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      'useAuth must be used within AuthProvider'
    );
  }

  return context;
};