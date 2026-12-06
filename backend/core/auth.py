import hashlib
import hmac

from django.contrib.auth.backends import ModelBackend

from .models import User


def verify_legacy_password(encoded, password):
    try:
        method, salt, digest = encoded.split("$", 2)
        expected = bytes.fromhex(digest)
        if method.startswith("scrypt:"):
            _, n, r, p = method.split(":")
            n, r, p = int(n), int(r), int(p)
            if n > 65536 or r > 16 or p > 4:
                return False
            actual = hashlib.scrypt(
                password.encode(), salt=salt.encode(), n=n, r=r, p=p, dklen=len(expected),
                maxmem=128 * 1024 * 1024,
            )
        elif method.startswith("pbkdf2:"):
            _, algorithm, iterations = method.split(":")
            actual = hashlib.pbkdf2_hmac(algorithm, password.encode(), salt.encode(), int(iterations), len(expected))
        else:
            return False
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


class LegacyCompatibleBackend(ModelBackend):
    def authenticate(self, request, username=None, password=None, **kwargs):
        email = (kwargs.get("email") or username or "").strip().lower()
        if not email or password is None:
            return None
        try:
            user = User.objects.get(email=email)
        except User.DoesNotExist:
            User().set_password(password)
            return None
        if not user.is_active or user.account_status != "active":
            return None
        if user.password.startswith(("scrypt:", "pbkdf2:")):
            if verify_legacy_password(user.password, password):
                user.set_password(password)
                user.save(update_fields=["password"])
                return user
        elif user.has_usable_password() and user.check_password(password):
            return user
        return None

    def get_user(self, user_id):
        try:
            return User.objects.get(
                pk=user_id, is_active=True, account_status="active"
            )
        except User.DoesNotExist:
            return None
