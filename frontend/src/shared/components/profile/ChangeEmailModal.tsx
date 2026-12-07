import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Envelope } from '@boxicons/react';
import {
  Box,
  Button,
  Group,
  Modal,
  Stack,
  Text,
  ThemeIcon,
  rem,
} from '@mantine/core';

import { authAPI } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import VerificationCodeModal from '../VerificationCodeModal';
import { AppModal } from '../modals/AppModal';
import { ModalHeader } from '../modals/ModalHeader';
import { ModalFooter } from '../modals/ModalFooter';
import { ChangeEmailFields } from './changeEmail/ChangeEmailFields';
import { FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../../theme/formFieldStyles';

interface ChangeEmailModalProps {
  opened: boolean;
  onClose: () => void;
  currentEmail: string;
  onEmailChanged?: () => void;
}

/**
 * Two steps in one flow: verify the current inbox, then collect the new
 * address. The form lives in ./changeEmail, the code step is shared.
 */
export default function ChangeEmailModal({
  opened,
  onClose,
  currentEmail,
  onEmailChanged,
}: ChangeEmailModalProps) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [verified, setVerified] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [successOpened, setSuccessOpened] = useState(false);

  useEffect(() => {
    if (opened) {
      setVerified(false);
      setNewEmail('');
      setPassword('');
      setErrors({});
      setSuccessOpened(false);
    }
  }, [opened]);

  const handleClose = () => {
    setVerified(false);
    setNewEmail('');
    setPassword('');
    setErrors({});
    onClose();
  };

  const handleLogoutAndRedirect = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const handleConfirm = async () => {
    setErrors({});
    if (!newEmail) {
      setErrors({ new_email: 'New email address is required.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      setErrors({ new_email: 'Enter a valid email address.' });
      return;
    }
    if (newEmail.toLowerCase() === currentEmail.toLowerCase()) {
      setErrors({ new_email: 'New email must be different.' });
      return;
    }
    if (!password) {
      setErrors({ password: 'Current password is required.' });
      return;
    }

    setLoading(true);
    try {
      await authAPI.confirmEmailChange(newEmail, password);
      handleClose();
      setSuccessOpened(true);
      onEmailChanged?.();
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.new_email) {
        setErrors({
          new_email: Array.isArray(data.new_email) ? data.new_email[0] : data.new_email,
        });
      } else if (data?.password) {
        setErrors({
          password: Array.isArray(data.password) ? data.password[0] : data.password,
        });
      } else {
        setErrors({ new_email: data?.detail || 'Unable to update email.' });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <VerificationCodeModal
        opened={opened && !verified}
        onClose={handleClose}
        onVerified={() => setVerified(true)}
        email={currentEmail}
        title="Verify your email"
        subtitle="Code confirmed. Enter your new email address next."
        attemptsScope="email-change"
        verifyLabel="Verify"
        cancelLabel="Cancel"
        autoRedirectMs={0}
        onSendCode={async () => (await authAPI.initiateEmailChange()).data}
        onVerify={async (code) => {
          await authAPI.verifyEmailChange(code);
        }}
      />

      <AppModal
        opened={opened && verified}
        onClose={handleClose}
        size="md"
        label="Edit email"
        header={
          <ModalHeader
            title="Edit email"
            description="Enter the new address and confirm it with your password."
            icon={<Envelope width={20} height={20} />}
            onClose={handleClose}
          />
        }
        footer={
          <ModalFooter
            onCancel={handleClose}
            cancelDisabled={loading}
            confirmLabel="Update"
            confirmLoading={loading}
            onConfirm={handleConfirm}
          />
        }
      >
        <ChangeEmailFields
          newEmail={newEmail}
          password={password}
          errors={errors}
          onNewEmailChange={setNewEmail}
          onPasswordChange={setPassword}
        />
      </AppModal>

      <Modal
        opened={successOpened}
        onClose={handleLogoutAndRedirect}
        centered
        size="md"
        radius="lg"
        padding={0}
        withCloseButton={false}
        closeOnClickOutside
        closeOnEscape
        aria-label="Email Updated"
        zIndex={1100}
        yOffset="1rem"
        xOffset="0.75rem"
        overlayProps={{ color: '#000', backgroundOpacity: 0.72 }}
        styles={{
          content: {
            overflow: 'hidden',
            maxWidth: `min(${rem(440)}, calc(100vw - 1.5rem))`,
          },
          body: { padding: 0 },
        }}
      >
        <Stack align="center" gap={0} p={{ base: 'lg', sm: 'xl' }}>
          <ThemeIcon size={96} radius="50%" variant="light" color="orange">
            <Check width={42} height={42} color="var(--mantine-color-orange-6)" />
          </ThemeIcon>

          <Text component="h2" fz={{ base: rem(22), sm: rem(26) }} fw={700} ta="center" lh={1.25} mt="lg">
            Email Updated
          </Text>

          <Stack gap="sm" align="center" py="xs" w="100%">
            <Text fz={rem(14)} c="dimmed" ta="center" lh={1.6} maw={rem(320)}>
              Your email address has been updated. Sign in again with the new address.
            </Text>
          </Stack>

          <Group grow gap="sm" mt="xl" w="100%" wrap="nowrap">
            <Button
              h={FIELD_BUTTON_HEIGHT}
              fz={FIELD_BUTTON_FONT_SIZE}
              radius="md"
              color="orange"
              fw={700}
              onClick={handleLogoutAndRedirect}
            >
              Continue
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
