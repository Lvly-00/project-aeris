import { useEffect, useState } from 'react';
import { Radio, Stack, Textarea, rem } from '@mantine/core';
import { XCircle } from '@boxicons/react';

import { ConfirmModal } from '../../../shared/components/modals/ConfirmModal';
import type { DismissReason } from '../../../shared/types';
import { DISMISS_REASONS } from './dismissReasons';
import { formTextareaStyles } from '../../../shared/theme/formFieldStyles';

interface DismissIncidentModalProps {
  opened: boolean;
  onClose: () => void;
  onConfirm: (reason: DismissReason, notes: string) => void | Promise<void>;
  loading?: boolean;
}

/**
 * Dismissing closes an incident without action, so the operator has to say
 * why. The reason feeds later analysis of wrong detections.
 */
export function DismissIncidentModal({
  opened,
  onClose,
  onConfirm,
  loading = false,
}: DismissIncidentModalProps) {
  const [reason, setReason] = useState<DismissReason | ''>('');
  const [notes, setNotes] = useState('');

  // Each open starts from a blank form.
  useEffect(() => {
    if (!opened) {
      setReason('');
      setNotes('');
    }
  }, [opened]);

  const canSubmit = Boolean(reason);

  return (
    <ConfirmModal
      opened={opened}
      onClose={onClose}
      onConfirm={() => {
        if (!canSubmit || !reason) return;
        void onConfirm(reason, notes.trim());
      }}
      loading={loading}
      confirmDisabled={!canSubmit}
      closeOnClickOutside={!loading}
      tone="danger"
      icon={<XCircle width={22} height={22} />}
      title="Dismiss this incident?"
      description="Choose a reason for the record."
      confirmLabel="Dismiss incident"
      cancelLabel="Cancel"
    >
      <Radio.Group
        value={reason}
        onChange={(value) => setReason(value as DismissReason)}
        label="Reason"
        withAsterisk
        styles={{
          label: { color: 'var(--mantine-color-orange-6)', fontWeight: 600 },
        }}
      >
        <Stack gap={rem(6)} mt={rem(8)}>
          {DISMISS_REASONS.map((option) => (
            <Radio
              key={option.value}
              value={option.value}
              label={option.label}
            />
          ))}
        </Stack>
      </Radio.Group>

      <Textarea
        mt="md"
        label="Details (optional)"
        placeholder="Anything else worth recording"
        styles={formTextareaStyles}
        value={notes}
        onChange={(event) => setNotes(event.currentTarget.value)}
        autosize
        minRows={2}
        maxRows={4}
        maxLength={5000}
      />
    </ConfirmModal>
  );
}
