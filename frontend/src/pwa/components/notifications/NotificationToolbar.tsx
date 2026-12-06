import { Box, Group, Loader, rem, Text } from '@mantine/core';
import { ORANGE } from './notificationMeta';

/**
 * The count, and the one action that clears it. Sits above the list so the
 * tray answers "how many are waiting?" before the first row is read.
 */
export function NotificationToolbar({
  unreadCount,
  total,
  markingAll,
  onMarkAllRead,
}: {
  unreadCount: number;
  total: number;
  markingAll: boolean;
  onMarkAllRead: () => void;
}) {
  return (
    <Group justify="space-between" align="center" gap="sm" wrap="wrap">
      <Group gap={rem(7)} align="center" wrap="nowrap" style={{ minWidth: 0 }}>
        <Box
          w={7}
          h={7}
          style={{
            flexShrink: 0,
            borderRadius: '50%',
            backgroundColor: unreadCount > 0 ? ORANGE : 'var(--mantine-color-gray-4)',
          }}
        />
        <Text
          fz={rem(14)}
          fw={600}
          c={unreadCount > 0 ? undefined : 'dimmed'}
          aria-live="polite"
          style={{ whiteSpace: 'nowrap' }}
        >
          {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        </Text>
        {unreadCount > 0 && total > 0 && (
          <Text fz={rem(14)} c="dimmed" style={{ whiteSpace: 'nowrap' }}>
            of {total}
          </Text>
        )}
      </Group>

      {markingAll ? (
        <Loader size={14} color="orange" />
      ) : (
        <Text
          fz={rem(14)}
          fw={600}
          c={unreadCount === 0 ? 'dimmed' : 'orange'}
          style={{
            cursor: unreadCount === 0 ? 'default' : 'pointer',
            whiteSpace: 'nowrap',
            userSelect: 'none',
          }}
          onClick={unreadCount === 0 || markingAll ? undefined : onMarkAllRead}
          aria-disabled={unreadCount === 0}
        >
          Mark all read
        </Text>
      )}
    </Group>
  );
}
