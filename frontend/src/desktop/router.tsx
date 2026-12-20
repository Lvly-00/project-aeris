import { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../shared/hooks/useAuth';
import { LoadingOverlay } from '@mantine/core';
import { clearTokens } from '../shared/utils/tokenStorage';

// Layouts & Guards
import DesktopLayout from './components/Layout/DesktopLayout';
import { SudoProtectedRoute } from './components/common/SudoProtectedRoute';
import { DesktopLoginSkeleton } from './components/common/DesktopLoginSkeleton';

// Pages
import LoginPage from './pages/LoginPage';
import UnauthorizedPage from './pages/Errors/UnauthorizedPage';

import CameraMonitoringPage from './pages/CameraMonitoringPage';
import AuditLogPage from './pages/AuditLogPage';
import AccountCreationPage from './pages/AccountCreationPage';
import ProfilePage from './pages/ProfilePage';
import SettingsPage from './pages/SettingsPage';

/**
 * Route-aware placeholder while the persisted session is being restored.
 * The login route (including ?expired=1 after a "remember me" session times
 * out) shows a login-shaped card instead of a bare loading overlay.
 */
function AuthLoadingFallback() {
  const { pathname } = useLocation();
  return pathname.replace(/\/+$/, '') === '/login'
    ? <DesktopLoginSkeleton />
    : (
      <LoadingOverlay
        visible
        zIndex={1000}
        overlayProps={{ blur: 2 }}
      />
    );
}

/**
 * Basic Authentication Guard
 *
 * Ensures the user is authenticated before
 * accessing private Desktop routes.
 */
function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return <AuthLoadingFallback />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/desktop/login" replace />;
  }

  return <>{children}</>;
}

function DesktopRoleBlockedRedirect() {
  const { setUser } = useAuth();

  useEffect(() => {
    clearTokens();
    setUser(null);
  }, [setUser]);

  return <Navigate to="/desktop/login?blocked=role" replace />;
}

export default function DesktopRouter() {
  const { isAuthenticated, loading, user } = useAuth();
  const { pathname } = useLocation();

  // Don't block the login screen on session-restore: render the form
  // immediately and let a successful restore redirect away once it resolves.
  if (loading && pathname.replace(/\/+$/, '') !== '/desktop/login') {
    return <AuthLoadingFallback />;
  }

  // Barangay Tanod and CCTV Operator accounts use the mobile app only.
  // Only CCTV Chief accounts may access the desktop app.
  // This also catches a persisted non-chief session when the desktop app reopens.
  if (isAuthenticated && user?.role !== 'CCTV Chief') {
    return <DesktopRoleBlockedRedirect />;
  }

  return (
    <Routes>
      {/* =========================================
          PUBLIC / AUTH ROUTES
         ========================================= */}

      <Route
        path="login"
        element={
          isAuthenticated ? (
            <Navigate to="/desktop/cameras" replace />
          ) : (
            <LoginPage />
          )
        }
      />

      <Route
        path="unauthorized"
        element={<UnauthorizedPage />}
      />

      {/* =========================================
          PRIVATE DESKTOP APPLICATION
         ========================================= */}

      <Route
        element={
          <AuthGuard>
            <DesktopLayout />
          </AuthGuard>
        }
      >
        {/* Default Desktop Page */}
        <Route
          index
          element={<Navigate to="cameras" replace />}
        />

        {/* =========================================
            DESKTOP OPERATIONAL ROUTES
           ========================================= */}

        <Route
          path="cameras"
          element={<CameraMonitoringPage />}
        />

        {/* =========================================
            ADMIN-ONLY ROUTES
           ========================================= */}

        <Route
          path="accounts"
          element={
            <SudoProtectedRoute>
              <AccountCreationPage />
            </SudoProtectedRoute>
          }
        />

        <Route
          path="audit"
          element={
            <SudoProtectedRoute>
              <AuditLogPage />
            </SudoProtectedRoute>
          }
        />

        <Route
          path="settings"
          element={
            <SudoProtectedRoute>
              <SettingsPage />
            </SudoProtectedRoute>
          }
        />

        <Route
          path="profile"
          element={
            <SudoProtectedRoute>
              <ProfilePage />
            </SudoProtectedRoute>
          }
        />
      </Route>

      {/* =========================================
          DESKTOP FALLBACK
         ========================================= */}

      <Route
        path="*"
        element={<Navigate to="/desktop" replace />}
      />
    </Routes>
  );
}