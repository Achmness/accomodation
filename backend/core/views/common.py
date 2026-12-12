import json
import hashlib
import math
import re
import secrets
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.contrib.auth import authenticate, login as auth_login, logout as auth_logout, update_session_auth_hash
from django.core.files.storage import default_storage
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.db.models import Avg, Count, Max, Q, Sum
from django.http import JsonResponse
from django.http.multipartparser import MultiPartParser
from django.middleware.csrf import get_token
from django.utils.dateparse import parse_date
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

from ..models import (
    Accommodation,
    Booking,
    EmailChangeRequest,
    Inquiry,
    PropertyImage,
    PropertyRemovalRequest,
    Room,
    SeekerPreference,
    StaffAssignment,
    StaffPermission,
    User,
)
from ..account_status import account_status_for_user, account_status_message, owner_application_message
from ..auth import verify_legacy_password
from ..demo_accounts import DEMO_ACCOUNTS
from ..permissions import permissions_for
from ..rental import rental_end_date, create_move_in_payment
from ..models import RentalPricing
from ..lifecycle import (
    ACTIVE_BOOKING_STATUSES,
    RESERVED_BOOKING_STATUSES,
    booking_is_fully_paid,
    extension_available,
    payment_deadline,
    payment_state,
    recompute_room_status,
    room_occupancy,
)
from ..uploads import image_size_error
from ..preferences import (
    AMENITY_OPTIONS,
    MINGLANILLA_BARANGAYS,
    MINGLANILLA_LANDMARKS,
    property_amenities,
    property_barangay,
    property_rule_flags,
    parse_custom_tags,
    suitability_for,
)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
GMAIL_DOMAIN_ERROR = "Invalid email domain — Gmail addresses must end in @gmail.com."


def normalize_email(value):
    """Normalize login emails exactly like the registration flow."""
    return str(value or "").strip().lower()


def email_validation_error(value):
    """Return the shared email validation message, or an empty string."""
    email = normalize_email(value)
    if not EMAIL_RE.match(email):
        return "Enter a valid email address."
    domain = email.rsplit("@", 1)[-1]
    if domain.startswith("gmail.") and domain != "gmail.com":
        return GMAIL_DOMAIN_ERROR
    return ""


def email_is_registered(email, exclude_user_id=None):
    """Case-insensitive account lookup shared by registration and admin creation."""
    accounts = User.objects.filter(email__iexact=normalize_email(email))
    if exclude_user_id is not None:
        accounts = accounts.exclude(pk=exclude_user_id)
    return accounts.exists()


SERVICE_AREA_CITY = "Minglanilla"
# Indicative Minglanilla municipal boundary (WGS84), simplified from the
# NAMRIA/PSA-derived dataset published at
# https://github.com/faeldon/philippines-json-maps (source data: CC BY-IGO).
# Keep the same vertices as frontend/src/utils/location.js. These are service-
# area boundaries, not a legally authoritative cadastral survey.
MINGLANILLA_POLYGON = (
    (10.237800763, 123.818069535),
    (10.260678879, 123.816267426),
    (10.274198788, 123.811924536),
    (10.292866471, 123.798387285),
    (10.327767463, 123.777928132),
    (10.327592970, 123.775856229),
    (10.326032111, 123.759693123),
    (10.315549463, 123.759454224),
    (10.308110634, 123.748822813),
    (10.297566629, 123.744650807),
    (10.296726710, 123.734471089),
    (10.281530852, 123.751157848),
    (10.262644812, 123.757528013),
    (10.257322901, 123.768908456),
    (10.230152157, 123.780677003),
    (10.237957548, 123.799206015),
)
MINGLANILLA_CENTER = (10.268, 123.79)
MINGLANILLA_BOUNDS = {
    "minLat": min(point[0] for point in MINGLANILLA_POLYGON),
    "maxLat": max(point[0] for point in MINGLANILLA_POLYGON),
    "minLng": min(point[1] for point in MINGLANILLA_POLYGON),
    "maxLng": max(point[1] for point in MINGLANILLA_POLYGON),
}
SERVICE_AREA_BORDER_TOLERANCE_METERS = 5


def _point_on_segment(lat, lng, a, b):
    dx, dy = b[1] - a[1], b[0] - a[0]
    cross = (lng - a[1]) * dy - (lat - a[0]) * dx
    return (
        abs(cross) <= 1e-10
        and min(a[1], b[1]) - 1e-10 <= lng <= max(a[1], b[1]) + 1e-10
        and min(a[0], b[0]) - 1e-10 <= lat <= max(a[0], b[0]) + 1e-10
    )


