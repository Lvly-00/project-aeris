import {
  Modal, Stack, TextInput, Select, Group, Button, Box, Divider,
  Text, FileButton, Title, ActionIcon
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useEffect } from 'react';
import { Broadcast, Camera, FolderOpen, GlobeAlt, Video, X } from '@boxicons/react';
import { formFieldStyles, FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../../../shared/theme/formFieldStyles';

const ORANGE = '#FF6B00';
const SUBMIT = '#FF5722';

interface CameraFormModalProps {
  opened: boolean;
  onClose: () => void;
  onSubmit: (values: any) => void;
  initialValues?: any;
  loading?: boolean;
  cameras?: any[];
  editingId?: number;
}

export function CameraFormModal({ opened, onClose, onSubmit, initialValues, loading, cameras, editingId }: CameraFormModalProps) {
  const form = useForm({
    initialValues: {
      name: '',
      stream_url: '',
      stream_type: 'RTSP',
      location_name: '',
    },
    validate: {
      name: (value: string) => (value.length < 1 ? 'Camera name is required' : null),
      stream_url: (value: string, values: any) => {
        if (value.length < 1) return 'Source is required';
        if (values.stream_type === 'RTSP' && !/^rtsp:\/\//i.test(value)) {
          return 'RTSP source must start with rtsp://';
        }
        if (values.stream_type === 'MP4' && !/\.(mp4|mkv|webm)(\?.*)?$/i.test(value)) {
          return 'MP4 source must point to a video file (.mp4, .mkv, .webm)';
        }
        return null;
      },
    },
  });

  useEffect(() => {
    if (initialValues) {
      form.setValues(initialValues);
    } else {
      form.reset();
    }
  }, [initialValues, opened]);

  const handleFileSelect = (file: File | null) => {
    if (!file) return;
    // The AI service opens the file itself, so it needs the full path, not the
    // bare name the browser exposes. Electron provides it; on the web there is
    // no path to give, so the typed value is kept as-is.
    const fullPath = window.electronAPI?.getPathForFile?.(file) || '';
    form.setFieldValue('stream_type', 'MP4');
    form.setFieldValue('stream_url', fullPath || file.name);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const { hasErrors } = form.validate();
    if (hasErrors) return;

    const name = (form.values.name || '').trim();
    const duplicate = (cameras || []).some(
      (c) =>
        c.id !== editingId &&
        (c.name || '').trim().toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      form.setFieldError('name', 'A camera with this name already exists.');
      return;
    }

    form.clearFieldError('name');
    onSubmit(form.values);
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      withCloseButton={false} // Custom close button in header
      centered
      radius="lg"
      size={560}
      padding="xl"
      zIndex={9999} // Above the fullscreen camera view (z-index 1000)
    >
      {/* Custom Header Section */}
      <Group justify="space-between" align="flex-start" mb="lg" wrap="wrap" gap="sm">
        <Group align="center" gap="md" style={{ flex: 1, minWidth: 200 }}>
          <Box
            bg={ORANGE}
            p={10}
            style={{ borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
          >
            <Camera width={28} height={28} style={{ color: 'white', display: 'block' }} />
          </Box>
          <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
            <Title order={3} fw={700}>{initialValues ? 'Edit Camera' : 'Add Camera'}</Title>
            <Text c="dimmed" fz="sm" fw={400} style={{ maxWidth: 300, lineHeight: 1.4 }}>
              {initialValues
                ? 'Update the camera details and stream settings.'
                : 'Enter the camera details and stream settings.'}
            </Text>
          </Stack>
        </Group>
        <ActionIcon variant="transparent" color="gray" onClick={onClose} aria-label="Close">
          <X width={24} height={24} />
        </ActionIcon>
      </Group>
      <Divider mx="-xl" mb="xl" />

      <form onSubmit={handleSubmit}>
        <Stack gap="lg">
          <TextInput
            label="Camera Name"
            withAsterisk
            placeholder="Enter Camera Name"
            maxLength={200}
            {...form.getInputProps('name')}
            radius="md"
            size="md"
            leftSection={<Camera width={18} height={18} style={{ color: 'var(--mantine-color-dimmed)' }} />}
            styles={{
              ...formFieldStyles,
              input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
            }}
          />

          <Box>
            {/* {form.values.stream_type === 'MP4' && (
              <Text fw={600} c="dimmed" mb={4} size="xs">
                Video file on the machine running the AI service — use Locate File
                to store its full path
              </Text>
            )} */}

            <Group gap="xs" align="flex-start" wrap="wrap">
              <TextInput
                label="Source URL / Path"
                withAsterisk
                placeholder={form.values.stream_type === 'MP4' ? "Select a file..." : "rtsp://..."}
                maxLength={255}
                {...form.getInputProps('stream_url')}
                radius="md"
                size="md"
                leftSection={<Broadcast width={18} height={18} style={{ color: 'var(--mantine-color-dimmed)' }} />}
                styles={{
                  ...formFieldStyles,
                  root: { flex: '1 1 0', minWidth: 0 },
                  input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
                }}
              />

              {form.values.stream_type === 'MP4' && (
                <Box style={{ flexShrink: 0 }}>
                  {/* Invisible label spacer so the button aligns with the input field */}
                  <Text fz="13px" fw={600} style={{ visibility: 'hidden', marginBottom: '4px' }}>
                    &nbsp;
                  </Text>
                  <FileButton onChange={handleFileSelect} accept="video/mp4">
                    {(props) => (
                      <Button
                        {...props}
                        variant="outline"
                        color="gray"
                        h={FIELD_BUTTON_HEIGHT}
                        fz={FIELD_BUTTON_FONT_SIZE}
                        radius="md"
                        leftSection={<FolderOpen width={18} height={18} />}
                        styles={{ root: { border: '1.5px solid var(--mantine-color-default-border)' } }}
                      >
                        Locate File
                      </Button>
                    )}
                  </FileButton>
                </Box>
              )}
            </Group>
          </Box>

          <Select
            label="Stream Type"
            withAsterisk
            placeholder="Select type"
            data={[
              { value: 'RTSP', label: 'RTSP Stream' },
              { value: 'MP4', label: 'MP4 Video File' }
            ]}
            {...form.getInputProps('stream_type')}
            radius="md"
            size="md"
            comboboxProps={{ zIndex: 10000, withinPortal: true }}
            leftSection={<Video width={18} height={18} style={{ color: 'var(--mantine-color-dimmed)' }} />}
            styles={{
              ...formFieldStyles,
              input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
            }}
          />

          <TextInput
            label="Location Name"
            placeholder="e.g., Barangay Hall Entrance"
            maxLength={255}
            {...form.getInputProps('location_name')}
            radius="md"
            size="md"
            leftSection={<GlobeAlt width={18} height={18} style={{ color: 'var(--mantine-color-dimmed)' }} />}
            styles={{
              ...formFieldStyles,
              input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
            }}
          />

          {/* Footer Actions */}
          <Box
            mx="-xl"
            px="xl"
            pt="md"
            mt="md"
            style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
          >
            <Group grow gap="sm">
              <Button
                variant="default"
                color="gray"
                size="md"
                h={FIELD_BUTTON_HEIGHT}
                fz={FIELD_BUTTON_FONT_SIZE}
                radius="md"
                fw={600}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                color="orange"
                size="md"
                h={FIELD_BUTTON_HEIGHT}
                fz={FIELD_BUTTON_FONT_SIZE}
                radius="md"
                fw={700}
                type="submit"
                loading={loading}
              >
                {initialValues ? 'Update' : 'Save'}
              </Button>
            </Group>
          </Box>
        </Stack>
      </form>
    </Modal>
  );
}