import hashlib
import hmac
import logging
import math
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model, authenticate
from django.utils import timezone
from rest_framework import exceptions, generics, permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, SimpleRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from config.auth_cookies import delete_refresh_cookie, get_refresh_token, set_refresh_cookie
from config.field_limits import EMAIL_MAX_LENGTH

from apps.audit.models import AuditLog
from apps.audit.services import write_audit
from apps.incidents.views import broadcast_stats_changed

from .models import PasswordResetCode, EmailChangeCode, TwoFactorCode, TrustedDevice
from .permissions import CanManageUsers
from .email import send_email
from .email_templates import render_code_email
from .serializers import (
    UserSerializer,
    RegisterSerializer,
    LoginSerializer,
    VerifyPasswordSerializer,
    PasswordResetVerifySerializer,
    PasswordResetConfirmSerializer,
    ChangePasswordSerializer,
    EmailChangeVerifySerializer,
    EmailChangeConfirmSerializer,
)

User = get_user_model()
logger = logging.getLogger(__name__)

# Server-side TTL for emailed verification codes. The UI counts down to the
# stored `expires_at`, never to a local interval, so a throttled tab cannot
# show a stale clock.
CODE_EXPIRY_SECONDS = 30 * 60  # 30 minutes
# Cooldown before a new code can be resent.
VERIFICATION_RESEND_COOLDOWN_SECONDS = 60
# Resend limit window: initial send + 3 resends (4 total) per 10 minutes.
CODE_RESEND_WINDOW_SECONDS = 10 * 60
CODE_MAX_SENDS_PER_WINDOW = 4
# Backward-compatible aliases used by existing code paths.
PASSWORD_RESET_CODE_TTL_SECONDS = CODE_EXPIRY_SECONDS
# Wrong-code attempts allowed before the code is invalidated.
PASSWORD_RESET_MAX_ATTEMPTS = 5
# Shared verification-code copy, mirrored in the frontend's verificationMeta.
VERIFICATION_CODE_INVALID_MESSAGE = "The verification code is invalid. Please try again."
VERIFICATION_CODE_EXPIRED_MESSAGE = (
    "This verification code has expired. Request a new code to continue."
)
# Both exhausted codes and rate limits use a live, server-driven countdown.
VERIFICATION_ATTEMPTS_RETRY_SECONDS = 10 * 60
VERIFICATION_ATTEMPTS_RETRY_MESSAGE = (
    "Too many verification attempts. Please try again later."
)


def get_client_ip(request) -> str:
    """Best-effort client IP for rate-limiting/audit backstops."""
    forwarded = (request.META.get("HTTP_X_FORWARDED_FOR") or "").strip()
    if forwarded:
        return forwarded.split(",")[0].strip()
    return (request.META.get("REMOTE_ADDR") or "").strip()


def _retry_message(seconds: float = VERIFICATION_ATTEMPTS_RETRY_SECONDS) -> str:
    return VERIFICATION_ATTEMPTS_RETRY_MESSAGE


def _too_many_attempts_data(
    seconds: float = VERIFICATION_ATTEMPTS_RETRY_SECONDS,
    *,
    detail: str | None = None,
) -> dict:
    """400 body for an exhausted code; `retry_after` drives the UI countdown."""
    wait = max(1, math.ceil(seconds))
    return {
        "detail": detail or _retry_message(wait),
        "attempts_remaining": 0,
        "retry_after": wait,
    }