def point_in_minglanilla(lat, lng):
    """Return whether WGS84 coordinates lie in the Minglanilla polygon."""
    inside = False
    count = len(MINGLANILLA_POLYGON)
    for index in range(count):
        a = MINGLANILLA_POLYGON[index - 1]
        b = MINGLANILLA_POLYGON[index]
        if _point_on_segment(lat, lng, a, b):
            return True
        if (a[0] > lat) != (b[0] > lat):
            crossing_lng = (b[1] - a[1]) * (lat - a[0]) / (b[0] - a[0]) + a[1]
            if lng < crossing_lng:
                inside = not inside
    return inside


def _distance_to_minglanilla_boundary_meters(lat, lng):
    """Equirectangular distance to the nearest polygon segment, locally."""
    cos_lat = math.cos(math.radians(lat))
    point = (lng * 111320 * cos_lat, lat * 110540)
    nearest_distance = float("inf")
    for index, a in enumerate(MINGLANILLA_POLYGON):
        b = MINGLANILLA_POLYGON[(index + 1) % len(MINGLANILLA_POLYGON)]
        start = (a[1] * 111320 * cos_lat, a[0] * 110540)
        end = (b[1] * 111320 * cos_lat, b[0] * 110540)
        dx, dy = end[0] - start[0], end[1] - start[1]
        length_squared = dx * dx + dy * dy
        fraction = 0 if not length_squared else max(0, min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length_squared))
        nearest_x, nearest_y = start[0] + fraction * dx, start[1] + fraction * dy
        nearest_distance = min(nearest_distance, ((point[0] - nearest_x) ** 2 + (point[1] - nearest_y) ** 2) ** 0.5)
    return nearest_distance


def snap_to_minglanilla(lat, lng):
    """Snap an outside point to the nearest polygon edge, just inside it."""
    reference_lat = MINGLANILLA_CENTER[0]
    meters_per_lng = 111320 * math.cos(math.radians(reference_lat))

    def to_meters(point_lat, point_lng):
        return (
            (point_lng - MINGLANILLA_CENTER[1]) * meters_per_lng,
            (point_lat - reference_lat) * 110540,
        )

    point = to_meters(lat, lng)
    nearest = None
    nearest_distance_squared = float("inf")
    for index, vertex in enumerate(MINGLANILLA_POLYGON):
        a = to_meters(*vertex)
        b = to_meters(*MINGLANILLA_POLYGON[(index + 1) % len(MINGLANILLA_POLYGON)])
        dx, dy = b[0] - a[0], b[1] - a[1]
        length_squared = dx * dx + dy * dy
        fraction = 0 if not length_squared else max(
            0, min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length_squared)
        )
        candidate = (a[0] + fraction * dx, a[1] + fraction * dy)
        distance_squared = (point[0] - candidate[0]) ** 2 + (point[1] - candidate[1]) ** 2
        if distance_squared < nearest_distance_squared:
            nearest_distance_squared = distance_squared
            nearest = (candidate, dx, dy, math.hypot(dx, dy))

    if nearest and nearest[3]:
        boundary_point, dx, dy, length = nearest
        normals = ((-dy / length, dx / length), (dy / length, -dx / length))
        for offset in (0.5, 1, 2, 5, 10):
            for normal_x, normal_y in normals:
                snapped_x = boundary_point[0] + normal_x * offset
                snapped_y = boundary_point[1] + normal_y * offset
                snapped_lat = reference_lat + snapped_y / 110540
                snapped_lng = MINGLANILLA_CENTER[1] + snapped_x / meters_per_lng
                if point_in_minglanilla(snapped_lat, snapped_lng):
                    return snapped_lat, snapped_lng
    return MINGLANILLA_CENTER
# Boarding houses and dormitories sell individual slots inside a shared room.
# Apartment units and whole houses remain exclusive: one approved booking
# reserves the entire space.
CAPACITY_BASED_ROOM_TYPES = ("Boarding house", "Dormitory")


