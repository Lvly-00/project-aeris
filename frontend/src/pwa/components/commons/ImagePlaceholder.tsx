import { Box, rem } from '@mantine/core';
import { ImageAlt } from '@boxicons/react';

interface ImagePlaceholderProps {
  width: number | string;
  height: number | string;
  /** Pixel/rem number or any CSS border-radius value. */
  radius?: number | string;
  iconSize?: number;
  label?: string;
  background?: string;
  color?: string;
}

/**
 * Stand-in for a captured frame that is missing or failed to load. The broken
 * image icon keeps the slot the same size as a real frame, so cards do not
 * reflow when evidence is absent.
 */
export function ImagePlaceholder({
  width,
  height,
  radius = 'md',
  iconSize = 24,
  label = 'Image unavailable',
  background = 'var(--mantine-color-gray-light)',
  color = 'var(--mantine-color-dimmed)',
}: ImagePlaceholderProps) {
  return (
    <Box
      role="img"
      aria-label={label}
      style={{
        width,
        height,
        flexShrink: 0,
        display: 'grid',
        placeItems: 'center',
        borderRadius: typeof radius === 'number' ? rem(radius) : radius,
        backgroundColor: background,
        color,
      }}
    >
      <ImageAlt width={iconSize} height={iconSize} />
    </Box>
  );
}
