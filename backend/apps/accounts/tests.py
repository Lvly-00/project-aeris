"""
Focused coverage for transactional-email delivery failures.

Every endpoint that emails a verification code must report a failure when the
provider refuses the message (``send_email`` returns ``False``) instead of
answering as if the code had been delivered.
"""
import re
from datetime import datetime, timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.lookups.models import Role

from .models import PasswordResetCode, TwoFactorCode, User
from .views import (
    VERIFICATION_ATTEMPTS_RETRY_SECONDS,
    VERIFICATION_CODE_EXPIRED_MESSAGE,
    VERIFICATION_CODE_INVALID_MESSAGE,
    _hash_code,
    _retry_message,
)

SEND_EMAIL = "apps.accounts.views.send_email"
PASSWORD = "Str0ng!Passw0rd"


class EmailDeliveryFailureTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        # A data migration already seeds the roles, so reuse the existing row.
        role, _ = Role.objects.get_or_create(name="CCTV Chief")
        cls.user = User.objects.create_user(
            email="chief@example.com",
            password=PASSWORD,
            first_name="Test",
            last_name="Chief",
            role=role,
            two_factor_enabled=True,
        )

    def setUp(self):
        # Login and password reset share a 5/minute throttle bucket; a fresh
        # bucket per test keeps the requests below from being rate limited.
        cache.clear()

    @patch(SEND_EMAIL, return_value=False)
    def test_login_2fa_reports_delivery_failure(self, send_email):
        response = self.client.post(
            "/api/accounts/login/",
            {"email": self.user.email, "password": PASSWORD},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertNotIn("requires_2fa", response.data)
        self.assertIn("could not send", response.data["detail"].lower())
        send_email.assert_called_once()

    @patch(SEND_EMAIL, return_value=True)
    def test_login_code_email_uses_the_branded_template(self, send_email):
        self.client.post(
            "/api/accounts/login/",
            {"email": self.user.email, "password": PASSWORD},
            format="json",
        )

        sent = send_email.call_args.kwargs
        code = re.search(r"\b\d{6}\b", sent["text_content"]).group(0)
        self.assertTrue(sent["subject"].startswith(code))
        self.assertIn(code, sent["html_content"])
        self.assertIn("Best regards", sent["text_content"])
        self.assertIn("Barangay Sampaloc", sent["text_content"])

    @override_settings(PUBLIC_APP_URL="https://app.example.test")
    @patch(SEND_EMAIL, return_value=True)
    def test_code_email_loads_the_mark_from_the_public_origin(self, send_email):
        self.client.post(
            "/api/accounts/login/",
            {"email": self.user.email, "password": PASSWORD},
            format="json",
        )

        html = send_email.call_args.kwargs["html_content"]
        self.assertIn(
            "https://app.example.test/icons/icon-192.png", html
        )

    @patch(SEND_EMAIL, return_value=False)
    def test_password_reset_reports_delivery_failure(self, send_email):
        response = self.client.post(
            "/api/accounts/password-reset/",
            {"email": self.user.email},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertIn("could not send", response.data["detail"].lower())
        send_email.assert_called_once()

    @patch(SEND_EMAIL, return_value=False)
    def test_two_factor_setup_reports_delivery_failure(self, send_email):
        self.client.force_authenticate(self.user)

        response = self.client.post("/api/accounts/2fa/send/", {}, format="json")

        self.assertEqual(
            response.status_code, status.HTTP_500_INTERNAL_SERVER_ERROR
        )
        self.assertIn("could not send", response.data["detail"].lower())
        send_email.assert_called_once()

    @patch(SEND_EMAIL, return_value=False)
    def test_email_change_initiate_reports_delivery_failure(self, send_email):
        self.client.force_authenticate(self.user)

        response = self.client.post(
            "/api/accounts/email-change/initiate/", {}, format="json"
        )

        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertIn("could not send", response.data["detail"].lower())
        send_email.assert_called_once()


class VerificationTimingTests(APITestCase):
    """Every code-issuing response exposes absolute deadlines for the UI."""

    @classmethod
    def setUpTestData(cls):
        role, _ = Role.objects.get_or_create(name="CCTV Chief")
        cls.user = User.objects.create_user(
            email="timing@example.com",
            password=PASSWORD,
            first_name="Test",
            last_name="Timing",
            role=role,
            two_factor_enabled=True,
        )

    def setUp(self):
        cache.clear()

    def assertTimingFields(self, data, expiry_range=(1790, 1800)):
        for field, minimum, maximum in (
            ("expires_at", *expiry_range),
            ("resend_available_at", 55, 60),
        ):
            self.assertIn(field, data)
            deadline = datetime.fromisoformat(data[field])
            remaining = (deadline - timezone.now()).total_seconds()
            self.assertGreaterEqual(remaining, minimum)
            self.assertLessEqual(remaining, maximum)

    @patch(SEND_EMAIL, return_value=True)
    def test_password_reset_timings_keep_the_generic_response_shape(self, _send_email):
        known = self.client.post(
            "/api/accounts/password-reset/",
            {"email": self.user.email},
            format="json",
        )
        unknown = self.client.post(
            "/api/accounts/password-reset/",
            {"email": "nobody@example.com"},
            format="json",
        )

        self.assertEqual(known.status_code, status.HTTP_200_OK)
        self.assertEqual(unknown.status_code, status.HTTP_200_OK)
        self.assertEqual(set(known.data), set(unknown.data))
        self.assertEqual(known.data["detail"], unknown.data["detail"])
        self.assertTimingFields(known.data, expiry_range=(1790, 1800))
        self.assertTimingFields(unknown.data, expiry_range=(1790, 1800))

    @patch(SEND_EMAIL, return_value=True)
    def test_login_2fa_returns_the_code_deadlines(self, _send_email):
        response = self.client.post(
            "/api/accounts/login/",
            {"email": self.user.email, "password": PASSWORD},
            format="json",
        )

        self.assertTrue(response.data["requires_2fa"])
        self.assertTimingFields(response.data)

    @patch(SEND_EMAIL, return_value=True)
    def test_authenticated_code_endpoints_return_the_deadlines(self, _send_email):
        self.client.force_authenticate(self.user)

        for path in ("/api/accounts/2fa/send/", "/api/accounts/email-change/initiate/"):
            response = self.client.post(path, {}, format="json")
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            self.assertTimingFields(response.data)


class LoginAccountLookupTests(APITestCase):
    """Login never reveals whether an email address is registered."""

    @classmethod
    def setUpTestData(cls):
        role, _ = Role.objects.get_or_create(name="CCTV Chief")
        cls.user = User.objects.create_user(
            email="chief@example.com",
            password=PASSWORD,
            first_name="Test",
            last_name="Chief",
            role=role,
        )

    def setUp(self):
        cache.clear()

    def test_unknown_email_uses_the_combined_message(self):
        response = self.client.post(
            "/api/accounts/login/",
            {"email": "nobody@example.com", "password": PASSWORD},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(response.data["detail"], "Invalid email or password.")

    def test_wrong_password_keeps_the_combined_message(self):
        response = self.client.post(
            "/api/accounts/login/",
            {"email": self.user.email, "password": "WrongPassw0rd!"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(response.data["detail"], "Invalid email or password.")


class VerificationCodeMessageTests(APITestCase):
    """Invalid, expired and exhausted codes each get their own copy."""

    @classmethod
    def setUpTestData(cls):
        role, _ = Role.objects.get_or_create(name="CCTV Chief")
        cls.user = User.objects.create_user(
            email="codes@example.com",
            password=PASSWORD,
            first_name="Test",
            last_name="Codes",
            role=role,
        )

    def setUp(self):
        cache.clear()

    def issue_reset_code(self, *, expired=False, attempts=0):
        return PasswordResetCode.objects.create(
            user=self.user,
            code_hash=_hash_code("123456"),
            expires_at=timezone.now() + timedelta(seconds=-1 if expired else 300),
            attempts=attempts,
        )

    def post_verify(self, code="000000"):
        return self.client.post(
            "/api/accounts/password-reset/verify/",
            {"email": self.user.email, "code": code},
            format="json",
        )

    def assertRetryCountdown(self, response, detail=None):
        # DRF renders detail values as ErrorDetail (a str subclass).
        wait = int(response.data["retry_after"])
        self.assertGreaterEqual(wait, 1)
        self.assertLessEqual(wait, VERIFICATION_ATTEMPTS_RETRY_SECONDS)
        self.assertEqual(response.data["detail"], detail or _retry_message(wait))

    def test_wrong_code_returns_invalid_copy_and_updates_remaining(self):
        self.issue_reset_code()

        response = self.post_verify("000000")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data["detail"], VERIFICATION_CODE_INVALID_MESSAGE)
        self.assertEqual(response.data["attempts_remaining"], 4)

    def test_expired_code_returns_expired_copy(self):
        self.issue_reset_code(expired=True)

        response = self.post_verify("123456")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data["detail"], VERIFICATION_CODE_EXPIRED_MESSAGE)

    def test_expired_code_is_rejected_at_the_reset_step(self):
        self.issue_reset_code(expired=True)

        response = self.client.post(
            "/api/accounts/password-reset/confirm/",
            {
                "email": self.user.email,
                "code": "123456",
                "password": "NewStrongPass1!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data["detail"], VERIFICATION_CODE_EXPIRED_MESSAGE)

    def test_exhausted_code_returns_retry_countdown_on_every_try(self):
        self.issue_reset_code(attempts=4)

        for _ in range(2):
            response = self.post_verify("000000")
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertEqual(response.data["attempts_remaining"], 0)
            self.assertRetryCountdown(
                response,
                detail="Too many password recovery requests. Please try again later.",
            )
            self.assertEqual(
                int(response.data["retry_after"]), VERIFICATION_ATTEMPTS_RETRY_SECONDS
            )

    def test_login_2fa_exhausted_code_returns_retry_countdown(self):
        TwoFactorCode.objects.create(
            user=self.user,
            code_hash=_hash_code("123456"),
            expires_at=timezone.now() + timedelta(seconds=300),
            attempts=4,
        )

        response = self.client.post(
            "/api/accounts/login-verify-2fa/",
            {"email": self.user.email, "code": "000000"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data["attempts_remaining"], 0)
        self.assertRetryCountdown(response)

    def test_rate_limited_verification_uses_the_retry_countdown(self):
        # The login scope allows five requests per minute; the sixth is
        # throttled before it reaches the code check.
        for _ in range(5):
            self.post_verify("000000")

        response = self.post_verify("000000")

        self.assertEqual(response.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertRetryCountdown(response)


class TwoFactorDeferredActivationTests(APITestCase):
    """A correct code is not applied until the user confirms the next step."""

    @classmethod
    def setUpTestData(cls):
        role, _ = Role.objects.get_or_create(name="CCTV Chief")
        cls.user = User.objects.create_user(
            email="deferred-2fa@example.com",
            password=PASSWORD,
            first_name="Deferred",
            last_name="TwoFactor",
            role=role,
            two_factor_enabled=False,
        )

    def setUp(self):
        cache.clear()
        self.client.force_authenticate(self.user)
        self.code = TwoFactorCode.objects.create(
            user=self.user,
            code_hash=_hash_code("123456"),
            expires_at=timezone.now() + timedelta(seconds=300),
        )

    def post_verify(self):
        return self.client.post(
            "/api/accounts/2fa/verify/", {"code": "123456"}, format="json"
        )

    def post_confirm(self):
        return self.client.post("/api/accounts/2fa/confirm/", {}, format="json")

    def test_verify_only_marks_the_code_verified(self):
        response = self.post_verify()

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["requires_confirmation"])
        self.assertFalse(response.data["two_factor_enabled"])

        self.user.refresh_from_db()
        self.code.refresh_from_db()
        self.assertFalse(self.user.two_factor_enabled)
        self.assertTrue(self.code.verified)
        self.assertFalse(self.code.is_used)

    def test_confirm_after_verify_applies_the_toggle(self):
        self.post_verify()

        response = self.post_confirm()

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["two_factor_enabled"])

        self.user.refresh_from_db()
        self.code.refresh_from_db()
        self.assertTrue(self.user.two_factor_enabled)
        self.assertTrue(self.code.is_used)

    def test_confirm_without_verify_does_not_apply_the_toggle(self):
        response = self.post_confirm()

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.user.refresh_from_db()
        self.assertFalse(self.user.two_factor_enabled)

    def test_confirm_cannot_be_replayed(self):
        self.post_verify()
        self.post_confirm()

        response = self.post_confirm()

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.user.refresh_from_db()
        self.assertTrue(self.user.two_factor_enabled)


class PasswordPolicyTests(APITestCase):
    """The blocklist has one home (backend); the UI reads it from there."""

    def test_policy_endpoint_is_public_and_exposes_the_blocklist(self):
        response = self.client.get("/api/accounts/password-policy/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("admin123", response.data["common_passwords"])
        self.assertEqual(
            response.data["common_passwords"],
            sorted(set(response.data["common_passwords"])),
        )

    def test_backend_validator_rejects_a_listed_password_case_insensitively(self):
        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError

        with self.assertRaises(ValidationError) as ctx:
            validate_password("Admin123")

        self.assertIn(
            "This password is too common. Please choose a stronger one.",
            ctx.exception.messages,
        )
