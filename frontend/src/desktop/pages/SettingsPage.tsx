import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  Container,
  Grid,
  Group,
  Modal,
  Paper,
  Skeleton,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  ThemeIcon,
  Title,
  rem,
} from '@mantine/core';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { Check, ChevronLeft } from '@boxicons/react';
import { aiAPI, auditAPI, contactsAPI } from '../../shared/services/api';
import {
  AiConfigPanel,
  DEFAULT_DETECTION_ENABLED,
  DEFAULT_GLOBAL_THRESHOLD,
  DEFAULT_TYPE_THRESHOLD,
  INCIDENT_TYPES,
} from '../components/Settings/AiConfigPanel';
import { ContactsPanel } from '../components/Settings/ContactsPanel';
import { AddContactModal } from '../components/Settings/AddContactModal';
import { EditContactModal } from '../components/Settings/EditContactModal';
import { DeleteContactsModal } from '../components/Settings/ContactDeleteModals';
import { TermsPanel } from '../components/Settings/TermsPanel';
import { PrivacyPanel } from '../components/Settings/PrivacyPanel';
import { FIELD_BUTTON_FONT_SIZE, FIELD_BUTTON_HEIGHT } from '../../shared/theme/formFieldStyles';
import type { Contact } from '../components/Settings/contactTypes';

const CONTACTS_PER_PAGE = 10;

