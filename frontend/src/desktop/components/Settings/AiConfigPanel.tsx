import { useState } from 'react';
import {
  Box,
  Button,
  Card,
  Group,
  NumberInput,
  SimpleGrid,
  Slider,
  Switch,
  Text,
  rem,
} from '@mantine/core';
import { RotateCcw, Save, X } from '@boxicons/react';

export const INCIDENT_TYPES = ['Fire', 'Smoke', 'Vehicle_Accident'];
export const DEFAULT_GLOBAL_THRESHOLD = 0.5;
export const DEFAULT_TYPE_THRESHOLD = 0.5;
export const DEFAULT_DETECTION_ENABLED = true;

interface AiConfigPanelProps {
  aiConfig: any;
  confThreshold: number | null;
  typeThresholds: Record<string, number>;
  detectionEnabled: boolean | null;
  saving: boolean;
  onConfThresholdChange: (value: number) => void;
  onTypeThresholdChange: (type: string, value: number) => void;
  onDetectionEnabledChange: (value: boolean) => void;
  onCancel: () => void;
  onRestoreDefaults: () => void;
  onSave: () => void;
}

export function AiConfigPanel({
  aiConfig,
  confThreshold,
  typeThresholds,
  detectionEnabled,
  saving,
  onConfThresholdChange,
  onTypeThresholdChange,
  onDetectionEnabledChange,
  onCancel,
  onRestoreDefaults,
  onSave,
}: AiConfigPanelProps) {
  const effectiveConf =
    confThreshold ?? aiConfig?.confidence_threshold ?? DEFAULT_GLOBAL_THRESHOLD;
  const effectiveDetectionEnabled =
    detectionEnabled ?? aiConfig?.detection_enabled ?? true;

  const typeThresholdValue = (type: string) =>
    (typeThresholds[type] ?? aiConfig?.type_thresholds?.[type] ?? DEFAULT_TYPE_THRESHOLD) * 100;

  const clampTypePercent = (value: number) => Math.min(100, Math.max(1, value));

  const [emptyTypeThresholds, setEmptyTypeThresholds] = useState<Record<string, boolean>>({});
  const hasEmptyTypeThreshold = INCIDENT_TYPES.some((type) => emptyTypeThresholds[type]);

  const setTypeThresholdEmpty = (type: string, empty: boolean) => {
    setEmptyTypeThresholds((prev) => ({ ...prev, [type]: empty }));
  };

  const hasUnsavedChanges =
    (confThreshold !== null &&
      confThreshold !== (aiConfig?.confidence_threshold ?? DEFAULT_GLOBAL_THRESHOLD)) ||
    (detectionEnabled !== null &&
      detectionEnabled !== (aiConfig?.detection_enabled ?? DEFAULT_DETECTION_ENABLED)) ||
    Object.entries(typeThresholds).some(
      ([type, value]) => value !== (aiConfig?.type_thresholds?.[type] ?? DEFAULT_TYPE_THRESHOLD),
    );
  const canCancel = hasUnsavedChanges || hasEmptyTypeThreshold;

  return (
    <>
      <Card withBorder padding="md" radius="md" mb="md">
        <Group justify="space-between" align="center" wrap="nowrap">
          <Box>
            <Text fw={600} fz="md">AI Detection</Text>
            <Text size="sm" c="dimmed" mt={4} maw={800}>
              Turn AI detection on or off for all cameras. When off, cameras stay online but no detections or incidents are generated.
            </Text>
          </Box>
          <Switch
            size="md"
            color="orange"
            checked={effectiveDetectionEnabled}
            onChange={(event) => onDetectionEnabledChange(event.currentTarget.checked)}
            aria-label="Toggle AI detection"
            style={{ flexShrink: 0 }}
          />
        </Group>
      </Card>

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
                  value={emptyTypeThresholds[type] ? '' : Math.round(typeThresholdValue(type))}
                  error={emptyTypeThresholds[type] ? 'Required' : undefined}
                  onChange={(v) => {
                    const rawValue = typeof v === 'string' ? v.trim() : v;
                    if (rawValue === '' || rawValue === null) {
                      setTypeThresholdEmpty(type, true);
                      return;
                    }

                    const num = Number(rawValue);
                    if (!Number.isFinite(num)) {
                      setTypeThresholdEmpty(type, true);
                      return;
                    }

                    setTypeThresholdEmpty(type, false);
                    onTypeThresholdChange(type, clampTypePercent(num) / 100);
                  }}
                  allowNegative={false}
                  allowDecimal={false}
                  clampBehavior="strict"
                  isAllowed={({ floatValue, value }) =>
                    value === '' ||
                    (floatValue !== undefined &&
                      Number.isInteger(floatValue) &&
                      floatValue >= 1 &&
                      floatValue <= 100 &&
                      value.length <= 3)
                  }
                  min={1}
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

      <Group justify="space-between" align="center" wrap="wrap">
        <Button
          variant="subtle"
          color="gray"
          leftSection={<RotateCcw width={16} height={16} />}
          onClick={onRestoreDefaults}
          disabled={saving}
          radius="md"
          h={40}
        >
          Restore Default
        </Button>

        <Group gap="sm" wrap="nowrap">
          {canCancel && (
            <Button
              variant="default"
              leftSection={<X width={16} height={16} />}
              onClick={onCancel}
              disabled={saving}
              radius="md"
              h={40}
            >
              Cancel
            </Button>
          )}
          <Button
            leftSection={<Save width={18} height={18} />}
            onClick={onSave}
            loading={saving}
            disabled={hasEmptyTypeThreshold || saving}
            color="orange"
            radius="md"
            h={40}
          >
            Save AI Configuration
          </Button>
        </Group>
      </Group>
    </>
  );
}
