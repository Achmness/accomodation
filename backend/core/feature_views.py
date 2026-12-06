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

from .models import (Accommodation, Booking, Payment, PaymentReceipt, PaymentSchedule, PropertyImage,
                     PaymentWebhookEvent, RentalPricing, Review, Room, StaffAssignment,
                     ReviewSummaryFeedback)
from .permissions import permissions_for
from .rental import (
    UNPAID_POST_MOVE_IN_GRACE_DAYS,
    booking_payment_status,
    cancel_unpaid_post_move_in_bookings,
    create_move_in_payment,
    mark_payment_paid,
    payment_due_status,
    refresh_overdue_schedules,
)
from .uploads import ALLOWED_IMAGE_SUFFIXES, image_size_error

logger = logging.getLogger(__name__)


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


class ReviewSerializer(serializers.ModelSerializer):
    rating = serializers.IntegerField(min_value=1, max_value=10)
    review_text = serializers.CharField(min_length=5, max_length=4000)
    facilities_rating = serializers.IntegerField(min_value=1, max_value=10, required=False, allow_null=True)
    room_comfort_rating = serializers.IntegerField(min_value=1, max_value=10, required=False, allow_null=True)
    cleanliness_rating = serializers.IntegerField(min_value=1, max_value=10, required=False, allow_null=True)
    food_drinks_rating = serializers.IntegerField(min_value=1, max_value=10, required=False, allow_null=True)
    staff_service_rating = serializers.IntegerField(min_value=1, max_value=10, required=False, allow_null=True)
    location_rating = serializers.IntegerField(min_value=1, max_value=10, required=False, allow_null=True)
    guest_name = serializers.SerializerMethodField()
    verified_booking = serializers.SerializerMethodField()
    review_date = serializers.SerializerMethodField()
    is_mine = serializers.SerializerMethodField()

    class Meta:
        model = Review
        fields = ("id", "rating", "review_text", "language", "display_name", "source", "guest_name",
                  "verified_booking", "review_date", "is_mine", "created_at", "facilities_rating", "room_comfort_rating",
                  "cleanliness_rating", "food_drinks_rating", "staff_service_rating", "location_rating")
        read_only_fields = ("id", "source", "guest_name", "verified_booking", "review_date", "created_at")

    def get_guest_name(self, obj):
        return obj.display_name or obj.reviewer.name

    def get_verified_booking(self, obj):
        return True

    def get_review_date(self, obj):
        return obj.created_at.date().isoformat()

    def get_is_mine(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and request.user.id == obj.reviewer_id)


REVIEW_TAG_LIMIT = 12
REVIEW_5_FIELDS = (
    "cleanliness_rating",
    "accuracy_rating",
    "communication_rating",
    "location_rating",
    "value_rating",
)


