import { Box, Stack } from '@mantine/core';
import { Lock } from '@boxicons/react';

import PasswordRequirements from '../../PasswordRequirements';
import NoCopyPasswordInput from '../../NoCopyPasswordInput';

interface ChangePasswordFieldsProps {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  errors: Record<string, string>;
  onCurrentPasswordChange: (value: string) => void;
  onNewPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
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

export function ChangePasswordFields({
  currentPassword,
  newPassword,
  confirmPassword,
  errors,
  onCurrentPasswordChange,
  onNewPasswordChange,
  onConfirmPasswordChange,
}: ChangePasswordFieldsProps) {
  return (
    <Stack gap="md">
      <NoCopyPasswordInput
        label="Current password"
        withAsterisk
        placeholder="Enter your current password"
        value={currentPassword}
        onChange={(event) => onCurrentPasswordChange(event.currentTarget.value)}
        error={errors.current_password}
        radius="md"
        size="md"
        maxLength={128}
        autoComplete="current-password"
        leftSection={<Lock width={17} height={17} color={DIMMED} />}
        styles={labelStyles}
      />

      <Box>
        <NoCopyPasswordInput
          label="New password"
          withAsterisk
          placeholder="Enter a new password"
          value={newPassword}
          onChange={(event) => onNewPasswordChange(event.currentTarget.value)}
          error={errors.new_password}
          radius="md"
          size="md"
          maxLength={128}
          autoComplete="new-password"
          leftSection={<Lock width={17} height={17} color={DIMMED} />}
          styles={labelStyles}
        />
        <Box mt="xs">
          <PasswordRequirements password={newPassword} />
        </Box>
      </Box>

      <NoCopyPasswordInput
        label="Confirm new password"
        withAsterisk
        placeholder="Re-enter your new password"
        value={confirmPassword}
        onChange={(event) => onConfirmPasswordChange(event.currentTarget.value)}
        error={errors.confirm_password}
        radius="md"
        size="md"
        maxLength={128}
        autoComplete="new-password"
        leftSection={<Lock width={17} height={17} color={DIMMED} />}
        styles={labelStyles}
      />
    </Stack>
  );
}
