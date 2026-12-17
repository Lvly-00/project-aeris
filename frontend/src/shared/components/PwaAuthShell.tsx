import type { ReactNode } from 'react';
import { Box, Paper, useComputedColorScheme } from '@mantine/core';

interface PwaAuthShellProps {
    children: ReactNode;
    /** Maximum width of the sheet content. Defaults to 480px. */
    contentMaxWidth?: number;
    /**
     * Center the content block when the phone is tall enough, while still
     * allowing it to scroll (instead of clipping) on short phones.
     */
    centerContent?: boolean;
}

/**
 * Shared mobile shell for the PWA auth screens (login, forgot password,
 * reset password).
 *
 * Sizing is fluid between roughly 320px and tablet widths:
 *   - the hero image and sheet overlap scale with the viewport,
 *   - the content uses `dvh` so it reacts to mobile browser chrome/keyboards,
 *   - the sheet scrolls internally instead of clipping controls,
 *   - the bottom padding respects the iPhone home-indicator safe area.
 */
export default function PwaAuthShell({
    children,
    contentMaxWidth = 480,
    centerContent = true,
}: PwaAuthShellProps) {
    const isDark = useComputedColorScheme('light') === 'dark';

    return (
        <Box
            style={{
                height: '100dvh',
                minHeight: '100dvh',
                width: '100%',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                backgroundColor: 'var(--mantine-color-body)',
            }}
        >
            <Box
                aria-hidden
                style={{
                    height: 'clamp(110px, 24dvh, 240px)',
                    backgroundImage: `url('${isDark ? '/Dark-loginBG.png' : '/loginBG.png'}')`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    flexShrink: 0,
                }}
            />

            <Paper
                style={{
                    flex: 1,
                    minHeight: 0,
                    marginTop: 'clamp(-44px, -7vw, -24px)',
                    borderRadius: 'clamp(24px, 7vw, 36px) clamp(24px, 7vw, 36px) 0 0',
                    display: 'flex',
                    flexDirection: 'column',
                    zIndex: 1,
                    overflow: 'hidden',
                    backgroundColor: 'var(--mantine-color-body)',
                }}
            >
                <Box
                    style={{
                        flex: 1,
                        minHeight: 0,
                        overflowY: 'auto',
                        overflowX: 'hidden',
                        WebkitOverflowScrolling: 'touch',
                        overscrollBehavior: 'contain',
                        display: 'flex',
                        flexDirection: 'column',
                        padding: 'clamp(16px, 4.5vw, 28px)',
                        paddingBottom: 'calc(clamp(16px, 4.5vw, 28px) + env(safe-area-inset-bottom))',
                    }}
                >
                    <Box
                        style={{
                            width: '100%',
                            maxWidth: contentMaxWidth,
                            marginInline: 'auto',
                            marginBlock: centerContent ? 'auto' : undefined,
                            flex: centerContent ? '0 0 auto' : '1 1 auto',
                            display: 'flex',
                            flexDirection: 'column',
                        }}
                    >
                        {children}
                    </Box>
                </Box>
            </Paper>
        </Box>
    );
}
