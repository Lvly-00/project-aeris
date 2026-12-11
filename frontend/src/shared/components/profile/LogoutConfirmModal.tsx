import { useEffect, useState } from 'react';
import { ActionIcon, Box, Button, Divider, Group, Modal, Stack, Text, Title } from '@mantine/core';
import { Power, X } from '@boxicons/react';

import { FIELD_BUTTON_FONT_SIZE, FIELD_BUTTON_HEIGHT } from '../../theme/formFieldStyles';

const ORANGE = '#FF6B00';

interface LogoutConfirmModalProps {
  opened: boolean;
  onClose: () => void;
  /** Signs the user out; the app navigates away when it resolves. */
  onConfirm: () => void | Promise<void>;
}

/**
 * Signing out ends the session, so it asks first. The prompt is orange, not
 * red: nothing is deleted, the user can simply sign back in.
 */
export function LogoutConfirmModal({ opened, onClose, onConfirm }: LogoutConfirmModalProps) {
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!opened) setSigningOut(false);
  }, [opened]);

  const handleClose = () => {
    if (signingOut) return;
    onClose();
  };

  const handleConfirm = async () => {
    setSigningOut(true);
    try {
      await onConfirm();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
      withCloseButton={false}
      centered
      radius="lg"
      padding="xl"
      size="md"
      closeOnClickOutside={!signingOut}
      closeOnEscape={!signingOut}
      styles={{
        content: {
          width: 'min(100%, 480px)',
          '@media (max-width: 480px)': { padding: '1rem' },
        },
      }}
    >
      <Group justify="space-between" align="flex-start" mb="lg" wrap="wrap" gap="sm">
        <Group align="center" gap="md" style={{ flex: 1, minWidth: 200 }}>
          <Box
            bg={ORANGE}
            p={10}
            style={{ borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
          >
            <Power width={28} height={28} style={{ color: 'white', display: 'block' }} />
          </Box>
          <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
            <Title order={3} fw={700}>Log out of AERIS?</Title>
            <Text c="dimmed" fz="sm" fw={400} style={{ maxWidth: 300, lineHeight: 1.4 }}>
              You will need to sign in again to see incidents, dispatch messages, and camera feeds.
            </Text>
          </Stack>
        </Group>
        <ActionIcon variant="transparent" color="gray" onClick={handleClose} aria-label="Close" disabled={signingOut}>
          <X width={24} height={24} />
        </ActionIcon>
      </Group>

      <Divider my="lg" />

      <Stack gap="lg">
        <Group
          mt="md"
          grow
          wrap="wrap"
          styles={{
            root: {
              '& > *': {
                flexGrow: 1,
                flexBasis: 0,
                minWidth: 140,
              },
            },
          }}
        >
          <Button
            variant="outline"
            color="gray"
            radius="md"
            size="md"
            h={FIELD_BUTTON_HEIGHT}
            fz={FIELD_BUTTON_FONT_SIZE}
            onClick={handleClose}
            disabled={signingOut}
            styles={{
              root: { border: '1.5px solid var(--mantine-color-default-border)', color: 'var(--mantine-color-text)' },
              label: { whiteSpace: 'normal', lineHeight: 1.4 },
            }}
          >
            Stay signed in
          </Button>
          <Button
            radius="md"
            size="md"
            h={FIELD_BUTTON_HEIGHT}
            fz={FIELD_BUTTON_FONT_SIZE}
            onClick={handleConfirm}
            loading={signingOut}
            color="orange"
            styles={{
              label: { whiteSpace: 'normal', lineHeight: 1.4 },
            }}
          >
            {signingOut ? 'Logging out…' : 'Log out'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
