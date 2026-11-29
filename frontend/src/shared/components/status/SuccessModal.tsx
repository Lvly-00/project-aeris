import type { ReactNode } from 'react';

import { Check } from '@boxicons/react';
import { Stack, Text, rem } from '@mantine/core';

import { AppModal } from '../modals/AppModal';
import { ModalFooter } from '../modals/ModalFooter';
import { ModalHeader } from '../modals/ModalHeader';
import { useModalAccent } from '../modals/modalTheme';

export interface SuccessModalProps {
  opened: boolean;
  onClose?: () => void;
  /** Called when the action button is pressed. Defaults to onClose. */
  onAction?: () => void;
  /** Label of the action button. */
  actionLabel?: string;
  /** Main heading (e.g. "Change password"). */
  title: string;
  /** Short confirmation line under the title. */
  subtitle?: string;
  /** Body text. */
  message: string;
  /**
   * Icon for the header tile. Defaults to a check mark; like every other
   * modal, it is drawn white on the brand-orange tile via ModalHeader.
   */
  icon?: ReactNode;
}

/**
 * Shared success confirmation — the same modal shell as every other dialog,
 * so the icon colour, tile, paddings and button match the rest of the app.
 */
export default function SuccessModal({
  opened,
  onClose,
  onAction,
  actionLabel = 'Done',
  title,
  subtitle,
  message,
  icon,
}: SuccessModalProps) {
  const { accent } = useModalAccent();

  const handleAction = () => {
    if (onAction) onAction();
    else if (onClose) onClose();
  };

  return (
    <AppModal
      opened={opened}
      onClose={onClose ?? handleAction}
      size="sm"
      label={title}
      header={
        <ModalHeader
          title={title}
          icon={icon ?? <Check width={20} height={20} />}
          onClose={onClose ?? handleAction}
        />
      }
      footer={<ModalFooter onConfirm={handleAction} confirmLabel={actionLabel} />}
    >
      <Stack gap="xs" align="center" py="xs">
        {subtitle && (
          <Text fz={rem(15)} fw={700} c={accent} ta="center" lh={1.35} style={{ overflowWrap: 'anywhere' }}>
            {subtitle}
          </Text>
        )}

        <Text fz={rem(14)} c="dimmed" ta="center" lh={1.55} maw={rem(300)}>
          {message}
        </Text>
      </Stack>
    </AppModal>
  );
}