def json_body(request):
    try:
        body = json.loads(request.body or b"{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None
    return body if isinstance(body, dict) else None


def multipart_parts(request):
    if request.method == "POST":
        return request.POST, request.FILES
    if not hasattr(request, "_staybnb_multipart_parts"):
        request._staybnb_multipart_parts = MultiPartParser(
            request.META, request, request.upload_handlers
        ).parse()
    return request._staybnb_multipart_parts


def request_data(request):
    if request.content_type and request.content_type.startswith("multipart/form-data"):
        post, _files = multipart_parts(request)
        data = post.dict()
        for key in ("featured",):
            if key in data:
                data[key] = data[key].lower() in ("1", "true", "yes", "on")
        return data
    return json_body(request)


def error(message, status=400):
    return JsonResponse({"error": message}, status=status)


def staff_permissions_for(user):
    """Effective, cross-property summary of a staff member's permissions.

    Accommodation viewing is always available to assigned staff. Booking
    requests and cash payments are enabled when the staff member holds the
    corresponding permission on at least one assigned property.
    """
    if not user or not user.is_authenticated or user.role != "staff":
        return None
    codes = set(
        StaffPermission.objects.filter(assignment__staff=user).values_list(
            "code", flat=True
        )
    )
    return {
        "accommodations": True,
        "requests": "manage_requests" in codes,
        "payments": "confirm_cash_payments" in codes,
    }


def user_data(user):
    if not user or not user.is_authenticated:
        return None
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "email_verified": user.email_verified,
          "can_login": user.can_login,
          "status": user.status,
        "phone": user.phone,
        "avatar": default_storage.url(user.avatar) if user.avatar else None,
        "role": user.role,
        "account_status": account_status_for_user(user),
        "owner_application_status": user.owner_application_status,
        "owner_rejection_reason": user.owner_rejection_reason,
        "identity_verification_status": user.identity_verification_status,
        "identity_rejection_reason": user.identity_rejection_reason,
        "staff_permissions": staff_permissions_for(user),
    }


def seeker_preference_for(user):
    if not user or not user.is_authenticated or user.role != "seeker":
        return None
    return SeekerPreference.objects.filter(user=user).first()


def preference_data(preference):
    if not preference:
        return None
    return {
        "min_budget": preference.min_budget,
        "max_budget": preference.max_budget,
        "barangay": preference.barangay,
        "accommodation_type": preference.accommodation_type,
        "number_of_occupants": preference.number_of_occupants,
        "planned_stay_months": preference.planned_stay_months,
        "destination_key": preference.destination_key,
        "destination_label": preference.destination_label,
        "destination_lat": preference.destination_lat,
        "destination_lng": preference.destination_lng,
        "amenities": preference.amenities or [],
        "custom_tags": preference.custom_tags or [],
        "wants_visitors_allowed": preference.wants_visitors_allowed,
        "has_pets": preference.has_pets,
        "accepts_curfew": preference.accepts_curfew,
        "updated_at": preference.updated_at.isoformat(),
    }


def preference_options():
    return {
        "barangays": list(MINGLANILLA_BARANGAYS),
        "types": list(Accommodation.TYPES),
        "landmarks": [
            {"key": key, **landmark}
            for key, landmark in MINGLANILLA_LANDMARKS.items()
        ],
        "amenities": [
            {"key": key, "label": option["label"]}
            for key, option in AMENITY_OPTIONS.items()
        ],
    }


def parse_room_inclusions(raw):
    """Normalise room inclusion labels from JSON or a comma-separated string."""
    if isinstance(raw, str):
        value = raw.strip()
        if value.startswith("["):
            try:
                decoded = json.loads(value)
            except (TypeError, ValueError):
                decoded = None
            parts = decoded if isinstance(decoded, list) else value.split(",")
        else:
            parts = value.split(",")
    elif isinstance(raw, (list, tuple)):
        parts = raw
    else:
        return []
    values = []
    for item in parts:
        label = str(item or "").strip()
        if label in Room.INCLUSION_OPTIONS and label not in values:
            values.append(label)
    return values


def _compact_choice(value):
    return re.sub(r"[\s\-_/]+", "", str(value or "").casefold())


def room_choice_key(raw, choices):
    """Accept either the stored choice key or its display label."""
    value = str(raw or "").strip()
    if not value:
        return ""
    compact = _compact_choice(value)
    for key, label in choices:
        if compact in (_compact_choice(key), _compact_choice(label)):
            return key
    return value


def room_body_label(body):
    for key in ("label", "name", "room_number", "room_name"):
        value = str(body.get(key, "") or "").strip()
        if value:
            return value[:40]
    return ""


