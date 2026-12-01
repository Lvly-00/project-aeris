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
    Anchor,
    Image,
    Center,
    rem,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { Check, Eye, EyeSlash, InfoCircle, Key } from '@boxicons/react';
import { authAPI } from '../services/api';
import { AUTH_MESSAGES } from '../utils/authErrors';
import { validatePassword } from '../utils/password';
import PasswordRequirements from '../components/PasswordRequirements';
import NoCopyPasswordInput from '../components/NoCopyPasswordInput';
import SuccessModal from '../components/status/SuccessModal';

const ORANGE = '#FF6B00';

/**
 * Step 3 of the forgot-password flow ΓÇö set a new password.
 * Standalone page shared by PWA & Desktop (`?app=` decides the return login).
 * Requires `state.email` (+ optional code) from VerificationCodePage.
 */
export default function ResetPasswordPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const location = useLocation();
    const app = searchParams.get('app') === 'pwa' ? 'pwa' : 'desktop';
    const state = (location.state ?? {}) as { email?: string; code?: string };
    const email = state.email ?? '';
    const code = state.code ?? '';

    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [successOpened, setSuccessOpened] = useState(false);

    const labelStyles = {
        label: {
            color: ORANGE,
            fontWeight: 600,
            fontSize: rem(13),
            marginBottom: rem(4),
        },
    };

    const form = useForm({
        initialValues: { password: '', confirmPassword: '' },
        validate: {
            password: (v: string) => validatePassword(v),
            confirmPassword: (v: string, values: { password: string }) =>
                v !== values.password ? 'Passwords do not match.' : null,
        },
    });

    const handleSubmit = async (values: { password: string; confirmPassword: string }) => {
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
        // Direct access without completing steps 1ΓÇô2
        return <Navigate to={`/forgot-password?app=${app}`} replace />;
    }

    const isPwa = app === 'pwa';

    const cardContent = (
        <Stack align="center" gap="md" justify="center">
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
                <Key width={isPwa ? 32 : 38} height={isPwa ? 32 : 38} color="#FA5401" strokeWidth={2} />
            </Box>

            <Title order={3} fw={700} ta="center">
                Reset your Password
            </Title>

            <Text ta="center" c="dimmed" fz="sm" px={20}>
                Enter your new password and confirm it to reset your password.
            </Text>


            <form style={{ width: '100%' }} onSubmit={form.onSubmit(handleSubmit)}>
                <Stack gap="md">
                    <Box>
                        <NoCopyPasswordInput
                            label="New Password *"
                            placeholder="Enter new password"
                            radius="md"
                            visibilityToggleIcon={({ reveal }) =>
                                reveal ? <EyeSlash width={18} height={18} /> : <Eye width={18} height={18} />
                            }
                            maxLength={128}
                            {...form.getInputProps('password')}
                            styles={{
                                input: { height: rem(50) },
                                ...labelStyles,
                            }}
                        />
                        <Box mt="xs">
                            <PasswordRequirements password={form.values.password} />
                        </Box>
                    </Box>

                    <NoCopyPasswordInput
                        label="Confirm Password *"
                        placeholder="Confirm new password"
                        radius="md"
                        visibilityToggleIcon={({ reveal }) =>
                            reveal ? <EyeSlash width={18} height={18} /> : <Eye width={18} height={18} />
                        }
                        maxLength={128}
                        {...form.getInputProps('confirmPassword')}
                        styles={{
                            input: { height: rem(50) },
                            ...labelStyles,
                        }}
                    />

                    {error && (
                        <Alert icon={<InfoCircle width={16} height={16} />} color="red" variant="light" radius="md">
                            {error}
                        </Alert>
                    )}

                    <Button
                        type="submit"
                        fullWidth
                        h={54}
                        mt="md"
                        radius="md"
                        color="#FA5401"
                        loading={loading}
                        style={{ fontSize: rem(16), fontWeight: 700 }}
                    >
                        Reset Password
                    </Button>

                    <Anchor
                        component="button"
                        type="button"
                        onClick={backToLogin}
                        c={ORANGE}
                        fz="sm"
                        fw={600}
                        ta="center"
                    >
                        Back to Log in
                    </Anchor>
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
                                <Box w="100%">{cardContent}</Box>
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

            <SuccessModal
                opened={successOpened}
                onClose={() => setSuccessOpened(false)}
                onAction={backToLogin}
                title="Password Reset Successfully"
                message="Your password has been successfully reset. You may now log in with your new password."
                actionLabel="Continue"
                icon={<Check width={20} height={20} />}
            />
        </>
    );
}
