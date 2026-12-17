import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
    Text,
    TextInput,
    Button,
    Alert,
    Stack,
    Box,
    Group,
    Checkbox,
    Anchor,
    Image,
    UnstyledButton,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { ArrowToBottom, ChevronRight, Envelope, Eye, EyeSlash, InfoCircle, Lock } from '@boxicons/react';
import { useAuth } from '../../shared/hooks/useAuth';
import { usePwaInstall } from '../../shared/hooks/usePwaInstall';
import { AUTH_MESSAGES, mapLoginError } from '../../shared/utils/authErrors';
import type { VerificationTimings } from '../../shared/types';
import VerificationCodeModal from '../../shared/components/VerificationCodeModal';
import NoCopyPasswordInput from '../../shared/components/NoCopyPasswordInput';
import PwaAuthShell from '../../shared/components/PwaAuthShell';
import IosInstallGuide from '../components/IosInstallGuide';
import { formFieldStyles, FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../../shared/theme/formFieldStyles';

export default function LoginPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const { installed, promptInstall } = usePwaInstall();
    const [showHint, setShowHint] = useState(false);
    const { login, verify2FALogin } = useAuth();
    const [twoFAOpen, setTwoFAOpen] = useState(false);
    const [twoFAEmail, setTwoFAEmail] = useState('');
    const [twoFATimings, setTwoFATimings] = useState<VerificationTimings | null>(null);
    const [rememberMe, setRememberMe] = useState(false);
    const [throttleSeconds, setThrottleSeconds] = useState(0);

    // Session expired after token refresh failure (interceptor adds ?expired=1)
    const sessionExpired = searchParams.get('expired') === '1';

    // Countdown for rate-limit (429) cooldown while the login button is disabled.
    useEffect(() => {
        if (throttleSeconds <= 0) return;
        const id = setInterval(() => {
            setThrottleSeconds((s) => {
                if (s <= 1) {
                    clearInterval(id);
                    setError('');
                    return 0;
                }
                return s - 1;
            });
        }, 1000);
        return () => clearInterval(id);
    }, [throttleSeconds]);

    // Detect iOS Safari — it never fires beforeinstallprompt. iPadOS 13+ reports
    // a desktop Mac UA, so touch support is also checked.
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isIos =
        typeof window !== 'undefined' &&
        (/iphone|ipad|ipod/i.test(ua) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
        !(window as any).MSStream;
    const isAndroid = /android/i.test(ua);
    const isIosSafari = isIos && !/(crios|fxios|edgios|opios)/i.test(ua);
    // Facebook/Instagram/WhatsApp in-app browsers cannot install a PWA; the
    // page must be reopened in Chrome (Android) or Safari (iOS).
    const isInAppBrowser = /(FBAN|FBAV|FB_IAB|Instagram|Line\/|Twitter|WhatsApp|; wv\))/i.test(ua);

    // On iOS Safari, auto-show the install guide unless the user dismissed it
    // before or they've already installed (running in standalone mode).
    const [showIosDrawer, setShowIosDrawer] = useState(() => {
        if (typeof window === 'undefined') return false;
        if (installed) return false;
        if (!isIos || !isIosSafari) return false;
        return localStorage.getItem('aeris-ios-prompt-dismissed') !== '1';
    });

    const dismissIosDrawer = () => {
        localStorage.setItem('aeris-ios-prompt-dismissed', '1');
        setShowIosDrawer(false);
    };

    const handleDownloadApp = async () => {
        const outcome = await promptInstall();

        if (outcome !== 'unavailable') {
            // Native Chrome dialog was shown. If dismissed, leave the manual
            // instructions visible so the user can still install later.
            if (outcome === 'dismissed') setShowHint(true);
            return;
        }

        if (isIos && !installed) {
            localStorage.removeItem('aeris-ios-prompt-dismissed');
            setShowIosDrawer(isIosSafari);
            setShowHint(!isIosSafari);
            return;
        }

        setShowHint(true);
    };

    const form = useForm({
        initialValues: { email: '', password: '', remember: false },
        validate: {
            email: (v: string) => {
                if (!v || !v.trim()) return AUTH_MESSAGES.MISSING_EMAIL;
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())) {
                    return AUTH_MESSAGES.INVALID_EMAIL;
                }
                return null;
            },
            password: (v: string) =>
                !v ? AUTH_MESSAGES.MISSING_PASSWORD : null,
        },
    });

    const handleSubmit = async (values: any) => {
        setLoading(true);
        setError('');
        form.clearFieldError('email');
        form.clearFieldError('password');

        try {
            const result = await login(values);

            if (result?.requires_2fa) {
                setTwoFAEmail(result.email || values.email);
                setTwoFATimings(result.verification ?? null);
                setRememberMe(values.remember);
                setTwoFAOpen(true);
                setLoading(false);
                return;
            }

            // No navigate() needed — setUser() inside login() flips
            // isAuthenticated and the router redirects automatically.
        } catch (err: any) {
            const mapped = mapLoginError(err);
            if (mapped.fieldError) {
                form.setFieldError(mapped.fieldError.field, mapped.fieldError.message);
            }
            if (mapped.bannerError) {
                setError(mapped.bannerError);
            }
            if (mapped.throttleSeconds) {
                setThrottleSeconds(mapped.throttleSeconds);
            } else if (throttleSeconds <= 0) {
                setError(mapped.bannerError || '');
            }
        } finally {
            setLoading(false);
        }
    };

    const PRIMARY_ORANGE = 'var(--mantine-color-orange-6)';

    return (
        <>
            <PwaAuthShell>
                <Stack gap="clamp(10px, 3.5vw, 18px)" style={{ width: '100%' }}>
                    {/* Logo + description */}
                    <Stack align="center" gap="clamp(4px, 2vw, 10px)">
                        <Image
                            src="/icon.png"
                            alt="Aeris Logo"
                            w="clamp(108px, 33vw, 180px)"
                        />

                        <Text
                            ta="center"
                            c="dimmed"
                            fz="clamp(12px, 3.6vw, 14px)"
                            fw={500}
                            style={{ maxWidth: 300, lineHeight: 1.4 }}
                        >
                            AI-Assisted Emergency Response and Incident Surveillance System.
                        </Text>
                    </Stack>

                    <form onSubmit={form.onSubmit(handleSubmit)} style={{ width: '100%' }}>
                        <Stack gap="clamp(10px, 3.2vw, 16px)">
                            <TextInput
                                label="Email"
                                placeholder="you@barangay.local"
                                radius="md"
                                size="md"
                                withAsterisk
                                maxLength={254}
                                {...form.getInputProps('email')}
                                leftSection={<Envelope width={17} height={17} color="var(--mantine-color-dimmed)" />}
                                styles={formFieldStyles}
                            />

                            <NoCopyPasswordInput
                                label="Password"
                                placeholder="Enter your password"
                                radius="md"
                                size="md"
                                withAsterisk
                                maxLength={128}
                                {...form.getInputProps('password')}
                                leftSection={<Lock width={17} height={17} color="var(--mantine-color-dimmed)" />}
                                visibilityToggleIcon={({ reveal }) =>
                                    reveal ? <EyeSlash width={18} height={18} /> : <Eye width={18} height={18} />
                                }
                                styles={formFieldStyles}
                            />

                            <Group justify="space-between">
                                <Checkbox
                                    label="Remember Me"
                                    color={PRIMARY_ORANGE}
                                    {...form.getInputProps('remember', { type: 'checkbox' })}
                                />
                                <Anchor
                                    href="#"
                                    size="sm"
                                    fw={600}
                                    c={PRIMARY_ORANGE}
                                    onClick={(e) => {
                                        e.preventDefault();
                                        navigate('/forgot-password?app=pwa');
                                    }}
                                >
                                    Forgot Password?
                                </Anchor>
                            </Group>

                            {(error || sessionExpired) && (
                                <Alert icon={<InfoCircle width={14} height={14} />} color={sessionExpired && !error ? 'orange' : 'red'} p="xs">
                                    {error || AUTH_MESSAGES.SESSION_EXPIRED}
                                </Alert>
                            )}

                            <Button
                                type="submit"
                                fullWidth
                                size="md"
                                h={FIELD_BUTTON_HEIGHT}
                                fz={FIELD_BUTTON_FONT_SIZE}
                                radius="md"
                                mt="xs"
                                loading={loading}
                                disabled={throttleSeconds > 0}
                                color="orange"
                                style={{ fontWeight: 700 }}
                            >
                                {throttleSeconds > 0 ? `Retry in ${throttleSeconds}s` : 'Log In'}
                            </Button>

                            {!installed && (
                                <UnstyledButton
                                    onClick={handleDownloadApp}
                                    w="100%"
                                    style={{
                                        display: 'block',
                                        border: `1px solid ${PRIMARY_ORANGE}`,
                                        borderRadius: 'clamp(12px, 4vw, 16px)',
                                        padding: 'clamp(11px, 3.4vw, 16px)',
                                        backgroundColor: 'var(--mantine-color-body)',
                                        transition: 'background-color 150ms ease, transform 150ms ease',
                                    }}
                                    onMouseEnter={(e) => {
                                        e.currentTarget.style.backgroundColor = 'var(--mantine-color-default-hover)';
                                    }}
                                    onMouseLeave={(e) => {
                                        e.currentTarget.style.backgroundColor = 'var(--mantine-color-body)';
                                    }}
                                >
                                    <Group justify="space-between" align="center" wrap="nowrap" gap="clamp(8px, 3vw, 12px)">
                                        {/* Download Icon */}
                                        <Box
                                            w="clamp(34px, 10vw, 40px)"
                                            h="clamp(34px, 10vw, 40px)"
                                            style={{
                                                flexShrink: 0,
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                backgroundColor: 'var(--mantine-color-orange-light)',
                                                borderRadius: 'clamp(13px, 4vw, 18px)',
                                            }}
                                        >
                                            <ArrowToBottom
                                                width={18} height={18}
                                                strokeWidth={2.5}
                                                color={PRIMARY_ORANGE}
                                            />
                                        </Box>

                                        {/* Text */}
                                        <Stack
                                            gap={2}
                                            style={{
                                                flex: 1,
                                                minWidth: 0,
                                            }}
                                        >
                                            <Text
                                                fw={700}
                                                fz="clamp(14px, 4vw, 17px)"
                                                c={PRIMARY_ORANGE}
                                                lh={1.2}
                                            >
                                                Download AERIS App
                                            </Text>

                                            <Text
                                                fz="clamp(11px, 3.2vw, 13px)"
                                                c="var(--mantine-color-dimmed)"
                                                lh={1.3}
                                            >
                                                Access AERIS from your mobile device.
                                            </Text>
                                        </Stack>

                                        {/* Arrow */}
                                        <ChevronRight
                                            width={20} height={20}
                                            strokeWidth={2.5}
                                            color={PRIMARY_ORANGE}
                                            style={{
                                                flexShrink: 0,
                                            }}
                                        />
                                    </Group>
                                </UnstyledButton>
                            )}

                            {showHint && !installed && (
                                <Text fz={11} c="dimmed" ta="center">
                                    {isInAppBrowser ? (
                                        <>
                                            This browser cannot install apps. Open AERIS in{' '}
                                            <Text span fw={700}>
                                                {isIos ? 'Safari' : 'Chrome'}
                                            </Text>{' '}
                                            and try again.
                                        </>
                                    ) : isIos ? (
                                        <>
                                            Open AERIS in <Text span fw={700}>Safari</Text>, tap the{' '}
                                            <Text span fw={700}>Share</Text> button, then{' '}
                                            <Text span fw={700}>Add to Home Screen</Text>.
                                        </>
                                    ) : isAndroid ? (
                                        <>
                                            Open Chrome's <Text span fw={700}>⋮</Text> menu and tap{' '}
                                            <Text span fw={700}>Install app</Text> or{' '}
                                            <Text span fw={700}>Add to Home screen</Text>.
                                        </>
                                    ) : (
                                        <>
                                            Open your browser menu and tap{' '}
                                            <Text span fw={700}>Install app</Text> or{' '}
                                            <Text span fw={700}>Add to Home Screen</Text>{' '}
                                            to install AERIS.
                                        </>
                                    )}
                                </Text>
                            )}
                        </Stack>
                    </form>
                </Stack>
            </PwaAuthShell>

            <VerificationCodeModal
                opened={twoFAOpen}
                onClose={() => { setTwoFAOpen(false); setTwoFAEmail(''); setTwoFATimings(null); }}
                email={twoFAEmail}
                onSendCode={async () => {
                    // Code was already sent by the login endpoint — no need to send again.
                    // But the modal expects this to exist. We use the login endpoint
                    // to re-trigger if needed. For now, just resolve.
                }}
                onVerify={async (code) => {
                    await verify2FALogin(twoFAEmail, code, rememberMe);
                }}
                onVerified={() => { /* verify2FALogin() already called setUser() — router handles redirect. */ }}
                title="Verify it's you"
                subtitle="You're verified. Redirecting you now."
                attemptsScope="login-2fa"
                verifyLabel="Continue"
                cancelLabel="Back to Log in"
                codeSentOnOpen
                initialTimings={twoFATimings}
                resendable={false}
            />

            <IosInstallGuide opened={showIosDrawer} onClose={dismissIosDrawer} />
        </>
    );
}
