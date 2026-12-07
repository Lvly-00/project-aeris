import { rem } from '@mantine/core';

/**
 * One sizing contract for every form text field in the app.
 *
 * Login, password-reset, camera, account, profile and incident forms are shared
 * by the desktop and PWA builds. Keeping the dimensions here stops each form
 * (and each build) from drifting into a different, thinner control.
 */
export const FIELD_HEIGHT = rem(56);
export const FIELD_FONT_SIZE = rem(16);

/** Form action buttons, matched to the login button. */
export const FIELD_BUTTON_HEIGHT = rem(54);
export const FIELD_BUTTON_FONT_SIZE = rem(16);

const label = {
  color: 'var(--mantine-color-orange-6)',
  fontWeight: 600,
  fontSize: rem(13),
  marginBottom: rem(4),
};

const input = {
  height: FIELD_HEIGHT,
  minHeight: FIELD_HEIGHT,
  fontSize: FIELD_FONT_SIZE,
  fontWeight: 400,
};

/** Text inputs, password inputs, selects and other single-line controls. */
export const formFieldStyles = { input, label };

/** Multiline inputs grow with their content, so only type and label apply. */
export const formTextareaStyles = {
  input: {
    minHeight: rem(112),
    fontSize: FIELD_FONT_SIZE,
    fontWeight: 400,
  },
  label,
};
