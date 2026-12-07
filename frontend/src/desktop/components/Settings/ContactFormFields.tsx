import { Select, Stack, TextInput } from '@mantine/core';
import { Phone, User } from '@boxicons/react';
import { formFieldStyles } from '../../../shared/theme/formFieldStyles';
import { CONTACT_CATEGORIES, CONTACT_NUMBER_MAX } from './contactTypes';

const INPUT_STYLES = {
  ...formFieldStyles,
  input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
};

interface ContactFormFieldsProps {
  name: string;
  number: string;
  category: string | null;
  nameError: string | null;
  numberError: string | null;
  onNameChange: (value: string) => void;
  onNumberChange: (value: string) => void;
  onCategoryChange: (value: string | null) => void;
}

export function ContactFormFields({
  name,
  number,
  category,
  nameError,
  numberError,
  onNameChange,
  onNumberChange,
  onCategoryChange,
}: ContactFormFieldsProps) {
  return (
    <Stack gap="lg">
      <TextInput
        label="Contact Name"
        withAsterisk
        placeholder="e.g. Barangay Tanod"
        value={name}
        onChange={(e) => onNameChange(e.currentTarget.value)}
        error={nameError}
        size="md"
        radius="md"
        maxLength={100}
        leftSection={<User width={18} height={18} color="var(--mantine-color-dimmed)" />}
        styles={INPUT_STYLES}
      />

      <TextInput
        label="Contact Number"
        withAsterisk
        placeholder="e.g. 09171234567"
        value={number}
        onChange={(e) => {
          const digitsOnly = e.currentTarget.value.replace(/\D/g, '').slice(0, CONTACT_NUMBER_MAX);
          onNumberChange(digitsOnly);
        }}
        error={numberError}
        size="md"
        radius="md"
        maxLength={CONTACT_NUMBER_MAX}
        inputMode="numeric"
        leftSection={<Phone width={18} height={18} color="var(--mantine-color-dimmed)" />}
        styles={INPUT_STYLES}
      />

      <Select
        label="Category"
        placeholder="Select agency"
        value={category}
        onChange={onCategoryChange}
        data={CONTACT_CATEGORIES as unknown as { value: string; label: string }[]}
        clearable
        size="md"
        radius="md"
        comboboxProps={{ zIndex: 1200 }}
        leftSection={<Phone width={18} height={18} color="var(--mantine-color-dimmed)" />}
        styles={INPUT_STYLES}
      />
    </Stack>
  );
}
