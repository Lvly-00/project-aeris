import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../shared/hooks/useAuth'; // Your hook path

// Layouts
import { AdminLayout } from './components/Layout/AdminLayout';
import { TanodLayout } from './components/Layout/TanodLayout';
import { PwaShellSkeleton } from './components/Layout/PwaShellSkeleton';
import { PwaLoginSkeleton } from './components/Layout/PwaLoginSkeleton';

// Pages
import DashboardPage from './pages/admin/DashboardPage';
import IncidentsPage from './pages/admin/IncidentPage';
import IncidentDetailPage from './pages/admin/IncidentDetailPage';

import HistoryPage from './pages/admin/HistoryPage';
import DispatchPage from './pages/tanod/DispatchPage';
import DispatchDetailsPage from './pages/tanod/DispatchDetailsPage';
import DispatchHistoryPage from './pages/tanod/DispatchHistoryPage';
import LoginPage from './pages/LoginPage';
import ProfilePage from './pages/ProfilePage';

/**
 * Route-aware placeholder while the persisted session is being restored.
 * The login route (including ?expired=1 after a "remember me" session times
 * out) must show the shape of the login screen, never the dashboard shell.
 */
function AuthLoadingFallback() {
    const { pathname } = useLocation();
    return pathname.replace(/\/+$/, '') === '/login'
        ? <PwaLoginSkeleton />
        : <PwaShellSkeleton />;
}

/**
 * Guard that checks if user is authenticated and matches the required role.
 * Role is typically a string on your User type (e.g. user.role)
 */
function RoleGuard({ children, allowedRoles }: { children: React.ReactNode; allowedRoles: string[] }) {
    const { user, isAuthenticated, loading } = useAuth();

    if (loading) return <AuthLoadingFallback />;

    if (!isAuthenticated) {
        return <Navigate to="/login" replace />;
    }

    // Normalize role check (handling case sensitivity)
    const currentRole = user?.role?.toLowerCase();
    const isAdminRole = currentRole === 'cctv chief' || currentRole === 'cctv operator';

    if (!currentRole || !allowedRoles.includes(currentRole)) {
        // If they are in the wrong area, push them to their correct home
        return <Navigate to={isAdminRole ? "/admin" : "/tanod"} replace />;
    }

    return <>{children}</>;
}

export default function PwaRouter() {
    const { isAuthenticated, user, loading } = useAuth();
    const { pathname } = useLocation();

    // Don't block the login screen on session-restore: render the form
    // immediately and let a successful restore redirect away once it resolves.
    if (loading && pathname.replace(/\/+$/, '') !== '/login') {
        return <AuthLoadingFallback />;
    }

    const userRole = user?.role?.toLowerCase();
    const isAdminRole = userRole === 'cctv chief' || userRole === 'cctv operator';

    return (
        <Routes>
            {/* Public Login Route */}
            <Route
                path="login"
                element={
                    isAuthenticated ? (
                        <Navigate to={isAdminRole ? "/admin" : "/tanod"} replace />
                    ) : (
                        <LoginPage />
                    )
                }
            />

            {/* Admin Application Section */}
            <Route
                path="admin"
                element={
                    <RoleGuard allowedRoles={["cctv chief", "cctv operator"]}>
                        <AdminLayout />
                    </RoleGuard>
                }
            >
                <Route index element={<Navigate to="dashboard" replace />} />
                <Route path="dashboard" element={<DashboardPage />} />
                <Route path="incidents" element={<IncidentsPage />} />
                <Route path="incidents/:id" element={<IncidentDetailPage />} />

                <Route path="history" element={<HistoryPage />} />
                <Route path="profile" element={<ProfilePage />} />
            </Route>

            {/* Tanod Application Section */}
            <Route
                path="tanod"
                element={
                    <RoleGuard allowedRoles={["barangay tanod"]}>
                        <TanodLayout />
                    </RoleGuard>
                }
            >
                <Route index element={<Navigate to="messages" replace />} />
                <Route path="messages" element={<DispatchPage />} />
                {/* <Route path="messages/:id" element={<DispatchDetailsPage />} /> */}
                <Route path="messages/:id" element={<DispatchDetailsPage />} />
                <Route path="history" element={<DispatchHistoryPage />} />
                <Route path="profile" element={<ProfilePage />} />
            </Route>

            {/* Root Redirection Logic */}
            <Route
                path="/"
                element={
                    <Navigate
                        to={!isAuthenticated ? "login" : (isAdminRole ? "admin" : "tanod")}
                        replace
                    />
                }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}