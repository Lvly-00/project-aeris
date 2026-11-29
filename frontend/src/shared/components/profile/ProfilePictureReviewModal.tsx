import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Button,
  Group,
  Slider,
  Stack,
  Text,
  rem,
} from '@mantine/core';
import { Camera, RotateCcw } from '@boxicons/react';

import { AppModal } from '../modals/AppModal';
import { ModalHeader } from '../modals/ModalHeader';
import { ModalFooter } from '../modals/ModalFooter';
import { MODAL_BUTTON_HEIGHT } from '../modals/modalTheme';

const PREVIEW_SIZE = 280;
const OUTPUT_SIZE = 512;

interface ProfilePictureReviewModalProps {
  opened: boolean;
  file: File | null;
  uploading?: boolean;
  onClose: () => void;
  /** Receives the cropped square image, ready to append to FormData. */
  onConfirm: (file: File) => Promise<void> | void;
}

/**
 * Lets the user look at a chosen photo, zoom/rotate/reposition it, and only
 * then upload it. The preview and the exported image use the same cover maths,
 * so what is confirmed is what gets saved.
 */
export default function ProfilePictureReviewModal({
  opened,
  file,
  uploading = false,
  onClose,
  onConfirm,
}: ProfilePictureReviewModalProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');

  const imageRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    pointerX: number;
    pointerY: number;
    startX: number;
    startY: number;
  } | null>(null);

  useEffect(() => {
    if (!opened || !file) {
      setUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      imageRef.current = image;
      setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
      setUrl(objectUrl);
      setZoom(1);
      setRotation(0);
      setOffset({ x: 0, y: 0 });
      setError('');
    };
    image.onerror = () => {
      setError('Could not open that image. Please choose another file.');
      URL.revokeObjectURL(objectUrl);
    };
    image.src = objectUrl;

    return () => {
      URL.revokeObjectURL(objectUrl);
      imageRef.current = null;
    };
  }, [opened, file]);

  const baseScale =
    dimensions.width > 0 && dimensions.height > 0
      ? Math.max(PREVIEW_SIZE / dimensions.width, PREVIEW_SIZE / dimensions.height)
      : 1;
  const displayedWidth = dimensions.width * baseScale * zoom;
  const displayedHeight = dimensions.height * baseScale * zoom;
  const quarterTurn = rotation % 180 !== 0;
  const boundsWidth = quarterTurn ? displayedHeight : displayedWidth;
  const boundsHeight = quarterTurn ? displayedWidth : displayedHeight;
  const maxX = Math.max(0, (boundsWidth - PREVIEW_SIZE) / 2);
  const maxY = Math.max(0, (boundsHeight - PREVIEW_SIZE) / 2);

  const clampOffset = (x: number, y: number) => ({
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y)),
  });

  useEffect(() => {
    setOffset((current) => clampOffset(current.x, current.y));
    // Clamp whenever the allowable range changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, rotation, dimensions]);

  const resetAdjustments = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const handleConfirm = async () => {
    const image = imageRef.current;
    if (!image) return;

    setProcessing(true);
    setError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Your browser could not prepare this photo.');

      const outputBase = Math.max(
        OUTPUT_SIZE / image.naturalWidth,
        OUTPUT_SIZE / image.naturalHeight,
      );
      const outputScale = outputBase * zoom;
      const toOutput = OUTPUT_SIZE / PREVIEW_SIZE;

      context.save();
      context.translate(
        OUTPUT_SIZE / 2 + offset.x * toOutput,
        OUTPUT_SIZE / 2 + offset.y * toOutput,
      );
      context.rotate((rotation * Math.PI) / 180);
      context.scale(outputScale, outputScale);
      context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
      context.restore();

      const isPng = file?.type === 'image/png';
      const mimeType = isPng ? 'image/png' : 'image/jpeg';
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mimeType, 0.92),
      );
      if (!blob) throw new Error('Your browser could not save this photo.');

      await onConfirm(
        new File(
          [blob],
          isPng ? 'profile-picture.png' : 'profile-picture.jpg',
          { type: mimeType },
        ),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not prepare this photo. Try again.',
      );
    } finally {
      setProcessing(false);
    }
  };

  const busy = processing || uploading;

  return (
    <AppModal
      opened={opened && !!file}
      onClose={onClose}
      size="md"
      label="Adjust profile photo"
      scrollable={false}
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      header={
        <ModalHeader
          title="Adjust profile photo"
          description="Drag to reposition, zoom, or rotate before saving."
          icon={<Camera width={20} height={20} />}
          onClose={onClose}
          closeDisabled={busy}
        />
      }
      footer={
        <ModalFooter
          onCancel={onClose}
          cancelDisabled={busy}
          confirmLabel="Use this photo"
          confirmLoading={busy}
          confirmDisabled={!url || busy}
          onConfirm={handleConfirm}
        />
      }
    >
      <Stack gap="md">
        <Box
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: rem(PREVIEW_SIZE),
            height: rem(PREVIEW_SIZE),
            margin: '0 auto',
            overflow: 'hidden',
            borderRadius: rem(16),
            backgroundColor: 'var(--mantine-color-default)',
            touchAction: 'none',
            cursor: dragRef.current ? 'grabbing' : 'grab',
          }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            dragRef.current = {
              pointerX: event.clientX,
              pointerY: event.clientY,
              startX: offset.x,
              startY: offset.y,
            };
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag) return;
            setOffset(
              clampOffset(
                drag.startX + (event.clientX - drag.pointerX),
                drag.startY + (event.clientY - drag.pointerY),
              ),
            );
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
        >
          {url && (
            <Box
              component="img"
              src={url}
              alt="Selected profile photo"
              draggable={false}
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: rem(displayedWidth),
                height: rem(displayedHeight),
                maxWidth: 'none',
                userSelect: 'none',
                transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg)`,
              }}
            />
          )}
          <Box
            aria-hidden
            style={{
              position: 'absolute',
              inset: rem(18),
              borderRadius: '50%',
              border: '2px solid rgba(255, 255, 255, 0.95)',
              /* Clipped by the preview frame, so only the area outside the
                 crop circle is dimmed. */
              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.55)',
              pointerEvents: 'none',
              zIndex: 1,
            }}
          />
        </Box>

        <Stack gap="xs">
          <Group justify="space-between" align="center">
            <Text fz="sm" fw={600}>
              Zoom
            </Text>
            <Button
              variant="subtle"
              color="gray"
              size="sm"
              h={MODAL_BUTTON_HEIGHT}
              fz="sm"
              radius="md"
              leftSection={<RotateCcw width={16} height={16} />}
              onClick={resetAdjustments}
              disabled={busy}
            >
              Reset
            </Button>
          </Group>
          <Slider
            min={1}
            max={2.5}
            step={0.05}
            value={zoom}
            onChange={setZoom}
            disabled={!url || busy}
            color="orange"
            label={(value) => `${value.toFixed(1)}x`}
          />
          <Group justify="space-between" align="center">
            <Text fz="sm" c="dimmed">
              {rotation}°
            </Text>
            <Button
              variant="default"
              color="gray"
              size="sm"
              h={MODAL_BUTTON_HEIGHT}
              fz="sm"
              radius="md"
              onClick={() => setRotation((current) => (current + 90) % 360)}
              disabled={!url || busy}
            >
              Rotate 90°
            </Button>
          </Group>
        </Stack>

        {error && (
          <Text fz="sm" c="red" ta="center">
            {error}
          </Text>
        )}
      </Stack>
    </AppModal>
  );
}
