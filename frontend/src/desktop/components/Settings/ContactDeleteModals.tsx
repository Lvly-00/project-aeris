import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Modal,
  Paper,
  Stack,
  Text,
  ThemeIcon,
} from '@mantine/core';
import { Trash, X } from '@boxicons/react';
import { Contact } from './contactTypes';

// ── Single delete ─────────────────────────────────────────────────────────────

interface SingleDeleteContactModalProps {
  contact: Contact | null;
  loading: boolean;
  onClose: () => void;
  onConfirm: (id: number) => void;
}

export function SingleDeleteContactModal({
  contact,
  loading,
  onClose,
  onConfirm,
}: SingleDeleteContactModalProps) {
  return (
    <Modal
      opened={contact !== null}
      onClose={onClose}
      centered
      size="md"
      withCloseButton={false}
      padding={0}
      radius="md"
      zIndex={1100}
      overlayProps={{ backgroundOpacity: 0.6 }}
      styles={{ content: { overflow: 'hidden' }, body: { padding: 0 } }}
    >
      <Stack gap={0}>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="lg"
          onClick={onClose}
          disabled={loading}
          style={{ position: 'absolute', top: 14, right: 14, zIndex: 2 }}
        >
          <X width={20} height={20} />
        </ActionIcon>

        <Stack align="center" gap={12} px={32} pt={30} pb={24}>
          <ThemeIcon
            size={72}
            radius="50%"
            variant="light"
            color="red"
            style={{ backgroundColor: 'var(--mantine-color-red-light)' }}
          >
            <Trash width={28} height={28} color="var(--mantine-color-red-6)" />
          </ThemeIcon>

          <Stack align="center" gap={6}>
            <Text fw={700} size="xl" ta="center" c="var(--mantine-color-text)">
              Delete Contact
            </Text>
            <Text size="sm" c="dimmed" ta="center" maw={300} lh={1.5}>
              Are you sure you want to delete{' '}
              <Text span fw={600} c="var(--mantine-color-text)">
                {contact?.name}
              </Text>
              ? This action cannot be undone.
            </Text>
          </Stack>
        </Stack>

        <Box px={32} pt={8} pb={28}>
          <Group grow gap={12}>
            <Button
              variant="default"
              size="md"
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
              size="md"
              radius="md"
              loading={loading}
              onClick={() => contact && onConfirm(contact.id)}
              styles={{ root: { backgroundColor: 'var(--mantine-color-red-6)', fontWeight: 600 } }}
            >
              Delete Contact
            </Button>
          </Group>
        </Box>
      </Stack>
    </Modal>
  );
}

// ── Bulk delete ───────────────────────────────────────────────────────────────

interface BulkDeleteContactsModalProps {
  opened: boolean;
  contacts: Contact[];
  selectedIds: number[];
  onClose: () => void;
  onConfirm: () => void;
}

export function BulkDeleteContactsModal({
  opened,
  contacts,
  selectedIds,
  onClose,
  onConfirm,
}: BulkDeleteContactsModalProps) {
  const count = selectedIds.length;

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
      overlayProps={{ backgroundOpacity: 0.6 }}
      styles={{ content: { overflow: 'hidden' }, body: { padding: 0 } }}
    >
      <Stack gap={0}>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="lg"
          onClick={onClose}
          style={{ position: 'absolute', top: 14, right: 14, zIndex: 2 }}
        >
          <X width={20} height={20} />
        </ActionIcon>

        <Stack align="center" gap={12} px={32} pt={30} pb={24}>
          <ThemeIcon
            size={72}
            radius="50%"
            variant="light"
            color="red"
            style={{ backgroundColor: 'var(--mantine-color-red-light)' }}
          >
            <Trash width={28} height={28} color="var(--mantine-color-red-6)" />
          </ThemeIcon>

          <Stack align="center" gap={6}>
            <Text fw={700} size="xl" ta="center" c="var(--mantine-color-text)">
              Delete Contact{count === 1 ? '' : 's'}
            </Text>
            <Text size="sm" c="dimmed" ta="center" maw={350} lh={1.5}>
              Are you sure you want to delete the selected{' '}
              <Text span fw={600} c="var(--mantine-color-text)">
                {count} contact{count === 1 ? '' : 's'}
              </Text>
              ? This action cannot be undone.
            </Text>
          </Stack>
        </Stack>

        <Divider />

        <Stack gap={12} px={32} py={22}>
          <Group justify="space-between" align="center">
            <Text fw={600} size="sm" c="var(--mantine-color-text)">
              Contacts to be deleted
            </Text>
            <Badge color="red" variant="light" size="lg" radius="md">
              {count} {count === 1 ? 'Contact' : 'Contacts'}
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
              {selectedIds.map((id) => {
                const contact = contacts.find((c) => c.id === id);
                return (
                  <Group key={id} gap={10} wrap="nowrap">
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
                      {contact?.name || `Contact ${id}`}
                    </Text>
                  </Group>
                );
              })}
            </Stack>
          </Paper>
        </Stack>

        <Box px={32} pt={8} pb={28}>
          <Group grow gap={12}>
            <Button
              variant="default"
              size="md"
              radius="md"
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
              size="md"
              radius="md"
              onClick={onConfirm}
              styles={{ root: { backgroundColor: 'var(--mantine-color-red-6)', fontWeight: 600 } }}
            >
              Delete {count === 1 ? 'Contact' : 'Contacts'}
            </Button>
          </Group>
        </Box>
      </Stack>
    </Modal>
  );
}
