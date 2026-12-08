import hashlib
import json
import logging
import os
import secrets
import time
from datetime import date, datetime, time as datetime_time, timedelta
from decimal import Decimal, InvalidOperation

import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from django.db import IntegrityError, transaction
from django.db.models import Avg, Count, Q, Sum
from django.http import JsonResponse, HttpResponse, HttpResponseRedirect
from django.utils.html import escape
from django.utils.dateparse import parse_datetime
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes, authentication_classes
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from ..models import (Accommodation, Booking, Payment, PaymentReceipt, PaymentSchedule, PropertyImage,
                     PaymentWebhookEvent, RentalPricing, Review, Room, StaffAssignment,
                     ReviewSummaryFeedback)
from ..permissions import permissions_for
from ..rental import (
    UNPAID_POST_MOVE_IN_GRACE_DAYS,
    booking_payment_status,
    cancel_unpaid_post_move_in_bookings,
    create_move_in_payment,
    mark_payment_paid,
    payment_due_status,
    refresh_overdue_schedules,
)
from ..uploads import ALLOWED_IMAGE_SUFFIXES, image_size_error

logger = logging.getLogger("core.feature_views")




def _xendit_config():
    """Return the configured Xendit mode, API origin, and server-side key."""
    mode = os.getenv("XENDIT_MODE", "").strip().lower()
    if mode not in ("test", "live"):
        raise ValueError("XENDIT_MODE must be test or live.")
    secret_key = os.getenv("XENDIT_SECRET_KEY", "").strip()
    if not secret_key:
        raise ValueError("XENDIT_SECRET_KEY is not configured.")
    # Xendit uses the same API origin for test and live requests; the API key
    # selects the account mode. Never accept an arbitrary API origin here.
    return mode, "https://api.xendit.co", secret_key


def _xendit_error_message(status_code):
    if status_code == 401:
        return "Xendit could not authenticate. Check the configured API key and mode."
    if status_code == 429:
        return "Xendit is busy right now. Please try again shortly or choose cash."
    return "Xendit checkout could not be created. Please try again or choose cash."


def _xendit_error_metadata(response):
    """Extract safe provider diagnostics without logging request/response data."""
    try:
        payload = response.json()
    except (ValueError, TypeError, AttributeError):
        return "unknown", ""
    if not isinstance(payload, dict):
        return "unknown", ""
    raw_code = str(payload.get("error_code", "")).upper()
    error_code = "".join(char for char in raw_code if char.isalnum() or char == "_")[:80]
    paths = []
    for item in payload.get("errors", [])[:5] if isinstance(payload.get("errors"), list) else []:
        if not isinstance(item, dict):
            continue
        raw_path = str(item.get("path", ""))
        path = "".join(char for char in raw_path if char.isalnum() or char in "_./-")[:100]
        if path:
            paths.append(path)
    return error_code or "unknown", ",".join(paths)


def _xendit_callback_valid(request):
    expected = os.getenv("XENDIT_WEBHOOK_TOKEN", "").strip()
    received = request.headers.get("X-Callback-Token", "").strip()
    return bool(expected and received and secrets.compare_digest(expected, received))


def _maya_mode_config():
    mode = os.getenv("MAYA_MODE", "").strip().lower()
    api_bases = {
        "sandbox": "https://pg-sandbox.paymaya.com",
        "production": "https://pg.maya.ph",
    }
    if mode not in api_bases:
        raise ValueError("MAYA_MODE must be sandbox or production.")
    expected_base = api_bases[mode]
    base = os.getenv("MAYA_BASE_URL", expected_base).strip().rstrip("/")
    if base != expected_base:
        raise ValueError("MAYA_BASE_URL must match the configured MAYA_MODE.")
    return mode, base



def _maya_flatten(value, prefix=""):
    """Flatten payload per Maya's Webhook Signature Version 1 specification."""
    result = []
    if not isinstance(value, dict):
        return result
    for key, item in value.items():
        name = f"{prefix}.{key}" if prefix else str(key)
        if item is None or item == "" or item == [] or item == {}:
            continue
        if isinstance(item, (dict, list)):
            result.extend(_maya_flatten(item, name) if isinstance(item, dict) else
                          [entry for index, nested in enumerate(item)
                           for entry in _maya_flatten({str(index): nested}, name)])
        elif isinstance(item, bool):
            result.append(f"{name}={str(item).lower()}")
        else:
            result.append(f"{name}={item}")
    return result


def _verify_maya_signature(payload, signature_header, timestamp_header):
    try:
        timestamp = int(timestamp_header)
        if abs(time.time() - timestamp / 1000) > 300:
            return False
        parts = dict(part.strip().split("=", 1) for part in signature_header.split(",") if "=" in part)
        nonce, signature = parts["nonce"], bytes.fromhex(parts["v1"])
        message = ("&".join(sorted(_maya_flatten(payload))) + f"&nonce={nonce}").encode()
    except (KeyError, TypeError, ValueError):
        return False
    for key_env in ("MAYA_WEBHOOK_PUBLIC_KEY_1", "MAYA_WEBHOOK_PUBLIC_KEY_2"):
        key_text = os.getenv(key_env, "").strip().replace("\\n", "\n")
        if not key_text:
            continue
        try:
            public_key = serialization.load_pem_public_key(key_text.encode())
            public_key.verify(signature, message, padding.PKCS1v15(), hashes.SHA256())
            return True
        except Exception:
            continue
    return False




def _property(aid, user=None):
    property_obj = Accommodation.objects.filter(pk=aid).first()
    if not property_obj:
        return None
    publicly_visible = (
        property_obj.status == "active"
        and property_obj.approval_status == "approved"
    )
    if not publicly_visible and not permissions_for(user, property_obj):
        return None
    return property_obj


def _can_manage(user, property_obj, permission="details"):
    perms = permissions_for(user, property_obj)
    return bool(perms and perms.get(permission))


def _pricing_payload(row):
    return {"id": row.id, "accommodation_id": row.accommodation_id, "room_id": row.room_id,
            "period": row.period, "price": str(row.price), "minimum_duration": row.minimum_duration,
            "is_active": row.is_active}


