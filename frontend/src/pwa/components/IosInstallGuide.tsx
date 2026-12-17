import type { ReactNode } from 'react';
import { Box, Button, Group, Paper, Stack, Text, Transition } from '@mantine/core';

interface IosInstallGuideProps {
    opened: boolean;
    onClose: () => void;
}

const ACCENT = 'var(--mantine-color-orange-6)';

function ShareGlyph() {
    return (
        <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
        >
            <path d="M12 15V3" />
            <path d="m8 7 4-4 4 4" />
            <path d="M8 11H5v10h14V11h-3" />
        </svg>
    );
}

function AddToHomeGlyph() {
    return (
        <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
        >
            <rect x="4" y="4" width="16" height="16" rx="4" />
            <path d="M12 8v8M8 12h8" />
        </svg>
    );
}

function HomeGlyph() {
    return (
        <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
        >
            <path d="m3 11 9-8 9 8" />
            <path d="M5 10v10h14V10" />
            <path d="M9.5 20v-5.5h5V20" />
        </svg>
    );
}

interface StepProps {
    index: number;
    icon: ReactNode;
    title: string;
    children: ReactNode;
}

function Step({ index, icon, title, children }: StepProps) {
    return (
        <Paper withBorder radius="md" style={{ padding: 'clamp(10px, 3vw, 14px)' }}>
            <Group align="flex-start" gap="clamp(10px, 3vw, 14px)" wrap="nowrap">
                <Box style={{ position: 'relative', flexShrink: 0 }}>
                    <Box
                        style={{
                            width: 'clamp(38px, 11vw, 44px)',
                            height: 'clamp(38px, 11vw, 44px)',
                            borderRadius: 'clamp(12px, 3.5vw, 14px)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: 'var(--mantine-color-orange-light)',
                            color: ACCENT,
                        }}
                    >
                        {icon}
                    </Box>
                    <Box
                        aria-hidden
                        style={{
                            position: 'absolute',
                            top: -5,
                            right: -5,
                            width: 20,
                            height: 20,
                            borderRadius: '50%',
                            backgroundColor: ACCENT,
                            color: '#fff',
                            fontSize: 11,
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            border: '2px solid var(--mantine-color-body)',
                        }}
                    >
                        {index}
                    </Box>
                </Box>

                <Stack gap={2} style={{ minWidth: 0 }}>
                    <Text fz="clamp(13px, 3.8vw, 14.5px)" fw={700} lh={1.25}>
                        {title}
                    </Text>
                    <Text fz="clamp(11.5px, 3.2vw, 12.5px)" c="dimmed" lh={1.45}>
                        {children}
                    </Text>
                </Stack>
            </Group>
        </Paper>
    );
}

/**
 * Bottom-sheet guide shown when an iPhone/iPad Safari user taps
 * "Download AERIS App". iOS does not support beforeinstallprompt, so this
 * walks through Safari's Share → Add to Home Screen flow.
 */
