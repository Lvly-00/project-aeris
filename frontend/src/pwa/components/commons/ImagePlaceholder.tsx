import { Box, Stack, Text, rem } from '@mantine/core';

interface ImagePlaceholderProps {
  width: number | string;
  height: number | string;
  /** Pixel/rem number or any CSS border-radius value. */
  radius?: number | string;
  iconSize?: number;
  label?: string;
  /** Optional visible text shown below the icon. */
  caption?: string;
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
  caption,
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
      <Stack align="center" gap={6}>
        {/*
         * Material's broken_image glyph: a picture frame split by a diagonal
         * gap. Boxicons has no broken-image icon, and its plain Image/ImageAlt
         * icons read as "image", not "image failed to load".
         */}
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M21 5v6.59l-3-3.01-4 4.01-4-4-4 4-3-3.01V5c0-1.1.9-2 2-2h14c1.1 0 2 .9 2 2zm-3 6.42l3 3.01V19c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2v-6.58l3 2.99 4-4 4 4 3.99-3.99z" />
        </svg>
        {caption && (
          <Text fz={rem(14)} c="dimmed" ta="center" lh={1.4} px="sm">
            {caption}
          </Text>
        )}
      </Stack>
    </Box>
  );
}
