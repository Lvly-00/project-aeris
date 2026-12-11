import {
  Modal,
  Stack,
  Text,
  Group,
  Button,
  Box,
  ActionIcon,
  ThemeIcon,
  Divider,
  Badge,
  Paper,
} from '@mantine/core';
import { X, Trash } from '@boxicons/react';

import { MODAL_BUTTON_HEIGHT } from '../../../shared/components/modals/modalTheme';

interface DeleteUserModalProps {
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void;
  userName: string;
  loading: boolean;
}

export function DeleteUserModal({
  opened,
  onClose,
  onConfirm,
  userName,
  loading,
}: DeleteUserModalProps) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      centered
      size="md"
      withCloseButton={false}
      padding={0}
      radius="md"
      zIndex={1100}
      overlayProps={{
        backgroundOpacity: 0.6,
      }}
      styles={{
        content: {
          overflow: 'hidden',
        },
        body: {
          padding: 0,
        },
      }}
    >
      <Stack gap={0}>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="lg"
          onClick={onClose}
          disabled={loading}
          style={{
            position: 'absolute',
            top: 14,
            right: 14,
            zIndex: 2,
          }}
        >
          <X size="sm" />
        </ActionIcon>

        <Stack align="center" gap={12} px={32} pt={30} pb={24}>
          <ThemeIcon
            size={72}
            radius="50%"
            variant="light"
            color="red"
            style={{
              backgroundColor: 'var(--mantine-color-red-light)',
            }}
          >
            <Trash size="lg" color="var(--mantine-color-red-6)" />
          </ThemeIcon>

          <Stack align="center" gap={6}>
            <Text fw={700} size="xl" ta="center" c="var(--mantine-color-text)">
              Delete User
            </Text>

            <Text size="sm" c="dimmed" ta="center" maw={350} lh={1.5}>
              Are you sure you want to delete the selected{' '}
              <Text span fw={600} c="var(--mantine-color-text)">
                1 user
              </Text>
              ? This action cannot be undone and will disable their access immediately.
            </Text>
          </Stack>
        </Stack>

        <Divider />

        <Stack gap={12} px={32} py={22}>
          <Group justify="space-between" align="center">
            <Text fw={600} size="sm" c="var(--mantine-color-text)">
              Users to be deleted
            </Text>

            <Badge color="red" variant="light" size="lg" radius="md">
              1 User
            </Badge>
          </Group>

          <Paper
            withBorder
            radius="md"
            p="md"
            style={{
              backgroundColor: 'var(--mantine-color-body)',
              borderColor: 'var(--mantine-color-default-border)',
              maxHeight: 150,
              overflowY: 'auto',
            }}
          >
            <Stack gap={9}>
              <Group gap={10} wrap="nowrap">
                <Box
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    backgroundColor: 'var(--mantine-color-red-6)',
                    flexShrink: 0,
                  }}
                />
                <Text size="sm" fw={500} c="var(--mantine-color-text)" truncate>
                  {userName}
                </Text>
              </Group>
            </Stack>
          </Paper>
        </Stack>

        <Box px={32} pt={8} pb={28}>
          <Group grow gap={12}>
            <Button
              variant="default"
              h={MODAL_BUTTON_HEIGHT}
              radius="md"
              disabled={loading}
              onClick={onClose}
              styles={{
                root: {
                  borderColor: 'var(--mantine-color-default-border)',
                  color: 'var(--mantine-color-text)',
                  fontWeight: 600,
                },
              }}
            >
              Cancel
            </Button>

            <Button
              color="red"
              h={MODAL_BUTTON_HEIGHT}
              radius="md"
              loading={loading}
              onClick={onConfirm}
              styles={{
                root: {
                  backgroundColor: 'var(--mantine-color-red-6)',
                  fontWeight: 600,
                },
              }}
            >
              Delete User
            </Button>
          </Group>
        </Box>
      </Stack>
    </Modal>
  );
}