export default function IosInstallGuide({ opened, onClose }: IosInstallGuideProps) {
    return (
        <Transition
            mounted={opened}
            transition="slide-up"
            duration={260}
            timingFunction="ease"
        >
            {(styles) => (
                <Box
                    role="dialog"
                    aria-modal="true"
                    aria-label="Install AERIS on your iPhone or iPad"
                    style={{
                        position: 'fixed',
                        inset: 0,
                        zIndex: 9999,
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'center',
                        ...styles,
                    }}
                >
                    <Box
                        onClick={onClose}
                        style={{
                            position: 'absolute',
                            inset: 0,
                            backgroundColor: 'rgba(15, 23, 42, 0.55)',
                            backdropFilter: 'blur(3px)',
                            WebkitBackdropFilter: 'blur(3px)',
                        }}
                    />

                    <Paper
                        style={{
                            position: 'relative',
                            width: '100%',
                            maxWidth: 520,
                            maxHeight: 'min(88dvh, 760px)',
                            display: 'flex',
                            flexDirection: 'column',
                            borderRadius: 'clamp(24px, 7vw, 32px) clamp(24px, 7vw, 32px) 0 0',
                            overflow: 'hidden',
                            boxShadow: '0 -12px 48px rgba(0, 0, 0, 0.28)',
                        }}
                    >
                        <Box
                            style={{
                                flexShrink: 0,
                                display: 'flex',
                                justifyContent: 'center',
                                padding: '10px 0 0',
                            }}
                        >
                            <Box
                                aria-hidden
                                style={{
                                    width: 42,
                                    height: 4,
                                    borderRadius: 999,
                                    backgroundColor: 'var(--mantine-color-gray-4)',
                                }}
                            />
                        </Box>

                        <Box
                            style={{
                                overflowY: 'auto',
                                overscrollBehavior: 'contain',
                                WebkitOverflowScrolling: 'touch',
                                padding: 'clamp(16px, 4.5vw, 24px)',
                                paddingTop: 'clamp(10px, 3vw, 14px)',
                                paddingBottom: 'calc(clamp(16px, 4.5vw, 24px) + env(safe-area-inset-bottom))',
                            }}
                        >
                            <Stack
                                align="center"
                                gap="clamp(8px, 2.5vw, 12px)"
                                style={{ marginBottom: 'clamp(14px, 4vw, 20px)' }}
                            >
                                <Box
                                    style={{
                                        width: 'clamp(56px, 16vw, 68px)',
                                        height: 'clamp(56px, 16vw, 68px)',
                                        borderRadius: 'clamp(14px, 4vw, 18px)',
                                        overflow: 'hidden',
                                        boxShadow: '0 4px 14px rgba(0, 0, 0, 0.16)',
                                    }}
                                >
                                    <img
                                        src="/icons/icon-180.png"
                                        alt="AERIS app icon"
                                        width="100%"
                                        height="100%"
                                        style={{ display: 'block', objectFit: 'cover' }}
                                    />
                                </Box>

                                <Text
                                    component="h2"
                                    fz="clamp(19px, 5.2vw, 22px)"
                                    fw={800}
                                    ta="center"
                                    lh={1.15}
                                    style={{ margin: 0 }}
                                >
                                    Install AERIS
                                </Text>

                                <Text
                                    fz="clamp(12px, 3.4vw, 13.5px)"
                                    c="dimmed"
                                    ta="center"
                                    lh={1.45}
                                    style={{ maxWidth: 320 }}
                                >
                                    Add it to your Home Screen for one-tap access — it works offline too.
                                </Text>
                            </Stack>

                            <Stack gap="clamp(8px, 2.5vw, 10px)">
                                <Step index={1} icon={<ShareGlyph />} title="Tap Share">
                                    Tap the Share button in Safari's toolbar.
                                </Step>
                                <Step
                                    index={2}
                                    icon={<AddToHomeGlyph />}
                                    title="Choose Add to Home Screen"
                                >
                                    Scroll down the share sheet and tap{' '}
                                    <Text span fw={700} c={ACCENT}>
                                        Add to Home Screen
                                    </Text>
                                    .
                                </Step>
                                <Step index={3} icon={<HomeGlyph />} title="Tap Add">
                                    AERIS appears on your Home Screen like a native app.
                                </Step>
                            </Stack>

                            <Button
                                fullWidth
                                color="orange"
                                radius="md"
                                onClick={onClose}
                                mt="clamp(16px, 4.5vw, 22px)"
                                style={{
                                    height: 'clamp(48px, 13vw, 54px)',
                                    fontSize: 'clamp(14px, 4vw, 16px)',
                                    fontWeight: 700,
                                }}
                            >
                                Got it
                            </Button>

                            <Text
                                fz="clamp(11px, 3vw, 12px)"
                                c="dimmed"
                                ta="center"
                                mt="sm"
                            >
                                Only Safari can add apps to the Home Screen on iPhone and iPad.
                            </Text>
                        </Box>
                    </Paper>
                </Box>
            )}
        </Transition>
    );
}
