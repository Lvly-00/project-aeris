/** Brand color used for accent elements in settings. */
export const ORANGE = '#FF6B00';

/** Settings card padding - tightens on phones, relaxes from sm up. */
export const CARD_PADDING = { base: 'md', sm: 'lg' } as const;

/*
 * Filled buttons and switches share Mantine's orange 6. Small text and icons
 * need a deeper shade so they stay readable on the pale orange surfaces.
 */
const ACCENT_LIGHT = 'var(--mantine-color-orange-6)';
const ACCENT_DARK = 'var(--mantine-color-orange-4)';

/**
 * Returns the accent color scheme based on whether the color scheme is dark.
 * @param isDark - Whether the current color scheme is dark (optional, defaults to computed value).
 * @returns Object with isDark flag and accent color.
 */
export function useSettingsAccent(isDark?: boolean) {
  const dark = isDark ?? false;

  return { isDark: dark, accent: dark ? ACCENT_DARK : ACCENT_LIGHT };
}