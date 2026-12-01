import { Stack, TextInput } from '@mantine/core';
import { Envelope, Lock } from '@boxicons/react';

import NoCopyPasswordInput from '../../NoCopyPasswordInput';

interface ChangeEmailFieldsProps {
  newEmail: string;
  password: string;
  errors: Record<string, string>;
  onNewEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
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

export function ChangeEmailFields({
  newEmail,
  password,
  errors,
  onNewEmailChange,
  onPasswordChange,
}: ChangeEmailFieldsProps) {
  return (
    <Stack gap="md">
      <TextInput
        label="New email address"
        withAsterisk
        placeholder="name@example.com"
        value={newEmail}
        onChange={(event) => onNewEmailChange(event.currentTarget.value)}
        error={errors.new_email}
        radius="md"
        size="md"
        type="email"
        maxLength={254}
        autoComplete="email"
        inputMode="email"
        leftSection={<Envelope width={17} height={17} color={DIMMED} />}
        styles={{ ...labelStyles, section: { color: DIMMED } }}
      />
      <NoCopyPasswordInput
        label="Current password"
        withAsterisk
        placeholder="Enter your password to confirm"
        value={password}
        onChange={(event) => onPasswordChange(event.currentTarget.value)}
        error={errors.password}
        radius="md"
        size="md"
        maxLength={128}
        autoComplete="current-password"
        leftSection={<Lock width={17} height={17} color={DIMMED} />}
        styles={{ ...labelStyles, section: { color: DIMMED } }}
      />
    </Stack>
  );
}
