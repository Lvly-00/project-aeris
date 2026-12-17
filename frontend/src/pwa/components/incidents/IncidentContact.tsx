import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Card,
  Group,
  Select,
  Text,
  ThemeIcon,
  rem,
} from '@mantine/core';
import { Phone } from '@boxicons/react';

import type { EmergencyContact } from '../../../shared/types';
import { formFieldStyles } from '../../../shared/theme/formFieldStyles';

interface IncidentContactProps {
  contacts: EmergencyContact[];
  /** Agency that answers for this incident type, named when none is set. */
  responder: string;
  /** True until the incident is verified; the Call button stays disabled. */
  disabled?: boolean;
}

/**
 * Who to call for this kind of incident. The dropdown on the left picks a
 * contact and Call on the right dials it; the agency name is spelled out when
 * no contact is configured, so a missing contact reads as a gap rather than a
 * broken button.
 */
export const IncidentContact = ({ contacts, responder, disabled = false }: IncidentContactProps) => {
  const options = useMemo(
    () =>
      contacts.map((contact) => ({
        value: String(contact.id),
        label: contact.name,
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
      <Group justify="space-between" align="center" gap="sm" wrap="nowrap">
        {contacts.length > 0 ? (
          <Select
            data={options}
            value={selectedId}
            onChange={setSelectedId}
            placeholder="Select a contact"
            aria-label="Choose who to contact"
            allowDeselect={false}
            searchable
            leftSection={<Phone width={16} height={16} />}
            size="md"
            styles={formFieldStyles}
            style={{ flex: 1, minWidth: 0 }}
          />
        ) : (
          <Group gap={rem(10)} wrap="nowrap" style={{ flex: 1, minWidth: 0 }}>
            <ThemeIcon
              size={38}
              radius="xl"
              variant="light"
              color="red"
              style={{ flexShrink: 0 }}
            >
              <Phone width={18} height={18} />
            </ThemeIcon>

            <Box style={{ minWidth: 0 }}>
              <Text fz={rem(12)} c="dimmed" lh={1.3}>
                Emergency contact
              </Text>
              <Text fz={rem(15)} fw={600} lh={1.35} truncate>
                No {responder} contact
              </Text>
            </Box>
          </Group>
        )}

        <Button
          component="a"
          href={selected && !disabled ? `tel:${selected.phone_number}` : undefined}
          color="red"
          radius="md"
          size="md"
          disabled={disabled || !selected}
          leftSection={<Phone width={16} height={16} />}
          style={{ flexShrink: 0 }}
          onClick={(e) => {
            if (disabled || !selected) e.preventDefault();
          }}
        >
          Call
        </Button>
      </Group>
    </Card>
  );
};
