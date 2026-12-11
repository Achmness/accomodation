import os
from pathlib import Path

import dj_database_url
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")
MAYA_MODE = os.getenv("MAYA_MODE", "").lower()
MAYA_BASE_URL = os.getenv("MAYA_BASE_URL", "")
MAYA_PUBLIC_KEY = os.getenv("MAYA_PUBLIC_KEY", "")
MAYA_SECRET_KEY = os.getenv("MAYA_SECRET_KEY", "")
MAYA_WEBHOOK_PUBLIC_KEY_1 = os.getenv("MAYA_WEBHOOK_PUBLIC_KEY_1", "")
MAYA_WEBHOOK_PUBLIC_KEY_2 = os.getenv("MAYA_WEBHOOK_PUBLIC_KEY_2", "")
XENDIT_MODE = os.getenv("XENDIT_MODE", "").lower()
XENDIT_SECRET_KEY = os.getenv("XENDIT_SECRET_KEY", "")
XENDIT_WEBHOOK_TOKEN = os.getenv("XENDIT_WEBHOOK_TOKEN", "")
APP_BASE_URL = os.getenv("APP_BASE_URL", os.getenv("FRONTEND_BASE_URL", "http://localhost:5173"))
WEBHOOK_BASE_URL = os.getenv("WEBHOOK_BASE_URL", "")

SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-me")
DEBUG = os.getenv("DEBUG", "true").lower() == "true"
EMAIL_BACKEND = os.getenv(
    "EMAIL_BACKEND",
    "django.core.mail.backends.console.EmailBackend"
    if DEBUG
    else "django.core.mail.backends.smtp.EmailBackend",
)
EMAIL_HOST = os.getenv("EMAIL_HOST", "")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_USE_TLS = os.getenv("EMAIL_USE_TLS", "true").lower() == "true"
EMAIL_USE_SSL = os.getenv("EMAIL_USE_SSL", "false").lower() == "true"
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_TIMEOUT = int(os.getenv("EMAIL_TIMEOUT", "15"))
DEFAULT_FROM_EMAIL = os.getenv(
    "DEFAULT_FROM_EMAIL", "MinglaRent <no-reply@localhost>" if DEBUG else ""
)
ALLOWED_HOSTS = [host.strip() for host in os.getenv("ALLOWED_HOSTS", "127.0.0.1,localhost").split(",")]
CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CSRF_TRUSTED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
]

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.staticfiles",
    "rest_framework",
    "core",
]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.AllowAny"],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 10,
}

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "core.middleware.AccountStatusMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "staybnb.urls"
TEMPLATES = []
WSGI_APPLICATION = "staybnb.wsgi.application"
ASGI_APPLICATION = "staybnb.asgi.application"

DATABASE_URL = os.getenv("DATABASE_URL")

if DATABASE_URL:
    DATABASES = {
        "default": dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=600,
            conn_health_checks=True,
        )
    }
else:
    if not os.getenv("DB_NAME"):
        raise ImproperlyConfigured("Configure PostgreSQL with DATABASE_URL or DB_NAME.")
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.environ["DB_NAME"],
            "USER": os.getenv("DB_USER", ""),
            "PASSWORD": os.getenv("DB_PASSWORD", ""),
            "HOST": os.getenv("DB_HOST", "localhost"),
            "PORT": os.getenv("DB_PORT", "5432"),
            "CONN_MAX_AGE": 600,
            "CONN_HEALTH_CHECKS": True,
        }
    }

AUTH_USER_MODEL = "core.User"
AUTHENTICATION_BACKENDS = ["core.auth.LegacyCompatibleBackend"]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
]
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher",
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.BCryptSHA256PasswordHasher",
    "django.contrib.auth.hashers.ScryptPasswordHasher",
]
LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Manila"
USE_I18N = True
USE_TZ = True
STATIC_URL = "/static/"
STATICFILES_DIRS = [BASE_DIR / "static"]
STATIC_ROOT = BASE_DIR / "static-collected"
SERVE_STATIC = os.getenv("SERVE_STATIC", "true" if DEBUG else "false").lower() == "true"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "instance" / "media"
# Local development may serve uploaded property photos through Django even if
# DEBUG is disabled for other reasons. Production should leave this off and
# serve MEDIA_ROOT through its web server or object storage.
SERVE_MEDIA = os.getenv("SERVE_MEDIA", "true" if DEBUG else "false").lower() == "true"
# Identity and owner-application documents are NEVER served from MEDIA_URL.
# They live outside the public media tree and are streamed only by authorized
# API views (Admin for Seeker IDs; Admin or the applicant for their own file).
PRIVATE_DOCUMENT_ROOT = BASE_DIR / "instance" / "private_documents"
# Government ID and owner-application documents use the same per-file limit
# as property photos: two mebibytes.
IDENTITY_DOCUMENT_MAX_BYTES = 2 * 1024 * 1024
# Retention: rejected/closed verification and application documents are purged
# by the purge_expired_documents management command after this many days.
DOCUMENT_RETENTION_DAYS = 90
# Per-image limits live in core/uploads.py (2 MB each). Keep Django's request
# parsing limits generous so multi-file batches reach the per-file check
# instead of being truncated while the request is read.
DATA_UPLOAD_MAX_MEMORY_SIZE = 50 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024
DATA_UPLOAD_MAX_NUMBER_FILES = 100
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = not DEBUG
