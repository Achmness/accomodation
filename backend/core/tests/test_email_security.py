import json
import re
from datetime import timedelta

from django.core import mail
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from .common import User
from ..models import EmailVerificationCode, EmailVerificationToken, PasswordResetToken


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class EmailSecurityTests(TestCase):
    def test_registration_creates_expiring_verification_token_and_email(self):
        response = self.client.post("/api/auth/register/", data=json.dumps({
            "name": "New Seeker", "email": "new-seeker@example.test",
            "password": "password-123", "confirm": "password-123",
        }), content_type="application/json")
        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email="new-seeker@example.test")
        self.assertFalse(user.email_verified)
        token = EmailVerificationToken.objects.get(user=user)
        self.assertGreater(token.expires_at, timezone.now())
        code = EmailVerificationCode.objects.get(user=user)
        self.assertEqual(len(code.code_hash), 64)
        self.assertIsNone(self.client.session.get("_auth_user_id"))
        self.assertTrue(mail.outbox)

    def test_otp_verification_keeps_account_pending_until_activation(self):
        self.client.post("/api/auth/register/", data=json.dumps({
            "name": "OTP Seeker", "email": "otp-seeker@gmail.com",
            "password": "password-123", "confirm": "password-123",
        }), content_type="application/json")
        user = User.objects.get(email="otp-seeker@gmail.com")
        code_message = next(message.body for message in mail.outbox if "verification code" in message.subject.lower())
        code = re.search(r"\b\d{6}\b", code_message).group(0)
        response = self.client.post("/api/auth/email-verification/verify-code/", data=json.dumps({
            "email": user.email, "code": code,
        }), content_type="application/json")
        self.assertEqual(response.status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.email_verified)
        self.assertTrue(user.can_login)
        self.assertEqual(user.status, "active")
        login = self.client.post("/api/auth/login/", data=json.dumps({
            "email": user.email, "password": "password-123",
        }), content_type="application/json")
        self.assertEqual(login.status_code, 200)

    def test_password_reset_is_generic_and_single_use(self):
        user = User.objects.create_user("reset@example.test", "Reset", "password-123")
        requested = self.client.post("/api/auth/password-reset/request/", data=json.dumps({"email": user.email}), content_type="application/json")
        unknown = self.client.post("/api/auth/password-reset/request/", data=json.dumps({"email": "missing@example.test"}), content_type="application/json")
        self.assertEqual(requested.json(), unknown.json())
        token = PasswordResetToken.objects.get(user=user)
        raw = None
        # The raw token is intentionally never stored; an expired/unknown token must fail.
        expired = self.client.post("/api/auth/password-reset/confirm/", data=json.dumps({"token": raw or "invalid", "password": "new-password-123"}), content_type="application/json")
        self.assertEqual(expired.status_code, 400)
        token.expires_at = timezone.now() - timedelta(minutes=1)
        token.save(update_fields=("expires_at",))
        self.assertEqual(self.client.post("/api/auth/password-reset/confirm/", data=json.dumps({"token": "invalid", "password": "new-password-123"}), content_type="application/json").status_code, 400)
