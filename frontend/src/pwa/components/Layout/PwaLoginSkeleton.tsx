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
 * session on the PWA login route (e.g. after a session-timeout redirect).
 * Mirrors LoginPage's structure so the login screen never flashes the
 * dashboard shell skeleton.
 */
export function PwaLoginSkeleton() {
  const isDark = useComputedColorScheme('light') === 'dark';

  return (
    <Box
      aria-busy="true"
      aria-label="Loading login"
      style={{
        height: '100dvh',
        width: '100%',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--mantine-color-body)',
      }}
    >
      {/* TOP BACKGROUND SECTION (approx 28% of screen) */}
      <Box
        style={{
          height: '28%',
          backgroundImage: `url('${isDark ? '/Dark-loginBG.png' : '/loginBG.png'}')`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          flexShrink: 0,
        }}
      />

      {/* WHITE CONTENT AREA */}
      <Paper
        radius="32px 32px 0 0"
        p="xl"
        style={{
          flex: 1,
          marginTop: rem(-40),
          display: 'flex',
          flexDirection: 'column',
          zIndex: 1,
          overflow: 'hidden',
        }}
      >
        <Stack h="100%" gap="xs">
          {/* Logo and description */}
          <Stack align="center" gap="xs" pt="md">
            <Skeleton h={rem(70)} w={{ base: 120, xs: 150 }} radius="md" />
            <Skeleton h={rem(10)} w="85%" radius="xl" />
            <Skeleton h={rem(10)} w="65%" radius="xl" />
          </Stack>

          {/* Form */}
          <Center style={{ flex: 1 }}>
            <Box w="100%">
              <Stack gap="sm">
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

                <Skeleton h={rem(52)} radius="md" mt="xs" />
                <Skeleton h={rem(76)} radius="lg" />
              </Stack>
            </Box>
          </Center>
        </Stack>
      </Paper>
    </Box>
  );
}
