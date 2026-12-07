import { useState } from 'react';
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
import { Phone, X } from '@boxicons/react';
import { FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../../../shared/theme/formFieldStyles';
import { PHONE_PATTERN, CONTACT_NUMBER_MAX } from './contactTypes';
import { ContactFormFields } from './ContactFormFields';

interface AddContactModalProps {
  opened: boolean;
  loading: boolean;
  onClose: () => void;
  onSubmit: (data: { name: string; phone_number: string; category?: string }) => void;
}

export function AddContactModal({ opened, loading, onClose, onSubmit }: AddContactModalProps) {
  const [name, setName] = useState('');
  const [number, setNumber] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [numberError, setNumberError] = useState<string | null>(null);

  const reset = () => {
    setName('');
    setNumber('');
    setCategory(null);
    setNameError(null);
    setNumberError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = () => {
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

    onSubmit({
      name: trimmedName,
      phone_number: trimmedNumber,
      ...(category ? { category } : {}),
    });

    // Reset only after a successful submit; the parent controls `opened`.
    reset();
  };

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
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
            <Phone width={28} height={28} style={{ color: 'white', display: 'block' }} />
          </Box>
          <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
            <Title order={3} fw={700}>Add Contact</Title>
            <Text c="dimmed" fz="sm" fw={400} style={{ maxWidth: 320, lineHeight: 1.4 }}>
              Add a new contact.
            </Text>
          </Stack>
        </Group>
        <ActionIcon
          variant="transparent"
          color="gray"
          onClick={handleClose}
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
            onClick={handleClose}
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
            Save
          </Button>
        </Group>
      </Box>
    </Modal>
  );
}