def room_data(room, occupied_slots=None):
    if occupied_slots is None:
        occupied_slots = room_occupancy(room)
    capacity_based = room.accommodation.type in CAPACITY_BASED_ROOM_TYPES
    has_active_reservation = occupied_slots > 0
    status = room.status
    if status != "maintenance" and not (status == "occupied" and occupied_slots == 0):
        if capacity_based:
            status = "occupied" if occupied_slots >= room.max_occupants else "available"
        else:
            status = "occupied" if has_active_reservation else "available"
    slots_remaining = max(0, room.max_occupants - occupied_slots)
    if status == "maintenance" or (not capacity_based and has_active_reservation):
        slots_remaining = 0
    elif status == "occupied" and occupied_slots == 0:
        slots_remaining = 0
    return {"id": room.id, "label": room.label, "room_type": room.room_type,
            "floor": room.floor, "cr_type": room.cr_type,
            "gender_policy": room.gender_policy,
            "electricity_billing": room.electricity_billing,
            "water_billing": room.water_billing,
            "inclusions": list(room.inclusions or []),
            "description": room.description,
            "price": room.price, "max_occupants": room.max_occupants,
            "bedrooms": room.bedrooms, "bathrooms": room.bathrooms,
            "occupied_slots": occupied_slots, "slots_remaining": slots_remaining, "status": status,
            "images": [property_image_data(photo) for photo in room.images.all()]}


def recompute_room_status(room):
    if room.status == "maintenance":
        return room.status
    occupied = room_occupancy(room)
    if room.accommodation.type in CAPACITY_BASED_ROOM_TYPES:
        room.status = "occupied" if occupied >= room.max_occupants else "available"
    else:
        room.status = "occupied" if occupied > 0 else "available"
    room.save(update_fields=["status"])
    return room.status


def booking_request_data(item):
    extension = item.extensions.order_by("-id").first()
    return {
        "id": item.id,
        "accommodation_id": item.accommodation_id,
        "accommodation": item.accommodation.name,
        "accommodation_type": item.accommodation.type,
        "seeker_id": item.seeker_id,
        "seeker": item.seeker.name,
        "email": item.seeker.email,
        "room_id": item.room_id,
        "room": item.room.label if item.room_id else None,
        "room_type": item.room.label if item.room_id else "Entire house" if item.accommodation.type == "House" else "No specific room",
        "move_in": item.move_in.isoformat(),
        "created_at": item.created_at.isoformat(),
        "note": item.note,
        "status": item.status,
        "payment_state": payment_state(item),
        "payment_deadline": payment_deadline(item).isoformat(),
        "approved_at": item.approved_at.isoformat() if item.approved_at else None,
        "confirmed_at": item.confirmed_at.isoformat() if item.confirmed_at else None,
        "activated_at": item.activated_at.isoformat() if item.activated_at else None,
        "expired_at": item.expired_at.isoformat() if item.expired_at else None,
        "checked_out_at": item.checked_out_at.isoformat() if item.checked_out_at else None,
        "checkout_confirmed_by": (
            item.checkout_confirmed_by.name if item.checkout_confirmed_by_id else None
        ),
        "extension": (
            {
                "id": extension.id,
                "requested_months": extension.requested_months,
                "previous_rental_end": extension.previous_rental_end.isoformat(),
                "requested_end": extension.requested_end.isoformat(),
                "amount_due": str(extension.amount_due),
                "status": extension.status,
            }
            if extension
            else None
        ),
        "guest_count": item.guest_count,
        "space_capacity": item.room.max_occupants if item.room_id else item.accommodation.max_occupants,
        "occupied_slots": room_occupancy(item.room) if item.room_id else item.guest_count if item.status in RESERVED_BOOKING_STATUSES else 0,
        "monthly_rent_snapshot": item.monthly_rent_snapshot,
        "rental_period": item.rental_period,
        "rental_duration": item.rental_duration,
        "rental_end": item.rental_end.isoformat() if item.rental_end else None,
        "rental_unit_price_snapshot": str(item.rental_unit_price_snapshot),
        "rental_total_amount": str(item.rental_total_amount),
        "payment_due_date": payment_deadline(item).isoformat(),
        "currency": item.currency,
    }


def inquiry_data(item):
    return {
        "id": item.id,
        "accommodation_id": item.accommodation_id,
        "accommodation": item.accommodation.name,
        "name": item.name,
        "email": item.email,
        "message": item.message,
        "status": item.status,
        "created_at": item.created_at.isoformat(),
    }


