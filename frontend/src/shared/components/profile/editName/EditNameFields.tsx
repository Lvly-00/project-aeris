import { Stack, TextInput } from '@mantine/core';
import { User } from '@boxicons/react';

import { formFieldStyles } from '../../../theme/formFieldStyles';

interface EditNameFieldsProps {
  firstName: string;
  lastName: string;
  errors: Record<string, string>;
  onFirstNameChange: (value: string) => void;
  onLastNameChange: (value: string) => void;
}

const DIMMED = 'var(--mantine-color-dimmed)';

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
        styles={formFieldStyles}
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
        styles={formFieldStyles}
      />
    </Stack>
  );
}
