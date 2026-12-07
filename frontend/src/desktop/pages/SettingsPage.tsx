import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ActionIcon,
  Avatar,
  Badge,
  Box,
  Button,
  Card,
  Center,
  Checkbox,
  Container,
  Divider,
  Grid,
  Group,
  Menu,
  Modal,
  NumberInput,
  Pagination,
  Paper,
  ScrollArea,
  Select,
  SimpleGrid,
  Skeleton,
  Slider,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  ThemeIcon,
  Title,
  rem,
} from '@mantine/core';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { ChevronLeft, DotsVerticalRounded, Phone, Plus, Save, Search, Trash, User, X } from '@boxicons/react';
import { aiAPI, contactsAPI } from '../../shared/services/api';
import { formFieldStyles, FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../../shared/theme/formFieldStyles';

const INCIDENT_TYPES = [
  'Fire', 'Smoke', 'Vehicle_Accident',
];

const DEFAULT_GLOBAL_THRESHOLD = 0.3;
const DEFAULT_TYPE_THRESHOLD = 0.5;

const PHONE_PATTERN = /^\d+$/;
const CONTACT_NUMBER_MAX = 11;

interface Contact {
  id: number;
  name: string;
  phone_number: string;
  category?: string;
  incident_type: string | null;
  is_active: boolean;
  created_at: string;
}

export default function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => {
    const tab = searchParams.get('tab');
    // "system" was the old System Info tab; keep old links working.
    if (tab === 'system') return 'contacts';
    // "about" held the update panel; updates live in the window title bar now.
    if (tab === 'about') return 'ai';
    return tab || 'ai';
  });
  // `null` means "not edited yet â€” mirror the loaded config"
  const [confThreshold, setConfThreshold] = useState<number | null>(null);
  const [typeThresholds, setTypeThresholds] = useState<Record<string, number>>({});

  const queryClient = useQueryClient();

  // Contact form: name and number only, per the contact record the API accepts.
  const [contactName, setContactName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [contactCategory, setContactCategory] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [numberError, setNumberError] = useState<string | null>(null);
  const [contactToDelete, setContactToDelete] = useState<Contact | null>(null);
  const [contactSearch, setContactSearch] = useState('');
  const [contactPage, setContactPage] = useState(1);
  const [selectedContactIds, setSelectedContactIds] = useState<number[]>([]);
  const [bulkDeleteContactsOpened, setBulkDeleteContactsOpened] = useState(false);
  const [addContactOpened, setAddContactOpened] = useState(false);
  const contactsPerPage = 10;

  const { data: aiConfig, isLoading: configLoading } = useQuery({
    queryKey: ['ai-config'],
    queryFn: async () => {
      try {
        const res = await aiAPI.getConfig();
        return res.data;
      } catch {
        return null;
      }
    },
  });

  const saveConfigMutation = useMutation({
    mutationFn: (data: any) => aiAPI.updateConfig(data),
    onSuccess: () => {
      notifications.show({ title: 'Success', message: 'Configuration saved', color: 'green' });
    },
    onError: () => {
      notifications.show({ title: 'Error', message: 'Failed to save configuration', color: 'red' });
    },
  });

  /*
   * Contacts live in the backend and are what the incident pages
   * call. The panel only needs the two fields the API stores: name and number.
   */
  const { data: contacts = [], isLoading: contactsLoading } = useQuery({
    queryKey: ['contacts'],
    queryFn: async () => {
      const res = await contactsAPI.list();
      return (res.data.results || res.data) as Contact[];
    },
    enabled: activeTab === 'contacts',
  });

  const filteredContacts = contacts.filter((contact) => {
    const q = contactSearch.toLowerCase().trim();
    if (!q) return true;
    return (
      contact.name.toLowerCase().includes(q) ||
      contact.phone_number.toLowerCase().includes(q)
    );
  });
  const totalContactPages = Math.max(1, Math.ceil(filteredContacts.length / contactsPerPage));
  const paginatedContacts = filteredContacts.slice((contactPage - 1) * contactsPerPage, contactPage * contactsPerPage);
  const allContactsSelected = filteredContacts.length > 0 && selectedContactIds.length === filteredContacts.length;
  const someContactsSelected = selectedContactIds.length > 0 && selectedContactIds.length < filteredContacts.length;
  const toggleSelectAllContacts = () => {
    setSelectedContactIds(allContactsSelected ? [] : filteredContacts.map((c) => c.id));
  };
  const toggleSelectContact = (id: number) => {
    setSelectedContactIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const createContactMutation = useMutation({
    mutationFn: (data: { name: string; phone_number: string; category?: string }) => contactsAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      setContactName('');
      setContactNumber('');
      setContactCategory(null);
      setNameError(null);
      setNumberError(null);
      setAddContactOpened(false);
      notifications.show({ title: 'Success', message: 'Contact added', color: 'green' });
    },
    onError: (err: any) => {
      notifications.show({
        title: 'Error',
        message: err.response?.data?.name?.[0] || err.response?.data?.phone_number?.[0] || 'Failed to add contact',
        color: 'red',
      });
    },
  });

  const deleteContactMutation = useMutation({
    mutationFn: (id: number) => contactsAPI.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      setContactToDelete(null);
      notifications.show({ title: 'Success', message: 'Contact deleted', color: 'green' });
    },
    onError: () => {
      notifications.show({ title: 'Error', message: 'Failed to delete contact', color: 'red' });
    },
  });

  const handleBulkDeleteContacts = async () => {
    const ids = [...selectedContactIds];
    try {
      const results = await Promise.allSettled(ids.map((id) => contactsAPI.delete(id)));
      const failed = results.filter((r) => r.status === 'rejected').length;
      const succeeded = results.length - failed;
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      setSelectedContactIds([]);
      setBulkDeleteContactsOpened(false);
      if (failed > 0) {
        notifications.show({
          title: 'Partial Delete',
          message: `${succeeded} deleted, ${failed} failed.`,
          color: 'orange',
        });
      } else {
        notifications.show({
          title: 'Deleted',
          message: `${succeeded} contact${succeeded === 1 ? '' : 's'} deleted.`,
          color: 'green',
        });
      }
    } catch {
      notifications.show({ title: 'Error', message: 'Failed to delete contacts', color: 'red' });
    }
  };

  const handleAddContact = () => {
    const name = contactName.trim();
    const number = contactNumber.trim();
    const nextNameError = name ? null : 'Contact name is required';
    const nextNumberError = !number
      ? 'Contact number is required'
      : !PHONE_PATTERN.test(number) || number.length !== CONTACT_NUMBER_MAX
        ? `Enter a valid ${CONTACT_NUMBER_MAX}-digit contact number`
        : null;

    setNameError(nextNameError);
    setNumberError(nextNumberError);
    if (nextNameError || nextNumberError) return;

    createContactMutation.mutate({ name, phone_number: number, ...(contactCategory ? { category: contactCategory } : {}) });
  };

  const effectiveConf = confThreshold ?? aiConfig?.confidence_threshold ?? DEFAULT_GLOBAL_THRESHOLD;

  const typeThresholdValue = (type: string) =>
    (typeThresholds[type] ?? aiConfig?.type_thresholds?.[type] ?? DEFAULT_TYPE_THRESHOLD) * 100;

  const handleSaveConfig = () => {
    const payload: Record<string, unknown> = {
      confidence_threshold: Number(effectiveConf),
    };
    if (Object.keys(typeThresholds).length > 0) {
      payload.type_thresholds = typeThresholds;
    }
    saveConfigMutation.mutate(payload);
  };

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab === 'system') {
      setActiveTab('contacts');
    } else if (tab && ['ai', 'contacts'].includes(tab)) {
      setActiveTab(tab);
    }
  }, [searchParams]);

  if (configLoading && activeTab === 'ai') {
    return (
      <Container
        size="xl"
        py="xl"
        aria-busy="true"
        aria-label="Loading settings"
        style={{ backgroundColor: 'var(--mantine-color-body)', minHeight: '100vh' }}
      >
        {/* Page header */}
        <Box mb="xl">
          <Group gap="xs" align="center" wrap="nowrap">
            <Skeleton h={rem(32)} w={rem(32)} radius="sm" />
            <Stack gap={6}>
              <Skeleton h={rem(18)} w={rem(110)} radius="xl" />
              <Skeleton h={rem(11)} w={rem(260)} radius="xl" />
            </Stack>
          </Group>
        </Box>

        <Grid gutter={30}>
          {/* Sidebar nav */}
          <Grid.Col span={{ base: 12, md: 3 }}>
            <Paper withBorder radius={15} p={30}>
              <Stack gap="xs">
                {[0, 1].map((row) => (
                  <Skeleton key={row} h={rem(40)} radius="md" />
                ))}
              </Stack>
            </Paper>
          </Grid.Col>

          {/* Main content */}
          <Grid.Col span={{ base: 12, md: 9 }}>
            <Paper withBorder radius={15} p={30}>
              <Skeleton h={rem(14)} w={rem(220)} radius="xl" mb="sm" />
              <Skeleton h={rem(11)} w="70%" radius="xl" mb="xl" />
              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                {[0, 1].map((card) => (
                  <Paper key={card} withBorder radius="md" p="lg">
                    <Skeleton h={rem(14)} w={rem(180)} radius="xl" mb="sm" />
                    <Skeleton h={rem(11)} w="80%" radius="xl" mb="md" />
                    <Skeleton h={rem(32)} radius="md" />
                  </Paper>
                ))}
              </SimpleGrid>
            </Paper>
          </Grid.Col>
        </Grid>
      </Container>
    );
  }

  return (
    <Container size="xl" py="xl" style={{ backgroundColor: 'var(--mantine-color-body)', minHeight: '100vh' }}>
      {/* Page Header */}
      <Box mb="xl">
        <Group gap="xs" align="center">
          <Box
            component="button"
            onClick={() => window.history.back()}
            style={{
              background: 'none', border: 'none', cursor: 'pointer', padding: 4,
              display: 'flex', alignItems: 'center',
            }}
          >
            <ChevronLeft width={32} height={32} strokeWidth={2.5} color="var(--mantine-color-dimmed)" />
          </Box>
          <Stack gap={0}>
            <Title order={2} style={{ fontSize: rem(22), fontWeight: 700, letterSpacing: '-0.5px' }}>
              SETTINGS
            </Title>
            <Text size="sm" c="dimmed" fw={500}>
              Manage system configuration and contacts.
            </Text>
          </Stack>
        </Group>
      </Box>

      <Tabs
        value={activeTab}
        onChange={(v) => {
          setActiveTab(v || 'ai');
          setSearchParams({ tab: v || 'ai' }, { replace: true });
        }}
        variant="unstyled"
      >
        <Grid gutter={30}>
          {/* SIDEBAR */}
          <Grid.Col span={{ base: 12, md: 3 }}>
            <Paper withBorder radius={15} p={30} style={{ height: rem(180), position: 'sticky', top: rem(24) }}>
              <Stack gap="xs">
                <Text size="xs" c="dimmed" fw={700} tt="uppercase" mb="xs">Settings Menu</Text>
                <Button
                  variant={activeTab === 'ai' ? 'light' : 'subtle'}
                  color={activeTab === 'ai' ? 'orange' : 'gray'}
                  size="sm"
                  fw={600}
                  w="100%"
                  onClick={() => {
                    setActiveTab('ai');
                    setSearchParams({ tab: 'ai' }, { replace: true });
                  }}
                  styles={{ label: { justifyContent: 'flex-start' } }}
                >
                  AI Configuration
                </Button>
                <Button
                  variant={activeTab === 'contacts' ? 'light' : 'subtle'}
                  color={activeTab === 'contacts' ? 'orange' : 'gray'}
                  size="sm"
                  fw={600}
                  w="100%"
                  onClick={() => {
                    setActiveTab('contacts');
                    setSearchParams({ tab: 'contacts' }, { replace: true });
                  }}
                  styles={{ label: { justifyContent: 'flex-start' } }}
                >
                  Contacts
                </Button>
              </Stack>
            </Paper>
          </Grid.Col>

          {/* MAIN CONTENT */}
          <Grid.Col span={{ base: 12, md: 9 }}>

        <Tabs.Panel value="ai">
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md" mb="md">
            <Card withBorder padding="md" radius="md">
              <Text fw={600} fz="md" mb="md">Detection Confidence Threshold</Text>
              <Text size="sm" c="dimmed" mb="sm">
                Global confidence threshold for AI detection. Detections below this threshold will be ignored.
              </Text>
              <Group mb="md">
                <Box style={{ flex: 1 }}>
                  <Slider
                    value={Math.round(effectiveConf * 100)}
                    onChange={(v) => setConfThreshold(v / 100)}
                    marks={[
                      { value: 0, label: '0%' },
                      { value: 25, label: '25%' },
                      { value: 50, label: '50%' },
                      { value: 75, label: '75%' },
                      { value: 100, label: '100%' },
                    ]}
                    min={0}
                    max={100}
                    step={5}
                  />
                </Box>
                <Text fw={700} size="lg">{Math.round(effectiveConf * 100)}%</Text>
              </Group>
            </Card>

            <Card withBorder padding="md" radius="md">
              <Text fw={600} fz="md" mb="md">Per-Incident-Type Thresholds</Text>
              <Text size="sm" c="dimmed" mb="md">
                Set custom confidence thresholds for each incident type.
              </Text>
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                {INCIDENT_TYPES.map((type) => (
                  <Group key={type} justify="space-between" align="center" wrap="nowrap">
                    <Text fz="sm" fw={500} style={{ flex: 1, minWidth: 0 }}>
                      {type.replace(/_/g, ' ')}
                    </Text>
                    <NumberInput
                      value={Math.round(typeThresholdValue(type))}
                      onChange={(v) => {
                        const num = typeof v === 'number' ? v : (v.trim() === '' ? Number.NaN : Number(v));
                        setTypeThresholds((prev) => ({
                          ...prev,
                          [type]: Number.isFinite(num) ? num / 100 : DEFAULT_TYPE_THRESHOLD,
                        }));
                      }}
                      min={0}
                      max={100}
                      step={5}
                      suffix="%"
                      size="sm"
                      style={{ width: rem(90), flexShrink: 0 }}
                    />
                  </Group>
                ))}
              </SimpleGrid>
            </Card>
          </SimpleGrid>

          <Group justify="flex-end">
            <Button
              leftSection={<Save width={18} height={18} />}
              onClick={handleSaveConfig}
              loading={saveConfigMutation.isPending}
              color="orange"
              radius="md"
              h={FIELD_BUTTON_HEIGHT}
              fz={FIELD_BUTTON_FONT_SIZE}
              fw={700}
            >
              Save AI Configuration
            </Button>
          </Group>
        </Tabs.Panel>

      <Tabs.Panel value="contacts">
          <Paper radius="md" withBorder bg="var(--mantine-color-body)" shadow="sm" style={{ overflow: 'hidden' }}>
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
                value={contactSearch}
                onChange={(e) => {
                  setContactSearch(e.currentTarget.value);
                  setContactPage(1);
                }}
              />
              <Group gap="sm">
                {selectedContactIds.length > 0 && (
                  <Button
                    color="red"
                    variant="light"
                    radius="md"
                    h={40}
                    leftSection={<Trash width={18} height={18} />}
                    onClick={() => setBulkDeleteContactsOpened(true)}
                  >
                    Delete Contacts ({selectedContactIds.length})
                  </Button>
                )}
                <Button
                  color="orange"
                  radius="md"
                  h={40}
                  leftSection={<Plus width={18} height={18} />}
                  onClick={() => setAddContactOpened(true)}
                >
                  Add Contact
                </Button>
              </Group>
            </Group>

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
                        checked={allContactsSelected}
                        indeterminate={someContactsSelected}
                        onChange={toggleSelectAllContacts}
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
                  {contactsLoading ? (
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
                        <Table.Td><Group justify="flex-end"><Skeleton h={28} w={28} radius="sm" /></Group></Table.Td>
                      </Table.Tr>
                    ))
                  ) : paginatedContacts.length > 0 ? (
                    paginatedContacts.map((contact) => (
                      <Table.Tr key={contact.id}>
                        <Table.Td style={{ width: 44 }}>
                          <Checkbox
                            checked={selectedContactIds.includes(contact.id)}
                            onChange={() => toggleSelectContact(contact.id)}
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
                                <ActionIcon variant="subtle" color="gray" aria-label={`Actions for ${contact.name}`}>
                                  <DotsVerticalRounded width={24} height={24} />
                                </ActionIcon>
                              </Menu.Target>
                              <Menu.Dropdown>
                                <Menu.Item
                                  leftSection={<Trash width={18} height={18} />}
                                  color="red"
                                  onClick={() => setContactToDelete(contact)}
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
                      <Table.Td colSpan={4}>
                        <Center py="xl">
                          <Stack align="center" gap="sm">
                            <ThemeIcon size={rem(52)} radius="xl" variant="light" color="gray">
                              <Phone width={26} height={26} />
                            </ThemeIcon>
                            <Text fw={600}>No contacts found</Text>
                            <Text size="sm" c="dimmed" ta="center" maw={280}>
                              {contactSearch ? 'No contacts match your search.' : 'Add a contact so incidents have someone to call.'}
                            </Text>
                          </Stack>
                        </Center>
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Table.Tbody>
              </Table>
            </ScrollArea>

            <Box p="md" bg="var(--mantine-color-default-hover)" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
              <Group justify="space-between">
                <Text size="sm" c="dimmed">Showing <b>{paginatedContacts.length}</b> of <b>{filteredContacts.length}</b></Text>
                {totalContactPages > 1 && (
                  <Pagination total={totalContactPages} value={Math.min(contactPage, totalContactPages)} onChange={setContactPage} color="orange" size="sm" />
                )}
              </Group>
            </Box>
          </Paper>
        </Tabs.Panel>

          </Grid.Col>
        </Grid>
      </Tabs>

      <Modal
        opened={addContactOpened}
        onClose={() => {
          setAddContactOpened(false);
          setContactName('');
          setContactNumber('');
          setContactCategory(null);
          setNameError(null);
          setNumberError(null);
        }}
        withCloseButton={false}
        centered
        radius="lg"
        size="md"
        padding="xl"
      >
        <Group justify="space-between" align="flex-start" mb="lg" wrap="wrap" gap="sm">
          <Group align="center" gap="md" style={{ flex: 1, minWidth: 200 }}>
            <Box
              bg="#FF6B00"
              p={10}
              style={{ borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
            >
              <Phone width={28} height={28} style={{ color: 'white', display: 'block' }} />
            </Box>
            <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
              <Title order={3} fw={700}>Add Contact</Title>
              <Text c="dimmed" fz="sm" fw={400} style={{ maxWidth: 320, lineHeight: 1.4 }}>
                Add a new contact.
              </Text>
            </Stack>
          </Group>
          <ActionIcon variant="transparent" color="gray" onClick={() => { setAddContactOpened(false); setContactName(''); setContactNumber(''); setContactCategory(null); setNameError(null); setNumberError(null); }} aria-label="Close">
            <X width={24} height={24} />
          </ActionIcon>
        </Group>
        <Divider mx="-xl" mb="xl" />

        <Stack gap="lg">
          <TextInput
            label="Contact Name"
            withAsterisk
            placeholder="e.g. Barangay Tanod"
            value={contactName}
            onChange={(e) => {
              setContactName(e.currentTarget.value);
              if (nameError) setNameError(null);
            }}
            error={nameError}
            size="md"
            radius="md"
            maxLength={100}
            leftSection={<User width={18} height={18} color="var(--mantine-color-dimmed)" />}
            styles={{
              ...formFieldStyles,
              input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
            }}
          />
          <TextInput
            label="Contact Number"
            withAsterisk
            placeholder="e.g. 09171234567"
            value={contactNumber}
            onChange={(e) => {
              const digitsOnly = e.currentTarget.value.replace(/\D/g, '').slice(0, CONTACT_NUMBER_MAX);
              setContactNumber(digitsOnly);
              if (numberError) setNumberError(null);
            }}
            error={numberError}
            size="md"
            radius="md"
            maxLength={CONTACT_NUMBER_MAX}
            inputMode="numeric"
            leftSection={<User width={18} height={18} color="var(--mantine-color-dimmed)" />}
            styles={{
              ...formFieldStyles,
              input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
            }}
          />

          <Select
            label="Category"
            placeholder="Select agency"
            value={contactCategory}
            onChange={setContactCategory}
            data={[
              { value: 'BFP', label: 'BFP' },
              { value: 'NDRRMC', label: 'NDRRMC' },
              { value: 'PNP', label: 'PNP' },
            ]}
            clearable
            size="md"
            radius="md"
            leftSection={<Phone width={18} height={18} color="var(--mantine-color-dimmed)" />}
            styles={{
              ...formFieldStyles,
              input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
            }}
          />

          <Box
            mx="-xl"
            px="xl"
            pt="md"
            mt="md"
            style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
          >
            <Group grow gap="sm">
              <Button
                variant="default"
                size="md"
                h={FIELD_BUTTON_HEIGHT}
                fz={FIELD_BUTTON_FONT_SIZE}
                radius="md"
                fw={500}
                onClick={() => { setAddContactOpened(false); setContactName(''); setContactNumber(''); setContactCategory(null); setNameError(null); setNumberError(null); }}
              >
                Cancel
              </Button>
              <Button
                color="orange"
                size="md"
                h={FIELD_BUTTON_HEIGHT}
                fz={FIELD_BUTTON_FONT_SIZE}
                radius="md"
                fw={700}
                onClick={handleAddContact}
                loading={createContactMutation.isPending}
              >
                Save
              </Button>
            </Group>
          </Box>
        </Stack>
      </Modal>

      <Modal
        opened={bulkDeleteContactsOpened}
        onClose={() => setBulkDeleteContactsOpened(false)}
        title={<Text fw={700}>Delete Contacts</Text>}
        centered
        radius="md"
      >
        <Text size="sm" c="dimmed" lh={1.5}>
          Are you sure you want to delete <b>{selectedContactIds.length}</b> selected contact{selectedContactIds.length === 1 ? '' : 's'}? This action cannot be undone.
        </Text>
        <Group justify="flex-end" mt="lg" gap="sm">
          <Button
            variant="default"
            size="md"
            h={FIELD_BUTTON_HEIGHT}
            fz={FIELD_BUTTON_FONT_SIZE}
            radius="md"
            fw={600}
            onClick={() => setBulkDeleteContactsOpened(false)}
          >
            Cancel
          </Button>
          <Button
            color="red"
            size="md"
            h={FIELD_BUTTON_HEIGHT}
            fz={FIELD_BUTTON_FONT_SIZE}
            radius="md"
            fw={700}
            leftSection={<Trash width={16} height={16} />}
            onClick={handleBulkDeleteContacts}
          >
            Delete Selected
          </Button>
        </Group>
      </Modal>

      <Modal
        opened={!!contactToDelete}
        onClose={() => setContactToDelete(null)}
        title={<Text fw={700}>Delete Contact</Text>}
        centered
        radius="md"
      >
        <Text size="sm" c="dimmed" lh={1.5}>
          Are you sure you want to delete{' '}
          <Text span fw={600} c="var(--mantine-color-text)">
            {contactToDelete?.name}
          </Text>
          ? This action cannot be undone.
        </Text>

        <Group justify="flex-end" mt="lg" gap="sm">
          <Button
            variant="default"
            size="md"
            h={FIELD_BUTTON_HEIGHT}
            fz={FIELD_BUTTON_FONT_SIZE}
            radius="md"
            fw={600}
            onClick={() => setContactToDelete(null)}
            disabled={deleteContactMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            color="red"
            size="md"
            h={FIELD_BUTTON_HEIGHT}
            fz={FIELD_BUTTON_FONT_SIZE}
            radius="md"
            fw={700}
            leftSection={<Trash  width={ 16 } height={ 16 } />}
            loading={deleteContactMutation.isPending}
            onClick={() => contactToDelete && deleteContactMutation.mutate(contactToDelete.id)}
          >
            Delete
          </Button>
        </Group>
      </Modal>
    </Container>
  );
}
