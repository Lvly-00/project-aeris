import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, useLocation, Navigate } from 'react-router-dom';
import {
    Paper,
    Title,
    Text,
    Button,
    Alert,
    Stack,
    Box,
    Group,
    Modal,
    ThemeIcon,
    Anchor,
    Image,
    Center,
    rem,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { Check, Eye, EyeSlash, InfoCircle, Key, Lock } from '@boxicons/react';
import { authAPI } from '../services/api';
import { AUTH_MESSAGES } from '../utils/authErrors';
import { validatePassword } from '../utils/password';
import PasswordRequirements from '../components/PasswordRequirements';
import NoCopyPasswordInput from '../components/NoCopyPasswordInput';
import { formFieldStyles, FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../theme/formFieldStyles';
import type { VerificationTimings } from '../types';
import { useVerificationTimers } from '../components/verification/useVerificationTimers';
import { VERIFICATION_CODE_EXPIRED_MESSAGE } from '../components/verification/verificationMeta';

/**
 * Step 3 of the forgot-password flow G�� set a new password.
 * Standalone page shared by PWA & Desktop (`?app=` decides the return login).
 * Requires `state.email` (+ optional code) from VerificationCodePage.
 */
export default function ResetPasswordPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const location = useLocation();
    const app = searchParams.get('app') === 'pwa' ? 'pwa' : 'desktop';
    const state = (location.state ?? {}) as {
        email?: string;
        code?: string;
        verification?: VerificationTimings | null;
    };
    const email = state.email ?? '';
    const code = state.code ?? '';

    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [successOpened, setSuccessOpened] = useState(false);
    const [timings, setTimings] = useState<VerificationTimings | null>(
        state.verification ?? null
    );
    const { countdown } = useVerificationTimers(true, timings, setTimings);
    const expired = timings !== null && countdown <= 0;

    const form = useForm({
        initialValues: { password: '', confirmPassword: '' },
        validate: {
            password: (v: string) => validatePassword(v),
            confirmPassword: (v: string, values: { password: string }) =>
                v !== values.password ? 'Passwords do not match.' : null,
        },
    });

    const handleSubmit = async (values: { password: string; confirmPassword: string }) => {
        if (expired) {
            setError(VERIFICATION_CODE_EXPIRED_MESSAGE);
            return;
        }
        setLoading(true);
        setError('');
        form.clearErrors();
        try {
            await authAPI.confirmPasswordReset(email, code, values.password);
            setSuccessOpened(true);
        } catch (err: any) {
            const data = err?.response?.data;
            // Password-field errors (e.g. "must differ from current") go on the field.
            const passwordError = Array.isArray(data?.password)
                ? String(data.password[0])
                : typeof data?.password === 'string'
                    ? data.password
                    : undefined;
            if (passwordError) {
                form.setFieldError('password', passwordError);
            } else {
                setError(data?.detail ?? AUTH_MESSAGES.SERVICE_UNAVAILABLE);
            }
        } finally {
            setLoading(false);
        }
    };

    const backToLogin = () => navigate(app === 'pwa' ? '/login' : '/desktop/login', { replace: true });

    // Auto-redirect to the login page 3s after the success modal is shown.
    useEffect(() => {
        if (!successOpened) return;
        const timer = setTimeout(backToLogin, 3000);
        return () => clearTimeout(timer);
    }, [successOpened, backToLogin]);

    if (!email || !code) {
        // Direct access without completing steps 1G��2
        return <Navigate to={`/forgot-password?app=${app}`} replace />;
    }

    const isPwa = app === 'pwa';

    const cardContent = (
        <Stack align="center" gap="md" h="100%" justify="space-between">
            <Stack align="center" gap="md" w="100%">
                {/* Header Icon */}
                <Box
                    bg="var(--mantine-color-orange-light)"
                    style={{
                        borderRadius: '50%',
                        width: isPwa ? rem(72) : rem(86),
                        height: isPwa ? rem(72) : rem(86),
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <Key width={isPwa ? 32 : 38} height={isPwa ? 32 : 38} color="var(--mantine-color-orange-6)" strokeWidth={2} />
                </Box>

                <Title order={3} fw={700} ta="center">
                    Reset your Password
                </Title>

                <Text ta="center" c="dimmed" fz="sm" px={20}>
                    Enter your new password and confirm it to reset your password.
                </Text>

                {expired && (
                    <Text ta="center" fz="sm" fw={600} c="var(--mantine-color-red-6)">
                        Code expired.{' '}
                        <Anchor
                            component="button"
                            type="button"
                            fz="sm"
                            fw={600}
                            onClick={() =>
                                navigate(`/forgot-password?app=${app}`, { replace: true })
                            }
                        >
                            Request a new code
                        </Anchor>
                    </Text>
                )}
            </Stack>


            <form style={{ width: '100%', flex: 1, display: 'flex', minHeight: 0 }} onSubmit={form.onSubmit(handleSubmit)}>
                <Stack gap="md" w="100%" justify="space-between" style={{ minHeight: 0 }}>
                    <Box style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
                        <Stack gap="md">
                            <Box>
                                <NoCopyPasswordInput
                                    label="New Password"
                                    placeholder="Enter new password"
                                    size="md"
                                    radius="md"
                                    withAsterisk
                                    leftSection={<Lock width={17} height={17} color="var(--mantine-color-dimmed)" />}
                                    visibilityToggleIcon={({ reveal }) =>
                                        reveal ? <EyeSlash width={18} height={18} /> : <Eye width={18} height={18} />
                                    }
                                    maxLength={128}
                                    {...form.getInputProps('password')}
                                    styles={formFieldStyles}
                                />
                                <Box mt="xs">
                                    <PasswordRequirements password={form.values.password} />
                                </Box>
                            </Box>

                            <NoCopyPasswordInput
                                label="Confirm Password"
                                placeholder="Confirm new password"
                                size="md"
                                radius="md"
                                withAsterisk
                                leftSection={<Lock width={17} height={17} color="var(--mantine-color-dimmed)" />}
                                visibilityToggleIcon={({ reveal }) =>
                                    reveal ? <EyeSlash width={18} height={18} /> : <Eye width={18} height={18} />
                                }
                                maxLength={128}
                                {...form.getInputProps('confirmPassword')}
                                styles={formFieldStyles}
                            />

                            {error && (
                                <Alert icon={<InfoCircle width={16} height={16} />} color="red" variant="light" radius="md">
                                    {error}
                                </Alert>
                            )}
                        </Stack>
                    </Box>

                    <Group grow gap="sm" mt="md" w="100%" style={{ flexShrink: 0 }}>
                        <Button
                            variant="default"
                            h={54}
                            radius="md"
                            fw={600}
                            style={{ fontSize: rem(16) }}
                            onClick={backToLogin}
                        >
                            Back to Log in
                        </Button>
                        <Button
                            type="submit"
                            h={54}
                            radius="md"
                            color="orange"
                            loading={loading}
                            disabled={expired}
                            style={{ fontSize: rem(16), fontWeight: 700 }}
                        >
                            Reset Password
                        </Button>
                    </Group>
                </Stack>
            </form>
        </Stack>
    );

    return (
        <>
            {isPwa ? (
                /* PWA mobile bottom-sheet format (matches PWA Login) */
                <Box
                    style={{
                        height: '100dvh',
                        width: '100%',
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        backgroundColor: 'var(--mantine-color-body)',
                    }}
                >
                    <Box
                        style={{
                            height: '25%',
                            backgroundImage: `url('/loginBG.png')`,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center',
                            flexShrink: 0,
                        }}
                    />
                    <Paper
                        radius="32px 32px 0 0"
                        p="md"
                        style={{
                            flex: 1,
                            marginTop: rem(-32),
                            display: 'flex',
                            flexDirection: 'column',
                            zIndex: 1,
                            overflow: 'hidden',
                            alignItems: 'center',
                        }}
                    >
                        <Stack align="center" gap="xs" pt="sm" style={{ flex: 1, width: '100%', maxWidth: rem(480) }}>

                            <Center style={{ flex: 1, width: '100%', minHeight: 0 }}>
                                <Box w="100%" h="100%">{cardContent}</Box>
                            </Center>
                        </Stack>
                    </Paper>
                </Box>
            ) : (
                /* Desktop centered card format */
                <Box
                    style={{
                        height: '100vh',
                        width: '100vw',
                        backgroundImage: `url('/BACKGROUND.png')`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <Paper
                        radius={15}
                        px={40}
                        py={52}
                        withBorder
                        shadow="xl"
                        style={{
                            width: '100%',
                            maxWidth: rem(480),
                            height: rem(660),
                            minHeight: rem(660),
                            backgroundColor: 'var(--mantine-color-body)',
                        }}
                    >
                        {cardContent}
                    </Paper>
                </Box>
            )}

            <Modal
                opened={successOpened}
                onClose={backToLogin}
                centered
                size="md"
                radius="lg"
                padding={0}
                withCloseButton={false}
                closeOnClickOutside
                closeOnEscape
                aria-label="Password Reset Successfully"
                zIndex={1100}
                yOffset="1rem"
                xOffset="0.75rem"
                overlayProps={{ color: '#000', backgroundOpacity: 0.72 }}
                styles={{
                    content: {
                        overflow: 'hidden',
                        maxWidth: `min(${rem(440)}, calc(100vw - 1.5rem))`,
                    },
                    body: { padding: 0 },
                }}
            >
                <Stack align="center" gap={0} p={{ base: 'lg', sm: 'xl' }}>
                    <ThemeIcon size={96} radius="50%" variant="light" color="orange">
                        <Check width={42} height={42} color="var(--mantine-color-orange-6)" />
                    </ThemeIcon>

                    <Text component="h2" fz={{ base: rem(22), sm: rem(26) }} fw={700} ta="center" lh={1.25} mt="lg">
                        Password Reset Successfully
                    </Text>

                    <Stack gap="sm" align="center" py="xs" w="100%">
                        <Text fz={rem(14)} c="dimmed" ta="center" lh={1.6} maw={rem(320)}>
                            Your password has been successfully reset. You may now log in with your new password.
                        </Text>
                    </Stack>

                    <Group grow gap="sm" mt="xl" w="100%" wrap="nowrap">
                        <Button
                            h={FIELD_BUTTON_HEIGHT}
                            fz={FIELD_BUTTON_FONT_SIZE}
                            radius="md"
                            color="orange"
                            fw={700}
                            onClick={backToLogin}
                        >
                            Continue
                        </Button>
                    </Group>
                </Stack>
            </Modal>
        </>
    );
}
