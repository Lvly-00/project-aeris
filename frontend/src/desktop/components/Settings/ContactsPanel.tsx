import {
  ActionIcon,
  Avatar,
  Badge,
  Box,
  Button,
  Center,
  Checkbox,
  Group,
  Menu,
  Pagination,
  Paper,
  ScrollArea,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  ThemeIcon,
  rem,
} from '@mantine/core';
import { DotsVerticalRounded, Edit, Phone, Plus, Search, Trash, User } from '@boxicons/react';
import { Contact } from './contactTypes';

interface ContactsPanelProps {
  contacts: Contact[];
  loading: boolean;
  search: string;
  page: number;
  perPage: number;
  selectedIds: number[];
  onSearchChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onToggleSelectAll: () => void;
  onToggleSelect: (id: number) => void;
  onAddClick: () => void;
  onEditClick: (contact: Contact) => void;
  onDeleteClick: (contact: Contact) => void;
  onBulkDeleteClick: () => void;
}

export function ContactsPanel({
  contacts,
  loading,
  search,
  page,
  perPage,
  selectedIds,
  onSearchChange,
  onPageChange,
  onToggleSelectAll,
  onToggleSelect,
  onAddClick,
  onEditClick,
  onDeleteClick,
  onBulkDeleteClick,
}: ContactsPanelProps) {
  const filtered = contacts.filter((c) => {
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.phone_number.toLowerCase().includes(q);
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const paginated = filtered.slice((page - 1) * perPage, page * perPage);

  const allSelected = filtered.length > 0 && selectedIds.length === filtered.length;
  const someSelected = selectedIds.length > 0 && selectedIds.length < filtered.length;

  return (
    <Paper radius="md" withBorder bg="var(--mantine-color-body)" shadow="sm" style={{ overflow: 'hidden' }}>
      {/* Toolbar */}
      <Group
        p="md"
        justify="space-between"
        gap="md"
        wrap="wrap"
        style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
      >
        <TextInput
          placeholder="Search contacts..."
          leftSection={<Search width={16} height={16} />}
          style={{ flex: 1, maxWidth: 400 }}
          radius="md"
          size="md"
          value={search}
          onChange={(e) => onSearchChange(e.currentTarget.value)}
        />
        <Group gap="sm">
          {selectedIds.length > 0 && (
            <Button
              color="red"
              variant="light"
              radius="md"
              h={40}
              leftSection={<Trash width={18} height={18} />}
              onClick={onBulkDeleteClick}
            >
              Delete Contacts ({selectedIds.length})
            </Button>
          )}
          <Button
            color="orange"
            radius="md"
            h={40}
            leftSection={<Plus width={18} height={18} />}
            onClick={onAddClick}
          >
            Add Contact
          </Button>
        </Group>
      </Group>

      {/* Table */}
      <ScrollArea>
        <Table
          verticalSpacing="md"
          horizontalSpacing="md"
          highlightOnHover
          style={{ tableLayout: 'fixed', minWidth: 720 }}
        >
          <Table.Thead bg="var(--mantine-color-default-hover)">
            <Table.Tr>
              <Table.Th style={{ width: 44 }}>
                <Checkbox
                  checked={allSelected}
                  indeterminate={someSelected}
                  onChange={onToggleSelectAll}
                  radius="sm"
                  aria-label="Select all contacts"
                />
              </Table.Th>
              <Table.Th c="dimmed" style={{ width: 260 }}>NAME</Table.Th>
              <Table.Th c="dimmed" style={{ width: 180 }}>CONTACT NUMBER</Table.Th>
              <Table.Th c="dimmed" style={{ width: 120 }}>CATEGORY</Table.Th>
              <Table.Th c="dimmed" ta="right" style={{ width: 110 }}>ACTIONS</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {loading ? (
              [0, 1, 2, 3].map((row) => (
                <Table.Tr key={row}>
                  <Table.Td><Skeleton h={18} w={18} radius="sm" /></Table.Td>
                  <Table.Td>
                    <Group gap="sm" wrap="nowrap">
                      <Skeleton h={36} w={36} circle />
                      <Skeleton h={12} w={140} radius="xl" />
                    </Group>
                  </Table.Td>
                  <Table.Td><Skeleton h={12} w={120} radius="xl" /></Table.Td>
                  <Table.Td><Skeleton h={12} w={70} radius="xl" /></Table.Td>
                  <Table.Td>
                    <Group justify="flex-end"><Skeleton h={28} w={28} radius="sm" /></Group>
                  </Table.Td>
                </Table.Tr>
              ))
            ) : paginated.length > 0 ? (
              paginated.map((contact) => (
                <Table.Tr key={contact.id}>
                  <Table.Td style={{ width: 44 }}>
                    <Checkbox
                      checked={selectedIds.includes(contact.id)}
                      onChange={() => onToggleSelect(contact.id)}
                      radius="sm"
                      aria-label={`Select ${contact.name}`}
                    />
                  </Table.Td>
                  <Table.Td style={{ width: 320, maxWidth: 320 }}>
                    <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                      <Avatar color="orange" radius="xl" style={{ flexShrink: 0 }}>
                        <User width={16} height={16} />
                      </Avatar>
                      <Box style={{ minWidth: 0 }}>
                        <Text fz="md" fw={600} lineClamp={1}>{contact.name}</Text>
                      </Box>
                    </Group>
                  </Table.Td>
                  <Table.Td style={{ width: 180, maxWidth: 180 }}>
                    <Text fz="md" lineClamp={1}>{contact.phone_number}</Text>
                  </Table.Td>
                  <Table.Td style={{ width: 120 }}>
                    {contact.category ? (
                      <Badge variant="light" color="orange" radius="sm" tt="none">
                        {contact.category}
                      </Badge>
                    ) : (
                      <Text fz="sm" c="dimmed">—</Text>
                    )}
                  </Table.Td>
                  <Table.Td style={{ width: 110 }}>
                    <Group justify="flex-end" gap={4}>
                      <Menu position="bottom-end" withinPortal>
                        <Menu.Target>
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            aria-label={`Actions for ${contact.name}`}
                          >
                            <DotsVerticalRounded width={24} height={24} />
                          </ActionIcon>
                        </Menu.Target>
                        <Menu.Dropdown>
                          <Menu.Item
                            leftSection={<Edit width={18} height={18} />}
                            onClick={() => onEditClick(contact)}
                          >
                            Edit Contact
                          </Menu.Item>
                          <Menu.Item
                            leftSection={<Trash width={18} height={18} />}
                            color="red"
                            onClick={() => onDeleteClick(contact)}
                          >
                            Delete Contact
                          </Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))
            ) : (
              <Table.Tr>
                <Table.Td colSpan={5}>
                  <Center py="xl">
                    <Stack align="center" gap="sm">
                      <ThemeIcon size={rem(52)} radius="xl" variant="light" color="gray">
                        <Phone width={26} height={26} />
                      </ThemeIcon>
                      <Text fw={600}>No contacts found</Text>
                      <Text size="sm" c="dimmed" ta="center" maw={280}>
                        {search
                          ? 'No contacts match your search.'
                          : 'Add a contact so incidents have someone to call.'}
                      </Text>
                    </Stack>
                  </Center>
                </Table.Td>
              </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      </ScrollArea>

      {/* Footer */}
      <Box
        p="md"
        bg="var(--mantine-color-default-hover)"
        style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
      >
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            Showing <b>{paginated.length}</b> of <b>{filtered.length}</b>
          </Text>
          {totalPages > 1 && (
            <Pagination
              total={totalPages}
              value={Math.min(page, totalPages)}
              onChange={onPageChange}
              color="orange"
              size="sm"
            />
          )}
        </Group>
      </Box>
    </Paper>
  );
}