def property_image_data(image):
    return {
        "id": image.id,
        "url": default_storage.url(image.image),
        "caption": image.caption,
        "category": image.category,
        "sort_order": image.sort_order,
        "is_cover": image.is_cover,
        "room_id": image.room_id,
    }


def listing_status_data(accommodation):
    """Return the reversible listing lifecycle and its recent audit trail."""
    removals = list(
        accommodation.removal_requests.select_related("reviewed_by")
        .order_by("-submitted_at", "-id")[:10]
    )
    reactivations = list(
        accommodation.reactivation_requests.select_related("reviewed_by")
        .order_by("-submitted_at", "-id")[:10]
    )
    pending_reactivation = next(
        (item for item in reactivations if item.status == "pending"), None
    )
    pending_removal = next((item for item in removals if item.status == "pending"), None)
    latest_approved_removal = next(
        (item for item in removals if item.status == "approved"), None
    )

    if pending_reactivation:
        status = "pending_review"
        label = "Pending Review"
        reason = pending_reactivation.note
    elif pending_removal:
        status = "removal_requested"
        label = "Removal Requested"
        reason = pending_removal.explanation or dict(
            PropertyRemovalRequest.REASON_CHOICES
        ).get(pending_removal.reason, pending_removal.reason)
    elif accommodation.listing_state == "temporarily_unlisted":
        status = "unlisted_removed"
        label = "Unlisted / Removed"
        reason = (
            latest_approved_removal.explanation
            if latest_approved_removal and latest_approved_removal.explanation
            else (
                dict(PropertyRemovalRequest.REASON_CHOICES).get(
                    latest_approved_removal.reason, latest_approved_removal.reason
                )
                if latest_approved_removal
                else "Temporarily unlisted by Admin."
            )
        )
    else:
        status = "listed"
        label = "Listed"
        reason = ""

    history = []
    for item in sorted(
        [
            *[("removal", row) for row in removals],
            *[("reactivation", row) for row in reactivations],
        ],
        key=lambda pair: pair[1].submitted_at,
        reverse=True,
    )[:10]:
        kind, row = item
        history.append(
            {
                "kind": kind,
                "status": row.status,
                "reason": (
                    row.explanation
                    or dict(PropertyRemovalRequest.REASON_CHOICES).get(row.reason, row.reason)
                    if kind == "removal"
                    else row.note
                ),
                "rejection_reason": row.rejection_reason,
                "submitted_at": row.submitted_at.isoformat(),
                "reviewed_at": row.reviewed_at.isoformat() if row.reviewed_at else None,
                "reviewed_by": row.reviewed_by.name if row.reviewed_by_id else None,
            }
        )
    return {
        "status": status,
        "label": label,
        "reason": reason,
        "history": history,
    }


def accommodation_data(accommodation, include_rooms=False, preference=None):
    rooms = list(accommodation.rooms.all())
    occupancy_by_room = dict(Booking.objects.filter(room__in=rooms, status__in=RESERVED_BOOKING_STATUSES)
        .values_list("room_id").annotate(total=Sum("guest_count")).values_list("room_id", "total")) if rooms else {}
    room_rows = [room_data(room, occupancy_by_room.get(room.id, 0)) for room in rooms]
    house_reserved = accommodation.type == "House" and Booking.objects.filter(
        accommodation=accommodation, room__isnull=True, status__in=RESERVED_BOOKING_STATUSES
    ).exists()
    images = list(accommodation.images.all())
    cover = next((item for item in images if item.is_cover), images[0] if images else None)
    data = {
        "id": accommodation.id,
        "owner_id": accommodation.owner_id,
        "owner_name": accommodation.owner.name,
        "created_at": accommodation.created_at.isoformat(),
        "name": accommodation.name,
        "type": accommodation.type,
        "description": accommodation.description,
        "facilities": accommodation.facilities,
        "rules": accommodation.rules,
        "custom_tags": accommodation.custom_tags or [],
        "address": accommodation.address,
        "city": accommodation.city,
        "barangay": property_barangay(accommodation),
        "price": accommodation.price,
        "max_occupants": accommodation.max_occupants,
        "bedrooms": accommodation.bedrooms,
        "bathrooms": accommodation.bathrooms,
        "lat": accommodation.lat,
        "lng": accommodation.lng,
        "image": default_storage.url(cover.image) if cover else None,
        "status": accommodation.status,
        "approval_status": accommodation.approval_status,
        "listing_state": accommodation.listing_state,
        "listing_status": listing_status_data(accommodation),
        "rejection_reason": accommodation.rejection_reason,
        "featured": accommodation.featured,
        "rooms": 1 if accommodation.type == "House" else len(rooms),
        "available": (0 if house_reserved or accommodation.status != "active" else 1) if accommodation.type == "House" else sum(room["status"] == "available" for room in room_rows),
        "occupied": (1 if house_reserved else 0) if accommodation.type == "House" else sum(room["status"] == "occupied" for room in room_rows),
        "maintenance": sum(room["status"] == "maintenance" for room in room_rows),
        "room_types": list(dict.fromkeys(room.label for room in rooms)),
    }
    data["available_amenities"] = sorted(property_amenities(accommodation))
    data["rule_flags"] = property_rule_flags(accommodation)
    if preference:
        data["suitability"] = suitability_for(
            accommodation, preference, room_rows, data
        )
    if hasattr(accommodation, "review_rating"):
        data["rating"] = round(float(accommodation.review_rating), 1) if accommodation.review_rating is not None else None
        data["review_count"] = accommodation.review_count
    if include_rooms:
        data["room_list"] = room_rows
        data["images"] = [property_image_data(item) for item in images]
        data["rental_pricing"] = [
            {"id": row.id, "room_id": row.room_id, "period": row.period, "price": str(row.price),
             "minimum_duration": row.minimum_duration}
            for row in accommodation.rental_pricing.filter(is_active=True).order_by("room_id", "period")
        ]
    return data


