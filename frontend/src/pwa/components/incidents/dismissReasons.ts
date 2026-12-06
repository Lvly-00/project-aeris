import type { DismissReason } from '../../../shared/types';

/**
 * Why an incident was dismissed. The values match `Incident.DismissReason` on
 * the backend; keeping one list here means the modal, the detail notice and
 * the history card always agree.
 *
 * Only the reasons an operator still picks are listed here. The retired values
 * (wrong type, camera/location issue, test) are kept in the label map below so
 * incidents dismissed under them still read correctly in history.
 */
export const DISMISS_REASONS: { value: DismissReason; label: string }[] = [
  { value: 'false_positive', label: 'False positive / no incident' },
  { value: 'duplicate', label: 'Duplicate of another incident' },
];

/** Labels for every stored value, including retired reasons kept for history. */
const DISMISS_REASON_LABELS: Record<string, string> = {
  false_positive: 'False positive / no incident',
  wrong_type: 'Wrong incident type',
  duplicate: 'Duplicate of another incident',
  camera_issue: 'Camera or location issue',
  test: 'Test or maintenance',
  other: 'Other',
};

export function dismissReasonLabel(reason?: string | null): string | null {
  if (!reason) return null;
  return DISMISS_REASON_LABELS[reason] ?? null;
}