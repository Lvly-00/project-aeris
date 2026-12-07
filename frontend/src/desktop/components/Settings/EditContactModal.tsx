import { useEffect, useState } from 'react';
import {
  ActionIcon,
  Box,
  Button,
  Divider,
  Group,
  Modal,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { Edit, X } from '@boxicons/react';
import { FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../../../shared/theme/formFieldStyles';
import { Contact, PHONE_PATTERN, CONTACT_NUMBER_MAX } from './contactTypes';
import { ContactFormFields } from './ContactFormFields';

interface EditContactModalProps {
  contact: Contact | null;
  loading: boolean;
  onClose: () => void;
  onSubmit: (id: number, data: { name: string; phone_number: string; category?: string }) => void;
}

export function EditContactModal({ contact, loading, onClose, onSubmit }: EditContactModalProps) {
  const [name, setName] = useState('');
  const [number, setNumber] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [numberError, setNumberError] = useState<string | null>(null);

  // Seed fields whenever a new contact is opened for editing.
  useEffect(() => {
    if (contact) {
      setName(contact.name);
      setNumber(contact.phone_number);
      setCategory(contact.category ?? null);
      setNameError(null);
      setNumberError(null);
    }
  }, [contact]);

  const handleSubmit = () => {
    if (!contact) return;

    const trimmedName = name.trim();
    const trimmedNumber = number.trim();

    const nextNameError = trimmedName ? null : 'Contact name is required';
    const nextNumberError = !trimmedNumber
      ? 'Contact number is required'
      : !PHONE_PATTERN.test(trimmedNumber) || trimmedNumber.length !== CONTACT_NUMBER_MAX
        ? `Enter a valid ${CONTACT_NUMBER_MAX}-digit contact number`
        : null;

    setNameError(nextNameError);
    setNumberError(nextNumberError);
    if (nextNameError || nextNumberError) return;

    onSubmit(contact.id, {
      name: trimmedName,
      phone_number: trimmedNumber,
      ...(category ? { category } : {}),
    });
  };

  return (
    <Modal
      opened={contact !== null}
      onClose={onClose}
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
            style={{
              borderRadius: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Edit width={28} height={28} style={{ color: 'white', display: 'block' }} />
          </Box>
          <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
            <Title order={3} fw={700}>Edit Contact</Title>
            <Text c="dimmed" fz="sm" fw={400} style={{ maxWidth: 320, lineHeight: 1.4 }}>
              Update the contact's name, number, or category.
            </Text>
          </Stack>
        </Group>
        <ActionIcon
          variant="transparent"
          color="gray"
          onClick={onClose}
          disabled={loading}
          aria-label="Close"
        >
          <X width={24} height={24} />
        </ActionIcon>
      </Group>
      <Divider mx="-xl" mb="xl" />

      <ContactFormFields
        name={name}
        number={number}
        category={category}
        nameError={nameError}
        numberError={numberError}
        onNameChange={(v) => { setName(v); if (nameError) setNameError(null); }}
        onNumberChange={(v) => { setNumber(v); if (numberError) setNumberError(null); }}
        onCategoryChange={setCategory}
      />

      <Box
        mx="-xl"
        px="xl"
        pt="md"
        mt="lg"
        style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
      >
        <Group grow gap="sm">
          <Button
            type="button"
            variant="default"
            size="md"
            h={FIELD_BUTTON_HEIGHT}
            fz={FIELD_BUTTON_FONT_SIZE}
            radius="md"
            fw={600}
            disabled={loading}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            color="orange"
            size="md"
            h={FIELD_BUTTON_HEIGHT}
            fz={FIELD_BUTTON_FONT_SIZE}
            radius="md"
            fw={700}
            loading={loading}
            onClick={handleSubmit}
          >
            Update
          </Button>
        </Group>
      </Box>
    </Modal>
  );
}