def _as_score(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _review_tags(raw):
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (TypeError, ValueError):
            raw = [part.strip() for part in raw.split(",") if part.strip()]
    if not isinstance(raw, (list, tuple)):
        return []
    return [str(tag).strip()[:40] for tag in raw if str(tag).strip()][:REVIEW_TAG_LIMIT]


def _legacy_rating(score):
    """Store the 1-5 dashboard score on the legacy 1-10 fields."""
    return score * 2 if score else None


def booking_review_data(review):
    if not review:
        return None
    overall = review.overall_rating or (round(review.rating / 2) if review.rating else None)
    cleanliness = review.cleanliness_rating
    location = review.location_rating
    return {
        "id": review.id,
        "booking_id": review.booking_id,
        "property_id": review.accommodation_id,
        "overall_rating": overall,
        "cleanliness_rating": round(cleanliness / 2) if cleanliness else None,
        "accuracy_rating": review.accuracy_rating,
        "communication_rating": review.communication_rating,
        "location_rating": round(location / 2) if location else None,
        "value_rating": review.value_rating,
        "tags": _review_tags(review.tags),
        "comment": review.comment or review.review_text,
        "created_at": review.created_at.isoformat(),
        "updated_at": review.updated_at.isoformat(),
    }


def _review_5_payload(data):
    values = {}
    errors = {}
    overall = _as_score(data.get("overall_rating"))
    if overall is None or not 1 <= overall <= 5:
        errors["overall_rating"] = "Choose an overall rating from 1 to 5."
    else:
        values["overall_rating"] = overall
    for field in REVIEW_5_FIELDS:
        score = _as_score(data.get(field))
        if score is None or not 1 <= score <= 5:
            errors[field] = "Choose a rating from 1 to 5."
        else:
            values[field] = score
    return values, _review_tags(data.get("tags")), str(data.get("comment") or "").strip()[:2000], errors


def _apply_review_5(review, values, tags, comment):
    review.overall_rating = values["overall_rating"]
    review.rating = _legacy_rating(values["overall_rating"])
    review.cleanliness_rating = _legacy_rating(values["cleanliness_rating"])
    review.location_rating = _legacy_rating(values["location_rating"])
    review.accuracy_rating = values["accuracy_rating"]
    review.communication_rating = values["communication_rating"]
    review.value_rating = values["value_rating"]
    review.tags = json.dumps(tags)
    review.comment = comment
    review.review_text = comment or f"Rated {values['overall_rating']}/5 for this stay."
    review.display_name = review.reviewer.name


def _reviewable_booking(user, booking_id):
    try:
        booking_id = int(booking_id)
    except (TypeError, ValueError):
        return None
    return Booking.objects.select_related("accommodation", "room").filter(
        pk=booking_id, seeker=user, status__in=("approved", "completed")
    ).first()


def _stay_has_ended(booking):
    return bool(booking.rental_end and booking.rental_end < timezone.localdate())


class RentalPricingSerializer(serializers.ModelSerializer):
    class Meta:
        model = RentalPricing
        fields = ("id", "accommodation", "room", "period", "price", "minimum_duration", "is_active")
        read_only_fields = ("id", "accommodation")

    def validate(self, attrs):
        room = attrs.get("room", getattr(self.instance, "room", None))
        accommodation = self.context["accommodation"]
        if room and room.accommodation_id != accommodation.id:
            raise serializers.ValidationError({"room": "Room must belong to this accommodation."})
        return attrs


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


@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def property_images(request, aid):
    property_obj = Accommodation.objects.filter(pk=aid).first()
    if not property_obj:
        return Response({"error": "Property not found."}, status=404)
    if request.method == "GET" and not (
        property_obj.status == "active"
        and property_obj.approval_status == "approved"
    ) and not permissions_for(request.user, property_obj):
        return Response({"error": "Property not found."}, status=404)
    images = property_obj.images.select_related("room").all()
    category = request.query_params.get("category")
    if category:
        images = images.filter(category=category)
    if request.method == "GET":
        from django.core.files.storage import default_storage
        return Response({"images": [{"id": img.id, "url": default_storage.url(img.image),
            "caption": img.caption, "category": img.category, "room_id": img.room_id,
            "room_label": img.room.label if img.room_id else None, "sort_order": img.sort_order,
            "is_cover": img.is_cover} for img in images]})
    if (
        not request.user.is_authenticated
        or request.user.role == "admin"
        or not _can_manage(request.user, property_obj)
    ):
        return Response({"error": "You do not have permission to upload photos."}, status=403)
    uploads = request.FILES.getlist("images")
    default_category = request.data.get("category", "general") or "general"
    default_caption = str(request.data.get("caption", ""))[:160]
    # Per-file metadata is sent as parallel arrays (aligned by upload index).
    getlist = getattr(request.data, "getlist", lambda key: [])
    categories = getlist("categories") or getlist("categories[]")
    captions = getlist("captions") or getlist("captions[]")
    room_id = request.data.get("room_id") or None
    if default_category not in dict(PropertyImage.CATEGORY_CHOICES):
        return Response({"error": "Choose a valid image category."}, status=400)
    if not uploads:
        return Response({"error": "Upload at least one image."}, status=400)
    room = None
    if room_id:
        room = Room.objects.filter(pk=room_id, accommodation=property_obj).first()
        if not room:
            return Response({"error": "Room not found for this accommodation."}, status=400)
    from django.core.files.storage import default_storage
    from pathlib import Path
    created = []
    metadata = []
    for index, upload in enumerate(uploads):
        category = categories[index] if index < len(categories) and categories[index] else default_category
        category = str(category).strip() or default_category
        caption = captions[index] if index < len(captions) else default_caption
        caption = str(caption)[:160]
        if category not in dict(PropertyImage.CATEGORY_CHOICES):
            return Response({"error": "Choose a valid image category."}, status=400)
        if Path(upload.name).suffix.lower() not in ALLOWED_IMAGE_SUFFIXES:
            return Response({"error": "Images must be JPG, PNG or WEBP files."}, status=400)
        size_error = image_size_error(upload)
        if size_error:
            return Response({"error": size_error}, status=400)
        metadata.append((category, caption))
    last_order = images.order_by("-sort_order").values_list("sort_order", flat=True).first()
    next_order = (last_order if last_order is not None else -1) + 1
    with transaction.atomic():
        for index, upload in enumerate(uploads):
            category, caption = metadata[index]
            name = default_storage.save(f"uploads/{secrets.token_hex(8)}{Path(upload.name).suffix.lower()}", upload)
            created.append(PropertyImage.objects.create(accommodation=property_obj, room=room, image=name,
                category=category, caption=caption, sort_order=next_order+index,
                is_cover=(not property_obj.images.filter(is_cover=True).exists() and index == 0)))
    return Response({"images": [{"id": img.id, "url": default_storage.url(img.image), "caption": img.caption,
        "category": img.category, "room_id": img.room_id, "sort_order": img.sort_order, "is_cover": img.is_cover}
        for img in created]}, status=201)


@api_view(["PUT", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def property_image_detail(request, aid, image_id):
    property_obj = Accommodation.objects.filter(pk=aid).first()
    image = PropertyImage.objects.filter(pk=image_id, accommodation_id=aid).first()
    if not property_obj or not image:
        return Response({"error": "Image not found."}, status=404)
    if request.user.role == "admin" or not _can_manage(request.user, property_obj):
        return Response({"error": "You do not have permission to manage this image."}, status=403)
    if request.method == "DELETE":
        from django.core.files.storage import default_storage
        old_file, was_cover = image.image, image.is_cover
        with transaction.atomic():
            image.delete()
            if was_cover:
                replacement = property_obj.images.order_by("sort_order", "id").first()
                if replacement:
                    replacement.is_cover = True
                    replacement.save(update_fields=("is_cover",))
        default_storage.delete(old_file)
        return Response(status=204)
    if "category" in request.data:
        if request.data["category"] not in dict(PropertyImage.CATEGORY_CHOICES):
            return Response({"error": "Choose a valid image category."}, status=400)
        image.category = request.data["category"]
    if "caption" in request.data:
        image.caption = str(request.data["caption"])[:160]
    if "sort_order" in request.data:
        try:
            image.sort_order = max(0, int(request.data["sort_order"]))
        except (TypeError, ValueError):
            return Response({"error": "Image order must be nonnegative."}, status=400)
    if "room_id" in request.data:
        room_id = request.data.get("room_id") or None
        room = Room.objects.filter(pk=room_id, accommodation=property_obj).first() if room_id else None
        if room_id and not room:
            return Response({"error": "Room must belong to this accommodation."}, status=400)
        image.room = room
    if "is_cover" in request.data:
        flag = request.data.get("is_cover") in (True, "true", "1", 1)
        with transaction.atomic():
            if flag:
                PropertyImage.objects.filter(accommodation=property_obj, is_cover=True).exclude(pk=image.pk).update(is_cover=False)
            image.is_cover = flag
            image.save()
    else:
        image.save()
    from django.core.files.storage import default_storage
    return Response({"id": image.id, "url": default_storage.url(image.image), "caption": image.caption,
        "category": image.category, "room_id": image.room_id, "sort_order": image.sort_order, "is_cover": image.is_cover})


@api_view(["GET"])
@permission_classes([AllowAny])
def review_list(request, aid):
    if not _property(aid, request.user):
        return Response({"error": "Property not found."}, status=404)
    qs = Review.objects.filter(accommodation_id=aid).select_related("reviewer", "booking")
    languages = list(qs.order_by().values_list("language", flat=True).distinct())
    rating = request.query_params.get("rating")
    if rating in ("excellent", "very_good", "good", "fair", "poor"):
        ranges = {"excellent": (9, 10), "very_good": (7, 8), "good": (5, 6), "fair": (3, 4), "poor": (1, 2)}
        qs = qs.filter(rating__gte=ranges[rating][0], rating__lte=ranges[rating][1])
    elif rating and rating != "all":
        return Response({"error": "Unknown rating filter."}, status=400)
    language = request.query_params.get("language")
    if language and language != "all":
        qs = qs.filter(language=language)
    ordering = {"newest": "-created_at", "highest": "-rating", "lowest": "rating", "relevant": "-created_at"}.get(request.query_params.get("sort", "relevant"))
    if not ordering:
        return Response({"error": "Unknown sort order."}, status=400)
    qs = qs.order_by(ordering, "-id")
    paginator = PageNumberPagination()
    try:
        paginator.page_size = min(30, max(1, int(request.query_params.get("page_size", 8))))
    except ValueError:
        return Response({"error": "page_size must be a number."}, status=400)
    page = paginator.paginate_queryset(qs, request)
    response = paginator.get_paginated_response(ReviewSerializer(page, many=True, context={"request": request}).data)
    response.data["languages"] = languages
    return response


@api_view(["GET"])
@permission_classes([AllowAny])
def review_summary(request, aid):
    if not _property(aid, request.user):
        return Response({"error": "Property not found."}, status=404)
    qs = Review.objects.filter(accommodation_id=aid)
    total = qs.count()
    overall_average = qs.aggregate(score=Avg("rating"))["score"]
    if overall_average is None:
        rating_description = None
    elif overall_average >= 9:
        rating_description = "Excellent"
    elif overall_average >= 7:
        rating_description = "Very Good"
    elif overall_average >= 5:
        rating_description = "Good"
    elif overall_average >= 3:
        rating_description = "Fair"
    else:
        rating_description = "Poor"
    distribution = []
    bands = [("excellent", "Excellent", 9, 10), ("very_good", "Very Good", 7, 8),
             ("good", "Good", 5, 6), ("fair", "Fair", 3, 4), ("poor", "Poor", 1, 2)]
    for key, label, low, high in bands:
        count = qs.filter(rating__gte=low, rating__lte=high).count()
        distribution.append({"key": key, "label": label, "count": count, "percentage": round(100 * count / total) if total else 0})
    categories = {
        "facilities": "facilities_rating", "room_comfort": "room_comfort_rating", "food_drinks": "food_drinks_rating",
        "staff_service": "staff_service_rating", "location_accessibility": "location_rating",
    }
    summaries = {}
    for key, field in categories.items():
        category_qs = qs.exclude(**{f"{field}__isnull": True})
        data = category_qs.aggregate(score=Avg(field), count=Count("id"))
        summaries[key] = {"average": round(float(data["score"]), 1) if data["score"] is not None else None,
            "count": data["count"], "available": data["count"] >= 3,
            "examples": [{"guest": row.display_name or row.reviewer.name,
                "text": row.review_text[:280] + ("…" if len(row.review_text) > 280 else "")}
                for row in category_qs.select_related("reviewer").order_by("-created_at")[:3]] if data["count"] >= 3 else []}
    feedback = ReviewSummaryFeedback.objects.filter(accommodation_id=aid)
    helpful = {"helpful": feedback.filter(helpful=True).count(), "not_helpful": feedback.filter(helpful=False).count()}
    return Response({"rating": round(float(overall_average), 1) if overall_average is not None else None,
        "rating_description": rating_description,
        "total": total, "verified": total, "distribution": distribution,
        "summary": {"available": total >= 3, "minimum_reviews": 3, "review_count": total,
            "categories": {"full": {"count": total, "average_rating": round(float(overall_average), 1) if overall_average is not None else None,
                "examples": [{"guest": row.display_name or row.reviewer.name,
                    "text": row.review_text[:280] + ("…" if len(row.review_text) > 280 else "")}
                    for row in qs.select_related("reviewer").order_by("-created_at")[:3]] if total >= 3 else []}, **summaries},
            "helpful": helpful}})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_booking_review(request):
    if request.user.role != "seeker":
        return Response({"error": "Only seekers can review a stay."}, status=403)
    booking = _reviewable_booking(request.user, request.data.get("booking_id"))
    if not booking:
        return Response({"error": "Booking not found."}, status=404)
    if not _stay_has_ended(booking):
        return Response({"error": "You can review this stay after checkout."}, status=403)
    if Review.objects.filter(booking=booking).exists():
        return Response({"error": "This stay has already been reviewed."}, status=409)
    values, tags, comment, errors = _review_5_payload(request.data)
    if errors:
        return Response(errors, status=400)
    with transaction.atomic():
        review = Review(
            booking=booking,
            accommodation=booking.accommodation,
            reviewer=request.user,
            language="English",
        )
        _apply_review_5(review, values, tags, comment)
        review.save()
    return Response({"review": booking_review_data(review)}, status=201)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_review(request, aid):
    if request.user.role != "seeker":
        return Response({"error": "Only seekers can submit reviews."}, status=403)
    if not _property(aid, request.user):
        return Response({"error": "Property not found."}, status=404)
    booking = Booking.objects.filter(pk=request.data.get("booking_id"), accommodation_id=aid,
        seeker=request.user, status="approved", rental_end__lte=timezone.localdate()).first()
    if not booking:
        return Response({"error": "A completed approved booking is required."}, status=403)
    data = request.data.copy()
    allowed = ("rating", "review_text", "language", "display_name", "facilities_rating", "room_comfort_rating",
               "cleanliness_rating", "food_drinks_rating", "staff_service_rating", "location_rating")
    payload = {key: data.get(key) for key in allowed if key in data}
    serializer = ReviewSerializer(data=payload)
    if not serializer.is_valid():
        return Response(serializer.errors, status=400)
    if len(str(payload.get("review_text", "")).strip()) < 5:
        return Response({"error": "Review text must be at least 5 characters."}, status=400)
    try:
        with transaction.atomic():
            review = Review.objects.create(booking=booking, accommodation_id=aid, reviewer=request.user, **serializer.validated_data)
    except IntegrityError:
        return Response({"error": "This booking already has a review."}, status=409)
    return Response(ReviewSerializer(review, context={"request": request}).data, status=201)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def eligible_reviews(request, aid):
    if request.user.role != "seeker":
        return Response({"bookings": []})
    if not _property(aid, request.user):
        return Response({"error": "Property not found."}, status=404)
    rows = Booking.objects.filter(accommodation_id=aid, seeker=request.user, status="approved",
        rental_end__lte=timezone.localdate()).exclude(review__isnull=False).order_by("-rental_end")
    return Response({"bookings": [{"id": row.id, "move_in": row.move_in, "rental_end": row.rental_end} for row in rows]})


@api_view(["PUT", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def review_detail(request, rid):
    review = Review.objects.filter(pk=rid).first()
    if not review:
        return Response({"error": "Review not found."}, status=404)
    if review.reviewer_id != request.user.id:
        return Response({"error": "You may only manage your own review."}, status=403)
    if request.method == "DELETE":
        review.delete()
        return Response(status=204)
    if "overall_rating" in request.data:
        booking = review.booking
        if booking.seeker_id != request.user.id:
            return Response({"error": "You may only manage your own review."}, status=403)
        if booking.status not in ("approved", "completed") or not _stay_has_ended(booking):
            return Response({"error": "This stay is not eligible for a review yet."}, status=403)
        values, tags, comment, errors = _review_5_payload(request.data)
        if errors:
            return Response(errors, status=400)
        _apply_review_5(review, values, tags, comment)
        review.save()
        return Response({"review": booking_review_data(review)})
    editable = ("rating", "review_text", "language", "display_name", "facilities_rating", "room_comfort_rating",
                "cleanliness_rating", "food_drinks_rating", "staff_service_rating", "location_rating")
    serializer = ReviewSerializer(review, data={key: request.data[key] for key in editable if key in request.data}, partial=request.method == "PATCH")
    if not serializer.is_valid():
        return Response(serializer.errors, status=400)
    updated = serializer.save()
    return Response(ReviewSerializer(updated, context={"request": request}).data)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def review_helpful(request, aid):
    if not _property(aid, request.user):
        return Response({"error": "Property not found."}, status=404)
    if Review.objects.filter(accommodation_id=aid).count() < 3:
        return Response({"error": "Feedback is available after at least three reviews."}, status=400)
    if type(request.data.get("helpful")) is not bool:
        return Response({"error": "Provide helpful as true or false."}, status=400)
    vote, created = ReviewSummaryFeedback.objects.update_or_create(accommodation_id=aid, user=request.user,
        defaults={"helpful": request.data["helpful"]})
    return Response({"ok": True, "updated": not created})


@api_view(["GET", "POST", "PUT", "PATCH", "DELETE"])
@permission_classes([AllowAny])
def rental_pricing(request, aid):
    property_obj = Accommodation.objects.filter(pk=aid).first()
    if not property_obj:
        return Response({"error": "Property not found."}, status=404)
    if request.method == "GET":
        if not (
            property_obj.status == "active"
            and property_obj.approval_status == "approved"
        ) and not permissions_for(request.user, property_obj):
            return Response({"error": "Property not found."}, status=404)
        rooms = property_obj.rooms.all()
        pricing = []
        for room in rooms:
            row = RentalPricing.objects.filter(
                accommodation=property_obj, room=room, period="monthly", is_active=True
            ).first()
            price = row.price if row else Decimal(room.price)
            if room.price > 0:
                pricing.append({
                    "id": row.id if row else None,
                    "accommodation_id": property_obj.id,
                    "room_id": room.id,
                    "period": "monthly",
                    "price": str(price),
                    "minimum_duration": 1,
                    "is_active": True,
                })
        return Response({"pricing": pricing})
    if not request.user.is_authenticated:
        return Response({"error": "Sign in to manage rental prices."}, status=401)
    if request.user.role == "admin":
        return Response(
            {"error": "Administrators can only review and moderate accommodations."},
            status=403,
        )
    if not _can_manage(request.user, property_obj, "details"):
        return Response({"error": "You do not have permission to manage rental prices."}, status=403)
    if request.method == "POST":
        room_id = request.data.get("room") or request.data.get("room_id")
        if not room_id:
            return Response({"error": "Select a room or unit."}, status=400)
        room = Room.objects.filter(pk=room_id, accommodation=property_obj).first()
        if not room:
            return Response({"error": "Room not found for this accommodation."}, status=400)
        try:
            price = Decimal(str(request.data.get("price", "")))
        except (InvalidOperation, ValueError, TypeError):
            return Response({"error": "Enter a valid monthly price."}, status=400)
        if price <= 0:
            return Response({"error": "Monthly price must be greater than zero."}, status=400)
        with transaction.atomic():
            room.price = int(price)
            room.save(update_fields=("price",))
            saved, _ = RentalPricing.objects.update_or_create(
                accommodation=property_obj,
                room=room,
                period="monthly",
                defaults={
                    "price": price,
                    "minimum_duration": 1,
                    "is_active": True,
                },
            )
        return Response(_pricing_payload(saved), status=201)
    room = None
    row = RentalPricing.objects.filter(pk=request.data.get("id"), accommodation=property_obj).first()
    if not row:
        room_id = request.data.get("room") or request.data.get("room_id")
        room = Room.objects.filter(pk=room_id, accommodation=property_obj).first() if room_id else None
        if room:
            row = RentalPricing.objects.filter(
                accommodation=property_obj, room=room, period="monthly"
            ).first()
    if not row and not room:
        return Response({"error": "Rental price not found."}, status=404)
    if request.method == "DELETE":
        if row:
            room = row.room
            row.is_active = False
            row.save(update_fields=("is_active", "updated_at"))
        if room:
            room.price = 0
            room.save(update_fields=("price",))
        return Response(status=204)
    if not row:
        return Response({"error": "Rental price not found."}, status=404)
    if "price" not in request.data:
        return Response({"error": "Enter a monthly price."}, status=400)
    try:
        price = Decimal(str(request.data.get("price")))
    except (InvalidOperation, ValueError, TypeError):
        return Response({"error": "Enter a valid monthly price."}, status=400)
    if price <= 0:
        return Response({"error": "Monthly price must be greater than zero."}, status=400)
    with transaction.atomic():
        row.room.price = int(price)
        row.room.save(update_fields=("price",))
        row.price = price
        row.period = "monthly"
        row.minimum_duration = 1
        row.is_active = True
        row.save(update_fields=("price", "period", "minimum_duration", "is_active", "updated_at"))
    return Response(_pricing_payload(row), status=200)


def _payment_access(user, payment):
    if user.role == "admin" or payment.tenant_id == user.id:
        return True
    return bool(permissions_for(user, payment.booking.accommodation))


def _payment_data(payment):
    schedule = payment.schedule
    paid_amount = payment.amount if payment.status == "paid" else Decimal("0")
    balance = schedule.amount_due - paid_amount
    return {
        "id": payment.id, "booking_id": payment.booking_id,
        "tenant": payment.tenant.name, "tenant_email": payment.tenant.email,
        "amount": str(payment.amount), "method": payment.method,
        "status": payment.status, "reference_number": payment.reference_number,
        "paid_at": payment.paid_at,
        "paid_date": timezone.localtime(payment.paid_at).date() if payment.paid_at else None,
        "verified_by": payment.verified_by.name if payment.verified_by_id else None,
        "created_at": payment.created_at,
        "receipt_number": getattr(getattr(payment, "receipt", None), "receipt_number", None),
        "property_id": payment.booking.accommodation_id,
        "property": payment.booking.accommodation.name,
        "room": payment.booking.room.label if payment.booking.room_id else None,
        "due_date": schedule.due_date,
        "due_status": payment_due_status(schedule, paid=payment.status == "paid"),
        "amount_due": str(schedule.amount_due), "amount_paid": str(paid_amount),
        "balance": str(max(Decimal("0"), balance).quantize(Decimal("0.01"))), "currency": "PHP",
    }


def _maya_checkout_expired(payment, now=None):
    expires_at = payment.expires_at or payment.created_at + timedelta(hours=1)
    return expires_at <= (now or timezone.now())


def _refresh_maya_payment(payment):
    """Reconcile one pending payment from Maya's authenticated status API.

    This is an explicit return-from-checkout fallback; it never trusts a
    browser return URL or frontend-supplied payment result.
    """
    if payment.method != "maya" or payment.status != "pending" or not payment.maya_payment_id:
        return
    secret_key = os.getenv("MAYA_SECRET_KEY", "")
    if not secret_key:
        return
    try:
        _, api_base = _maya_mode_config()
        response = requests.get(
            f"{api_base}/payments/v1/payments/{payment.maya_payment_id}",
            auth=(secret_key, ""), timeout=5,
        )
        response.raise_for_status()
        verified = response.json()
        if not isinstance(verified, dict):
            return
        provider_id = str(verified.get("id", ""))
        provider_status = str(verified.get("paymentStatus") or verified.get("status") or "")
        if provider_id != payment.maya_payment_id:
            return
        if (str(verified.get("requestReferenceNumber", "")) != payment.reference_number or
                str(verified.get("currency", "")).upper() != "PHP" or
                Decimal(str(verified.get("amount", "-1"))) != payment.amount):
            logger.warning("Maya payment reconciliation did not match local payment %s.", payment.pk)
            return
        with transaction.atomic():
            locked = Payment.objects.select_for_update().select_related("schedule").get(pk=payment.pk)
            if locked.status != "pending":
                return
            if provider_status == "PAYMENT_SUCCESS" and verified.get("isPaid") is True:
                mark_payment_paid(locked, provider_payment_id=provider_id)
            elif provider_status in ("PAYMENT_FAILED", "PAYMENT_EXPIRED", "PAYMENT_CANCELLED"):
                locked.status = {"PAYMENT_FAILED": "failed", "PAYMENT_EXPIRED": "expired",
                                 "PAYMENT_CANCELLED": "cancelled"}[provider_status]
                locked.save(update_fields=("status", "updated_at"))
    except (requests.RequestException, ValueError, TypeError, KeyError, IntegrityError) as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        logger.warning("Maya payment reconciliation failed for payment %s: status=%s", payment.pk, status_code)


def _xendit_request(method, path):
    _, api_base, secret_key = _xendit_config()
    headers = {"Accept": "application/json"}
    if path.startswith("/v3/payments/"):
        headers["api-version"] = "2024-11-11"
    response = requests.request(method, f"{api_base}{path}", auth=(secret_key, ""),
                                headers=headers, timeout=8)
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise ValueError("Xendit returned a malformed response.")
    return payload


def _xendit_session_matches(payment, session):
    try:
        return (
            str(session.get("payment_session_id", "")) == payment.xendit_session_id and
            str(session.get("reference_id", "")) == payment.reference_number and
            str(session.get("currency", "")).upper() == "PHP" and
            str(session.get("country", "")).upper() == "PH" and
            Decimal(str(session.get("amount", "-1"))) == payment.amount
        )
    except (InvalidOperation, TypeError, ValueError):
        return False


def _xendit_payment_matches(payment, session, provider_payment):
    try:
        payment_id = str(provider_payment.get("payment_id", ""))
        return (
            payment_id == str(session.get("payment_id", "")) and
            str(provider_payment.get("reference_id", "")) == payment.reference_number and
            str(provider_payment.get("currency", "")).upper() == "PHP" and
            Decimal(str(provider_payment.get("request_amount", "-1"))) == payment.amount and
            str(provider_payment.get("status", "")).upper() == "SUCCEEDED"
        )
    except (InvalidOperation, TypeError, ValueError):
        return False


def _refresh_xendit_payment(payment):
    """Reconcile a return from checkout using authenticated Xendit reads."""
    if payment.method != "xendit" or payment.status != "pending" or not payment.xendit_session_id:
        return
    try:
        session = _xendit_request("GET", f"/sessions/{payment.xendit_session_id}")
        if not _xendit_session_matches(payment, session):
            logger.warning("Xendit session did not match local payment %s.", payment.pk)
            return
        session_status = str(session.get("status", "")).upper()
        if session_status in ("EXPIRED", "CANCELED"):
            with transaction.atomic():
                locked = Payment.objects.select_for_update().get(pk=payment.pk)
                if locked.status == "pending":
                    locked.status = "expired" if session_status == "EXPIRED" else "cancelled"
                    locked.save(update_fields=("status", "updated_at"))
            return
        provider_id = session.get("payment_id")
        if session_status != "COMPLETED" or not isinstance(provider_id, str) or not provider_id:
            return
        provider_payment = _xendit_request("GET", f"/v3/payments/{provider_id}")
        if not _xendit_payment_matches(payment, session, provider_payment):
            logger.warning("Xendit payment did not match local payment %s.", payment.pk)
            return
        with transaction.atomic():
            locked = Payment.objects.select_for_update().get(pk=payment.pk)
            if locked.status == "pending":
                mark_payment_paid(locked, provider_payment_id=provider_id)
    except (requests.RequestException, ValueError, TypeError, KeyError, IntegrityError) as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        logger.warning("Xendit payment reconciliation failed for payment %s: status=%s", payment.pk, status_code)


def _payment_context(request):
    # An approved booking must always expose its move-in payment. Backfill any
    # record that is missing one (for example, approval raced an older deploy).
    missing = Booking.objects.filter(
        seeker=request.user,
        status="approved",
        rental_total_amount__gt=0,
        payment_schedules__isnull=True,
    )
    for booking in missing:
        create_move_in_payment(booking)
    schedules = PaymentSchedule.objects.filter(booking__seeker=request.user).select_related(
        "booking__accommodation", "booking__room"
    )
    refresh_overdue_schedules(schedules)
    schedules = schedules.order_by("due_date", "id")
    return schedules


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def tenant_payments(request):
    if request.user.role != "seeker":
        return Response({"error": "Seeker account required."}, status=403)
    cancel_unpaid_post_move_in_bookings(queryset=Booking.objects.filter(seeker=request.user, status="approved"))
    schedules = _payment_context(request)
    bookings = []
    seen_bookings = set()
    schedules_by_booking = {}
    for row in schedules:
        schedules_by_booking.setdefault(row.booking_id, []).append(row)
    for schedule in schedules:
        booking = schedule.booking
        if booking.id in seen_bookings:
            # Legacy paid-history rows may leave an extra schedule attached.
            continue
        seen_bookings.add(booking.id)
        payment_status = booking_payment_status(
            booking, schedules_by_booking[booking.id]
        )
        auto_cancelled = booking.cancellation_reason == "unpaid_post_move_in"
        if auto_cancelled:
            payment_status = "cancelled_unpaid"
        cancellation_deadline = booking.move_in + timedelta(days=UNPAID_POST_MOVE_IN_GRACE_DAYS)
        bookings.append({
            "id": booking.id,
            "property_id": booking.accommodation_id,
            "property": booking.accommodation.name,
            "room": booking.room.label if booking.room_id else None,
            "rental_total": str(booking.rental_total_amount),
            "currency": booking.currency,
            "payment_status": payment_status,
            "amount_due": str(schedule.amount_due),
            "due_date": schedule.due_date.isoformat(),
            "move_in": booking.move_in.isoformat(),
            "auto_cancel_deadline": cancellation_deadline.isoformat(),
            "auto_cancelled_unpaid": auto_cancelled,
            "can_pay": (
                booking.status == "approved"
                and payment_status != "paid"
                and timezone.localdate() <= booking.move_in
            ),
            "status": booking.status,
        })
    payments = Payment.objects.filter(tenant=request.user).select_related("booking__accommodation", "schedule", "tenant").prefetch_related("receipt").order_by("-created_at")
    if request.query_params.get("refresh_online") == "1":
        for payment in payments.filter(method="xendit", status="pending").exclude(xendit_session_id="")[:5]:
            _refresh_xendit_payment(payment)
        for payment in payments.filter(method="maya", status="pending").exclude(maya_payment_id="")[:5]:
            _refresh_maya_payment(payment)
        payments = Payment.objects.filter(tenant=request.user).select_related(
            "booking__accommodation", "schedule", "tenant"
        ).prefetch_related("receipt").order_by("-created_at")
    elif request.query_params.get("refresh_maya") == "1":
        pending_maya = payments.filter(method="maya", status="pending").exclude(maya_payment_id="")[:5]
        for payment in pending_maya:
            _refresh_maya_payment(payment)
        payments = Payment.objects.filter(tenant=request.user).select_related(
            "booking__accommodation", "schedule", "tenant"
        ).prefetch_related("receipt").order_by("-created_at")
    xendit_verification_pending = payments.filter(method="xendit", status="pending").exists()
    response = Response({"bookings": bookings, "payments": [_payment_data(p) for p in payments],
                         "xendit_verification_pending": xendit_verification_pending})
    # Payment state changes on approval/webhook; never let the browser reuse a
    # stale list that was cached before the booking was approved.
    response["Cache-Control"] = "no-store"
    return response


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_payment(request, booking_id, method):
    if request.user.role != "seeker" or method not in ("cash", "xendit"):
        return Response({"error": "A seeker account and supported payment method are required."}, status=403)
    cancel_unpaid_post_move_in_bookings(
        queryset=Booking.objects.filter(pk=booking_id, seeker=request.user, status="approved")
    )
    with transaction.atomic():
        booking = Booking.objects.select_for_update().select_related("accommodation").filter(
            pk=booking_id, seeker=request.user, status="approved"
        ).first()
        if not booking:
            cancelled = Booking.objects.filter(
                pk=booking_id, seeker=request.user, cancellation_reason="unpaid_post_move_in"
            ).exists()
            if cancelled:
                return Response({"error": "This booking was canceled because full rent was not paid by the post-move-in grace deadline."}, status=409)
            return Response({"error": "Approved booking not found."}, status=404)
        today = timezone.localdate()
        if today > booking.move_in + timedelta(days=UNPAID_POST_MOVE_IN_GRACE_DAYS):
            return Response({"error": "This booking was canceled because full rent was not paid by the post-move-in grace deadline."}, status=409)
        if today > booking.move_in and method != "cash":
            return Response({
                "error": "Payment overdue. Please settle this payment with the property owner."
            }, status=409)
        schedule = create_move_in_payment(booking)
        refresh_overdue_schedules(PaymentSchedule.objects.filter(pk=schedule.pk))
        schedule.refresh_from_db(fields=("status",))
        if (
            today > booking.move_in
            and method == "cash"
            and payment_due_status(schedule, today=today) != "overdue"
        ):
            return Response({"error": "This payment is not overdue."}, status=409)
        if schedule.status == "paid" or Payment.objects.filter(booking=booking, status="paid").exists():
            return Response({"error": "This booking is already paid."}, status=409)
        if schedule.status not in ("pending", "overdue"):
            return Response({"error": "This move-in payment is not payable."}, status=409)
        # Superseded installment checkouts must not block the full-rent payment.
        Payment.objects.filter(schedule=schedule, status="pending").exclude(
            amount=schedule.amount_due
        ).update(status="expired")
        existing = Payment.objects.filter(schedule=schedule, status="pending").first()
        if existing and existing.method == method:
            if method == "xendit" and existing.expires_at and existing.expires_at <= timezone.now():
                existing.status = "expired"
                existing.save(update_fields=("status", "updated_at"))
                existing = None
            else:
                result = {
                    "payment": _payment_data(existing),
                    "checkout_url": existing.checkout_url or None,
                    "message": "A payment of this method is already pending.",
                }
                if method == "xendit":
                    result["checkout_id"] = existing.xendit_session_id
                return Response(result)
        if existing:
            return Response({"error": f"A {existing.method} payment is already pending. Cancel or resolve it before choosing another method."}, status=409)
        reference = f"STB-{secrets.token_hex(12).upper()}"
        idem = f"staybnb-booking-{booking.pk}-{method}-{secrets.token_hex(8)}"
        try:
            with transaction.atomic():
                payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=request.user,
                    amount=schedule.amount_due, method=method, reference_number=reference, idempotency_key=idem)
        except IntegrityError:
            return Response({"error": "A payment is already pending for this move-in payment."}, status=409)
    if method == "cash":
        return Response({"payment": _payment_data(payment), "message": "Pending cash payment created. Pay the owner or authorized staff in person."}, status=201)
    try:
        mode, api_base, secret_key = _xendit_config()
    except ValueError as exc:
        payment.status = "failed"
        payment.save(update_fields=("status", "updated_at"))
        return Response({"error": str(exc)}, status=503)
    return_base_url = (os.getenv("XENDIT_RETURN_BASE_URL", "").strip().rstrip("/") or
                       os.getenv("WEBHOOK_BASE_URL", "").strip().rstrip("/"))
    session_payload = {
        "reference_id": reference,
        "session_type": "PAY",
        "mode": "PAYMENT_LINK",
        "amount": float(payment.amount),
        "currency": "PHP",
        "country": "PH",
        "locale": "en",
        "description": f"{booking.accommodation.name} move-in rent",
        "metadata": {"staybnb_payment_id": str(payment.pk), "booking_id": str(booking.pk)},
    }
    # Return through the public Django origin, then redirect the browser to the
    # configured frontend. The return URL only refreshes verified state; it
    # never marks the payment as paid.
    if return_base_url.startswith("https://"):
        return_url = f"{return_base_url}/api/payments/xendit/return/"
        session_payload["success_return_url"] = return_url
        session_payload["cancel_return_url"] = return_url
    try:
        response = requests.post(f"{api_base}/sessions", auth=(secret_key, ""), timeout=20,
                                 json=session_payload)
        response.raise_for_status()
        result = response.json()
        session_id = result["payment_session_id"]
        checkout_url = result["payment_link_url"]
        if not isinstance(session_id, str) or not session_id or not isinstance(checkout_url, str) or not checkout_url.startswith("https://"):
            raise ValueError("Invalid Payment Session response.")
        payment.xendit_session_id = session_id
        payment.checkout_url = checkout_url
        payment.expires_at = parse_datetime(result.get("expires_at", "")) or timezone.now() + timedelta(minutes=30)
        payment.save(update_fields=("xendit_session_id", "checkout_url", "expires_at", "updated_at"))
    except (requests.RequestException, KeyError, ValueError, TypeError) as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        error_code, validation_paths = _xendit_error_metadata(getattr(exc, "response", None))
        logger.warning(
            "Xendit checkout failed for payment %s (booking %s): mode=%s status=%s error_code=%s validation_paths=%s",
            payment.pk, booking.pk, mode, status_code, error_code, validation_paths,
        )
        payment.status = "failed"
        payment.save(update_fields=("status", "updated_at"))
        return Response({"error": _xendit_error_message(status_code)}, status=502)
    except Exception:
        logger.warning("Xendit checkout response was invalid for payment %s (booking %s).", payment.pk, booking.pk)
        payment.status = "failed"
        payment.save(update_fields=("status", "updated_at"))
        return Response({"error": "Xendit returned an invalid checkout response. Please try again or choose cash."}, status=502)
    return Response({
        "payment": _payment_data(payment),
        "checkout_id": payment.xendit_session_id,
        "checkout_url": payment.checkout_url,
    }, status=201)


def xendit_return(request):
    """Return the browser to the seeker's Rental payments dashboard tab."""
    app_base_url = os.getenv("APP_BASE_URL", os.getenv(
        "FRONTEND_BASE_URL", "http://localhost:5173"
    )).strip().rstrip("/")
    return HttpResponseRedirect(
        f"{app_base_url}/my-staybnb?tab=payments&payment=return"
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def confirm_cash_payment(request, payment_id):
    payment = Payment.objects.select_related("booking__accommodation", "schedule").filter(pk=payment_id, method="cash").first()
    if not payment:
        return Response({"error": "Cash payment not found."}, status=404)
    if request.user.role not in ("owner", "staff") or not _can_manage(
        request.user, payment.booking.accommodation, "confirm_payments"
    ):
        return Response({"error": "You are not authorized to confirm cash for this property."}, status=403)
    cancel_unpaid_post_move_in_bookings(
        queryset=Booking.objects.filter(pk=payment.booking_id, status="approved")
    )
    payment.booking.refresh_from_db(fields=("status",))
    today = timezone.localdate()
    deadline = payment.booking.move_in + timedelta(days=UNPAID_POST_MOVE_IN_GRACE_DAYS)
    if payment.booking.status != "approved" or today > deadline:
        return Response({"error": "Offline rent can be confirmed only while the booking is active and within its post-move-in grace period."}, status=409)
    if not isinstance(request.data, dict):
        return Response({"error": "A JSON object is required."}, status=400)
    raw_amount = request.data.get("amount_received")
    raw_payment_date = request.data.get("payment_date")
    if raw_amount in (None, "") or not raw_payment_date:
        return Response({
            "error": "Enter the actual amount received and the payment date."
        }, status=400)
    try:
        amount_received = Decimal(str(raw_amount))
    except (InvalidOperation, TypeError, ValueError):
        return Response({"error": "Enter a valid amount received."}, status=400)
    if not amount_received.is_finite() or amount_received <= 0:
        return Response({"error": "Enter a valid amount received."}, status=400)
    try:
        payment_date = date.fromisoformat(str(raw_payment_date))
    except (TypeError, ValueError):
        return Response({"error": "Enter a valid payment date."}, status=400)
    if payment_date > timezone.localdate():
        return Response({"error": "Payment date cannot be in the future."}, status=400)
    if payment_date > deadline:
        return Response({"error": "Payment must have been received by the post-move-in grace deadline."}, status=409)
    paid_at = timezone.make_aware(
        datetime.combine(payment_date, datetime_time.min),
        timezone.get_current_timezone(),
    )
    try:
        payment = mark_payment_paid(
            payment,
            verified_by=request.user,
            paid_at=paid_at,
            amount_received=amount_received,
        )
    except ValueError as exc:
        return Response({"error": str(exc)}, status=409)
    return Response({"payment": _payment_data(payment)})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def payment_detail(request, payment_id):
    payment = Payment.objects.select_related("booking__accommodation", "schedule", "tenant").prefetch_related("receipt").filter(pk=payment_id).first()
    if not payment:
        return Response({"error": "Payment not found."}, status=404)
    if not _payment_access(request.user, payment):
        return Response({"error": "You cannot access this payment."}, status=403)
    return Response(_payment_data(payment))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def cancel_online_payment(request, payment_id):
    payment = Payment.objects.filter(pk=payment_id, tenant=request.user,
        method__in=("maya", "xendit"), status="pending").first()
    if not payment:
        return Response({"error": "Pending online payment not found."}, status=404)
    try:
        if payment.method == "xendit":
            if not payment.xendit_session_id:
                return Response({"error": "Xendit checkout has not finished setup."}, status=409)
            _, api_base, secret_key = _xendit_config()
            response = requests.post(f"{api_base}/sessions/{payment.xendit_session_id}/cancel",
                                     auth=(secret_key, ""), timeout=20)
        else:
            if not payment.maya_payment_id:
                return Response({"error": "Historical Maya checkout has no provider reference."}, status=409)
            key = os.getenv("MAYA_SECRET_KEY", "")
            if not key:
                return Response({"error": "Historical Maya checkout cancellation is not configured."}, status=503)
            _, api_base = _maya_mode_config()
            response = requests.post(f"{api_base}/payments/v1/payments/{payment.maya_payment_id}/cancel",
                                     auth=(key, ""), timeout=20)
        response.raise_for_status()
    except (requests.RequestException, ValueError):
        return Response({"error": "The online provider could not confirm cancellation. Check payment status before retrying."}, status=502)
    with transaction.atomic():
        payment = Payment.objects.select_for_update().get(pk=payment_id)
        if payment.status != "pending":
            return Response({"error": "Payment status changed while the checkout was expiring."}, status=409)
        payment.status = "cancelled"
        payment.save(update_fields=("status", "updated_at"))
    return Response({"ok": True, "payment": _payment_data(payment)})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def payment_receipt(request, payment_id):
    payment = Payment.objects.select_related("booking__accommodation", "tenant", "schedule", "verified_by").prefetch_related("receipt").filter(pk=payment_id).first()
    if not payment or not _payment_access(request.user, payment):
        return Response({"error": "Receipt not found."}, status=404)
    if payment.status != "paid" or not hasattr(payment, "receipt"):
        return Response({"error": "A receipt is available only after successful payment."}, status=404)
    receipt = {"brand": "Staybnb", "receipt_number": payment.receipt.receipt_number,
        "tenant": payment.tenant.name, "accommodation": payment.booking.accommodation.name,
        "booking_reference": f"STB-BOOKING-{payment.booking_id}", "payment_reference": payment.reference_number,
        "due_date": payment.schedule.due_date, "amount": str(payment.amount), "currency": "PHP",
        "method": payment.method, "payment_date": payment.paid_at, "verified_by": payment.verified_by.name if payment.verified_by_id else None,
        "status": payment.status}
    if request.query_params.get("download") == "1":
        rows = "".join(f"<tr><th>{escape(str(label))}</th><td>{escape(str(value or '—'))}</td></tr>" for label, value in receipt.items())
        html = f"<!doctype html><meta charset='utf-8'><title>Staybnb receipt</title><style>body{{font:16px Arial,sans-serif;max-width:720px;margin:40px auto;color:#24352a}}h1{{color:#24583a}}table{{width:100%;border-collapse:collapse}}th,td{{text-align:left;padding:12px;border-bottom:1px solid #ddd}}th{{width:42%}}@media print{{button{{display:none}}}}</style><h1>Staybnb</h1><h2>Payment receipt</h2><table>{rows}</table><button onclick='window.print()'>Print receipt</button>"
        response = HttpResponse(html, content_type="text/html; charset=utf-8")
        response["Content-Disposition"] = f"attachment; filename={payment.receipt.receipt_number}.html"
        return response
    return Response(receipt)


def _team_payments(user):
    qs = Payment.objects.select_related("booking__accommodation", "booking__room", "tenant", "schedule", "verified_by").prefetch_related("receipt")
    if user.role == "admin":
        return qs
    if user.role == "owner":
        return qs.filter(booking__accommodation__owner=user)
    if user.role == "staff":
        assigned = StaffAssignment.objects.filter(staff=user).values_list("accommodation_id", flat=True)
        return qs.filter(booking__accommodation_id__in=assigned)
    return qs.none()


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def team_payment_dashboard(request):
    if request.user.role not in ("owner", "staff"):
        return Response({"error": "Property team account required."}, status=403)
    cancel_unpaid_post_move_in_bookings()
    qs = _team_payments(request.user)
    payments = list(qs.order_by("-created_at")[:200])
    from .views import scoped_accommodations
    property_scope = scoped_accommodations(request.user)
    schedules = PaymentSchedule.objects.filter(booking__accommodation__in=property_scope)
    refresh_overdue_schedules(schedules)
    today = timezone.localdate()
    outstanding_schedules = schedules.exclude(status="paid").exclude(
        payments__status="paid"
    )
    paid = qs.filter(status="paid")
    collected = paid.aggregate(total=Sum("amount"), cash=Sum("amount", filter=Q(method="cash")),
                               online=Sum("amount", filter=Q(method__in=("maya", "xendit", "legacy_online"))))
    monthly = paid.filter(paid_at__year=today.year, paid_at__month=today.month).aggregate(total=Sum("amount"))
    pending = qs.filter(status="pending")
    pending_amount = pending.aggregate(total=Sum("amount"))["total"]
    overdue_schedules = outstanding_schedules.filter(due_date__lt=today)
    overdue_amount = overdue_schedules.aggregate(total=Sum("amount_due"))["total"]
    overdue_payments = qs.filter(
        schedule_id__in=overdue_schedules.values("id")
    ).exclude(status="paid")
    return Response({
        "totals": {
            "collected": str(collected["total"] or Decimal("0")),
            "cash_collected": str(collected["cash"] or Decimal("0")),
            "online_collected": str(collected["online"] or Decimal("0")),
            "monthly_revenue": str(monthly["total"] or Decimal("0")),
            "pending_amount": str(pending_amount or Decimal("0")),
            "pending_count": pending.count(),
            "pending_cash": pending.filter(method="cash").count(),
            "overdue_amount": str(overdue_amount or Decimal("0")),
            "overdue": overdue_schedules.count(),
            "failed": qs.filter(status="failed").count(),
            "refunded": qs.filter(status="refunded").count(),
        },
        "counts": {
            "all": qs.count(),
            "paid": paid.count(),
            "pending": pending.count(),
            "overdue": overdue_payments.count(),
            "failed": qs.filter(status="failed").count(),
            "refunded": qs.filter(status="refunded").count(),
            "expired": qs.filter(status="expired").count(),
        },
        "properties": list(property_scope.order_by("name").values("id", "name")),
        "upcoming": list(outstanding_schedules.filter(due_date__gte=today, due_date__lte=today+timedelta(days=30)).select_related("booking__seeker", "booking__accommodation").order_by("due_date").values("id", "booking__seeker__name", "booking__accommodation__name", "due_date", "amount_due")[:100]),
        "overdue_schedules": list(overdue_schedules.select_related(
            "booking__seeker", "booking__accommodation", "booking__room"
        ).order_by("due_date").values(
            "id", "booking_id", "booking__seeker__name",
            "booking__accommodation__name", "booking__room__label",
            "due_date", "amount_due",
        )[:100]),
        "payments": [_payment_data(p) | {
            "can_confirm": p.method == "cash" and p.status == "pending" and (
                request.user.role == "admin" or _can_manage(request.user, p.booking.accommodation, "confirm_payments")
            ) and payment_due_status(p.schedule) != "paid"
        } for p in payments],
    })


@csrf_exempt
def maya_webhook(request):
    if request.method != "POST":
        return JsonResponse({"error": "POST required."}, status=405)
    try:
        payload = json.loads(request.body)
    except (ValueError, TypeError):
        return JsonResponse({"error": "Invalid webhook payload."}, status=400)
    if not isinstance(payload, dict) or not _verify_maya_signature(
        payload,
        request.headers.get("X-Maya-Webhook-Signature", ""),
        request.headers.get("X-Maya-Webhook-Timestamp", ""),
    ):
        return JsonResponse({"error": "Invalid webhook signature."}, status=400)
    try:
        provider_id = payload["id"]
        provider_status = str(payload.get("paymentStatus") or payload.get("status") or "")
        if not isinstance(provider_id, str) or not provider_id.strip() or not provider_status:
            raise KeyError("paymentStatus")
        event_id = f"maya:{provider_id}:{provider_status}"
    except (KeyError, TypeError):
        return JsonResponse({"error": "Invalid webhook payload."}, status=400)
    try:
        event_row, created = PaymentWebhookEvent.objects.get_or_create(event_id=event_id,
            defaults={"event_type": provider_status, "payload_sha256": hashlib.sha256(request.body).hexdigest()})
    except IntegrityError:
        event_row = PaymentWebhookEvent.objects.get(event_id=event_id)
        created = False
    if not created and event_row.processing_status == "processed":
        return JsonResponse({"ok": True, "duplicate": True})
    with transaction.atomic():
        event_row = PaymentWebhookEvent.objects.select_for_update().get(pk=event_row.pk)
        if event_row.processing_status == "processed":
            return JsonResponse({"ok": True, "duplicate": True})

        if provider_status not in ("PAYMENT_SUCCESS", "PAYMENT_FAILED", "PAYMENT_EXPIRED", "PAYMENT_CANCELLED"):
            event_row.processing_status = "processed"
            event_row.processed_at = timezone.now()
            event_row.save(update_fields=("processing_status", "processed_at"))
            return JsonResponse({"ok": True, "ignored": True})

        def reject_event(reason):
            event_row.processing_status = "failed"
            event_row.error_message = reason
            event_row.save(update_fields=("processing_status", "error_message"))
            logger.warning("Maya webhook event %s was recorded but not applied: %s", event_id, reason)
            return JsonResponse({"ok": True, "recorded": True})

        provider_reference = payload.get("requestReferenceNumber")
        if not isinstance(provider_reference, str) or not provider_reference:
            return reject_event("Missing request reference.")
        if str(payload.get("currency", "")).upper() != "PHP":
            return reject_event("Currency mismatch.")
        try:
            amount = Decimal(str(payload["amount"]))
        except (KeyError, InvalidOperation, TypeError, ValueError):
            return reject_event("Invalid payment amount.")
        if not amount.is_finite() or amount <= 0:
            return reject_event("Invalid payment amount.")
        if provider_status == "PAYMENT_SUCCESS" and payload.get("isPaid") is not True:
            return reject_event("Successful event is not marked paid.")

        payment = Payment.objects.select_for_update().select_related("schedule").filter(
            method="maya", reference_number=provider_reference
        ).first()
        if not payment:
            return reject_event("No matching payment.")
        if payment.maya_payment_id and payment.maya_payment_id != provider_id:
            return reject_event("Payment ID mismatch.")
        if amount != payment.amount:
            return reject_event("Payment amount mismatch.")

        if payment.status == "pending":
            if provider_status == "PAYMENT_SUCCESS":
                mark_payment_paid(payment, provider_payment_id=provider_id)
            else:
                payment.maya_payment_id = provider_id
                payment.status = {
                    "PAYMENT_FAILED": "failed",
                    "PAYMENT_EXPIRED": "expired",
                    "PAYMENT_CANCELLED": "cancelled",
                }[provider_status]
                payment.save(update_fields=("maya_payment_id", "status", "updated_at"))

        event_row.processing_status = "processed"
        event_row.processed_at = timezone.now()
        event_row.error_message = ""
        event_row.save(update_fields=("processing_status", "processed_at", "error_message"))
    return JsonResponse({"ok": True})


@csrf_exempt
def xendit_webhook(request):
    """Verify Xendit callback token and reconcile Payment Session events."""
    if request.method != "POST":
        return JsonResponse({"error": "POST required."}, status=405)
    if not os.getenv("XENDIT_WEBHOOK_TOKEN", "").strip():
        return JsonResponse({"error": "Webhook verification is not configured."}, status=503)
    if not _xendit_callback_valid(request):
        return JsonResponse({"error": "Invalid webhook token."}, status=401)
    try:
        payload = json.loads(request.body)
    except (ValueError, TypeError):
        return JsonResponse({"error": "Invalid webhook payload."}, status=400)
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), dict):
        return JsonResponse({"error": "Invalid webhook payload."}, status=400)

    event_type = str(payload.get("event", ""))
    data = payload["data"]
    # Xendit Payment Session webhook payloads use `payment_session_id` in the
    # current schema; some Dashboard test/example payloads use `id` instead.
    session_id = data.get("payment_session_id") or data.get("id")
    if not isinstance(session_id, str) or not session_id:
        return JsonResponse({"error": "Missing payment session reference."}, status=400)
    webhook_id = request.headers.get("webhook-id", "").strip()
    event_id = f"xendit:{webhook_id}" if webhook_id else f"xendit:{event_type}:{session_id}"
    if len(event_id) > 120:
        event_id = f"xendit:{hashlib.sha256(event_id.encode()).hexdigest()}"
    try:
        event_row, created = PaymentWebhookEvent.objects.get_or_create(
            event_id=event_id,
            defaults={"event_type": event_type or "unknown",
                      "payload_sha256": hashlib.sha256(request.body).hexdigest()},
        )
    except IntegrityError:
        event_row = PaymentWebhookEvent.objects.get(event_id=event_id)
        created = False
    if not created and event_row.processing_status == "processed":
        return JsonResponse({"ok": True, "duplicate": True})

    with transaction.atomic():
        event_row = PaymentWebhookEvent.objects.select_for_update().get(pk=event_row.pk)
        if event_row.processing_status == "processed":
            return JsonResponse({"ok": True, "duplicate": True})

        def reject_event(reason):
            event_row.processing_status = "failed"
            event_row.error_message = reason[:300]
            event_row.save(update_fields=("processing_status", "error_message"))
            logger.warning("Xendit webhook event %s was recorded but not applied: %s", event_id, reason)
            return JsonResponse({"ok": True, "recorded": True})

        if event_type not in ("payment_session.completed", "payment_session.expired"):
            event_row.processing_status = "processed"
            event_row.processed_at = timezone.now()
            event_row.save(update_fields=("processing_status", "processed_at"))
            return JsonResponse({"ok": True, "ignored": True})
        payment = Payment.objects.select_for_update().filter(
            method="xendit", xendit_session_id=session_id
        ).first()
        if not payment:
            # Dashboard test deliveries use generic sample IDs rather than an
            # actual Staybnb session. Acknowledge them without touching records.
            event_row.processing_status = "processed"
            event_row.processed_at = timezone.now()
            event_row.error_message = "No matching Staybnb Xendit payment."
            event_row.save(update_fields=("processing_status", "processed_at", "error_message"))
            return JsonResponse({"ok": True, "ignored": True})
        try:
            session = _xendit_request("GET", f"/sessions/{session_id}")
        except (requests.RequestException, ValueError, TypeError):
            return JsonResponse({"error": "Could not verify Xendit session yet."}, status=503)
        if not _xendit_session_matches(payment, session):
            return reject_event("Session reference, country, currency, or amount mismatch.")
        provider_status = str(session.get("status", "")).upper()
        if event_type == "payment_session.expired":
            if provider_status != "EXPIRED":
                return reject_event("Session is not expired in Xendit's API.")
            if payment.status == "pending":
                payment.status = "expired"
                payment.save(update_fields=("status", "updated_at"))
        else:
            if provider_status != "COMPLETED":
                return reject_event("Session is not completed in Xendit's API.")
            provider_id = session.get("payment_id")
            if not isinstance(provider_id, str) or not provider_id:
                return reject_event("Completed session has no payment ID.")
            try:
                provider_payment = _xendit_request("GET", f"/v3/payments/{provider_id}")
            except (requests.RequestException, ValueError, TypeError):
                return JsonResponse({"error": "Could not verify Xendit payment yet."}, status=503)
            if not _xendit_payment_matches(payment, session, provider_payment):
                return reject_event("Underlying payment is not successful or did not match the booking payment.")
            if payment.xendit_payment_id and payment.xendit_payment_id != provider_id:
                return reject_event("Xendit payment ID mismatch.")
            if payment.status == "pending":
                mark_payment_paid(payment, provider_payment_id=provider_id)
        event_row.processing_status = "processed"
        event_row.processed_at = timezone.now()
        event_row.error_message = ""
        event_row.save(update_fields=("processing_status", "processed_at", "error_message"))
    return JsonResponse({"ok": True})
