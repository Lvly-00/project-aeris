import { useEffect, useRef, useState } from 'react';
import { Box, Button, Group, Modal, Stack, Text, ThemeIcon, rem } from '@mantine/core';
import { Check, Envelope } from '@boxicons/react';

import type { VerificationTimings } from '../types';
import { FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../theme/formFieldStyles';
import { VerificationCodeForm } from './verification/VerificationCodeForm';
import { VerificationCodeSending } from './verification/VerificationCodeSending';
import { VerificationCodeSuccess } from './verification/VerificationCodeSuccess';
import { useVerificationTimers } from './verification/useVerificationTimers';
import { useRetryCountdown } from './verification/useRetryCountdown';
import {
  loadAttemptsRemaining,
  resetAttemptsRemaining,
  saveAttemptsRemaining,
} from './verification/attemptsStore';
import {
  formatRetryMessage,
  getVerificationTimings,
  maskEmail,
  secondsUntil,
  VERIFICATION_RETRY_SECONDS,
  VERIFICATION_CODE_INVALID_MESSAGE,
} from './verification/verificationMeta';

export interface VerificationCodeModalProps {
  opened: boolean;
  onClose: () => void;
  email: string;
  /** Must return the issuance response body so the clock uses server time. */
  onSendCode: () => Promise<unknown>;
  /** Resolves with the verification result, which is handed to `onVerified`. */
  onVerify: (code: string) => Promise<unknown>;
  onVerified: (verificationResult: unknown) => void | Promise<void>;
  title?: string;
  subtitle?: string;
  verifyLabel?: string;
  cancelLabel?: string;
  /**
   * When set (ms), the modal automatically calls `onVerified()` that long
   * after verification succeeds — used to auto-redirect to the next step.
   * Disabled by default (0).
   */
  autoRedirectMs?: number;
  /**
   * The code was already sent before the modal opened (the login endpoint
   * sends it), so opening must not request another one. Its deadlines come
   * from `initialTimings`.
   */
  codeSentOnOpen?: boolean;
  /** Hide the resend control when the app cannot send another code. */
  resendable?: boolean;
  /** Deadlines returned by the login request that already sent the code. */
  initialTimings?: VerificationTimings | null;
  /** Keeps attempts separate when more than one flow uses the same email. */
  attemptsScope?: string;
}

/**
 * Owns the code request, the countdown and the verification call. The sheet is
 * one centered column — icon disc, heading, the address, the slots, the action
 * and a quiet way back — so it reads the same on a desktop window and a phone.
 */
export default function VerificationCodeModal({
  opened,
  onClose,
  onVerified,
  email,
  onSendCode,
  onVerify,
  title = 'Verify email address',
  subtitle,
  verifyLabel = 'Continue',
  cancelLabel = 'Cancel',
  autoRedirectMs = 0,
  codeSentOnOpen = false,
  resendable = true,
  initialTimings = null,
  attemptsScope = 'verification',
}: VerificationCodeModalProps) {
  const attemptsKey = `${attemptsScope}:${email.toLowerCase()}`;
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(!codeSentOnOpen);
  const [resending, setResending] = useState(false);
  const [attemptsRemaining, setAttemptsRemaining] = useState(() =>
    loadAttemptsRemaining(attemptsKey, initialTimings?.expires_at)
  );
  const [verified, setVerified] = useState(false);
  const [timings, setTimings] = useState<VerificationTimings | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const retrySeconds = useRetryCountdown(retryUntil);
  const { countdown, resendTimer } = useVerificationTimers(
    opened && !verified,
    timings,
    setTimings,
  );
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const verificationResultRef = useRef<unknown>(null);
  const sendStartedRef = useRef(false);
  const resendingRef = useRef(false);
  const [continuing, setContinuing] = useState(false);
  const continuingRef = useRef(false);

  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;

  /* The success step is only a prompt: nothing behind the modal changes until
     this runs, whether from Continue or the auto-redirect timer. */
  const finishVerification = async () => {
    if (continuingRef.current) return;
    continuingRef.current = true;
    setContinuing(true);
    setError('');
    try {
      await onVerifiedRef.current(verificationResultRef.current);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'We could not finish. Please try again.');
    } finally {
      continuingRef.current = false;
      setContinuing(false);
    }
  };
  const finishRef = useRef(finishVerification);
  finishRef.current = finishVerification;

  /* Auto-redirect to the next step after successful verification. */
  useEffect(() => {
    if (!verified || autoRedirectMs <= 0) return;
    const id = setTimeout(() => finishRef.current(), autoRedirectMs);
    redirectTimerRef.current = id;
    return () => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, [verified, autoRedirectMs]);

  useEffect(() => {
    if (!opened) {
      /* A fresh open gets a fresh code. StrictMode replays this effect on
         mount, so the ref — not the effect body — tracks that boundary. */
      sendStartedRef.current = false;
      return;
    }
    if (sendStartedRef.current) return;
    sendStartedRef.current = true;

    setCode('');
    setError('');
    setNotice('');
    setRetryUntil(null);
    setLoading(false);
    setResending(false);
    resendingRef.current = false;
    setContinuing(false);
    continuingRef.current = false;
    verificationResultRef.current = null;
    setAttemptsRemaining(loadAttemptsRemaining(attemptsKey, initialTimings?.expires_at));
    setVerified(false);
    setTimings(getVerificationTimings(initialTimings));

    if (codeSentOnOpen) {
      /* The login response already sent the code and supplied its deadlines. */
      setSending(false);
      return;
    }

    setSending(true);
    (async () => {
      try {
        const payload = await onSendCode();
        const nextTimings = getVerificationTimings(payload);
        setTimings(nextTimings);
        /* A new code comes with a fresh attempt budget. */
        setAttemptsRemaining(resetAttemptsRemaining(attemptsKey, nextTimings?.expires_at));
      } catch {
        setError('We could not send the verification code. Please try again.');
        /* Nothing is in the inbox yet: no clock to run. */
        setTimings(null);
      } finally {
        setSending(false);
      }
    })();
    // The code is requested once per open, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const handleResend = async () => {
    /* The retry countdown can hit zero before resendTimer's next tick, so
       check the server deadline rather than the last rendered value. */
    if ((secondsUntil(timings?.resend_available_at) ?? 0) > 0 || resendingRef.current) return;
    resendingRef.current = true;
    setResending(true);
    try {
      const payload = await onSendCode();
      const nextTimings = getVerificationTimings(payload);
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
        setError(serverDetail || 'We could not send a new code. Please try again.');
      }
      /* No new code was issued, so keep the original expiry and allow another
         try as soon as any server retry window ends. */
      setTimings((current) => current && {
        ...current,
        resend_available_at: new Date(retryDeadline ?? Date.now()).toISOString(),
      });
    } finally {
      resendingRef.current = false;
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

  const handleVerify = async () => {
    if (retryUntil !== null && retrySeconds > 0) return;
    if (!code || code.length < 6) {
      setNotice('');
      setError('Enter the 6-digit verification code.');
      return;
    }

    setLoading(true);
    try {
      const result = await onVerify(code);
      verificationResultRef.current = result;
      setVerified(true);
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
      setError(err?.response?.data?.detail || VERIFICATION_CODE_INVALID_MESSAGE);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (loading || continuing) return;
    if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    onClose();
  };

  const maskedEmail = maskEmail(email);
  const heading = verified ? 'Verification successful' : sending ? 'Sending your code' : title;

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
      centered
      size="md"
      radius="lg"
      padding={0}
      withCloseButton={false}
      closeOnClickOutside={!loading && !continuing}
      closeOnEscape={!loading && !continuing}
      aria-label={heading}
      zIndex={1100}
      yOffset="1rem"
      xOffset="0.75rem"
      overlayProps={{ color: '#000', backgroundOpacity: 0.72 }}
      styles={{
        content: {
          overflow: 'hidden',
          maxWidth: `min(${rem(440)}, calc(100vw - 1.5rem))`,
        },
        body: {
          padding: 0,
        },
      }}
    >
      <Stack align="center" gap={0} p={{ base: 'lg', sm: 'xl' }}>
        <ThemeIcon size={96} radius="50%" variant="light" color="orange">
          {verified ? (
            <Check width={42} height={42} color="var(--mantine-color-orange-6)" />
          ) : (
            <Envelope width={42} height={42} color="var(--mantine-color-orange-6)" />
          )}
        </ThemeIcon>

        <Text component="h2" fz={{ base: rem(22), sm: rem(26) }} fw={700} ta="center" lh={1.25} mt="lg">
          {heading}
        </Text>

        {sending || !verified ? (
          <Stack gap={2} align="center" mt={10}>
            <Text fz={rem(14)} c="dimmed" ta="center" lh={1.6}>
              {sending
                ? 'Sending a 6-digit verification code to'
                : 'A 6-digit verification code has been sent to'}
            </Text>
            <Text fz={rem(14)} fw={700} ta="center" lh={1.6} c="var(--mantine-color-text)">
              {maskedEmail}
            </Text>
          </Stack>
        ) : null}

        <Box w="100%" mt="lg">
          {sending ? (
            <VerificationCodeSending />
          ) : verified ? (
            <VerificationCodeSuccess message={subtitle} />
          ) : (
            <VerificationCodeForm
              code={code}
              onCodeChange={setCode}
              error={error || (retryUntil !== null ? formatRetryMessage(retrySeconds) : '')}
              verifying={loading}
              resending={resending}
              countdown={countdown}
              resendTimer={resendTimer}
              onResend={handleResend}
              resendable={resendable}
              attemptsRemaining={attemptsRemaining}
              notice={notice}
            />
          )}
        </Box>

        {verified && error && (
          <Text fz="sm" c="red" ta="center" mt="sm">
            {error}
          </Text>
        )}

        <Group grow gap="sm" mt="xl" w="100%" wrap="nowrap">
          {!verified && (
            <Button
              variant="default"
              h={FIELD_BUTTON_HEIGHT}
              fz={FIELD_BUTTON_FONT_SIZE}
              radius="md"
              fw={600}
              onClick={handleClose}
              disabled={loading || continuing}
              styles={{
                root: {
                  borderColor: 'var(--mantine-color-default-border)',
                  color: 'var(--mantine-color-text)',
                },
              }}
            >
              {cancelLabel}
            </Button>
          )}

          <Button
            h={FIELD_BUTTON_HEIGHT}
            fz={FIELD_BUTTON_FONT_SIZE}
            radius="md"
            color="orange"
            fw={700}
            loading={loading || continuing}
            disabled={continuing || (!verified && (sending || countdown <= 0 || code.length < 6 || (retryUntil !== null && retrySeconds > 0)))}
            onClick={verified ? finishVerification : handleVerify}
          >
            {verified ? 'Continue' : verifyLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
