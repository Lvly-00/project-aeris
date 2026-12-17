import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams, useLocation, Navigate } from 'react-router-dom';
import {
  Anchor,
  Box,
  Button,
  Center,
  Group,
  Paper,
  Stack,
  Text,
  Title,
  rem,
} from '@mantine/core';
import { Envelope } from '@boxicons/react';
import { authAPI } from '../services/api';
import type { VerificationTimings } from '../types';
import { VerificationCodeForm } from '../components/verification/VerificationCodeForm';
import { FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../theme/formFieldStyles';
import { useVerificationTimers } from '../components/verification/useVerificationTimers';
import { useRetryCountdown } from '../components/verification/useRetryCountdown';
import {
  loadAttemptsRemaining,
  resetAttemptsRemaining,
  saveAttemptsRemaining,
} from '../components/verification/attemptsStore';
import {
  formatRetryMessage,
  getVerificationTimings,
  maskEmail,
  secondsUntil,
  VERIFICATION_RETRY_SECONDS,
  VERIFICATION_CODE_EXPIRED_MESSAGE,
  VERIFICATION_CODE_INVALID_MESSAGE,
} from '../components/verification/verificationMeta';

/**
 * Step 2 of the forgot-password flow — 6-digit verification code entry.
 * Standalone page shared by PWA & Desktop (`?app=` decides the return login).
 * Requires `state.email` from ForgotPasswordPage; redirects back otherwise.
 */

const ORANGE = 'var(--mantine-color-orange-6)';

export default function VerificationCodePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const app = searchParams.get('app') === 'pwa' ? 'pwa' : 'desktop';
  const state = location.state as {
    email?: string;
    verification?: VerificationTimings | null;
  } | null;
  const email = state?.email ?? '';

  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [timings, setTimings] = useState<VerificationTimings | null>(
    state?.verification ?? null
  );
  const attemptsKey = `password-reset:${email.toLowerCase()}`;
  const [attemptsRemaining, setAttemptsRemaining] = useState(() =>
    loadAttemptsRemaining(attemptsKey, timings?.expires_at)
  );
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const retrySeconds = useRetryCountdown(retryUntil);
  const { countdown, resendTimer } = useVerificationTimers(true, timings, setTimings);

  const handleResend = async () => {
    /* Read the deadline now instead of the last rendered tick: the retry
       countdown can reach zero slightly before resendTimer refreshes. */
    if ((secondsUntil(timings?.resend_available_at) ?? 0) > 0 || !email || resending) return;
    setResending(true);
    try {
      const response = await authAPI.requestPasswordReset(email);
      const nextTimings = getVerificationTimings(response.data);
      setCode('');
      setRetryUntil(null);
      setAttemptsRemaining(resetAttemptsRemaining(attemptsKey, nextTimings?.expires_at));
      setTimings(nextTimings);
      setError('');
      setNotice('A new verification code has been sent to your registered email address.');
    } catch (err: any) {
      const rawRetry = Number(err?.response?.data?.retry_after);
      const retryAfter = Number.isFinite(rawRetry) && rawRetry > 0 ? rawRetry : 0;
      const retryDeadline = retryAfter > 0 ? Date.now() + retryAfter * 1000 : null;
      const serverDetail = typeof err?.response?.data?.detail === 'string'
        ? err.response.data.detail.trim()
        : '';
      if (retryDeadline !== null) {
        setRetryUntil(retryDeadline);
        setNotice('');
        setError(serverDetail || formatRetryMessage(retryAfter));
      } else {
        setNotice('');
        setError(serverDetail || 'Could not resend the code. Please try again.');
      }
      /* Keep the original expiry, but allow another try as soon as the retry
         countdown ends instead of blocking on a failed cooldown. */
      setTimings((current) => current && {
        ...current,
        resend_available_at: new Date(retryDeadline ?? Date.now()).toISOString(),
      });
    } finally {
      setResending(false);
    }
  };

  /* When the lockout countdown ends, allow the user to request a new code.
     The exhausted code stays invalid; resend rules/cooldown still apply. */
  const handledRetryRef = useRef<number | null>(null);

  useEffect(() => {
    if (retryUntil === null || retrySeconds > 0) return;
    if (handledRetryRef.current === retryUntil) return;
    handledRetryRef.current = retryUntil;
    setRetryUntil(null);
    setCode('');
  }, [retryUntil, retrySeconds]);

  const handleVerifyCode = async () => {
    if (retryUntil !== null && retrySeconds > 0) return;
    if (code.length < 6) {
      setNotice('');
      setError('Enter the 6-digit verification code.');
      return;
    }
    if ((secondsUntil(timings?.expires_at) ?? 0) <= 0) {
      setNotice('');
      setError(VERIFICATION_CODE_EXPIRED_MESSAGE);
      return;
    }
    setLoading(true);
    try {
      await authAPI.verifyPasswordResetCode(email, code);
      navigate(`/reset-password?app=${app}`, {
        state: { email, code, verification: timings },
      });
    } catch (err: any) {
      const remaining = err?.response?.data?.attempts_remaining;
      if (typeof remaining === 'number') {
        setAttemptsRemaining(remaining);
        saveAttemptsRemaining(attemptsKey, remaining, timings?.expires_at);
      }

      // DRF renders retry_after as a string; guard against a missing value.
      const rawRetry = Number(err?.response?.data?.retry_after);
      const retryAfter = Number.isFinite(rawRetry) && rawRetry > 0
        ? rawRetry
        : remaining === 0 ? VERIFICATION_RETRY_SECONDS : 0;

      if (retryAfter > 0) {
        const until = Date.now() + retryAfter * 1000;
        setRetryUntil(until);
        /* Keep the resend control in step with the countdown. */
        setTimings((current) => current && {
          ...current,
          resend_available_at: new Date(until).toISOString(),
        });
        const serverDetail = typeof err?.response?.data?.detail === 'string'
          ? err.response.data.detail.trim()
          : '';
        setError(serverDetail || formatRetryMessage(retryAfter));
        return;
      }

      setRetryUntil(null);
      if ((secondsUntil(timings?.expires_at) ?? 0) <= 0) {
        setError(VERIFICATION_CODE_EXPIRED_MESSAGE);
      } else {
        setError(err?.response?.data?.detail ?? VERIFICATION_CODE_INVALID_MESSAGE);
      }
    } finally {
      setLoading(false);
    }
  };

  if (!email) {
    // Direct access without going through step 1
    return <Navigate to={`/forgot-password?app=${app}`} replace />;
  }

  const isPwa = app === 'pwa';
  const expired = countdown <= 0;

  const panel = (
    <Stack align="center" gap="lg" w="100%">
      <Box
        aria-hidden
        style={{
          width: isPwa ? rem(56) : rem(64),
          height: isPwa ? rem(56) : rem(64),
          borderRadius: rem(16),
          backgroundColor: 'var(--mantine-color-orange-light)',
          color: 'var(--mantine-color-orange-6)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Envelope width={isPwa ? 24 : 28} height={isPwa ? 24 : 28} />
      </Box>

      <Stack gap={6} align="center">
        <Title
          order={3}
          fz={{ base: rem(20), sm: rem(22) }}
          fw={700}
          ta="center"
          lh={1.25}
        >
          Enter your code
        </Title>
        <Text fz={rem(13.5)} c="dimmed" ta="center" lh={1.5} maw={rem(320)}>
          If an account is registered with that email, we sent a 6-digit code to{' '}
          <Text component="span" fz={rem(13.5)} fw={700} c="var(--mantine-color-text)">
            {maskEmail(email)}
          </Text>
          .
        </Text>
      </Stack>

      <Box w="100%" mt="sm">
        <VerificationCodeForm
          code={code}
          onCodeChange={setCode}
          error={error || (retryUntil !== null ? formatRetryMessage(retrySeconds) : '')}
          verifying={loading}
          resending={resending}
          countdown={countdown}
          resendTimer={resendTimer}
          onResend={handleResend}
          resendable
          attemptsRemaining={attemptsRemaining}
          showCountdown={false}
          notice={notice}
        />
      </Box>

      <Group grow gap="sm" w="100%">
        <Button
          variant="default"
          h={FIELD_BUTTON_HEIGHT}
          radius="md"
          fw={600}
          fz={FIELD_BUTTON_FONT_SIZE}
          onClick={() => navigate(app === 'pwa' ? '/login' : '/desktop/login', { replace: true })}
        >
          Back to Log in
        </Button>
        <Button
          h={FIELD_BUTTON_HEIGHT}
          radius="md"
          color="orange"
          fw={700}
          fz={FIELD_BUTTON_FONT_SIZE}
          loading={loading}
          disabled={code.length < 6 || expired || (retryUntil !== null && retrySeconds > 0)}
          onClick={handleVerifyCode}
        >
          Continue
        </Button>
      </Group>
    </Stack>
  );

  if (isPwa) {
    return (
      <Box
        style={{
          minHeight: '100dvh',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'var(--mantine-color-body)',
        }}
      >
        <Box
          style={{
            height: '22dvh',
            minHeight: rem(132),
            backgroundImage: `url('/loginBG.png')`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            flexShrink: 0,
          }}
        />

        <Paper
          radius="24px 24px 0 0"
          p="xl"
          style={{
            flex: 1,
            marginTop: rem(-24),
            zIndex: 1,
            backgroundColor: 'var(--mantine-color-body)',
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <Center style={{ minHeight: '100%', width: '100%', maxWidth: rem(480) }}>
            <Box w="100%" maw={rem(480)}>
              {panel}
            </Box>
          </Center>
        </Paper>
      </Box>
    );
  }

  return (
    <Box
      style={{
        minHeight: '100dvh',
        width: '100%',
        backgroundImage: `url('/BACKGROUND.png')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: rem(16),
      }}
    >
      <Paper
        radius={20}
        p={{ base: 'lg', sm: 36 }}
        withBorder
        shadow="lg"
        style={{
          width: '100%',
          maxWidth: rem(440),
          backgroundColor: 'var(--mantine-color-body)',
        }}
      >
        {panel}
      </Paper>
    </Box>
  );
}