def accommodation_queryset():
    return Accommodation.objects.select_related("owner").prefetch_related(
        "rooms", "images", "removal_requests", "reactivation_requests"
    )


def can_manage_dashboard(user):
    return user.is_authenticated and user.is_active and account_status_for_user(user) == "active" and (
        user.role in ("admin", "staff")
        or (user.role == "owner" and user.owner_application_status == "approved")
    )


def scoped_accommodations(user):
    qs = accommodation_queryset()
    if user.role == "admin":
        return qs
    if user.role == "owner":
        if user.owner_application_status != "approved":
            return qs.none()
        return qs.filter(owner=user)
    return qs.filter(staff_assignments__staff=user).distinct()


def get_authorized_accommodation(user, aid, need=None):
    try:
        accommodation = accommodation_queryset().get(pk=aid)
    except Accommodation.DoesNotExist:
        return None, None, error("Accommodation not found.", 404)
    perms = permissions_for(user, accommodation)
    if not perms or (need and not perms[need]):
        return None, None, error("You do not have permission to access this accommodation.", 403)
    return accommodation, perms, None


def property_fields(body, perms, creating=False, current=None):
    fields = {}
    if perms.get("details"):
        if "name" in body:
            name = str(body["name"]).strip()[:120]
            if not name:
                return None, "A property name is required."
            fields["name"] = name
        if "type" in body:
            fields["type"] = body["type"] if body["type"] in Accommodation.TYPES else Accommodation.TYPES[0]
        for key, limit in (("description", 2000), ("facilities", 3000), ("rules", 3000),
                           ("address", 200), ("city", 80)):
            if key in body:
                value = str(body[key]).strip()[:limit]
                if key == "city":
                    unchanged_existing_city = (
                        current and value.casefold() == current.city.casefold()
                    )
                    if (
                        value.casefold() != SERVICE_AREA_CITY.casefold()
                        and not unchanged_existing_city
                    ):
                        return None, "MinglaRent currently accepts properties in Minglanilla, Cebu only."
                    if value.casefold() == SERVICE_AREA_CITY.casefold():
                        value = SERVICE_AREA_CITY
                fields[key] = value
        if "barangay" in body:
            barangay = str(body["barangay"]).strip()[:80]
            if barangay and barangay not in MINGLANILLA_BARANGAYS:
                return None, "Choose a barangay from the Minglanilla list."
            fields["barangay"] = barangay
        if "custom_tags" in body:
            fields["custom_tags"] = parse_custom_tags(body["custom_tags"])
        if "price" in body:
            try:
                fields["price"] = max(0, int(body["price"]))
            except (TypeError, ValueError):
                return None, "Price must be a whole number."
        for key, minimum, maximum in (("max_occupants", 1, 30), ("bedrooms", 0, 100), ("bathrooms", 0, 100)):
            if key in body:
                try:
                    value = int(body[key])
                except (TypeError, ValueError):
                    return None, f"{key.replace('_', ' ').title()} must be a whole number."
                if not minimum <= value <= maximum:
                    return None, f"{key.replace('_', ' ').title()} must be between {minimum} and {maximum}."
                fields[key] = value
    if perms.get("location"):
        for key, limit in (("lat", 90), ("lng", 180)):
            if key in body:
                raw = body[key]
                if raw in (None, ""):
                    fields[key] = None
                    continue
                try:
                    value = float(raw)
                except (TypeError, ValueError):
                    return None, f"{key} must be a valid coordinate."
                if not -limit <= value <= limit:
                    return None, f"{key} is outside the valid coordinate range."
                fields[key] = value
    if perms.get("manage") and "status" in body:
        fields["status"] = body["status"] if body["status"] in ("active", "inactive") else "active"
    return fields, None