def _code_send_blocked_response(*, request, codes_qs, purpose: str):
    """Enforce 60s cooldown + max 4 sends / 10 min window + per-IP limit.

    codes_qs may be None to apply only the IP/device backstop (used for
    enumeration-safe flows where the account may not exist).
    Returns a DRF Response when blocked, otherwise None.
    """
    from django.core.cache import cache

    now = timezone.now()
    ip = get_client_ip(request) or "unknown"

    def _limit_detail(retry_after: int) -> str:
        if purpose == "password_reset":
            return "Too many password recovery requests. Please try again later."
        return f"Too many code requests. Please try again in {retry_after} seconds."

    def _cooldown_detail(retry_after: int) -> str:
        if purpose == "password_reset":
            return "Too many password recovery requests. Please try again later."
        return f"Please wait {retry_after} seconds before requesting another code."

    # Per-IP/device backstop (secondary to per-account limit).
    ip_key = f"code-send-ip:{purpose}:{ip}"
    ip_cache = cache.get(ip_key) or {}
    timestamps = [
        ts for ts in ip_cache.get("ts", [])
        if ts >= (now - timedelta(seconds=CODE_RESEND_WINDOW_SECONDS)).timestamp()
    ]
    if len(timestamps) >= 20:
        oldest = min(timestamps)
        retry_after = max(1, math.ceil((oldest + CODE_RESEND_WINDOW_SECONDS) - now.timestamp()))
        return Response(
            {
                "detail": _limit_detail(retry_after),
                "retry_after": retry_after,
                "retry_after_seconds": retry_after,
            },
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    if codes_qs is None:
        return None

    # Per-user+purpose window: initial + 3 resends = 4 sends / 10 minutes.
    window_start = now - timedelta(seconds=CODE_RESEND_WINDOW_SECONDS)
    recent_codes = list(
        codes_qs.filter(created_at__gte=window_start)
        .order_by("created_at")
        .values_list("created_at", flat=True)
    )
    if len(recent_codes) >= CODE_MAX_SENDS_PER_WINDOW:
        latest_in_window = recent_codes[-1]
        retry_after = max(
            1,
            math.ceil(((latest_in_window + timedelta(seconds=CODE_RESEND_WINDOW_SECONDS)) - now).total_seconds()),
        )
        return Response(
            {
                "detail": _limit_detail(retry_after),
                "retry_after": retry_after,
                "retry_after_seconds": retry_after,
            },
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    # 60-second cooldown between sends.
    latest = codes_qs.order_by("-created_at").first()
    if latest is not None:
        elapsed = (now - latest.created_at).total_seconds()
        if elapsed < VERIFICATION_RESEND_COOLDOWN_SECONDS:
            retry_after = max(1, math.ceil(VERIFICATION_RESEND_COOLDOWN_SECONDS - elapsed))
            return Response(
                {
                    "detail": _cooldown_detail(retry_after),
                    "retry_after": retry_after,
                    "retry_after_seconds": retry_after,
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

    return None


def _record_code_send_ip(*, request, purpose: str) -> None:
    """Record a code-send attempt for the per-IP/device backstop."""
    from django.core.cache import cache

    now = timezone.now()
    ip = get_client_ip(request) or "unknown"
    ip_key = f"code-send-ip:{purpose}:{ip}"
    ip_cache = cache.get(ip_key) or {}
    timestamps = [
        ts for ts in ip_cache.get("ts", [])
        if ts >= (now - timedelta(seconds=CODE_RESEND_WINDOW_SECONDS)).timestamp()
    ]
    timestamps.append(now.timestamp())
    cache.set(ip_key, {"ts": timestamps}, timeout=CODE_RESEND_WINDOW_SECONDS)


def _hash_code(code: str) -> str:
    """SHA-256 of the code peppered with SECRET_KEY — plaintext is never stored."""
    return hashlib.sha256(f"{code}:{settings.SECRET_KEY}".encode()).hexdigest()


def _generate_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def _verification_timings(
    code: PasswordResetCode | EmailChangeCode | TwoFactorCode | None = None,
    *,
    ttl_seconds: int = PASSWORD_RESET_CODE_TTL_SECONDS,
) -> dict[str, str]:
    """
    Absolute deadlines for the countdown and resend cooldown.

    A freshly issued code supplies its own timestamps. Callers without a code
    (the enumeration-safe password-reset reply for an unknown address) get the
    same shape computed from the current server time.
    """
    issued_at = code.created_at if code is not None else timezone.now()
    expires_at = (
        code.expires_at
        if code is not None
        else issued_at + timedelta(seconds=ttl_seconds)
    )
    return {
        "expires_at": expires_at.isoformat(),
        "resend_available_at": (
            issued_at + timedelta(seconds=VERIFICATION_RESEND_COOLDOWN_SECONDS)
        ).isoformat(),
    }


def _remember_requested(request) -> bool:
    """`remember` is a client hint, not part of the login serializers."""
    data = request.data
    return bool(data.get("remember")) if hasattr(data, "get") else False


class LoginRateThrottle(AnonRateThrottle):
    """Per-client rate limit for authentication endpoints (scope: 'login')."""

    scope = "login"


class VerifyPasswordRateThrottle(SimpleRateThrottle):
    """Fixed 1-minute lockout after 5 admin-verification attempts per client IP.

    Unlike AnonRateThrottle (which returns no key for authenticated users and
    therefore never throttles), this keys on the client IP so authed requests
    are rate limited too: max 5 attempts/minute.

    SimpleRateThrottle's own wait() is a scrolling window — the countdown is
    "time until the oldest attempt falls out of the window", so it can start
    well below 60. Here, the over-limit request bumps a hard lock: the client
    is blocked for a full 60 seconds measured from that rejection, so the
    countdown always starts at 60.
    """

    scope = "verify_password"
    LOCK_SECONDS = 60

    def get_cache_key(self, request, view):
        ident = self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}

    def allow_request(self, request, view):
        key = self.get_cache_key(request, view)
        lock_key = f"{key}:lock"
        locked_until = self.cache.get(lock_key)
        now = self.timer()
        if locked_until is not None and float(locked_until) > now:
            self.locked_until = float(locked_until)
            return False
        if locked_until is not None:
            self.cache.delete(lock_key)
        allowed = super().allow_request(request, view)
        if not allowed:
            self.locked_until = now + self.LOCK_SECONDS
            self.cache.set(lock_key, self.locked_until, self.LOCK_SECONDS + 60)
        return allowed

    def wait(self):
        locked_until = getattr(self, "locked_until", None)
        if locked_until is not None:
            return max(1, locked_until - self.timer())
        return super().wait()


def _audit_action(
    user,
    request,
    action,
    details: dict | None = None,
    resource_id: int | None = None,
    resource_type: str = "Auth",
) -> None:
    """Best-effort audit trail entry for authentication events."""
    write_audit(
        request,
        action,
        user=user,
        resource_type=resource_type,
        resource_id=resource_id,
        details=details,
    )


class PasswordPolicyView(APIView):
    """Public password policy so the UI checklist matches the server rules.

    Only the project's common-password blocklist is exposed (no secrets).
    The frontend fetches it at startup instead of keeping its own copy, so
    the two sides can never drift.
    """
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        from .validators import DISALLOWED_COMMON_PASSWORDS

        return Response({"common_passwords": sorted(DISALLOWED_COMMON_PASSWORDS)})


class RegisterView(generics.CreateAPIView):
    """
    Account creation endpoint.

    This is an administrative action: an unauthenticated caller must never be
    able to mint an account, so it requires a signed-in CCTV Chief. The
    desktop Account Management screen is the only caller.
    """
    queryset = User.objects.all()
    serializer_class = RegisterSerializer
    permission_classes = [permissions.IsAuthenticated, CanManageUsers]

    def create(self, request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        # Total Users / Total Tanods both move when an account is added.
        broadcast_stats_changed()
        _audit_action(
            request.user if request.user.is_authenticated else None,
            request,
            AuditLog.Action.USER_CREATED,
            {"created_user": user.email},
            resource_id=user.id,
            resource_type="User",
        )
        return Response(
            UserSerializer(user, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

ALLOWED_IMAGE_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}
MAX_PROFILE_PICTURE_SIZE = 5 * 1024 * 1024  # 5 MB final stored size
MAX_PROFILE_PICTURE_UPLOAD_SIZE = 15 * 1024 * 1024  # 15 MB upload cap (HD images are scaled down)
PROFILE_PICTURE_MAX_DIMENSION = 512  # px; HD uploads are scaled down to fit within this box


def _normalize_profile_picture(uploaded_file):
    """Downscale oversized profile pictures and re-encode for storage.

    Preserves aspect ratio (no crop) and never upscales small images.
    Returns a Django uploaded-file replacement ready for the serializer.
    """
    from io import BytesIO

    from django.core.files.uploadedfile import SimpleUploadedFile
    from PIL import Image, ImageOps

    img = Image.open(uploaded_file)
    img = ImageOps.exif_transpose(img)

    # Preserve alpha for PNG/WebP; flatten others onto white for JPEG.
    fmt = (img.format or "").upper()
    ext = (uploaded_file.name.rsplit(".", 1)[-1].lower() if "." in uploaded_file.name else "")
    if ext in {"jpg", "jpeg"}:
        target_fmt = "JPEG"
    elif ext == "png":
        target_fmt = "PNG"
    elif ext == "webp":
        target_fmt = "WEBP"
    elif fmt in {"JPEG", "PNG", "WEBP"}:
        target_fmt = fmt
    else:
        target_fmt = "JPEG"

    needs_resize = img.width > PROFILE_PICTURE_MAX_DIMENSION or img.height > PROFILE_PICTURE_MAX_DIMENSION
    if needs_resize:
        img.thumbnail((PROFILE_PICTURE_MAX_DIMENSION, PROFILE_PICTURE_MAX_DIMENSION), Image.LANCZOS)

    # If already within limits and not oversized in pixels, still re-encode
    # to strip metadata and keep file size reasonable.
    if target_fmt == "JPEG":
        if img.mode not in ("RGB", "L"):
            background = Image.new("RGB", img.size, (255, 255, 255))
            alpha = img.split()[-1] if img.mode in ("RGBA", "LA") or "A" in img.mode else None
            background.paste(img.convert("RGBA") if alpha is not None else img.convert("RGB"), mask=alpha)
            img = background
        else:
            img = img.convert("RGB")
        save_kwargs = {"format": "JPEG", "quality": 85, "optimize": True}
        out_ext = "jpg"
    elif target_fmt == "PNG":
        if img.mode not in ("RGBA", "RGB", "L", "LA", "P"):
            img = img.convert("RGBA")
        save_kwargs = {"format": "PNG", "optimize": True}
        out_ext = "png"
    else:  # WEBP
        if img.mode not in ("RGBA", "RGB"):
            img = img.convert("RGBA" if "A" in img.mode else "RGB")
        save_kwargs = {"format": "WEBP", "quality": 85, "method": 6}
        out_ext = "webp"

    buffer = BytesIO()
    img.save(buffer, **save_kwargs)
    buffer.seek(0)

    base_name = uploaded_file.name.rsplit(".", 1)[0] if "." in uploaded_file.name else uploaded_file.name
    safe_base = "".join(c for c in base_name if c.isalnum() or c in ("-", "_")) or "profile"
    content_types = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}
    # SimpleUploadedFile (not a bare ContentFile): DRF's ImageField rejects
    # files whose content_type is missing/unknown before sniffing the bytes,
    # which made every normalized upload fail as "not a valid image".
    return SimpleUploadedFile(
        f"{safe_base}.{out_ext}",
        buffer.getvalue(),
        content_type=content_types.get(out_ext, "image/jpeg"),
    )


class UserDetailView(generics.RetrieveUpdateAPIView):
    """
    Endpoint for the currently logged-in user to see/update their own profile.
    Only first_name, last_name, profile_picture, receive_notifications, and
    preferred_language may be modified.  role, is_active, email, and
    two_factor_enabled are read-only here.
    """
    queryset = User.objects.all()
    serializer_class = UserSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        return self.request.user

    def partial_update(self, request, *args, **kwargs):
        user = self.get_object()

        # --- Profile picture validation + normalization (FR-PP-003) ---
        picture = request.FILES.get("profile_picture")
        if picture:
            ext = picture.name.rsplit(".", 1)[-1].lower() if "." in picture.name else ""
            if ext not in ALLOWED_IMAGE_EXTENSIONS:
                return Response(
                    {"profile_picture": "Unsupported profile picture format. Use JPG, PNG, or WebP."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            # Allow HD uploads; they are scaled down/compressed server-side.
            if picture.size > MAX_PROFILE_PICTURE_UPLOAD_SIZE:
                return Response(
                    {"profile_picture": "Profile picture exceeds the maximum allowed file size."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                normalized_picture = _normalize_profile_picture(picture)
            except Exception:
                return Response(
                    {"profile_picture": "We could not process that image. Please try a different file."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            request.FILES["profile_picture"] = normalized_picture
            # DRF caches request.data separately from request.FILES, and the
            # serializer validates from request.data. `_normalize_profile_picture`
            # has already consumed the original upload's stream in place, so
            # without this the serializer receives an exhausted file and
            # rejects every valid image as corrupted. Replace it there too.
            try:
                request.data.setlist("profile_picture", [normalized_picture])
            except AttributeError:
                pass
            normalized = normalized_picture
            if normalized and normalized.size > MAX_PROFILE_PICTURE_SIZE:
                return Response(
                    {"profile_picture": "Profile picture could not be optimized below 5 MB. Please try a smaller image."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        response = super().partial_update(request, *args, **kwargs)

        # This serializer also accepts `role`, which the dashboard tallies.
        broadcast_stats_changed()

        # --- Audit trail (FR-PP-009) ---
        _audit_action(
            user, request, AuditLog.Action.PROFILE_UPDATED,
            {"fields": list(request.data.keys())},
        )
        return response

class UserViewSet(viewsets.ModelViewSet):
    """
    A viewset that provides default `list`, `create`, `retrieve`,
    `update`, `partial_update`, and `destroy` actions.
    """
    queryset = User.objects.select_related("role").all()
    serializer_class = UserSerializer
    authentication_classes = [JWTAuthentication] 
    permission_classes = [permissions.IsAuthenticated]

    # The User Management dashboard renders every account (search + client-side
    # tabs/pagination), so no server-side paging for this endpoint.
    pagination_class = None

    # Actions that must be fully public — no JWT, no auth required.
    # Note: get_authenticators() is called BEFORE self.action is set, so we
    # match on the request path instead.
    PUBLIC_URL_SEGMENTS = frozenset({
        "login", "logout", "password-reset",
        "password-reset-verify", "password-reset-confirm",
    })

    # Paths that must bypass JWT authentication and IsAuthenticated checks.
    # get_authenticators() is called BEFORE self.action is set, so we match on
    # the request path (available as self.request.path at that point).
    _PUBLIC_PATH_MARKERS = (
        "/login",
        "/password-reset",
    )

    def _is_public_action(self) -> bool:
        try:
            path = self.request.path
        except AttributeError:
            return False
        return any(m in path for m in self._PUBLIC_PATH_MARKERS)

    def get_permissions(self):
        if self._is_public_action():
            return [permissions.AllowAny()]
        # Creating accounts is a Chief-only action. Updates and deletes check
        # the role inside their handlers; creation had no check at all.
        if self.action == "create":
            return [CanManageUsers()]
        return super().get_permissions()

    def get_authenticators(self):
        if self._is_public_action():
            return []
        return super().get_authenticators()

    def perform_create(self, serializer):
        user = serializer.save()
        broadcast_stats_changed()
        _audit_action(
            self.request.user,
            self.request,
            AuditLog.Action.USER_CREATED,
            {"created_user": user.email},
            resource_id=user.id,
            resource_type="User",
        )
        return user

    def list(self, request):
        # Soft-deleted (is_active=False) accounts are hidden from the User
        # Management dashboard so a mass/single delete actually removes the
        # row. The detail endpoint still resolves them if a stale id is used.
        qs = self.get_queryset().filter(is_active=True).order_by("-created_at")
        role = request.query_params.get("role")
        if role:
            qs = qs.filter(role__name=role)
        
        page = self.paginate_queryset(qs)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)
            
        serializer = self.get_serializer(qs, many=True)
        return Response(serializer.data)

    def retrieve(self, request, pk=None):
        user = self.get_object()
        serializer = self.get_serializer(user)
        return Response(serializer.data)

    def update(self, request, *args, **kwargs):
        """
        Handles PUT requests.
        """
        partial = kwargs.pop('partial', False)
        instance = self.get_object()

        # Permission Check: Only Admins can edit other users
        if request.user != instance and not request.user.is_admin():
            return Response({"error": "Only admins can update other users"}, status=status.HTTP_403_FORBIDDEN)

        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        serializer.save()

        # `role` is writable here and the dashboard tallies tanods by role.
        broadcast_stats_changed()

        _audit_action(
            request.user,
            request,
            AuditLog.Action.USER_UPDATED,
            {"updated_user": instance.email},
            resource_id=instance.id,
            resource_type="User",
        )

        if getattr(instance, '_prefetched_objects_cache', None):
            instance._prefetched_objects_cache = {}

        return Response(serializer.data)

    def partial_update(self, request, *args, **kwargs):
        """
        Handles PATCH requests. This was the missing link causing the 405 error.
        """
        kwargs['partial'] = True
        return self.update(request, *args, **kwargs)

    def destroy(self, request, pk=None):
        """
        Handles DELETE requests. Soft-deletes the user by deactivating the
        account and freeing the email address so it can be registered again.
        The row is kept for audit/FK integrity.
        """
        if not request.user.is_admin():
            return Response({"error": "Only admins can delete users"}, status=status.HTTP_403_FORBIDDEN)
            
        user = self.get_object()
        if user == request.user:
            return Response({"error": "Cannot delete yourself"}, status=status.HTTP_400_BAD_REQUEST)

        # CCTV Chief accounts can only be deleted after 30 days of inactivity
        # (based on last login, or account creation when never logged in) to
        # prevent accidental lockout/removal.
        if user.is_admin():
            inactive_cutoff = timezone.now() - timedelta(days=30)
            last_activity = user.last_login or user.created_at
            if last_activity is None or last_activity > inactive_cutoff:
                return Response(
                    {"error": "CCTV Chief accounts can only be deleted after 30 days of inactivity."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            other_active_chiefs = User.objects.filter(
                role__name="CCTV Chief", is_active=True
            ).exclude(pk=user.pk).exists()
            if not other_active_chiefs:
                return Response(
                    {"error": "Cannot delete the last active CCTV Chief account."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        original_email = user.email
        user.is_active = False
        # Free the original email so it can be re-registered, while keeping
        # this row for audit/FK integrity.
        user.email = f"deleted__{user.pk}__{original_email}"[:254]
        user.save(update_fields=["is_active", "email"])
        # The dashboard counts active users and tanods, both of which this
        # soft delete changes.
        broadcast_stats_changed()

        _audit_action(
            request.user,
            request,
            AuditLog.Action.USER_DELETED,
            {"deleted_user": original_email},
            resource_id=user.id,
            resource_type="User",
        )

        return Response(status=status.HTTP_204_NO_CONTENT)

    def throttled(self, request, wait):
        """Rate limits also use the retry countdown, with the server's wait.

        Passing a dict detail keeps `retry_after` in the 429 body so the UI can
        count down to the same deadline; omitting `wait` suppresses DRF's own
        static "Expected available in N seconds." suffix.
        """
        seconds = max(1, math.ceil(wait or 0))
        raise exceptions.Throttled(
            detail={
                "detail": _retry_message(seconds),
                "retry_after": seconds,
            }
        )

    def get_throttles(self):
        # Stricter per-client rate limit on authentication endpoints (FR-LG-009,
        # NFR-LG-007) — protects against brute force and credential stuffing.
        if self.action in (
            # Admin verification and every endpoint that checks a 6-digit code
            # share one IP-keyed 5/min bucket: a wrong code is cheap to try, so
            # guessing must cost the same as guessing a password.
            "verify_password",
            "two_factor_verify",
            "email_change_verify",
        ):
            return [VerifyPasswordRateThrottle()]
        if self.action in (
            "login",
            "login_verify_2fa",
            "login_resend_2fa",
            "password_reset",
            "password_reset_verify",
            "password_reset_confirm",
        ):
            return [LoginRateThrottle()]
        return super().get_throttles()

    # --- CUSTOM ACTIONS ---

    @action(
        detail=False,
        methods=["POST"],
        url_path="login",
        permission_classes=[permissions.AllowAny],
        authentication_classes=[],
    )
    def login(self, request):
        serializer = LoginSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        email = serializer.validated_data["email"].strip()
        password = serializer.validated_data["password"]

        user = authenticate(request, email=email, password=password)

        if user is None:
            # FR-LG-008 — record the failed attempt for the audit trail.
            # Brute-force protection relies solely on the per-client rate
            # limit (5 requests/minute → HTTP 429 "time out").
            known_user = User.objects.filter(email__iexact=email).first()
            _audit_action(known_user, request, AuditLog.Action.LOGIN_FAILED, {"email": email})
            # Enumeration-safe response: an unknown email and a wrong password
            # are indistinguishable to the caller. The failed attempt is still
            # audited above with the submitted address for internal review.
            return Response(
                {"detail": "Invalid email or password."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if not user.is_active:
            _audit_action(user, request, AuditLog.Action.LOGIN_FAILED, {"reason": "account_disabled"})
            return Response(
                {"detail": "User account is disabled."},
                status=status.HTTP_403_FORBIDDEN,
            )

        # Desktop app is restricted to CCTV Chief accounts only. Block before
        # sending a 2FA code or issuing tokens so non-chief accounts cannot
        # authenticate on desktop at all.
        client = (request.data.get("client") or "").strip().lower()
        if client == "desktop" and not user.is_admin():
            _audit_action(
                user,
                request,
                AuditLog.Action.LOGIN_FAILED,
                {"reason": "desktop_role_not_allowed", "role": user.role_name},
            )
            return Response(
                {"detail": "Desktop access is for CCTV Chief accounts only. Please use the mobile app to sign in."},
                status=status.HTTP_403_FORBIDDEN,
            )

        # FR-2F-007 — If 2FA is enabled, check if this is a trusted device.
        # Only require 2FA on new/unrecognized devices.
        if user.two_factor_enabled:
            device_id = (request.data.get("device_id") or "").strip()
            is_trusted = (
                device_id
                and TrustedDevice.objects.filter(user=user, device_id=device_id).exists()
            )

            if is_trusted:
                # Trusted device — skip 2FA, issue tokens directly.
                refresh = RefreshToken.for_user(user)
                # Update last_used_at.
                TrustedDevice.objects.filter(user=user, device_id=device_id).update(
                    last_used_at=timezone.now()
                )
                _audit_action(user, request, AuditLog.Action.LOGIN, {"method": "trusted_device"})
                response = Response({"access": str(refresh.access_token), "user": UserSerializer(user, context={"request": request}).data})
                set_refresh_cookie(response, refresh, _remember_requested(request))
                return response

            # New device — require 2FA.
            blocked = _code_send_blocked_response(
                request=request,
                codes_qs=user.two_factor_codes,
                purpose="two_factor",
            )
            if blocked is not None:
                return blocked
            _record_code_send_ip(request=request, purpose="two_factor")

            # Invalidate any outstanding 2FA codes.
            user.two_factor_codes.filter(is_used=False).update(is_used=True)

            code = f"{secrets.randbelow(1_000_000):06d}"
            code_obj = TwoFactorCode.objects.create(
                user=user,
                code_hash=self._two_factor_hash(code),
                expires_at=timezone.now()
                + timedelta(seconds=self.TWO_FACTOR_CODE_TTL_SECONDS),
            )

            if settings.DEBUG:
                logger.info("[DEV] 2FA login code for %s: %s", user.email, code)

            try:
                html_body, text_body = render_code_email(
                    first_name=user.first_name,
                    intro=(
                        "Enter this code to continue logging in without a "
                        "password:"
                    ),
                    code=code,
                    expiry_minutes=self.TWO_FACTOR_CODE_TTL_SECONDS // 60,
                    ignore_note=(
                        "If you didn't attempt to log in, you can safely "
                        "ignore this email."
                    ),
                )
                sent = send_email(
                    to_email=user.email,
                    subject=f"{code} - Your AERIS login code",
                    html_content=html_body,
                    text_content=text_body,
                )
            except Exception:
                logger.exception("2FA login email failed for %s", user.email)
                sent = False

            if not sent:
                return Response(
                    {
                        "detail": (
                            "We could not send the verification code to your email. "
                            "Please try again in a moment."
                        )
                    },
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )

            _audit_action(user, request, AuditLog.Action.TWO_FACTOR_ENABLED, {"phase": "login_code_sent"})

            return Response({
                "requires_2fa": True,
                "email": user.email,
                "detail": "A verification code has been sent to your email.",
                **_verification_timings(code_obj),
            })

        # FR-LG-008 — record successful authentication
        refresh = RefreshToken.for_user(user)
        _audit_action(user, request, AuditLog.Action.LOGIN, {})

        response = Response({"access": str(refresh.access_token), "user": UserSerializer(user, context={"request": request}).data})
        set_refresh_cookie(response, refresh, _remember_requested(request))
        return response

    @action(detail=False, methods=["POST"], url_path="logout")
    def logout(self, request):
        # FR-LG-012 — invalidate the session: blacklist the refresh token so it
        # can never be exchanged for a new access token again. Remaining access
        # tokens expire naturally (30-minute lifetime).
        # Prefer the HttpOnly cookie; accept the old JSON field for existing
        # clients. A missing/invalid token must never break logout.
        refresh_token = get_refresh_token(request) or (
            request.data.get("refresh") if isinstance(request.data, dict) else None
        )
        if refresh_token:
            try:
                RefreshToken(refresh_token).blacklist()
            except TokenError:
                pass  # token already expired/blacklisted — nothing to invalidate
            except Exception:
                logger.warning("Could not blacklist refresh token on logout")

        _audit_action(request.user, request, AuditLog.Action.LOGOUT, {})
        response = Response({"detail": "Logged out successfully"})
        delete_refresh_cookie(response)
        return response

    @action(
        detail=False,
        methods=["POST"],
        url_path="password-reset",
        permission_classes=[permissions.AllowAny],
        authentication_classes=[],
    )
    def password_reset(self, request):
        """
        Password reset request (FR-LG-003 / FR-LG-015 / NFR-LG-003).

        Unknown addresses get the same generic 200 response as known ones so
        the endpoint cannot be used to enumerate accounts. For known accounts
        a single-use 6-digit code is generated (only its hash is stored) and
        emailed via EMAIL_BACKEND — currently the console backend until SMTP
        credentials are added.
        """
        requested_for = ""
        user = None
        if isinstance(request.data, dict):
            requested_for = str(request.data.get("email") or "").strip()
        if requested_for:
            # Shape validation happens before any lookup and is independent of
            # account existence, so the error leaks nothing about the address.
            email_field = serializers.EmailField(max_length=EMAIL_MAX_LENGTH)
            try:
                requested_for = email_field.run_validation(requested_for).lower()
            except serializers.ValidationError as exc:
                return Response(
                    {"email": exc.detail}, status=status.HTTP_400_BAD_REQUEST
                )
            user = User.objects.filter(email__iexact=requested_for).first()

        if user is None:
            # IP/device backstop even for unknown addresses (no account enumeration).
            blocked = _code_send_blocked_response(request=request, codes_qs=None, purpose="password_reset")
            if blocked is not None:
                return blocked
            _record_code_send_ip(request=request, purpose="password_reset")
            # Enumeration-safe: always answer as if the reset was accepted.
            # Record the reason internally for audit, but never disclose
            # whether the address exists.
            _audit_action(
                None,
                request,
                AuditLog.Action.PASSWORD_RESET_REQUESTED,
                {"requested_for": requested_for, "reason": "account_not_found"},
            )
            # Keep the response shape identical to the known-account branch,
            # including plausible timing fields, so the UI behaves the same
            # without revealing that no code was actually sent.
            return Response({
                "detail": "Password reset instructions have been sent to your email address.",
                **_verification_timings(ttl_seconds=PASSWORD_RESET_CODE_TTL_SECONDS),
            })

        blocked = _code_send_blocked_response(
            request=request,
            codes_qs=user.password_reset_codes,
            purpose="password_reset",
        )
        if blocked is not None:
            return blocked
        _record_code_send_ip(request=request, purpose="password_reset")

        # Invalidate any outstanding codes before issuing a fresh one.
        user.password_reset_codes.filter(is_used=False).update(is_used=True)
        code = _generate_code()
        code_obj = PasswordResetCode.objects.create(
            user=user,
            code_hash=_hash_code(code),
            expires_at=timezone.now()
            + timedelta(seconds=PASSWORD_RESET_CODE_TTL_SECONDS),
        )
        # Dev-only: log the plaintext code so the team can smoke-test
        # without mailbox access. This is harmless in production where
        # settings.DEBUG is False.
        if settings.DEBUG:
            logger.info("[DEV] Password reset code for %s: %s", user.email, code)
        try:
            html_body, text_body = render_code_email(
                first_name=user.first_name,
                intro="Enter this code to reset your AERIS password:",
                code=code,
                expiry_minutes=PASSWORD_RESET_CODE_TTL_SECONDS // 60,
                ignore_note=(
                    "If you didn't request a password reset, you can safely "
                    "ignore this email."
                ),
            )
            sent = send_email(
                to_email=user.email,
                subject=f"{code} - Your AERIS password reset code",
                html_content=html_body,
                text_content=text_body,
            )
        except Exception:
            logger.exception("Password reset email failed for %s", user.email)
            sent = False

        if not sent:
            return Response(
                {
                    "detail": (
                        "We could not send the password reset email. "
                        "Please try again in a moment."
                    )
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        _audit_action(user, request, AuditLog.Action.PASSWORD_RESET_REQUESTED, {"requested_for": requested_for})

        return Response({
            "detail": "Password reset instructions have been sent to your email address.",
            **_verification_timings(code_obj),
        })

    def _latest_reset_code(self, email: str) -> PasswordResetCode | None:
        """Latest reset code issued for the email, regardless of its state."""
        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            return None
        return user.password_reset_codes.order_by("-created_at").first()

    def _mark_code_used(self, reset_code: PasswordResetCode) -> None:
        reset_code.is_used = True
        reset_code.save(update_fields=["is_used"])
        # Any older outstanding codes are now moot as well.
        reset_code.user.password_reset_codes.filter(is_used=False).update(is_used=True)

    @action(
        detail=False,
        methods=["POST"],
        url_path="password-reset/verify",
        permission_classes=[permissions.AllowAny],
        authentication_classes=[],
    )
    def password_reset_verify(self, request):
        """
        Step 2 of the forgot-password flow: check the 6-digit code.

        Expired codes and wrong codes are reported separately so the caller
        can show a distinct message. Repeated wrong codes exhaust the attempt
        budget and invalidate the code.
        """
        serializer = PasswordResetVerifySerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        email = serializer.validated_data["email"].strip().lower()
        code = serializer.validated_data["code"]

        latest = self._latest_reset_code(email)

        # Exhausted codes are dead: the person must start a new verification.
        if latest is not None and latest.is_exhausted:
            return Response(
                _too_many_attempts_data(detail="Too many password recovery requests. Please try again later."),
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Code exists but the time window has passed → explicit expired message.
        if latest is not None and latest.is_expired:
            return Response(
                {
                    "detail": VERIFICATION_CODE_EXPIRED_MESSAGE,
                    "attempts_remaining": max(
                        0, PASSWORD_RESET_MAX_ATTEMPTS - latest.attempts
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # No code, a consumed code, or a wrong value → invalid, and count the
        # wrong value against the code's attempt budget.
        if (
            latest is None
            or latest.is_used
            or not hmac.compare_digest(latest.code_hash, _hash_code(code))
        ):
            remaining = max(
                0,
                PASSWORD_RESET_MAX_ATTEMPTS - (latest.attempts if latest else 0),
            )
            if latest is not None and not latest.is_used:
                latest.attempts += 1
                update_fields = ["attempts"]
                if latest.attempts >= PASSWORD_RESET_MAX_ATTEMPTS:
                    latest.is_used = True
                    update_fields.append("is_used")
                latest.save(update_fields=update_fields)
                remaining = max(0, PASSWORD_RESET_MAX_ATTEMPTS - latest.attempts)
            if remaining == 0 and latest is not None:
                return Response(
                    _too_many_attempts_data(detail="Too many password recovery requests. Please try again later."),
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response(
                {
                    "detail": VERIFICATION_CODE_INVALID_MESSAGE,
                    "attempts_remaining": remaining,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response({"detail": "Code verified."})

    @action(
        detail=False,
        methods=["POST"],
        url_path="password-reset/confirm",
        permission_classes=[permissions.AllowAny],
        authentication_classes=[],
    )
    def password_reset_confirm(self, request):
        """
        Step 3 of the forgot-password flow: re-validate the code and set the
        new password. The code is consumed so it can never be replayed.
        """
        serializer = PasswordResetConfirmSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        email = serializer.validated_data["email"].strip().lower()
        code = serializer.validated_data["code"]
        password = serializer.validated_data["password"]

        latest_code = self._latest_reset_code(email)
        remaining = (
            max(0, PASSWORD_RESET_MAX_ATTEMPTS - latest_code.attempts)
            if latest_code is not None
            else 0
        )

        if latest_code is not None and latest_code.is_exhausted:
            return Response(
                _too_many_attempts_data(),
                status=status.HTTP_400_BAD_REQUEST,
            )

        if latest_code is not None and latest_code.is_expired:
            return Response(
                {
                    "detail": VERIFICATION_CODE_EXPIRED_MESSAGE,
                    "attempts_remaining": remaining,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # A consumed code can never be replayed.
        reset_code = (
            latest_code if latest_code is not None and not latest_code.is_used else None
        )
        if reset_code is None or not hmac.compare_digest(reset_code.code_hash, _hash_code(code)):
            if reset_code is not None:
                reset_code.attempts += 1
                update_fields = ["attempts"]
                if reset_code.attempts >= PASSWORD_RESET_MAX_ATTEMPTS:
                    reset_code.is_used = True
                    update_fields.append("is_used")
                reset_code.save(update_fields=update_fields)
                remaining = max(0, PASSWORD_RESET_MAX_ATTEMPTS - reset_code.attempts)
            if remaining == 0 and latest_code is not None:
                return Response(
                    _too_many_attempts_data(),
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response(
                {
                    "detail": VERIFICATION_CODE_INVALID_MESSAGE,
                    "attempts_remaining": remaining,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = reset_code.user

        # Reject if the new password is the same as the current one.
        if user.check_password(password):
            return Response(
                {"password": ["New password must be different from your current password."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(password)
        user.save(update_fields=["password"])

        self._mark_code_used(reset_code)
        _audit_action(user, request, AuditLog.Action.PASSWORD_RESET_COMPLETED, {"email": user.email})

        return Response({"detail": "Password has been reset."})


    @action(
        detail=False,
        methods=["POST"],
        url_path="login-resend-2fa",
        permission_classes=[permissions.AllowAny],
        authentication_classes=[],
    )
    def login_resend_2fa(self, request):
        """
        Resend a login 2FA code. Enforces cooldown and 10-minute send window.
        POST { "email": "..." }
        """
        email = str(request.data.get("email") or "").strip().lower()
        if not email or len(email) > EMAIL_MAX_LENGTH:
            return Response(
                {"detail": "A valid email address is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user is None or not user.two_factor_enabled:
            return Response(
                {"detail": "We could not resend the verification code. Please try logging in again."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        blocked = _code_send_blocked_response(
            request=request,
            codes_qs=user.two_factor_codes,
            purpose="two_factor",
        )
        if blocked is not None:
            return blocked
        _record_code_send_ip(request=request, purpose="two_factor")

        # Invalidate any outstanding 2FA codes and issue a fresh one.
        user.two_factor_codes.filter(is_used=False).update(is_used=True)

        code = f"{secrets.randbelow(1_000_000):06d}"
        code_obj = TwoFactorCode.objects.create(
            user=user,
            code_hash=self._two_factor_hash(code),
            expires_at=timezone.now() + timedelta(seconds=self.TWO_FACTOR_CODE_TTL_SECONDS),
        )

        if settings.DEBUG:
            logger.info("[DEV] 2FA login resend code for %s: %s", user.email, code)

        try:
            html_body, text_body = render_code_email(
                first_name=user.first_name,
                intro="Enter this code to continue logging in without a password:",
                code=code,
                expiry_minutes=self.TWO_FACTOR_CODE_TTL_SECONDS // 60,
                ignore_note="If you didn't attempt to log in, you can safely ignore this email.",
            )
            sent = send_email(
                to_email=user.email,
                subject=f"{code} - Your AERIS login code",
                html_content=html_body,
                text_content=text_body,
            )
        except Exception:
            logger.exception("2FA login resend email failed for %s", user.email)
            sent = False

        if not sent:
            return Response(
                {"detail": "We could not send the verification code to your email. Please try again in a moment."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        _audit_action(user, request, AuditLog.Action.TWO_FACTOR_ENABLED, {"phase": "login_code_resent"})

        return Response({
            "detail": "A verification code has been sent to your email.",
            **_verification_timings(code_obj),
        })

    @action(
        detail=False,
        methods=["POST"],
        url_path="login-verify-2fa",
        permission_classes=[permissions.AllowAny],
        authentication_classes=[],
    )
    def login_verify_2fa(self, request):
        """
        Step 2 of 2FA login: verify the 6-digit code and issue tokens.
        POST { "email": "...", "code": "123456" }
        """
        email = str(request.data.get("email") or "").strip().lower()
        code = (request.data.get("code") or "").strip()

        if not email or not code or len(email) > EMAIL_MAX_LENGTH:
            return Response(
                {"detail": "Email and verification code are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if len(code) != 6 or not code.isdigit():
            return Response(
                {"detail": "Enter the complete 6-digit verification code."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            return Response(
                {"detail": VERIFICATION_CODE_INVALID_MESSAGE},
                status=status.HTTP_400_BAD_REQUEST,
            )

        code_obj = user.two_factor_codes.order_by("-created_at").first()

        if (
            code_obj is None
            or code_obj.is_used
            or code_obj.is_expired
            or code_obj.is_exhausted
            or not hmac.compare_digest(code_obj.code_hash, self._two_factor_hash(code))
        ):
            if (
                code_obj is not None
                and not code_obj.is_used
                and not code_obj.is_exhausted
            ):
                code_obj.attempts += 1
                fields = ["attempts"]
                if code_obj.attempts >= self.TWO_FACTOR_MAX_ATTEMPTS:
                    code_obj.is_used = True
                    fields.append("is_used")
                code_obj.save(update_fields=fields)

                remaining = max(0, self.TWO_FACTOR_MAX_ATTEMPTS - code_obj.attempts)
                if remaining == 0:
                    _audit_action(
                        user, request, AuditLog.Action.TWO_FACTOR_FAILED,
                        {"reason": "attempts_exhausted"},
                    )
                    return Response(
                        _too_many_attempts_data(),
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                _audit_action(
                    user, request, AuditLog.Action.TWO_FACTOR_FAILED,
                    {"reason": "invalid_code", "attempts_remaining": remaining},
                )
                return Response(
                    {"detail": VERIFICATION_CODE_INVALID_MESSAGE, "attempts_remaining": remaining},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if code_obj is not None and code_obj.is_exhausted:
                _audit_action(
                    user, request, AuditLog.Action.TWO_FACTOR_FAILED,
                    {"reason": "attempts_exhausted"},
                )
                return Response(
                    _too_many_attempts_data(),
                    status=status.HTTP_400_BAD_REQUEST,
                )

            _audit_action(
                user, request, AuditLog.Action.TWO_FACTOR_FAILED,
                {"reason": "expired_or_missing"},
            )
            return Response(
                {
                    "detail": VERIFICATION_CODE_EXPIRED_MESSAGE,
                    "attempts_remaining": 0,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Desktop app is restricted to CCTV Chief accounts only.
        client = (request.data.get("client") or "").strip().lower()
        if client == "desktop" and not user.is_admin():
            _audit_action(
                user,
                request,
                AuditLog.Action.LOGIN_FAILED,
                {"reason": "desktop_role_not_allowed", "phase": "2fa_verify", "role": user.role_name},
            )
            return Response(
                {"detail": "Desktop access is for CCTV Chief accounts only. Please use the mobile app to sign in."},
                status=status.HTTP_403_FORBIDDEN,
            )

        # Code is valid — consume it and issue tokens.
        code_obj.is_used = True
        code_obj.save(update_fields=["is_used"])

        # Invalidate other pending codes.
        user.two_factor_codes.filter(is_used=False).update(is_used=True)

        # Save this device as trusted so future logins skip 2FA.
        device_id = (request.data.get("device_id") or "").strip()
        if device_id:
            TrustedDevice.objects.get_or_create(
                user=user,
                device_id=device_id,
                defaults={"label": (request.META.get("HTTP_USER_AGENT") or "")[:200]},
            )

        refresh = RefreshToken.for_user(user)
        _audit_action(user, request, AuditLog.Action.LOGIN, {"method": "2fa"})
        _audit_action(user, request, AuditLog.Action.TWO_FACTOR_VERIFIED, {})

        response = Response({"access": str(refresh.access_token), "user": UserSerializer(user, context={"request": request}).data})
        set_refresh_cookie(response, refresh, _remember_requested(request))
        return response

    @action(detail=False, methods=["POST"], url_path="verify-password")
    def verify_password(self, request):
        serializer = VerifyPasswordSerializer(
            data=request.data, 
            context={'request': request}
        )
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
            
        return Response({"detail": "Password verified successfully"}, status=status.HTTP_200_OK)

    # ── Agreement: First-login Terms & Privacy acknowledgment ──────────────

    @action(detail=False, methods=["POST"], url_path="accept-agreement")
    def accept_agreement(self, request):
        user = request.user
        if not user.agreement_accepted:
            user.agreement_accepted = True
            user.agreement_accepted_at = timezone.now()
            user.save(update_fields=["agreement_accepted", "agreement_accepted_at"])
            _audit_action(user, request, AuditLog.Action.AGREEMENT_ACCEPTED, {})
        return Response(UserSerializer(user, context={"request": request}).data)

    # ── Profile: Change Password (FR-PP-004 / FR-PP-005) ──────────────────────

    @action(detail=False, methods=["POST"], url_path="change-password")
    def change_password(self, request):
        serializer = ChangePasswordSerializer(
            data=request.data,
            context={"request": request},
            user=request.user,
        )
        serializer.is_valid(raise_exception=True)

        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password"])

        _audit_action(request.user, request, AuditLog.Action.PASSWORD_CHANGED, {})

        # Invalidate all refresh tokens so the user must re-login.
        try:
            from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
            for token in OutstandingToken.objects.filter(user=request.user):
                from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
                BlacklistedToken.objects.get_or_create(token=token)
        except Exception:
            logger.warning("Could not blacklist tokens for user %s", request.user.email)

        return Response({"detail": "Password changed successfully. Please log in again."})

    # ── Profile: Email Change (FR-PP-010 / FR-PP-011 / FR-PP-012 / FR-PP-013) ─

    EMAIL_CHANGE_CODE_TTL_SECONDS = CODE_EXPIRY_SECONDS
    EMAIL_CHANGE_MAX_ATTEMPTS = 5

    def _email_change_hash(self, code: str) -> str:
        return hashlib.sha256(
            f"{code}:{settings.SECRET_KEY}".encode()
        ).hexdigest()

    @action(detail=False, methods=["POST"], url_path="email-change/initiate")
    def email_change_initiate(self, request):
        """
        Step 1: Send a verification code to the user's CURRENT email address.
        No new_email needed yet — the user proves identity first.
        """
        user = request.user

        blocked = _code_send_blocked_response(
            request=request,
            codes_qs=user.email_change_codes,
            purpose="email_change",
        )
        if blocked is not None:
            return blocked
        _record_code_send_ip(request=request, purpose="email_change")

        # Invalidate any outstanding email-change codes.
        user.email_change_codes.filter(is_used=False).update(is_used=True)

        code = f"{secrets.randbelow(1_000_000):06d}"
        code_obj = EmailChangeCode.objects.create(
            user=user,
            new_email="",
            code_hash=self._email_change_hash(code),
            expires_at=timezone.now()
            + timedelta(seconds=self.EMAIL_CHANGE_CODE_TTL_SECONDS),
        )

        if settings.DEBUG:
            logger.info("[DEV] Email change code for %s: %s", user.email, code)

        try:
            html_body, text_body = render_code_email(
                first_name=user.first_name,
                intro="Enter this code to confirm your AERIS email change:",
                code=code,
                expiry_minutes=self.EMAIL_CHANGE_CODE_TTL_SECONDS // 60,
                ignore_note=(
                    "If you didn't request this change, you can safely "
                    "ignore this email."
                ),
            )
            sent = send_email(
                to_email=user.email,
                subject=f"{code} - Verify your AERIS email change",
                html_content=html_body,
                text_content=text_body,
            )
        except Exception:
            logger.exception("Email change verification email failed for %s", user.email)
            sent = False

        if not sent:
            return Response(
                {
                    "detail": (
                        "We could not send the verification code to your email. "
                        "Please try again in a moment."
                    )
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        _audit_action(
            user, request, AuditLog.Action.EMAIL_CHANGE_REQUESTED,
            {},
        )

        return Response(
            {
                "detail": "Verification code sent to your current email address.",
                **_verification_timings(code_obj),
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["POST"], url_path="email-change/verify")
    def email_change_verify(self, request):
        """
        Step 2: Verify the 6-digit code (identity check only).
        Does NOT apply the email change — that happens in confirm.
        """
        serializer = EmailChangeVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        code = serializer.validated_data["code"]
        user = request.user

        code_obj = user.email_change_codes.order_by("-created_at").first()

        if (
            code_obj is None
            or code_obj.is_used
            or code_obj.is_expired
            or code_obj.is_exhausted
            or not hmac.compare_digest(code_obj.code_hash, self._email_change_hash(code))
        ):
            if (
                code_obj is not None
                and not code_obj.is_used
                and not code_obj.is_exhausted
            ):
                code_obj.attempts += 1
                fields = ["attempts"]
                if code_obj.attempts >= self.EMAIL_CHANGE_MAX_ATTEMPTS:
                    code_obj.is_used = True
                    fields.append("is_used")
                code_obj.save(update_fields=fields)
            remaining = (
                max(0, self.EMAIL_CHANGE_MAX_ATTEMPTS - code_obj.attempts)
                if code_obj is not None
                else 0
            )

            _audit_action(
                user, request, AuditLog.Action.EMAIL_CHANGE_REQUESTED,
                {"success": False, "reason": "invalid_code", "attempts_remaining": remaining},
            )

            if code_obj is not None and code_obj.is_exhausted:
                return Response(
                    _too_many_attempts_data(),
                    status=status.HTTP_400_BAD_REQUEST,
                )
            detail = (
                VERIFICATION_CODE_EXPIRED_MESSAGE
                if code_obj is not None and code_obj.is_expired
                else VERIFICATION_CODE_INVALID_MESSAGE
            )
            return Response(
                {"detail": detail, "attempts_remaining": remaining},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Mark this code as verified (but don't apply yet — wait for confirm).
        code_obj.verified = True
        code_obj.save(update_fields=["verified"])

        return Response({"detail": "Code verified."})

    @action(detail=False, methods=["POST"], url_path="email-change/confirm")
    def email_change_confirm(self, request):
        """
        Step 3: Apply the email change. Requires new_email + current password.
        The code must have been verified in step 2.
        """
        serializer = EmailChangeConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        new_email = serializer.validated_data["new_email"].strip().lower()
        password = serializer.validated_data["password"]
        user = request.user

        # Verify current password.
        if not user.check_password(password):
            return Response(
                {"password": "The current password is incorrect."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Check new email isn't the same.
        if new_email == user.email.lower():
            return Response(
                {"new_email": "New email must be different from current email."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Check new email isn't taken.
        if User.objects.filter(email__iexact=new_email).exists():
            return Response(
                {"new_email": "This email address is already in use."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Find the latest verified, unused code.
        code_obj = (
            user.email_change_codes
            .filter(is_used=False, verified=True)
            .order_by("-created_at")
            .first()
        )

        if code_obj is None or code_obj.is_expired or code_obj.is_exhausted:
            return Response(
                {"detail": VERIFICATION_CODE_EXPIRED_MESSAGE},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Apply the email change (FR-PP-012).
        user.email = new_email
        user.save(update_fields=["email"])

        code_obj.is_used = True
        code_obj.save(update_fields=["is_used"])

        # Invalidate other pending codes.
        user.email_change_codes.filter(is_used=False).update(is_used=True)

        # Blacklist all refresh tokens so the user must re-login with new email.
        try:
            from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
            for token in OutstandingToken.objects.filter(user=user):
                from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
                BlacklistedToken.objects.get_or_create(token=token)
        except Exception:
            logger.warning("Could not blacklist tokens for user %s", user.email)

        _audit_action(user, request, AuditLog.Action.EMAIL_CHANGE_COMPLETED, {"new_email": new_email})

        return Response({"detail": "Your email address has been successfully updated."})

    # ── Profile: Chief Mode audit (FR-PPD-006) ───────────────────────────────

    @action(detail=False, methods=["POST"], url_path="chief-mode-log")
    def chief_mode_log(self, request):
        entered = request.data.get("entered")
        if not isinstance(entered, bool):
            return Response(
                {"detail": "'entered' must be a boolean."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        action_name = AuditLog.Action.CHIEF_MODE_ENTERED if entered else AuditLog.Action.CHIEF_MODE_EXITED
        _audit_action(request.user, request, action_name, {})
        return Response({"detail": f"{action_name} logged."})

    # ── Profile: Two-Factor Authentication (FR-2F-001 – FR-2F-009) ──────────

    TWO_FACTOR_CODE_TTL_SECONDS = CODE_EXPIRY_SECONDS
    TWO_FACTOR_MAX_ATTEMPTS = 5

    def _two_factor_hash(self, code: str) -> str:
        return hashlib.sha256(
            f"{code}:{settings.SECRET_KEY}".encode()
        ).hexdigest()

    @action(detail=False, methods=["POST"], url_path="2fa/send")
    def two_factor_send(self, request):
        """
        Send a 6-digit verification code to the user's email.
        The frontend opens the VerificationCodeModal after this succeeds.
        """
        user = request.user

        blocked = _code_send_blocked_response(
            request=request,
            codes_qs=user.two_factor_codes,
            purpose="two_factor",
        )
        if blocked is not None:
            return blocked
        _record_code_send_ip(request=request, purpose="two_factor")

        # Invalidate any outstanding 2FA codes.
        user.two_factor_codes.filter(is_used=False).update(is_used=True)

        code = f"{secrets.randbelow(1_000_000):06d}"
        code_obj = TwoFactorCode.objects.create(
            user=user,
            code_hash=self._two_factor_hash(code),
            expires_at=timezone.now()
            + timedelta(seconds=self.TWO_FACTOR_CODE_TTL_SECONDS),
        )

        if settings.DEBUG:
            logger.info("[DEV] 2FA code for %s: %s", user.email, code)

        try:
            html_body, text_body = render_code_email(
                first_name=user.first_name,
                intro=(
                    "Enter this code to finish turning on two-factor "
                    "authentication:"
                ),
                code=code,
                expiry_minutes=self.TWO_FACTOR_CODE_TTL_SECONDS // 60,
                ignore_note=(
                    "If you didn't request this, you can safely ignore this "
                    "email."
                ),
            )
            sent = send_email(
                to_email=user.email,
                subject=f"{code} - Your AERIS verification code",
                html_content=html_body,
                text_content=text_body,
            )
        except Exception:
            logger.exception("2FA verification email failed for %s", user.email)
            sent = False

        if not sent:
            return Response(
                {"detail": "We could not send the verification code. Please try again."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        _audit_action(user, request, AuditLog.Action.TWO_FACTOR_ENABLED, {"phase": "code_sent"})

        return Response(
            {
                "detail": "Verification code sent to your email address.",
                **_verification_timings(code_obj),
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["POST"], url_path="2fa/verify")
    def two_factor_verify(self, request):
        """
        Verify the 6-digit code only. The profile toggle is applied by confirm,
        after the user clicks Continue. POST { "code": "123456" }
        """
        code = (request.data.get("code") or "").strip()
        if not code or len(code) != 6 or not code.isdigit():
            return Response(
                {"detail": "Enter the complete 6-digit verification code."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = request.user

        code_obj = (
            user.two_factor_codes
            .filter(is_used=False)
            .order_by("-created_at")
            .first()
        )

        if (
            code_obj is None
            or code_obj.is_expired
            or code_obj.is_exhausted
            or not hmac.compare_digest(code_obj.code_hash, self._two_factor_hash(code))
        ):
            if code_obj is not None and not code_obj.is_exhausted:
                code_obj.attempts += 1
                fields = ["attempts"]
                if code_obj.attempts >= self.TWO_FACTOR_MAX_ATTEMPTS:
                    code_obj.is_used = True
                    fields.append("is_used")
                code_obj.save(update_fields=fields)

                remaining = max(0, self.TWO_FACTOR_MAX_ATTEMPTS - code_obj.attempts)
                if remaining == 0:
                    _audit_action(
                        request.user, request, AuditLog.Action.TWO_FACTOR_FAILED,
                        {"reason": "attempts_exhausted"},
                    )
                    return Response(
                        _too_many_attempts_data(),
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                _audit_action(
                    request.user, request, AuditLog.Action.TWO_FACTOR_FAILED,
                    {"reason": "invalid_code", "attempts_remaining": remaining},
                )
                return Response(
                    {"detail": VERIFICATION_CODE_INVALID_MESSAGE, "attempts_remaining": remaining},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if code_obj is not None and code_obj.is_exhausted:
                _audit_action(
                    request.user, request, AuditLog.Action.TWO_FACTOR_FAILED,
                    {"reason": "attempts_exhausted"},
                )
                return Response(
                    _too_many_attempts_data(),
                    status=status.HTTP_400_BAD_REQUEST,
                )

            _audit_action(
                request.user, request, AuditLog.Action.TWO_FACTOR_FAILED,
                {"reason": "expired_or_missing"},
            )
            return Response(
                {
                    "detail": VERIFICATION_CODE_EXPIRED_MESSAGE,
                    "attempts_remaining": 0,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Code is valid — record the identity check but leave the profile flag
        # alone until the user explicitly confirms the next step.
        code_obj.verified = True
        code_obj.save(update_fields=["verified"])

        # Only the reviewed code may be confirmed.
        user.two_factor_codes.filter(is_used=False).exclude(pk=code_obj.pk).update(is_used=True)

        return Response({
            "detail": "Code verified.",
            "two_factor_enabled": user.two_factor_enabled,
            "requires_confirmation": True,
        })

    @action(detail=False, methods=["POST"], url_path="2fa/confirm")
    def two_factor_confirm(self, request):
        """
        Apply the 2FA toggle only after an explicit Continue click. The code
        must have passed /2fa/verify/ first.
        """
        user = request.user
        code_obj = (
            user.two_factor_codes
            .filter(is_used=False, verified=True)
            .order_by("-created_at")
            .first()
        )

        if code_obj is None or code_obj.is_expired or code_obj.is_exhausted:
            _audit_action(
                user, request, AuditLog.Action.TWO_FACTOR_FAILED,
                {"reason": "confirmation_expired_or_missing"},
            )
            return Response(
                {"detail": VERIFICATION_CODE_EXPIRED_MESSAGE},
                status=status.HTTP_400_BAD_REQUEST,
            )

        code_obj.is_used = True
        code_obj.save(update_fields=["is_used"])

        # Invalidate any other pending codes.
        user.two_factor_codes.filter(is_used=False).update(is_used=True)

        user.two_factor_enabled = not user.two_factor_enabled
        user.save(update_fields=["two_factor_enabled"])

        action_name = (
            AuditLog.Action.TWO_FACTOR_ENABLED
            if user.two_factor_enabled
            else AuditLog.Action.TWO_FACTOR_DISABLED
        )
        _audit_action(user, request, action_name, {"phase": "confirmed"})

        return Response({
            "detail": "Two-factor authentication updated.",
            "two_factor_enabled": user.two_factor_enabled,
        })
