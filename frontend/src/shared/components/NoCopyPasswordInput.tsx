import type { CSSProperties } from 'react';
import { PasswordInput, type PasswordInputProps } from '@mantine/core';

/**
 * Password field that cannot be copied or cut, whether its value is masked or
 * revealed. Selection is also disabled so the context menu has nothing to
 * copy. Typing and password-manager autofill still work normally.
 */
type NoCopyPasswordInputProps = Omit<PasswordInputProps, 'styles'> & {
  styles?: Record<string, CSSProperties>;
};

const NO_COPY: CSSProperties = {
  userSelect: 'none',
  WebkitUserSelect: 'none',
};

export function NoCopyPasswordInput({
  styles,
  onCopy,
  onCut,
  ...props
}: NoCopyPasswordInputProps) {
  return (
    <PasswordInput
      {...props}
      styles={{
        ...styles,
        input: { ...styles?.input, ...NO_COPY },
        innerInput: { ...styles?.innerInput, ...NO_COPY },
      }}
      onCopy={(event) => {
        event.preventDefault();
        onCopy?.(event);
      }}
      onCut={(event) => {
        event.preventDefault();
        onCut?.(event);
      }}
    />
  );
}

export default NoCopyPasswordInput;
