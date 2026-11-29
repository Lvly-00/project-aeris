import {
  Box,
  Center,
  Group,
  Paper,
  Skeleton,
  Stack,
  rem,
  useComputedColorScheme,
} from '@mantine/core';

/**
 * Painted while AuthProvider silently restores a persisted ("remember me")
 * session on the desktop login route (e.g. after a session-timeout redirect).
 * Mirrors the desktop LoginPage card instead of showing a bare spinner.
 */
export function DesktopLoginSkeleton() {
  const isDark = useComputedColorScheme('light') === 'dark';

  return (
    <Box
      aria-busy="true"
      aria-label="Loading login"
      style={{
        height: 'calc(100vh - var(--aeris-titlebar-height, 0px))',
        width: '100vw',
        backgroundImage: `url('${isDark ? '/DARK_BACKGROUND.png' : '/BACKGROUND.png'}')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Paper
        radius={15}
        px={40}
        py={52}
        withBorder
        shadow="xl"
        style={{
          width: '100%',
          maxWidth: rem(480),
          minHeight: rem(660),
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'var(--mantine-color-body)',
        }}
      >
        <Stack gap="xl" justify="center" style={{ flex: 1 }}>
          {/* Logo and description */}
          <Center flex={1} style={{ flexDirection: 'column' }}>
            <Skeleton h={180} w={180} radius="md" mb="md" />
            <Skeleton h={rem(14)} w={280} radius="xl" />
            <Skeleton h={rem(14)} w={250} radius="xl" />
          </Center>

          {/* Form */}
          <Stack gap="md">
            <Stack gap={rem(6)}>
              <Skeleton h={rem(13)} w={rem(35)} radius="xl" />
              <Skeleton h={rem(50)} radius="md" />
            </Stack>

            <Stack gap={rem(6)}>
              <Skeleton h={rem(13)} w={rem(52)} radius="xl" />
              <Skeleton h={rem(50)} radius="md" />
            </Stack>

            <Group justify="space-between">
              <Skeleton h={rem(18)} w={rem(105)} radius="xl" />
              <Skeleton h={rem(18)} w={rem(100)} radius="xl" />
            </Group>

            <Skeleton h={rem(54)} radius="md" mt="md" />
          </Stack>
        </Stack>
      </Paper>
    </Box>
  );
}