// Sidebar sticks below the desktop navbar (80px) and the layout's 24px top padding.
const SIDEBAR_TOP = 'calc(var(--aeris-titlebar-height, 0px) + 80px + 24px)';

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
  const [detectionEnabled, setDetectionEnabled] = useState<boolean | null>(null);
  const [configFormKey, setConfigFormKey] = useState(0);
  const [restoredDefaultsPending, setRestoredDefaultsPending] = useState(false);

  // ── Contacts table state ──────────────────────────────────────────────────
  const [contactSearch, setContactSearch] = useState('');
  const [contactPage, setContactPage] = useState(1);
  const [selectedContactIds, setSelectedContactIds] = useState<number[]>([]);

  // ── Modal state ───────────────────────────────────────────────────────────
  const [addOpened, setAddOpened] = useState(false);
  const [contactToEdit, setContactToEdit] = useState<Contact | null>(null);
  const [contactToDelete, setContactToDelete] = useState<Contact | null>(null);
  const [bulkDeleteOpened, setBulkDeleteOpened] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [configSuccessOpened, setConfigSuccessOpened] = useState(false);
  const [configSuccessTitle, setConfigSuccessTitle] = useState('AI Configuration Saved');
  const [configSuccessMessage, setConfigSuccessMessage] = useState(
    'Your AI configuration has been saved successfully.',
  );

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
    mutationFn: ({
      payload,
      restoredDefaults,
      changes,
    }: {
      payload: Record<string, unknown>;
      restoredDefaults: boolean;
      changes: Array<{ field: string; from?: number | boolean; to?: number | boolean }>;
    }) => aiAPI.updateConfig(payload),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['ai-config'] });
      if (variables.changes.length > 0) {
        auditAPI
          .logAiConfig(variables.changes)
          .then(() => {
            queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
            queryClient.invalidateQueries({ queryKey: ['audit-actions'] });
          })
          .catch(() => {
            /* AI config saved even if audit logging fails */
          });
      }
      setConfigSuccessTitle(
        variables.restoredDefaults ? 'AI Configuration Restored' : 'AI Configuration Saved',
      );
      setConfigSuccessMessage(
        variables.restoredDefaults
          ? 'AI settings have been restored to their default values.'
          : 'Your AI configuration has been saved successfully.',
      );
      setConfigSuccessOpened(true);
      setRestoredDefaultsPending(false);
    },
    onError: () =>
      notifications.show({ title: 'Error', message: 'Failed to save AI configuration', color: 'red' }),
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
  const buildAiConfigChanges = () => {
    if (restoredDefaultsPending) {
      return [{ field: 'restored_defaults', to: true }];
    }

    const changes: Array<{ field: string; from?: number | boolean; to?: number | boolean }> = [];

    const previousDetection = aiConfig?.detection_enabled ?? DEFAULT_DETECTION_ENABLED;
    const nextDetection = detectionEnabled ?? previousDetection;
    if (nextDetection !== previousDetection) {
      changes.push({ field: 'detection_enabled', from: previousDetection, to: nextDetection });
    }

    const previousConf = aiConfig?.confidence_threshold ?? DEFAULT_GLOBAL_THRESHOLD;
    const nextConf = confThreshold ?? previousConf;
    if (nextConf !== previousConf) {
      changes.push({ field: 'confidence_threshold', from: previousConf, to: nextConf });
    }

    INCIDENT_TYPES.forEach((type) => {
      const previous = aiConfig?.type_thresholds?.[type] ?? DEFAULT_TYPE_THRESHOLD;
      const next = typeThresholds[type] ?? previous;
      if (next !== previous) {
        changes.push({ field: `type_thresholds.${type}`, from: previous, to: next });
      }
    });

    return changes;
  };

  const handleSaveConfig = () => {
    const payload: Record<string, unknown> = {
      confidence_threshold: Number(
        confThreshold ?? aiConfig?.confidence_threshold ?? DEFAULT_GLOBAL_THRESHOLD,
      ),
      detection_enabled: detectionEnabled ?? aiConfig?.detection_enabled ?? DEFAULT_DETECTION_ENABLED,
    };
    if (Object.keys(typeThresholds).length > 0) {
      payload.type_thresholds = typeThresholds;
    }
    saveConfigMutation.mutate({
      payload,
      restoredDefaults: restoredDefaultsPending,
      changes: buildAiConfigChanges(),
    });
  };

  const handleCancelConfig = () => {
    setConfThreshold(null);
    setTypeThresholds({});
    setDetectionEnabled(null);
    setRestoredDefaultsPending(false);
    setConfigFormKey((key) => key + 1);
  };

  const handleRestoreDefaultConfig = () => {
    setConfThreshold(DEFAULT_GLOBAL_THRESHOLD);
    setTypeThresholds(
      INCIDENT_TYPES.reduce<Record<string, number>>((thresholds, type) => {
        thresholds[type] = DEFAULT_TYPE_THRESHOLD;
        return thresholds;
      }, {}),
    );
    setDetectionEnabled(DEFAULT_DETECTION_ENABLED);
    setRestoredDefaultsPending(true);
    setConfigFormKey((key) => key + 1);
  };

  const handleBulkDelete = async () => {
    const ids = [...selectedContactIds];
    setBulkDeleting(true);
    try {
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
    } finally {
      setBulkDeleting(false);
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
      {/* Page header */}
      <Box mb="xl" pt="xl">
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
            <Title order={2} fw={700} style={{ letterSpacing: '-0.5px' }}>
              SETTINGS
            </Title>
            <Text fz="md" c="dimmed" fw={500}>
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
                key={configFormKey}
                aiConfig={aiConfig}
                confThreshold={confThreshold}
                typeThresholds={typeThresholds}
                detectionEnabled={detectionEnabled}
                saving={saveConfigMutation.isPending}
                onConfThresholdChange={(value) => {
                  setRestoredDefaultsPending(false);
                  setConfThreshold(value);
                }}
                onTypeThresholdChange={(type, value) => {
                  setRestoredDefaultsPending(false);
                  setTypeThresholds((prev) => ({ ...prev, [type]: value }));
                }}
                onDetectionEnabledChange={(value) => {
                  setRestoredDefaultsPending(false);
                  setDetectionEnabled(value);
                }}
                onCancel={handleCancelConfig}
                onRestoreDefaults={handleRestoreDefaultConfig}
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

      <DeleteContactsModal
        opened={contactToDelete !== null}
        contacts={contacts}
        selectedIds={contactToDelete ? [contactToDelete.id] : []}
        loading={deleteContactMutation.isPending}
        onClose={() => setContactToDelete(null)}
        onConfirm={() => {
          if (contactToDelete) deleteContactMutation.mutate(contactToDelete.id);
        }}
      />

      <DeleteContactsModal
        opened={bulkDeleteOpened}
        contacts={contacts}
        selectedIds={selectedContactIds}
        loading={bulkDeleting}
        onClose={() => setBulkDeleteOpened(false)}
        onConfirm={handleBulkDelete}
      />

      <Modal
        opened={configSuccessOpened}
        onClose={() => setConfigSuccessOpened(false)}
        centered
        size="md"
        radius="lg"
        padding={0}
        withCloseButton={false}
        closeOnClickOutside
        closeOnEscape
        aria-label={configSuccessTitle}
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
            {configSuccessTitle}
          </Text>

          <Stack gap="sm" align="center" py="xs" w="100%">
            <Text fz={rem(14)} c="dimmed" ta="center" lh={1.6} maw={rem(320)}>
              {configSuccessMessage}
            </Text>
          </Stack>

          <Group grow gap="sm" mt="xl" w="100%" wrap="nowrap">
            <Button
              h={FIELD_BUTTON_HEIGHT}
              fz={FIELD_BUTTON_FONT_SIZE}
              radius="md"
              color="orange"
              fw={700}
              onClick={() => setConfigSuccessOpened(false)}
            >
              Done
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Container>
  );
}
