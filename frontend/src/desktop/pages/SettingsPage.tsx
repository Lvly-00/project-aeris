import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  Container,
  Grid,
  Group,
  Paper,
  Skeleton,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  Title,
  rem,
} from '@mantine/core';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { ChevronLeft } from '@boxicons/react';
import { aiAPI, contactsAPI } from '../../shared/services/api';
import { AiConfigPanel } from '../components/Settings/AiConfigPanel';
import { ContactsPanel } from '../components/Settings/ContactsPanel';
import { AddContactModal } from '../components/Settings/AddContactModal';
import { EditContactModal } from '../components/Settings/EditContactModal';
import { SingleDeleteContactModal, BulkDeleteContactsModal } from '../components/Settings/ContactDeleteModals';
import { TermsPanel } from '../components/Settings/TermsPanel';
import { PrivacyPanel } from '../components/Settings/PrivacyPanel';
import type { Contact } from '../components/Settings/contactTypes';

const CONTACTS_PER_PAGE = 10;

// Desktop navbar height (sticky at titlebar offset).
const NAV_HEIGHT = 80;
// Settings page header height (sticky just below the navbar).
const PAGE_HEADER_HEIGHT = 72;
// Sidebar sticks below both.
const SIDEBAR_TOP = `calc(var(--aeris-titlebar-height, 0px) + ${NAV_HEIGHT}px + ${PAGE_HEADER_HEIGHT}px + 24px)`;

