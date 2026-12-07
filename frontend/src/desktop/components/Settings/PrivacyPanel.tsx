import { Divider, Paper, Stack, Text, Title } from '@mantine/core';
import { INTRO, SECTIONS, FOOTER } from '../../../shared/components/legal/privacyContent';

export function PrivacyPanel() {
  return (
    <Stack gap="xl">
      {/* Header */}
      <Paper withBorder radius="md" p="xl">
        <Title order={3} fw={700} mb={4}>Privacy Policy</Title>
        <Text fz="md" c="dimmed">Effective Date: August 30, 2026</Text>
      </Paper>

      {/* Introduction */}
      <Paper withBorder radius="md" p="xl">
        <Text fz="md" lh={1.9} style={{ whiteSpace: 'pre-line' }}>
          {INTRO}
        </Text>
      </Paper>

      {/* Sections */}
      <Stack gap="md">
        {SECTIONS.map((section) => (
          <Paper key={section.title} withBorder radius="md" p="xl">
            <Stack gap="sm">
              <Text fw={700} fz="md">{section.title}</Text>
              <Divider />
              <Text fz="md" lh={1.9} style={{ whiteSpace: 'pre-line' }}>
                {section.body}
              </Text>
            </Stack>
          </Paper>
        ))}
      </Stack>

      {/* Footer */}
      <Paper withBorder radius="md" p="lg" style={{ borderStyle: 'dashed' }}>
        <Text fz="md" c="dimmed" lh={1.7} ta="center" style={{ whiteSpace: 'pre-line' }}>
          {FOOTER}
        </Text>
      </Paper>
    </Stack>
  );
}