def validate_service_area(fields, current=None, creating=False):
    city = fields.get("city", current.city if current else "")
    if creating and not city:
        fields["city"] = SERVICE_AREA_CITY
        city = SERVICE_AREA_CITY
    city_changed = current is None or city.casefold() != current.city.casefold()
    location_changed = creating or city_changed or any(
        key in fields and fields[key] != getattr(current, key, None)
        for key in ("lat", "lng")
    )
    if city.casefold() != SERVICE_AREA_CITY.casefold() and (city_changed or location_changed):
        return "MinglaRent currently accepts properties in Minglanilla, Cebu only."

    if creating or location_changed:
        lat = fields.get("lat", current.lat if current else None)
        lng = fields.get("lng", current.lng if current else None)
        if (lat is None) != (lng is None):
            return "Enter both map coordinates, or leave both blank."
        if lat is not None:
            if not point_in_minglanilla(lat, lng):
                if _distance_to_minglanilla_boundary_meters(lat, lng) > SERVICE_AREA_BORDER_TOLERANCE_METERS:
                    return "Choose a map pin inside Minglanilla, Cebu. The selected point is outside the service area."
                fields["lat"], fields["lng"] = snap_to_minglanilla(lat, lng)
    return None


def validate_property_images(request):
    if request.content_type and request.content_type.startswith("multipart/form-data"):
        post, files = multipart_parts(request)
    else:
        post, files = {}, request.FILES
    uploads = files.getlist("images") or files.getlist("image")
    if post.get("replace_cover") == "1" and len(uploads) > 1:
        return None, None, None, "Choose one cover photo at a time."
    category = post.get("photo_category", "general")
    caption = post.get("photo_caption", "").strip()[:160]
    if category not in dict(PropertyImage.CATEGORY_CHOICES):
        return None, None, None, "Choose a valid photo category."
    for image in uploads:
        suffix = Path(image.name).suffix.lower()
        if suffix not in (".jpg", ".jpeg", ".png", ".webp"):
            return None, None, None, "Photos must be JPG, PNG or WEBP files."
        size_error = image_size_error(image)
        if size_error:
            return None, None, None, size_error
    return uploads, category, caption, None


def save_property_images(accommodation, uploads, category="general", caption="", replace_cover=False):
    if not uploads:
        return []
    if replace_cover:
        old_covers = list(accommodation.images.filter(is_cover=True))
        old_paths = [image.image for image in old_covers]
        with transaction.atomic():
            for image in old_covers:
                image.delete()
            created = []
            for image in uploads:
                suffix = Path(image.name).suffix.lower()
                filename = default_storage.save(f"uploads/{secrets.token_hex(8)}{suffix}", image)
                created.append(PropertyImage.objects.create(accommodation=accommodation,
                    image=filename, category=category, caption=caption, sort_order=0, is_cover=True))
        for path in old_paths:
            default_storage.delete(path)
        return created
    last_order = accommodation.images.aggregate(last=Max("sort_order"))["last"]
    next_order = (last_order if last_order is not None else -1) + 1
    has_cover = accommodation.images.filter(is_cover=True).exists()
    created = []
    for offset, image in enumerate(uploads):
        suffix = Path(image.name).suffix.lower()
        filename = default_storage.save(f"uploads/{secrets.token_hex(8)}{suffix}", image)
        created.append(PropertyImage.objects.create(
            accommodation=accommodation,
            image=filename,
            category=category,
            caption=caption,
            sort_order=next_order + offset,
            is_cover=(not has_cover and offset == 0),
        ))
    return created



