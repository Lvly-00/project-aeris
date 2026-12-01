import { Stack, TextInput } from '@mantine/core';
import { User } from '@boxicons/react';

interface EditNameFieldsProps {
  firstName: string;
  lastName: string;
  errors: Record<string, string>;
  onFirstNameChange: (value: string) => void;
  onLastNameChange: (value: string) => void;
}

const DIMMED = 'var(--mantine-color-dimmed)';

const labelStyles = {
  label: {
    color: 'var(--mantine-color-orange-6)',
    fontWeight: 600 as const,
    fontSize: '13px',
    marginBottom: '4px',
  },
};

export function EditNameFields({
  firstName,
  lastName,
  errors,
  onFirstNameChange,
  onLastNameChange,
}: EditNameFieldsProps) {
  return (
    <Stack gap="md">
      <TextInput
        label="First name"
        withAsterisk
        placeholder="Enter first name"
        value={firstName}
        onChange={(event) => onFirstNameChange(event.currentTarget.value)}
        error={errors.first_name}
        radius="md"
        size="md"
        maxLength={100}
        autoComplete="given-name"
        leftSection={<User width={17} height={17} color={DIMMED} />}
        styles={labelStyles}
      />
      <TextInput
        label="Last name"
        withAsterisk
        placeholder="Enter last name"
        value={lastName}
        onChange={(event) => onLastNameChange(event.currentTarget.value)}
        error={errors.last_name}
        radius="md"
        size="md"
        maxLength={100}
        autoComplete="family-name"
        leftSection={<User width={17} height={17} color={DIMMED} />}
        styles={labelStyles}
      />
    </Stack>
  );
}
