import {
  Box,
  Button,
  Card,
  Group,
  NumberInput,
  SimpleGrid,
  Slider,
  Text,
  rem,
} from '@mantine/core';
import { Save } from '@boxicons/react';
import { FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../../../shared/theme/formFieldStyles';

const INCIDENT_TYPES = ['Fire', 'Smoke', 'Vehicle_Accident'];
const DEFAULT_GLOBAL_THRESHOLD = 0.3;
const DEFAULT_TYPE_THRESHOLD = 0.5;

interface AiConfigPanelProps {
  aiConfig: any;
  confThreshold: number | null;
  typeThresholds: Record<string, number>;
  saving: boolean;
  onConfThresholdChange: (value: number) => void;
  onTypeThresholdChange: (type: string, value: number) => void;
  onSave: () => void;
}

export function AiConfigPanel({
  aiConfig,
  confThreshold,
  typeThresholds,
  saving,
  onConfThresholdChange,
  onTypeThresholdChange,
  onSave,
}: AiConfigPanelProps) {
  const effectiveConf =
    confThreshold ?? aiConfig?.confidence_threshold ?? DEFAULT_GLOBAL_THRESHOLD;

  const typeThresholdValue = (type: string) =>
    (typeThresholds[type] ?? aiConfig?.type_thresholds?.[type] ?? DEFAULT_TYPE_THRESHOLD) * 100;

  return (
    <>
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md" mb="md">
        <Card withBorder padding="md" radius="md">
          <Text fw={600} fz="md" mb="md">Detection Confidence Threshold</Text>
          <Text size="sm" c="dimmed" mb="sm">
            Global confidence threshold for AI detection. Detections below this threshold will be
            ignored.
          </Text>
          <Group mb="md">
            <Box style={{ flex: 1 }}>
              <Slider
                value={Math.round(effectiveConf * 100)}
                onChange={(v) => onConfThresholdChange(v / 100)}
                marks={[
                  { value: 0, label: '0%' },
                  { value: 25, label: '25%' },
                  { value: 50, label: '50%' },
                  { value: 75, label: '75%' },
                  { value: 100, label: '100%' },
                ]}
                min={0}
                max={100}
                step={5}
              />
            </Box>
            <Text fw={700} size="lg">{Math.round(effectiveConf * 100)}%</Text>
          </Group>
        </Card>

        <Card withBorder padding="md" radius="md">
          <Text fw={600} fz="md" mb="md">Per-Incident-Type Thresholds</Text>
          <Text size="sm" c="dimmed" mb="md">
            Set custom confidence thresholds for each incident type.
          </Text>
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            {INCIDENT_TYPES.map((type) => (
              <Group key={type} justify="space-between" align="center" wrap="nowrap">
                <Text fz="sm" fw={500} style={{ flex: 1, minWidth: 0 }}>
                  {type.replace(/_/g, ' ')}
                </Text>
                <NumberInput
                  value={Math.round(typeThresholdValue(type))}
                  onChange={(v) => {
                    const num =
                      typeof v === 'number'
                        ? v
                        : (v as string).trim() === ''
                          ? Number.NaN
                          : Number(v);
                    onTypeThresholdChange(
                      type,
                      Number.isFinite(num) ? num / 100 : DEFAULT_TYPE_THRESHOLD,
                    );
                  }}
                  min={0}
                  max={100}
                  step={5}
                  suffix="%"
                  size="sm"
                  style={{ width: rem(90), flexShrink: 0 }}
                />
              </Group>
            ))}
          </SimpleGrid>
        </Card>
      </SimpleGrid>

      <Group justify="flex-end">
        <Button
          leftSection={<Save width={18} height={18} />}
          onClick={onSave}
          loading={saving}
          color="orange"
          radius="md"
          h={FIELD_BUTTON_HEIGHT}
          fz={FIELD_BUTTON_FONT_SIZE}
          fw={700}
        >
          Save AI Configuration
        </Button>
      </Group>
    </>
  );
}
