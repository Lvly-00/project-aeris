import { AuthProvider, useAuth } from './shared/hooks/useAuth';
import { Notifications } from '@mantine/notifications';
import AppRouter  from './router';
import { useWebSocket } from './shared/hooks/useWebSocket';
import { ErrorBoundary } from '../src/desktop/components/common/ErrorBoundary';
import AgreementModal from './shared/components/AgreementModal';
import PushPermissionPrompt from './shared/components/PushPermissionPrompt';
import OfflineOverlay from './shared/components/OfflineOverlay';
import { authAPI } from './shared/services/api';
import DesktopTitleBar from './desktop/components/TitleBar/DesktopTitleBar';

function WebSocketInit() {
  const { isAuthenticated } = useAuth();
  useWebSocket(isAuthenticated);
  return null;
}

function AgreementGate() {
  const { user, setUser, logout } = useAuth();
  const needsAgreement = !!user && !user.agreement_accepted;

  const handleAgree = async () => {
    const res = await authAPI.acceptAgreement();
    setUser(res.data);
  };

  return (
    <AgreementModal
      opened={needsAgreement}
      onAgree={handleAgree}
      onDecline={() => {
        logout();
      }}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <DesktopTitleBar />
        <WebSocketInit />
        <AgreementGate />
        <PushPermissionPrompt />
        <AppRouter />
        {/* Toast host for every notifications.show() call — incident alerts
            over the WebSocket, action confirmations and errors. Without this
            mounted, the calls are queued and never displayed. */}
        <Notifications position="top-right" limit={4} />
        {/* Offline overlay — covers the full screen on any page when the
            device loses network. Sits outside the router so it is always
            reachable regardless of the current route. */}
        <OfflineOverlay />
      </AuthProvider>
    </ErrorBoundary>
  );
}
