import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Card,
  Group,
  Select,
  Stack,
  Text,
  ThemeIcon,
  rem,
} from '@mantine/core';
import { Phone } from '@boxicons/react';

import type { EmergencyContact } from '../../../shared/types';

interface IncidentContactProps {
  contacts: EmergencyContact[];
  /** Agency that answers for this incident type, named when none is set. */
  responder: string;
}

/**
 * Who to call for this kind of incident. The operator picks a contact from the
 * dropdown, then Call dials that number; the agency name is spelled out when
 * no contact is configured, so a missing contact reads as a gap rather than a
 * broken button.
 */
export const IncidentContact = ({ contacts, responder }: IncidentContactProps) => {
  const options = useMemo(
    () =>
      contacts.map((contact) => ({
        value: String(contact.id),
        label: contact.category
          ? `${contact.name} (${contact.category})`
          : contact.name,
      })),
    [contacts],
  );

  /*
   * React Query hands back a new array on every refetch, so the selection is
   * kept in step with the contact ids rather than the array identity.
   */
  const contactKey = contacts.map((contact) => contact.id).join(',');

  const [selectedId, setSelectedId] = useState<string | null>(
    contacts.length ? String(contacts[0].id) : null,
  );

  useEffect(() => {
    setSelectedId((current) => {
      if (contacts.length === 0) return null;
      if (current && contacts.some((contact) => String(contact.id) === current)) {
        return current;
      }
      return String(contacts[0].id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactKey]);

  const selected =
    contacts.find((contact) => String(contact.id) === selectedId) ?? null;

  return (
    <Card withBorder radius="lg" p="md" mb="md">
      <Group
        gap={rem(10)}
        wrap="nowrap"
        mb={contacts.length ? 'sm' : 0}
        style={{ minWidth: 0 }}
      >
        <ThemeIcon size={38} radius="xl" variant="light" color="red" style={{ flexShrink: 0 }}>
          <Phone width={18} height={18} />
        </ThemeIcon>

        <Box style={{ minWidth: 0 }}>
          <Text fz={rem(12)} c="dimmed" lh={1.3}>
            Emergency contact
          </Text>
          <Text fz={rem(15)} fw={600} lh={1.35} truncate>
            {contacts.length ? 'Choose who to call' : `No ${responder} contact`}
          </Text>
        </Box>
      </Group>

      {contacts.length > 0 && (
        <Stack gap="sm">
          <Select
            data={options}
            value={selectedId}
            onChange={setSelectedId}
            placeholder="Select a contact"
            aria-label="Choose who to contact"
            allowDeselect={false}
            searchable
          />

          {selected && (
            <Text fz={rem(13)} c="dimmed" lh={1.35}>
              {selected.phone_number}
            </Text>
          )}

          <Button
            component="a"
            href={selected ? `tel:${selected.phone_number}` : undefined}
            color="red"
            radius="md"
            size="md"
            disabled={!selected}
            leftSection={<Phone width={16} height={16} />}
            fullWidth
          >
            Call
          </Button>
        </Stack>
      )}
    </Card>
  );
};
