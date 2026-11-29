import { Box, Stack } from '@mantine/core';
import { Lock } from '@boxicons/react';

import PasswordRequirements from '../../PasswordRequirements';
import NoCopyPasswordInput from '../../NoCopyPasswordInput';
import { ModalFieldLabel } from '../../modals/ModalFieldLabel';
import { useModalAccent } from '../../modals/modalTheme';

interface ChangePasswordFieldsProps {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  errors: Record<string, string>;
  onCurrentPasswordChange: (value: string) => void;
  onNewPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
}

/**
 * One column, three fields: at phone width a two-column password row squeezes
 * both inputs until the labels wrap, so the fields stack and stay readable.
 */
export function ChangePasswordFields({
  currentPassword,
  newPassword,
  confirmPassword,
  errors,
  onCurrentPasswordChange,
  onNewPasswordChange,
  onConfirmPasswordChange,
}: ChangePasswordFieldsProps) {
  const { accent } = useModalAccent();

  return (
    <Stack gap="md">
      <NoCopyPasswordInput
        label={<ModalFieldLabel required>Current password</ModalFieldLabel>}
        placeholder="Enter your current password"
        value={currentPassword}
        onChange={(event) => onCurrentPasswordChange(event.currentTarget.value)}
        error={errors.current_password}
        radius="md"
        size="md"
        maxLength={128}
        autoComplete="current-password"
        leftSection={<Lock width={17} height={17} color={accent} />}
      />

      <Box>
        <NoCopyPasswordInput
          label={<ModalFieldLabel required>New password</ModalFieldLabel>}
          placeholder="Enter a new password"
          value={newPassword}
          onChange={(event) => onNewPasswordChange(event.currentTarget.value)}
          error={errors.new_password}
          radius="md"
          size="md"
          maxLength={128}
          autoComplete="new-password"
          leftSection={<Lock width={17} height={17} color={accent} />}
        />

        <Box mt="xs">
          <PasswordRequirements password={newPassword} />
        </Box>
      </Box>

      <NoCopyPasswordInput
        label={<ModalFieldLabel required>Confirm new password</ModalFieldLabel>}
        placeholder="Re-enter your new password"
        value={confirmPassword}
        onChange={(event) => onConfirmPasswordChange(event.currentTarget.value)}
        error={errors.confirm_password}
        radius="md"
        size="md"
        maxLength={128}
        autoComplete="new-password"
        leftSection={<Lock width={17} height={17} color={accent} />}
      />
    </Stack>
  );
}