export default function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const VALID_TABS = ['ai', 'contacts', 'terms', 'privacy'] as const;
  type SettingsTab = typeof VALID_TABS[number];

  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    const tab = searchParams.get('tab');
    if (tab === 'system') return 'contacts';
    if (tab === 'about') return 'ai';
    return (VALID_TABS as readonly string[]).includes(tab ?? '')
      ? (tab as SettingsTab)
      : 'ai';
  });

  // ── AI config state ───────────────────────────────────────────────────────
  const [confThreshold, setConfThreshold] = useState<number | null>(null);
  const [typeThresholds, setTypeThresholds] = useState<Record<string, number>>({});

  // ── Contacts table state ──────────────────────────────────────────────────
  const [contactSearch, setContactSearch] = useState('');
  const [contactPage, setContactPage] = useState(1);
  const [selectedContactIds, setSelectedContactIds] = useState<number[]>([]);

  // ── Modal state ───────────────────────────────────────────────────────────
  const [addOpened, setAddOpened] = useState(false);
  const [contactToEdit, setContactToEdit] = useState<Contact | null>(null);
  const [contactToDelete, setContactToDelete] = useState<Contact | null>(null);
  const [bulkDeleteOpened, setBulkDeleteOpened] = useState(false);

  const queryClient = useQueryClient();

  // ── Queries ───────────────────────────────────────────────────────────────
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

  const { data: contacts = [], isLoading: contactsLoading } = useQuery({
    queryKey: ['contacts'],
    queryFn: async () => {
      const res = await contactsAPI.list();
      return (res.data.results || res.data) as Contact[];
    },
    enabled: activeTab === 'contacts',
  });

  // ── Mutations ─────────────────────────────────────────────────────────────
  const saveConfigMutation = useMutation({
    mutationFn: (data: any) => aiAPI.updateConfig(data),
    onSuccess: () =>
      notifications.show({ title: 'Success', message: 'Configuration saved', color: 'green' }),
    onError: () =>
      notifications.show({ title: 'Error', message: 'Failed to save configuration', color: 'red' }),
  });

  const createContactMutation = useMutation({
    mutationFn: (data: { name: string; phone_number: string; category?: string }) =>
      contactsAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      setAddOpened(false);
      notifications.show({ title: 'Success', message: 'Contact added', color: 'green' });
    },
    onError: (err: any) =>
      notifications.show({
        title: 'Error',
        message:
          err.response?.data?.name?.[0] ||
          err.response?.data?.phone_number?.[0] ||
          'Failed to add contact',
        color: 'red',
      }),
  });

  const updateContactMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: { name: string; phone_number: string; category?: string } }) =>
      contactsAPI.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      setContactToEdit(null);
      notifications.show({ title: 'Success', message: 'Contact updated', color: 'green' });
    },
    onError: (err: any) =>
      notifications.show({
        title: 'Error',
        message:
          err.response?.data?.name?.[0] ||
          err.response?.data?.phone_number?.[0] ||
          'Failed to update contact',
        color: 'red',
      }),
  });

  const deleteContactMutation = useMutation({
    mutationFn: (id: number) => contactsAPI.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      setContactToDelete(null);
      notifications.show({ title: 'Success', message: 'Contact deleted', color: 'green' });
    },
    onError: () =>
      notifications.show({ title: 'Error', message: 'Failed to delete contact', color: 'red' }),
  });

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleSaveConfig = () => {
    const payload: Record<string, unknown> = {
      confidence_threshold: Number(confThreshold ?? aiConfig?.confidence_threshold ?? 0.3),
    };
    if (Object.keys(typeThresholds).length > 0) {
      payload.type_thresholds = typeThresholds;
    }
    saveConfigMutation.mutate(payload);
  };

  const handleBulkDelete = async () => {
    const ids = [...selectedContactIds];
    const results = await Promise.allSettled(ids.map((id) => contactsAPI.delete(id)));
    const failed = results.filter((r) => r.status === 'rejected').length;
    const succeeded = results.length - failed;
    queryClient.invalidateQueries({ queryKey: ['contacts'] });
    setSelectedContactIds([]);
    setBulkDeleteOpened(false);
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
  };

  const handleToggleSelectAll = (filtered: Contact[]) => {
    const allSelected = selectedContactIds.length === filtered.length;
    setSelectedContactIds(allSelected ? [] : filtered.map((c) => c.id));
  };

  const handleToggleSelect = (id: number) => {
    setSelectedContactIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab === 'system') setActiveTab('contacts');
    else if (tab && (VALID_TABS as readonly string[]).includes(tab))
      setActiveTab(tab as SettingsTab);
  }, [searchParams]);

  // ── Loading skeleton ──────────────────────────────────────────────────────
  if (configLoading && activeTab === 'ai') {
    return (
      <Container
        size="xl"
        py="xl"
        aria-busy="true"
        aria-label="Loading settings"
        style={{ backgroundColor: 'var(--mantine-color-body)', minHeight: '100vh' }}
      >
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
          <Grid.Col span={{ base: 12, md: 3 }}>
            <Paper withBorder radius={15} p={30}>
              <Stack gap="xs">
                {[0, 1].map((row) => <Skeleton key={row} h={rem(40)} radius="md" />)}
              </Stack>
            </Paper>
          </Grid.Col>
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

  // ── Derive filtered list once so ContactsPanel and toggleSelectAll share it ──
  const filteredContacts = contacts.filter((c) => {
    const q = contactSearch.toLowerCase().trim();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.phone_number.toLowerCase().includes(q);
  });

  return (
    <Container size="xl" pb="xl" style={{ backgroundColor: 'var(--mantine-color-body)', minHeight: '100vh' }}>
      {/* Page header — sticks flush below the navbar */}
      <Box
        py="md"
        style={{
          position: 'sticky',
          top: `calc(var(--aeris-titlebar-height, 0px) + ${NAV_HEIGHT}px)`,
          zIndex: 40,
          backgroundColor: 'var(--mantine-color-body)',

        }}
      >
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
          const next = (v as SettingsTab) || 'ai';
          setActiveTab(next);
          setSearchParams({ tab: next }, { replace: true });
        }}
        variant="unstyled"
      >
        <Grid gutter={30} pt="xl">
          {/* Sidebar */}
          <Grid.Col span={{ base: 12, md: 3 }}>
            <Paper
              withBorder
              radius={15}
              p={30}
              style={{ position: 'sticky', top: SIDEBAR_TOP }}
            >
              <Stack gap="xs">
                <Text size="xs" c="dimmed" fw={700} tt="uppercase" mb="xs">Settings Menu</Text>

                {([
                  { tab: 'ai', label: 'AI Configuration' },
                  { tab: 'contacts', label: 'Contacts' },
                ] as const).map(({ tab, label }) => (
                  <Button
                    key={tab}
                    variant={activeTab === tab ? 'light' : 'subtle'}
                    color={activeTab === tab ? 'orange' : 'gray'}
                    size="md"
                    fw={600}
                    w="100%"
                    onClick={() => {
                      setActiveTab(tab);
                      setSearchParams({ tab }, { replace: true });
                    }}
                    styles={{ label: { justifyContent: 'flex-start' } }}
                  >
                    {label}
                  </Button>
                ))}

                <Text size="xs" c="dimmed" fw={700} tt="uppercase" mt="md" mb="xs">Legal</Text>

                {([
                  { tab: 'terms', label: 'Terms of Use' },
                  { tab: 'privacy', label: 'Privacy Policy' },
                ] as const).map(({ tab, label }) => (
                  <Button
                    key={tab}
                    variant={activeTab === tab ? 'light' : 'subtle'}
                    color={activeTab === tab ? 'orange' : 'gray'}
                    size="md"
                    fw={600}
                    w="100%"
                    onClick={() => {
                      setActiveTab(tab);
                      setSearchParams({ tab }, { replace: true });
                    }}
                    styles={{ label: { justifyContent: 'flex-start' } }}
                  >
                    {label}
                  </Button>
                ))}
              </Stack>
            </Paper>
          </Grid.Col>

          {/* Main content */}
          <Grid.Col span={{ base: 12, md: 9 }}>
            <Tabs.Panel value="ai">
              <AiConfigPanel
                aiConfig={aiConfig}
                confThreshold={confThreshold}
                typeThresholds={typeThresholds}
                saving={saveConfigMutation.isPending}
                onConfThresholdChange={setConfThreshold}
                onTypeThresholdChange={(type, value) =>
                  setTypeThresholds((prev) => ({ ...prev, [type]: value }))
                }
                onSave={handleSaveConfig}
              />
            </Tabs.Panel>

            <Tabs.Panel value="contacts">
              <ContactsPanel
                contacts={contacts}
                loading={contactsLoading}
                search={contactSearch}
                page={contactPage}
                perPage={CONTACTS_PER_PAGE}
                selectedIds={selectedContactIds}
                onSearchChange={(v) => { setContactSearch(v); setContactPage(1); }}
                onPageChange={setContactPage}
                onToggleSelectAll={() => handleToggleSelectAll(filteredContacts)}
                onToggleSelect={handleToggleSelect}
                onAddClick={() => setAddOpened(true)}
                onEditClick={setContactToEdit}
                onDeleteClick={setContactToDelete}
                onBulkDeleteClick={() => setBulkDeleteOpened(true)}
              />
            </Tabs.Panel>

            <Tabs.Panel value="terms">
              <TermsPanel />
            </Tabs.Panel>

            <Tabs.Panel value="privacy">
              <PrivacyPanel />
            </Tabs.Panel>
          </Grid.Col>
        </Grid>
      </Tabs>

      {/* Modals */}
      <AddContactModal
        opened={addOpened}
        loading={createContactMutation.isPending}
        onClose={() => setAddOpened(false)}
        onSubmit={(data) => createContactMutation.mutate(data)}
      />

      <EditContactModal
        contact={contactToEdit}
        loading={updateContactMutation.isPending}
        onClose={() => setContactToEdit(null)}
        onSubmit={(id, data) => updateContactMutation.mutate({ id, data })}
      />

      <SingleDeleteContactModal
        contact={contactToDelete}
        loading={deleteContactMutation.isPending}
        onClose={() => setContactToDelete(null)}
        onConfirm={(id) => deleteContactMutation.mutate(id)}
      />

      <BulkDeleteContactsModal
        opened={bulkDeleteOpened}
        contacts={contacts}
        selectedIds={selectedContactIds}
        onClose={() => setBulkDeleteOpened(false)}
        onConfirm={handleBulkDelete}
      />
    </Container>
  );
}
