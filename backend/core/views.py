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

from .models import Accommodation, Booking, EmailChangeRequest, Inquiry, PropertyImage, Room, SeekerPreference, StaffAssignment, StaffPermission, User
from .account_status import account_status_for_user, account_status_message
from .auth import verify_legacy_password
from .demo_accounts import DEMO_ACCOUNTS
from .feature_views import booking_review_data
from .permissions import permissions_for
from .rental import rental_end_date, create_move_in_payment
from .models import RentalPricing
from .uploads import image_size_error
from .preferences import (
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


def user_data(user):
    if not user or not user.is_authenticated:
        return None
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "phone": user.phone,
        "avatar": default_storage.url(user.avatar) if user.avatar else None,
        "role": user.role,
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


def room_data(room, occupied_slots=None):
    if occupied_slots is None:
        occupied_slots = Booking.objects.filter(room=room, status="approved").aggregate(total=Sum("guest_count"))["total"] or 0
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
            "description": room.description,
            "price": room.price, "max_occupants": room.max_occupants,
            "bedrooms": room.bedrooms, "bathrooms": room.bathrooms,
            "occupied_slots": occupied_slots, "slots_remaining": slots_remaining, "status": status,
            "images": [property_image_data(photo) for photo in room.images.all()]}


def recompute_room_status(room):
    if room.status == "maintenance":
        return room.status
    occupied = sum(Booking.objects.filter(room=room, status="approved").values_list("guest_count", flat=True))
    if room.accommodation.type in CAPACITY_BASED_ROOM_TYPES:
        room.status = "occupied" if occupied >= room.max_occupants else "available"
    else:
        room.status = "occupied" if occupied > 0 else "available"
    room.save(update_fields=["status"])
    return room.status


def booking_request_data(item):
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
        "guest_count": item.guest_count,
        "space_capacity": item.room.max_occupants if item.room_id else item.accommodation.max_occupants,
        "occupied_slots": sum(Booking.objects.filter(room=item.room, status="approved").values_list("guest_count", flat=True)) if item.room_id else item.guest_count if item.status == "approved" else 0,
        "monthly_rent_snapshot": item.monthly_rent_snapshot,
        "rental_period": item.rental_period,
        "rental_duration": item.rental_duration,
        "rental_end": item.rental_end.isoformat() if item.rental_end else None,
        "rental_unit_price_snapshot": str(item.rental_unit_price_snapshot),
        "rental_total_amount": str(item.rental_total_amount),
        "payment_due_date": (item.move_in - timedelta(days=1)).isoformat(),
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


def accommodation_data(accommodation, include_rooms=False, preference=None):
    rooms = list(accommodation.rooms.all())
    occupancy_by_room = dict(Booking.objects.filter(room__in=rooms, status="approved")
        .values_list("room_id").annotate(total=Sum("guest_count")).values_list("room_id", "total")) if rooms else {}
    room_rows = [room_data(room, occupancy_by_room.get(room.id, 0)) for room in rooms]
    house_reserved = accommodation.type == "House" and Booking.objects.filter(
        accommodation=accommodation, room__isnull=True, status="approved"
    ).exists()
    images = list(accommodation.images.all())
    cover = next((item for item in images if item.is_cover), images[0] if images else None)
    data = {
        "id": accommodation.id,
        "owner_id": accommodation.owner_id,
        "owner_name": accommodation.owner.name,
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
    return Accommodation.objects.select_related("owner").prefetch_related("rooms", "images")


def can_manage_dashboard(user):
    return user.is_authenticated and user.role in ("admin", "owner", "staff")


def scoped_accommodations(user):
    qs = accommodation_queryset()
    if user.role == "admin":
        return qs
    if user.role == "owner":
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
                        return None, "Staybnb currently accepts properties in Minglanilla, Cebu only."
                    if value.casefold() == SERVICE_AREA_CITY.casefold():
                        value = SERVICE_AREA_CITY
                fields[key] = value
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
        return "Staybnb currently accepts properties in Minglanilla, Cebu only."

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


@ensure_csrf_cookie
@require_http_methods(["GET"])
def csrf(request):
    return JsonResponse({"csrfToken": get_token(request)})


@require_http_methods(["GET"])
def current_user(request):
    return JsonResponse({"user": user_data(request.user)})


@require_http_methods(["GET"])
def demo_accounts(request):
    if not settings.DEBUG:
        return JsonResponse({"accounts": []})

    accounts = []
    for demo in DEMO_ACCOUNTS:
        user = User.objects.filter(
            email=demo["email"],
            role=demo["role"],
            is_active=True,
        ).first()
        if user and user.check_password(demo["password"]):
            accounts.append({
                "role": demo["label"],
                "email": demo["email"],
                "password": demo["password"],
            })
    return JsonResponse({"accounts": accounts})


@require_http_methods(["POST"])
def login_view(request):
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    email = str(body.get("email", "")).strip().lower()
    password = body.get("password", "")
    if not isinstance(password, str):
        return error("Wrong email or password.", 400)
    user = authenticate(request, username=email, password=password)
    if not user:
        candidate = User.objects.filter(email__iexact=email).first()
        if candidate and isinstance(password, str):
            valid_password = (
                verify_legacy_password(candidate.password, password)
                if candidate.password.startswith(("scrypt:", "pbkdf2:"))
                else candidate.has_usable_password() and candidate.check_password(password)
            )
            if valid_password and account_status_for_user(candidate) != "active":
                return error(account_status_message(candidate), 403)
        return error("Wrong email or password.", 400)
    auth_login(request, user)
    return JsonResponse({"user": user_data(user)})


@require_http_methods(["POST"])
def logout_view(request):
    auth_logout(request)
    return JsonResponse({"ok": True})


@require_http_methods(["POST"])
def register(request):
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    name = str(body.get("name", "")).strip()[:80]
    email = normalize_email(body.get("email", ""))
    email_error = email_validation_error(email)
    password = body.get("password", "")
    role = body.get("role") if body.get("role") in ("seeker", "owner") else "seeker"
    if not name:
        return error("Enter your name and a valid email.")
    if email_error:
        return error(email_error)
    if not isinstance(password, str) or len(password) < 8 or password != body.get("confirm"):
        return error("Password must be at least 8 characters and match the confirmation.")
    if email_is_registered(email):
        return error("That email is already registered.")
    user = User.objects.create_user(email=email, name=name, password=password, role=role)
    auth_login(request, user)
    return JsonResponse({"user": user_data(user)}, status=201)


@require_http_methods(["GET"])
def home_data(request):
    active = accommodation_queryset().filter(
        status="active", approval_status="approved", city__iexact=SERVICE_AREA_CITY
    )
    counts = {
        "listings": active.count(),
        "rooms": Room.objects.filter(
            accommodation__status="active",
            accommodation__approval_status="approved",
            accommodation__city__iexact=SERVICE_AREA_CITY,
        ).count(),
        "available": Room.objects.filter(
            accommodation__status="active",
            accommodation__approval_status="approved",
            accommodation__city__iexact=SERVICE_AREA_CITY,
            status="available",
        ).count(),
    }
    categories = {
        item["type"]: item["count"]
        for item in active.values("type").annotate(count=Count("id"))
    }
    featured = active.order_by("-featured", "-id")[:6]
    marker_candidates = active.filter(
        lat__gte=MINGLANILLA_BOUNDS["minLat"], lat__lte=MINGLANILLA_BOUNDS["maxLat"],
        lng__gte=MINGLANILLA_BOUNDS["minLng"], lng__lte=MINGLANILLA_BOUNDS["maxLng"],
    )
    markers = [item for item in marker_candidates if item.lat is not None and point_in_minglanilla(item.lat, item.lng)]
    preference = seeker_preference_for(request.user)
    return JsonResponse({
        "stats": {**counts, "owners": User.objects.filter(role="owner", is_active=True).count()},
        "categories": categories,
        "featured": [accommodation_data(item, preference=preference) for item in featured],
        "markers": [accommodation_data(item, preference=preference) for item in markers],
        "types": Accommodation.TYPES,
    })


@require_http_methods(["GET"])
def properties(request):
    qs = accommodation_queryset().filter(
        status="active", approval_status="approved", city__iexact=SERVICE_AREA_CITY
    )
    query = request.GET.get("q", "").strip()[:80]
    property_type = request.GET.get("type", "")
    requested_sort = request.GET.get("sort", "")
    if query:
        qs = qs.filter(Q(name__icontains=query) | Q(city__icontains=query) | Q(address__icontains=query))
    if property_type in Accommodation.TYPES:
        qs = qs.filter(type=property_type)
    try:
        max_price = int(request.GET.get("max_price", ""))
    except ValueError:
        max_price = None
    if max_price and max_price > 0:
        qs = qs.filter(price__lte=max_price)
    ordering = {
        "newest": ("-id",),
        "price_low": ("price", "-id"),
        "price_high": ("-price", "-id"),
        "name": ("name",),
    }
    preference = seeker_preference_for(request.user)
    if requested_sort in ordering:
        sort = requested_sort
    elif requested_sort in ("", "best_match"):
        # Seekers with saved preferences default to highest suitability first;
        # everyone else keeps the newest-first default.
        sort = "best_match" if preference else "newest"
    else:
        sort = "newest"
    qs = qs.annotate(review_rating=Avg("reviews__rating"), review_count=Count("reviews"))
    if sort == "best_match":
        # Suitability is computed in Python, so order the queryset newest-first
        # and then sort the scored rows: highest score wins, ties go to newest.
        qs = qs.order_by(*ordering["newest"])
        rows = [accommodation_data(item, preference=preference) for item in qs]
        rows.sort(
            key=lambda row: (
                -((row.get("suitability") or {}).get("score") or 0),
                -row["id"],
            )
        )
    else:
        qs = qs.order_by(*ordering[sort])
        rows = [accommodation_data(item, preference=preference) for item in qs]
    return JsonResponse({
        "results": rows,
        "types": Accommodation.TYPES,
        "filters": {"q": query, "type": property_type, "sort": sort, "max_price": max_price},
    })


@require_http_methods(["GET"])
def property_detail(request, aid):
    try:
        accommodation = accommodation_queryset().get(pk=aid)
    except Accommodation.DoesNotExist:
        return error("Property not found.", 404)
    if (
        accommodation.status != "active"
        or accommodation.approval_status != "approved"
        or accommodation.city.casefold() != SERVICE_AREA_CITY.casefold()
    ) and not permissions_for(request.user, accommodation):
        return error("Property not found.", 404)
    preference = seeker_preference_for(request.user)
    return JsonResponse({
        "property": accommodation_data(
            accommodation, include_rooms=True, preference=preference
        ),
        "seeker_preferences": preference_data(preference),
    })


@require_http_methods(["POST"])
def create_inquiry(request, aid):
    if not Accommodation.objects.filter(
        pk=aid, status="active", approval_status="approved", city__iexact=SERVICE_AREA_CITY
    ).exists():
        return error("Property not found.", 404)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    name = str(body.get("name", "")).strip()[:80]
    email = str(body.get("email", "")).strip()[:120]
    message = str(body.get("message", "")).strip()[:1500]
    if not name or not EMAIL_RE.match(email) or len(message) < 5:
        return error("Please fill in your name, a valid email and a short message.")
    Inquiry.objects.create(
        accommodation_id=aid,
        seeker=request.user if request.user.is_authenticated else None,
        name=name,
        email=email,
        message=message,
    )
    return JsonResponse({"ok": True, "message": "Message sent. The property team will get back to you."}, status=201)


@require_http_methods(["POST"])
def create_booking(request, aid):
    if not request.user.is_authenticated:
        return error("Log in or create an account to request a booking.", 401)
    if request.user.role != "seeker":
        return error("Only accommodation-seeker accounts can request bookings.", 403)
    try:
        accommodation = Accommodation.objects.get(
            pk=aid, status="active", approval_status="approved",
            city__iexact=SERVICE_AREA_CITY,
        )
    except Accommodation.DoesNotExist:
        return error("Property not found.", 404)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    move_in = parse_date(str(body.get("move_in", "")))
    if not move_in or move_in < timezone.localdate():
        return error("Choose a valid move-in date (today or later).")
    room = None
    property_type = accommodation.type
    room_id = body.get("room_id")
    if property_type == "House" and room_id not in (None, ""):
        return error("House bookings reserve the complete house and do not use rooms.")
    if property_type != "House" and room_id in (None, ""):
        return error("Select a room or apartment unit before requesting a booking.")
    if room_id not in (None, ""):
        try:
            room_id = int(room_id)
        except (TypeError, ValueError):
            return error("Choose a valid room.")
        room = Room.objects.filter(pk=room_id, accommodation=accommodation).first()
        if not room:
            return error("That room is no longer available. Choose another room.")
    period = "monthly"
    try:
        duration = int(body.get("rental_duration", 1))
        guests = int(body.get("guest_count", 1))
    except (TypeError, ValueError):
        return error("Rental duration and guest count must be whole numbers.")
    if not 1 <= duration <= 24 or not 1 <= guests <= 30:
        return error("Rental duration must be 1–24 periods and guests must be 1–30.")
    capacity = room.max_occupants if room else accommodation.max_occupants
    if guests > capacity:
        return error(f"The requested occupants exceed this {('room' if room else 'house')} capacity of {capacity}.")
    if room and room.status == "maintenance":
        return error("That room is under maintenance and cannot be requested.")
    if room and property_type in CAPACITY_BASED_ROOM_TYPES:
        occupied = sum(Booking.objects.filter(room=room, status="approved").values_list("guest_count", flat=True))
        if room.status == "occupied" and occupied < room.max_occupants:
            return error("That room is marked occupied by the property team.")
        remaining = max(0, room.max_occupants - occupied)
        if guests > remaining:
            return error(f"This room has only {remaining} {'slot' if remaining == 1 else 'slots'} remaining.")
    elif room:
        active = Booking.objects.filter(room=room, status="approved").exists()
        if active or room.status == "occupied":
            return error("That room or apartment unit is already reserved.")
    else:
        active = Booking.objects.filter(accommodation=accommodation, room__isnull=True, status="approved").exists()
        if active:
            return error("This house is already reserved.")
    unit_price = Decimal(room.price if room else accommodation.price)
    if unit_price <= 0:
        return error("This property or room has no monthly price.")
    try:
        total = unit_price * duration * (guests if accommodation.type == "Dormitory" else 1)
        rental_end = rental_end_date(move_in, period, duration)
    except (ValueError, TypeError):
        return error("The rental details are invalid.")
    with transaction.atomic():
        pricing, _ = RentalPricing.objects.get_or_create(
            accommodation=accommodation,
            room=room,
            period="monthly",
            defaults={
                "price": unit_price,
                "minimum_duration": 1,
            },
        )
        if not pricing.is_active or pricing.price != unit_price:
            pricing.price = unit_price
            pricing.minimum_duration = 1
            pricing.is_active = True
            pricing.save(update_fields=("price", "minimum_duration", "is_active", "updated_at"))
    booking = Booking.objects.create(
        accommodation=accommodation,
        room=room,
        seeker=request.user,
        move_in=move_in,
        note=str(body.get("note", "")).strip()[:500],
        monthly_rent_snapshot=(room.price * guests if room and accommodation.type == "Dormitory" else room.price if room else accommodation.price),
        rental_period=period,
        rental_duration=duration,
        rental_end=rental_end,
        rental_unit_price_snapshot=unit_price,
        rental_total_amount=total,
        guest_count=guests,
    )
    return JsonResponse({"ok": True, "id": booking.id, "rental_total_amount": str(total), "currency": "PHP",
                         "rental_end": rental_end.isoformat()}, status=201)


def accommodation_cover_url(accommodation):
    cover = accommodation.images.filter(is_cover=True).first() or accommodation.images.first()
    return default_storage.url(cover.image) if cover else None


def seeker_booking_data(item):
    accommodation = item.accommodation
    space = item.room.label if item.room_id else (
        "Entire house" if accommodation.type == "House" else "No specific room"
    )
    review = getattr(item, "review", None)
    can_review = bool(
        item.status in ("approved", "completed")
        and item.rental_end
        and item.rental_end < timezone.localdate()
    )
    return {
        "id": item.id,
        "property_id": accommodation.id,
        "property": accommodation.name,
        "property_type": accommodation.type,
        "city": accommodation.city,
        "address": accommodation.address,
        "image": accommodation_cover_url(accommodation),
        "room": item.room.label if item.room_id else None,
        "space": space,
        "monthly_rate": item.monthly_rent_snapshot,
        "rental_unit_price": str(item.rental_unit_price_snapshot),
        "rental_total": str(item.rental_total_amount),
        "rental_period": item.rental_period,
        "rental_duration": item.rental_duration,
        "guest_count": item.guest_count,
        "move_in": item.move_in.isoformat(),
        "rental_end": item.rental_end.isoformat() if item.rental_end else None,
        "status": item.status,
        "note": item.note,
        "can_review": can_review,
        "review": booking_review_data(review),
        "created_at": item.created_at.isoformat(),
    }


BOOKING_NOTIFICATIONS = {
    "pending": ("Booking request received", "Your booking request for {property} is waiting for the property team."),
    "approved": ("Booking approved", "The property team approved your booking for {property}."),
    "declined": ("Booking declined", "The property team declined your booking for {property}."),
    "cancelled": ("Booking cancelled", "Your booking for {property} was cancelled."),
    "completed": ("Stay completed", "Your stay at {property} is marked complete."),
    "terminated": ("Rental ended", "Your rental at {property} was marked terminated."),
}


def seeker_notifications(bookings, inquiries):
    rows = []
    for item in bookings:
        title, message = BOOKING_NOTIFICATIONS.get(
            item.status,
            ("Booking update", "Your booking for {property} was updated."),
        )
        rows.append({
            "id": f"booking-{item.id}-{item.status}",
            "kind": "booking",
            "title": title,
            "message": message.format(property=item.accommodation.name),
            "status": item.status,
            "booking_id": item.id,
            "property_id": item.accommodation_id,
            "created_at": item.created_at.isoformat(),
        })
    for item in inquiries:
        rows.append({
            "id": f"inquiry-{item.id}-answered",
            "kind": "inquiry",
            "title": "Owner response",
            "message": f"The property team responded to your inquiry about {item.accommodation.name}.",
            "status": item.status,
            "booking_id": None,
            "property_id": item.accommodation_id,
            "created_at": item.created_at.isoformat(),
        })
    rows.sort(key=lambda row: row["created_at"], reverse=True)
    return rows


@require_http_methods(["GET"])
def seeker_dashboard(request):
    if not request.user.is_authenticated:
        return error("Sign in to view your dashboard.", 401)
    if request.user.role != "seeker":
        return error("A seeker account is required for this dashboard.", 403)
    bookings = list(
        Booking.objects.filter(seeker=request.user).select_related("accommodation", "room", "review")
    )
    inquiries = list(
        Inquiry.objects.filter(seeker=request.user, status="answered").select_related("accommodation")
    )
    return JsonResponse({
        "user": user_data(request.user),
        "bookings": [seeker_booking_data(item) for item in bookings],
        "notifications": seeker_notifications(bookings, inquiries),
        "preferences": preference_data(seeker_preference_for(request.user)),
        "preference_options": preference_options(),
    })


@require_http_methods(["GET", "POST", "PUT", "PATCH", "DELETE"])
def seeker_preferences(request):
    if not request.user.is_authenticated:
        return error("Sign in to manage your preferences.", 401)
    if request.user.role != "seeker":
        return error("A seeker account is required to save preferences.", 403)
    preference = SeekerPreference.objects.filter(user=request.user).first()
    if request.method == "GET":
        return JsonResponse({
            "preferences": preference_data(preference),
            "options": preference_options(),
        })
    if request.method == "DELETE":
        if preference:
            preference.delete()
        return JsonResponse({"ok": True, "preferences": None})

    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")

    def current(field, default=None):
        if field in body:
            return body[field]
        return getattr(preference, field, default)

    def int_field(raw, label, low, high, allow_none=False):
        if raw in (None, ""):
            if allow_none:
                return None, None
            return None, f"{label} is required."
        try:
            value = int(raw)
        except (TypeError, ValueError):
            return None, f"{label} must be a number."
        if value < low or value > high:
            return None, f"{label} must be between {low} and {high}."
        return value, None

    min_budget, err = int_field(
        current("min_budget"), "Minimum budget", 0, 10_000_000, allow_none=True
    )
    if err:
        return error(err)
    max_budget, err = int_field(
        current("max_budget"), "Maximum budget", 0, 10_000_000, allow_none=True
    )
    if err:
        return error(err)
    if min_budget is not None and max_budget is not None and min_budget > max_budget:
        return error("Minimum budget cannot be higher than the maximum budget.")

    occupants, err = int_field(
        current("number_of_occupants", 1), "Number of occupants", 1, 20
    )
    if err:
        return error(err)
    planned_stay, err = int_field(
        current("planned_stay_months", 1), "Planned stay", 1, 24
    )
    if err:
        return error(err)

    barangay = str(current("barangay", "") or "").strip()[:80]
    if barangay in ("Any", "Any barangay"):
        barangay = ""
    if barangay and barangay not in MINGLANILLA_BARANGAYS:
        return error("Choose a Minglanilla barangay from the list.")

    accommodation_type = str(current("accommodation_type", "") or "").strip()[:40]
    if accommodation_type in ("Any", "Any type"):
        accommodation_type = ""
    if accommodation_type and accommodation_type not in Accommodation.TYPES:
        return error("Choose a valid accommodation type.")

    destination_key = str(current("destination_key", "") or "").strip()[:40]
    destination_label = ""
    destination_lat = None
    destination_lng = None
    if destination_key in MINGLANILLA_LANDMARKS:
        landmark = MINGLANILLA_LANDMARKS[destination_key]
        destination_label = landmark["label"]
        destination_lat = landmark["lat"]
        destination_lng = landmark["lng"]
    elif destination_key == "custom":
        try:
            destination_lat = float(current("destination_lat"))
            destination_lng = float(current("destination_lng"))
        except (TypeError, ValueError):
            return error("Provide valid coordinates for your custom destination.")
        if not point_in_minglanilla(destination_lat, destination_lng):
            return error("Choose a destination pin inside Minglanilla.")
        destination_label = str(
            current("destination_label", "") or "Custom destination"
        ).strip()[:120] or "Custom destination"
    elif destination_key:
        return error("Choose a landmark from the list or a custom pin.")
    else:
        destination_key = ""

    raw_amenities = current("amenities", [])
    if isinstance(raw_amenities, str):
        raw_amenities = [item for item in raw_amenities.split(",") if item]
    if not isinstance(raw_amenities, list):
        return error("Wanted amenities must be a list.")
    unknown = [
        item for item in raw_amenities if item not in AMENITY_OPTIONS
    ]
    if unknown:
        return error("One or more selected amenities are not supported.")
    amenities = list(dict.fromkeys(raw_amenities))
    custom_tags = parse_custom_tags(current("custom_tags", []))

    def bool_field(raw):
        return raw in (True, 1, "1", "true", "True", "yes", "on")

    preference, _created = SeekerPreference.objects.update_or_create(
        user=request.user,
        defaults={
            "min_budget": min_budget,
            "max_budget": max_budget,
            "barangay": barangay,
            "accommodation_type": accommodation_type,
            "number_of_occupants": occupants,
            "planned_stay_months": planned_stay,
            "destination_key": destination_key,
            "destination_label": destination_label,
            "destination_lat": destination_lat,
            "destination_lng": destination_lng,
            "amenities": amenities,
            "custom_tags": custom_tags,
            "wants_visitors_allowed": bool_field(
                current("wants_visitors_allowed", False)
            ),
            "has_pets": bool_field(current("has_pets", False)),
            "accepts_curfew": bool_field(current("accepts_curfew", False)),
        },
    )
    return JsonResponse({
        "ok": True,
        "preferences": preference_data(preference),
    })


@require_http_methods(["POST", "PATCH"])
def update_profile(request):
    if not request.user.is_authenticated:
        return error("Sign in to update your profile.", 401)
    body = request_data(request)
    if body is None:
        return error("Invalid request.")
    user = request.user
    name = str(body.get("name", user.name)).strip()[:80]
    email = str(body.get("email", user.email)).strip().lower()
    submitted_phone = str(body.get("phone", user.phone))
    # Keep existing values (including older formatted numbers) compatible when
    # the user leaves the saved number unchanged. New values must be an exact
    # Philippine mobile format and are stored in canonical international form.
    if submitted_phone == user.phone:
        phone = user.phone
    elif not submitted_phone and user.phone:
        return error("Enter a valid Philippine mobile number (09XXXXXXXXX, +639XXXXXXXXX, or 639XXXXXXXXX).")
    elif not submitted_phone:
        phone = ""
    elif re.fullmatch(r"09\d{9}", submitted_phone):
        phone = f"+63{submitted_phone[1:]}"
    elif re.fullmatch(r"\+639\d{9}", submitted_phone):
        phone = submitted_phone
    elif re.fullmatch(r"639\d{9}", submitted_phone):
        phone = f"+{submitted_phone}"
    else:
        return error("Enter a valid Philippine mobile number (09XXXXXXXXX, +639XXXXXXXXX, or 639XXXXXXXXX).")
    if not name or not EMAIL_RE.match(email):
        return error("Enter your name and a valid email.")
    if email != user.email:
        return error("Email changes require confirmation. Request a verification link first.")
    if User.objects.exclude(pk=user.pk).filter(email=email).exists():
        return error("That email is already registered.")
    avatar_file = request.FILES.get("avatar")
    previous_avatar = user.avatar
    newly_saved_avatar = ""
    if avatar_file:
        size_error = image_size_error(avatar_file)
        if size_error:
            return error(size_error)
        suffix = Path(avatar_file.name).suffix.lower()
        if suffix not in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
            return error("Choose a PNG, JPG, WEBP, or GIF image.")
        content_type = getattr(avatar_file, "content_type", "")
        if content_type and content_type not in ("image/png", "image/jpeg", "image/webp", "image/gif"):
            return error("Choose a PNG, JPG, WEBP, or GIF image.")
        image_header = avatar_file.read(12)
        avatar_file.seek(0)
        valid_signatures = {
            ".png": image_header.startswith(b"\x89PNG\r\n\x1a\n"),
            ".jpg": image_header.startswith(b"\xff\xd8\xff"),
            ".jpeg": image_header.startswith(b"\xff\xd8\xff"),
            ".webp": image_header.startswith(b"RIFF") and image_header[8:12] == b"WEBP",
            ".gif": image_header.startswith((b"GIF87a", b"GIF89a")),
        }
        if not valid_signatures.get(suffix, False):
            return error("The selected file is not a valid PNG, JPG, WEBP, or GIF image.")
        newly_saved_avatar = default_storage.save(
            f"avatars/{secrets.token_hex(12)}{suffix}", avatar_file
        )
        user.avatar = newly_saved_avatar
    remove_avatar = str(body.get("remove_avatar", "")).lower() in ("1", "true", "yes", "on")
    if remove_avatar and not avatar_file:
        user.avatar = ""
    user.name = name
    user.email = email
    user.phone = phone
    try:
        user.save(update_fields=["name", "email", "phone", "avatar"])
    except Exception:
        if newly_saved_avatar:
            default_storage.delete(newly_saved_avatar)
        raise
    if previous_avatar and previous_avatar != user.avatar:
        default_storage.delete(previous_avatar)
    return JsonResponse({"user": user_data(user)})


def _email_confirmation_delivery_ready():
    if settings.EMAIL_BACKEND == "django.core.mail.backends.console.EmailBackend":
        return settings.DEBUG and bool(settings.DEFAULT_FROM_EMAIL)
    if not settings.DEFAULT_FROM_EMAIL:
        return False
    if settings.EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend":
        return bool(settings.EMAIL_HOST and settings.EMAIL_PORT)
    return True


@require_http_methods(["POST"])
def request_email_change(request):
    if not request.user.is_authenticated:
        return error("Sign in to change your email.", 401)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    new_email = normalize_email(body.get("email", ""))
    email_error = email_validation_error(new_email)
    if len(new_email) > 254 or email_error:
        return error(email_error or "Enter a valid email address.")
    if new_email == request.user.email:
        return error("That is already your current email address.")
    if User.objects.filter(email__iexact=new_email).exclude(pk=request.user.pk).exists():
        return error("That email is already registered.")
    if not _email_confirmation_delivery_ready():
        return error("Email verification is not configured. Contact the site administrator.", 503)

    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    expires_at = timezone.now() + timedelta(minutes=30)
    with transaction.atomic():
        EmailChangeRequest.objects.filter(
            user=request.user, confirmed_at__isnull=True
        ).delete()
        change_request = EmailChangeRequest.objects.create(
            user=request.user,
            new_email=new_email,
            token_hash=token_hash,
            expires_at=expires_at,
        )

    confirmation_url = (
        f"{settings.APP_BASE_URL.rstrip('/')}/email-change/confirm/#token={token}"
    )
    message = (
        f"Confirm your Staybnb email change to {new_email} by opening this link:\n\n"
        f"{confirmation_url}\n\n"
        "This link expires in 30 minutes. Your current login email will remain unchanged "
        "unless you confirm this request. If you did not request this change, ignore this message."
    )
    try:
        sent_count = send_mail(
            "Confirm your Staybnb email change",
            message,
            settings.DEFAULT_FROM_EMAIL,
            [new_email],
            fail_silently=False,
        )
        if sent_count != 1:
            raise RuntimeError("Email backend did not accept the confirmation message.")
    except Exception:
        change_request.delete()
        return error("We could not send the verification email. Check the email service configuration and try again.", 503)

    return JsonResponse({
        "message": "A verification link was sent to the new email address. Your current email remains active until you confirm it."
    }, status=202)


@require_http_methods(["POST"])
def confirm_email_change(request):
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    token = body.get("token", "")
    if not isinstance(token, str) or not token:
        return error("The email confirmation link is invalid or expired.")
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = timezone.now()
    try:
        with transaction.atomic():
            change_request = EmailChangeRequest.objects.select_for_update().get(
                token_hash=token_hash,
                confirmed_at__isnull=True,
                expires_at__gt=now,
            )
            user = User.objects.select_for_update().get(pk=change_request.user_id)
            if User.objects.filter(email__iexact=change_request.new_email).exclude(pk=user.pk).exists():
                return error("That email address is now registered to another account. Request a new link.")
            user.email = change_request.new_email
            user.save(update_fields=["email"])
            change_request.confirmed_at = now
            change_request.save(update_fields=["confirmed_at"])
            EmailChangeRequest.objects.filter(
                user=user, confirmed_at__isnull=True
            ).exclude(pk=change_request.pk).delete()
    except EmailChangeRequest.DoesNotExist:
        return error("The email confirmation link is invalid or expired.")
    except IntegrityError:
        return error("That email address is now registered to another account. Request a new link.")
    return JsonResponse({
        "message": "Your email has been verified and updated.",
        "email": user.email,
    })


@require_http_methods(["POST"])
def change_password(request):
    if not request.user.is_authenticated:
        return error("Sign in to change your password.", 401)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    current = body.get("current_password", "")
    new = body.get("new_password", "")
    confirm = body.get("confirm_password", "")
    if not request.user.check_password(current):
        return error("Your current password is incorrect.")
    if not isinstance(new, str) or len(new) < 8:
        return error("Your new password must be at least 8 characters.")
    if new != confirm:
        return error("The new password and confirmation do not match.")
    if new == current:
        return error("Choose a password different from your current one.")
    request.user.set_password(new)
    request.user.save(update_fields=["password"])
    update_session_auth_hash(request, request.user)
    return JsonResponse({"ok": True})


@require_http_methods(["GET"])
def dashboard_home(request):
    if not can_manage_dashboard(request.user):
        return error("Sign in with a property-team account to continue.", 401)
    if request.user.role != "admin":
        from .rental import cancel_unpaid_post_move_in_bookings
        cancel_unpaid_post_move_in_bookings()
    accommodations = scoped_accommodations(request.user)
    data = {
        "user": user_data(request.user),
        "accommodations": [
            {
                **accommodation_data(item, include_rooms=True),
                "permissions": {
                    **(permissions_for(request.user, item) or {}),
                    "admin": request.user.role == "admin",
                },
            }
            for item in accommodations
        ],
    }
    if request.user.role == "admin":
        data["roles"] = {
            role: User.objects.filter(role=role).count()
            for role in ("admin", "owner", "staff", "seeker")
        }
        data["recent_users"] = [
            {"id": user.id, "name": user.name, "email": user.email, "role": user.role}
            for user in User.objects.order_by("-id")[:6]
        ]
    else:
        ids = list(accommodations.values_list("id", flat=True))
        bookings = Booking.objects.filter(accommodation_id__in=ids)
        inquiries = Inquiry.objects.filter(accommodation_id__in=ids)
        data.update({
            "pending_bookings": bookings.filter(status="pending").count(),
            "new_inquiries": inquiries.filter(status="new").count(),
            "booking_requests": [
                booking_request_data(item)
                for item in bookings.select_related("accommodation", "seeker", "room")
            ],
            "inquiries": [
                inquiry_data(item)
                for item in inquiries.select_related("accommodation")
            ],
        })
    return JsonResponse(data)


@require_http_methods(["GET", "POST"])
def dashboard_accommodations(request):
    if not can_manage_dashboard(request.user) or request.user.role == "seeker":
        return error("You do not have permission to manage accommodations.", 403)
    if request.method == "GET":
        data = []
        for accommodation in scoped_accommodations(request.user):
            item = accommodation_data(accommodation, include_rooms=True)
            item["permissions"] = permissions_for(request.user, accommodation)
            item["permissions"]["admin"] = request.user.role == "admin"
            data.append(item)
        return JsonResponse({"results": data, "types": Accommodation.TYPES})
    if request.user.role != "owner":
        return error("Only property owners can create accommodations.", 403)
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    owner = request.user
    if not str(body.get("name", "")).strip():
        return error("A property name is required.")
    if "featured" in body:
        return error("Use the featured property control to change this setting.", 400)
    fields, validation_error = property_fields(body, {"details": True, "location": True, "manage": True,
                                                       "admin": False}, creating=True)
    if validation_error:
        return error(validation_error)
    validation_error = validate_service_area(fields, creating=True)
    if validation_error:
        return error(validation_error)
    uploads, category, caption, upload_error = validate_property_images(request)
    if upload_error:
        return error(upload_error)
    accommodation = Accommodation.objects.create(
        owner=owner, approval_status="pending", **fields
    )
    if accommodation.price > 0:
        RentalPricing.objects.get_or_create(accommodation=accommodation, room=None, period="monthly",
            defaults={"price": accommodation.price})
    save_property_images(accommodation, uploads, category, caption, request.POST.get("replace_cover") == "1")
    return JsonResponse({"property": accommodation_data(accommodation, include_rooms=True)}, status=201)


@require_http_methods(["GET", "POST", "PATCH", "DELETE"])
def manage_accommodation(request, aid):
    accommodation, perms, response = get_authorized_accommodation(request.user, aid)
    if response:
        return response
    if request.method == "GET":
        data = accommodation_data(accommodation, include_rooms=True)
        data["permissions"] = perms
        data["permissions"]["admin"] = request.user.role == "admin"
        return JsonResponse({"property": data})
    if request.method == "DELETE":
        if not perms["manage"]:
            return error("You do not have permission to delete this accommodation.", 403)
        active_occupants = Booking.objects.filter(
            accommodation=accommodation, status="approved"
        ).exists()
        if active_occupants:
            return error(
                "This property still has active or approved occupants and cannot be removed. "
                "Complete or resolve their bookings first.",
                409,
            )
        image_paths = list(accommodation.images.values_list("image", flat=True))
        accommodation.delete()
        for image_path in image_paths:
            default_storage.delete(image_path)
        return JsonResponse({"ok": True})
    if request.user.role == "admin":
        return error("Administrators can only review and moderate accommodations.", 403)
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    if "approval_status" in body or "rejection_reason" in body:
        return error("Use the accommodation moderation control to change approval status.", 400)
    if "featured" in body:
        if request.user.role != "admin":
            return error("Only administrators can feature properties.", 403)
        return error("Use the featured property control to change this setting.", 400)
    fields, validation_error = property_fields(
        body, {**perms, "admin": request.user.role == "admin"}, current=accommodation
    )
    if validation_error:
        return error(validation_error)
    if "type" in fields and fields["type"] != accommodation.type and (accommodation.rooms.exists() or accommodation.bookings.exists()):
        return error("Accommodation type cannot be changed after rooms or booking records exist. Create a new listing to avoid changing booking meaning.", 409)
    if "max_occupants" in fields:
        occupied = sum(Booking.objects.filter(accommodation=accommodation, room__isnull=True, status="approved").values_list("guest_count", flat=True))
        if fields["max_occupants"] < occupied:
            return error(f"House capacity cannot be reduced below {occupied} currently reserved occupant(s).", 409)
    if any(key in fields for key in ("city", "lat", "lng")):
        validation_error = validate_service_area(fields, current=accommodation)
        if validation_error:
            return error(validation_error)
    uploads = []
    _post, files = multipart_parts(request) if request.content_type and request.content_type.startswith("multipart/form-data") else ({}, request.FILES)
    if files and not perms["details"]:
        return error("You do not have permission to change property photos.", 403)
    uploads, category, caption, upload_error = validate_property_images(request)
    if upload_error:
        return error(upload_error)
    for key, value in fields.items():
        setattr(accommodation, key, value)
    if fields:
        accommodation.save(update_fields=list(fields))
    post, _files = multipart_parts(request) if request.content_type and request.content_type.startswith("multipart/form-data") else (request.POST, request.FILES)
    save_property_images(accommodation, uploads, category, caption, post.get("replace_cover") == "1")
    return JsonResponse({"property": accommodation_data(accommodation, include_rooms=True)})


@require_http_methods(["PATCH"])
def moderate_accommodation(request, aid):
    if not request.user.is_authenticated or request.user.role != "admin":
        return error("Only administrators can moderate accommodations.", 403)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    action = body.get("action")
    approval_status = body.get("approval_status")
    if action == "unpublish":
        approval_status = "unpublished"
    if approval_status not in ("approved", "unpublished", "rejected"):
        return error("Choose approved, unpublished or rejected as the accommodation status.")
    reason = body.get("rejection_reason", "")
    if not isinstance(reason, str):
        return error("The rejection reason must be text.")
    try:
        with transaction.atomic():
            accommodation = Accommodation.objects.select_for_update().get(pk=aid)
            accommodation.approval_status = approval_status
            accommodation.rejection_reason = (
                reason.strip()[:500] if approval_status == "rejected" else ""
            )
            if approval_status != "approved":
                accommodation.featured = False
            accommodation.save(
                update_fields=("approval_status", "rejection_reason", "featured")
            )
    except Accommodation.DoesNotExist:
        return error("Accommodation not found.", 404)
    return JsonResponse({
        "ok": True,
        "approval_status": accommodation.approval_status,
        "rejection_reason": accommodation.rejection_reason,
        "featured": accommodation.featured,
    })


@require_http_methods(["POST"])
def toggle_featured_property(request, aid):
    if not request.user.is_authenticated or request.user.role != "admin":
        return error("Only administrators can feature properties.", 403)
    body = json_body(request)
    if body is None or not isinstance(body.get("featured"), bool):
        return error("Choose whether this property should be featured.")
    try:
        with transaction.atomic():
            # Lock the admin row so concurrent feature requests serialize.
            User.objects.select_for_update().get(pk=request.user.pk)
            property_obj = Accommodation.objects.select_for_update().get(pk=aid)
            if body["featured"] and property_obj.approval_status != "approved":
                return error("Only approved properties can be featured.", 409)
            if body["featured"] and not property_obj.featured:
                if Accommodation.objects.filter(
                    featured=True, approval_status="approved"
                ).count() >= 6:
                    return error("Maximum of 6 featured properties reached. Unfeature another listing first.", 409)
            property_obj.featured = body["featured"]
            property_obj.save(update_fields=["featured"])
    except Accommodation.DoesNotExist:
        return error("Accommodation not found.", 404)
    return JsonResponse({"ok": True, "featured": property_obj.featured})


@require_http_methods(["GET", "POST", "PATCH", "DELETE"])
def manage_property_images(request, aid):
    accommodation, perms, response = get_authorized_accommodation(request.user, aid)
    if response:
        return response
    if request.method == "GET":
        return JsonResponse({"images": [property_image_data(item) for item in accommodation.images.all()]})
    if request.user.role == "admin":
        return error("Administrators can only review and moderate accommodations.", 403)
    if not perms["details"]:
        return error("You do not have permission to change property photos.", 403)
    if request.method == "POST":
        uploads, category, caption, validation_error = validate_property_images(request)
        if validation_error:
            return error(validation_error)
        if not uploads:
            return error("Choose at least one photo.")
        created = save_property_images(accommodation, uploads, category, caption)
        return JsonResponse({"images": [property_image_data(item) for item in created]}, status=201)

    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    try:
        image = PropertyImage.objects.get(pk=int(body.get("image_id")), accommodation=accommodation)
    except (PropertyImage.DoesNotExist, TypeError, ValueError):
        return error("Photo not found.", 404)

    if request.method == "DELETE":
        was_cover = image.is_cover
        filename = image.image
        with transaction.atomic():
            image.delete()
            if was_cover:
                replacement = accommodation.images.order_by("sort_order", "id").first()
                if replacement:
                    replacement.is_cover = True
                    replacement.save(update_fields=["is_cover"])
        default_storage.delete(filename)
        return JsonResponse({"ok": True})

    if "category" in body:
        if body["category"] not in dict(PropertyImage.CATEGORY_CHOICES):
            return error("Choose a valid photo category.")
        image.category = body["category"]
    if "caption" in body:
        image.caption = str(body["caption"]).strip()[:160]
    if "sort_order" in body:
        try:
            image.sort_order = max(0, int(body["sort_order"]))
        except (TypeError, ValueError):
            return error("Photo order must be a nonnegative whole number.")
    if "is_cover" in body and not isinstance(body["is_cover"], bool):
        return error("Cover selection must be true or false.")
    if body.get("is_cover") is True:
        with transaction.atomic():
            PropertyImage.objects.filter(accommodation=accommodation, is_cover=True).exclude(pk=image.pk).update(is_cover=False)
            image.is_cover = True
            image.save()
    elif body.get("is_cover") is False:
        with transaction.atomic():
            image.is_cover = False
            image.save()
            replacement = accommodation.images.order_by("sort_order", "id").first()
            if replacement:
                replacement.is_cover = True
                replacement.save(update_fields=["is_cover"])
    else:
        image.save()
    return JsonResponse({"image": property_image_data(image)})


@require_http_methods(["GET", "POST", "PATCH", "DELETE"])
def manage_rooms(request, aid):
    accommodation, perms, response = get_authorized_accommodation(request.user, aid)
    if response:
        return response
    if request.method == "GET":
        return JsonResponse({"rooms": accommodation_data(accommodation, include_rooms=True)["room_list"]})
    if request.user.role == "admin":
        return error("Administrators can only review and moderate accommodations.", 403)
    if request.method in ("POST", "PATCH") and not perms["details"]:
        return error("You do not have permission to manage rooms.", 403)
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    # POST creates a room unless a room_id is supplied, in which case the
    # documented POST/PATCH contract treats it as an update.
    if request.method == "POST" and not body.get("room_id"):
        label = str(body.get("label", "")).strip()[:40]
        if not label:
            return error("Give the room a label.")
        try:
            price = max(0, int(body.get("price", accommodation.price)))
        except (TypeError, ValueError):
            return error("Price must be a whole number.")
        status = body.get("status", "available")
        if status not in dict(Room.STATUS_CHOICES):
            return error("Choose a valid room status.")
        room_type = str(body.get("room_type", "")).strip()
        if room_type and room_type not in dict(Room.ROOM_TYPE_CHOICES):
            return error("Choose a valid room type.")
        if accommodation.type == "House":
            return error("House listings do not have bookable rooms.")
        try:
            max_occupants = int(body.get("max_occupants", 1))
            bedrooms = int(body.get("bedrooms", 0))
            bathrooms = int(body.get("bathrooms", 0))
        except (TypeError, ValueError):
            return error("Capacity, bedrooms, and bathrooms must be whole numbers.")
        if not 1 <= max_occupants <= 30 or not 0 <= bedrooms <= 100 or not 0 <= bathrooms <= 100:
            return error("Enter a valid capacity, bedroom, and bathroom count.")
        room = Room.objects.create(accommodation=accommodation, label=label,
            room_type=room_type, description=str(body.get("description", "")).strip()[:1000],
            price=price, max_occupants=max_occupants, bedrooms=bedrooms, bathrooms=bathrooms,
            status=status)
        if price > 0:
            RentalPricing.objects.get_or_create(accommodation=accommodation, room=room, period="monthly",
                defaults={"price": price})
        return JsonResponse({"room": room_data(room)}, status=201)
    try:
        room = Room.objects.get(pk=int(body.get("room_id")), accommodation=accommodation)
    except (Room.DoesNotExist, TypeError, ValueError):
        return error("Room not found.", 404)
    if request.method == "DELETE":
        if not perms["manage"]:
            return error("You do not have permission to delete rooms.", 403)
        with transaction.atomic():
            room = Room.objects.select_for_update().get(pk=room.pk)
            if Booking.objects.filter(room=room, status__in=("pending", "approved")).exists():
                return error("This room or unit has a pending or active booking and cannot be deleted. Resolve the request first.", 409)
            room.delete()
        return JsonResponse({"ok": True})
    updates = {}
    if "label" in body:
        label = str(body.get("label", "")).strip()[:40]
        if not label:
            return error("Give the room a label.")
        updates["label"] = label
    if "description" in body:
        updates["description"] = str(body["description"]).strip()[:1000]
    if "room_type" in body:
        room_type = str(body["room_type"]).strip()
        if room_type and room_type not in dict(Room.ROOM_TYPE_CHOICES):
            return error("Choose a valid room type.")
        updates["room_type"] = room_type
    for key, minimum, maximum in (("max_occupants", 1, 30), ("bedrooms", 0, 100), ("bathrooms", 0, 100)):
        if key in body:
            try:
                value = int(body[key])
            except (TypeError, ValueError):
                return error(f"{key.replace('_', ' ').title()} must be a whole number.")
            if not minimum <= value <= maximum:
                return error(f"{key.replace('_', ' ').title()} must be between {minimum} and {maximum}.")
            updates[key] = value
    if "price" in body:
        try:
            updates["price"] = max(0, int(body["price"]))
        except (TypeError, ValueError):
            return error("Price must be a whole number.")
    if "status" in body:
        if body["status"] not in dict(Room.STATUS_CHOICES):
            return error("Choose a valid room status.")
        updates["status"] = body["status"]
    if not updates:
        return error("Choose a room field to update.")
    with transaction.atomic():
        room = Room.objects.select_for_update().get(pk=room.pk)
        requested_capacity = updates.get("max_occupants", room.max_occupants)
        reserved_occupants = sum(Booking.objects.filter(room=room, status="approved").filter(
            Q(rental_end__isnull=True) | Q(rental_end__gte=timezone.localdate())
        ).values_list("guest_count", flat=True))
        if requested_capacity < reserved_occupants:
            return error(f"Capacity cannot be reduced below {reserved_occupants} currently reserved occupant(s).", 409)
        capacity_based = accommodation.type in CAPACITY_BASED_ROOM_TYPES
        if updates.get("status") == "available" and reserved_occupants and not capacity_based:
            return error("A space with an active booking cannot be marked available.", 409)
        if updates.get("status") == "available" and capacity_based and reserved_occupants >= requested_capacity:
            return error("A full room cannot be marked available.", 409)
        if updates.get("status") == "maintenance" and reserved_occupants:
            return error("A space with an active booking cannot be moved into maintenance.", 409)
        for key, value in updates.items():
            setattr(room, key, value)
        room.save(update_fields=list(updates))
        if "max_occupants" in updates and capacity_based:
            recompute_room_status(room)
        if "price" in updates:
            pricing = RentalPricing.objects.filter(
                accommodation=accommodation, room=room, period="monthly", is_active=True
            ).first()
            if updates["price"] > 0:
                if pricing:
                    if pricing.price != updates["price"]:
                        pricing.price = updates["price"]
                        pricing.save(update_fields=["price", "updated_at"])
                else:
                    RentalPricing.objects.create(
                        accommodation=accommodation, room=room, period="monthly",
                        price=updates["price"],
                    )
            elif pricing:
                pricing.is_active = False
                pricing.save(update_fields=["is_active", "updated_at"])
    return JsonResponse({"room": room_data(room)})


def _staff_permission_codes(body):
    codes = []
    if body.get("can_edit_details"):
        codes.append("edit_details")
    if body.get("can_edit_location"):
        codes.append("edit_location")
    if body.get("can_confirm_cash_payments"):
        codes.append("confirm_cash_payments")
    return codes


@require_http_methods(["GET", "POST", "PATCH", "DELETE"])
def manage_staff(request, aid):
    accommodation, perms, response = get_authorized_accommodation(request.user, aid, "manage")
    if response:
        return response
    if request.method == "GET":
        assignments = StaffAssignment.objects.filter(accommodation=accommodation).select_related("staff").prefetch_related("permissions")
        return JsonResponse({"staff": [
            {"id": item.staff_id, "name": item.staff.name, "email": item.staff.email,
             "can_edit_details": any(p.code == "edit_details" for p in item.permissions.all()),
             "can_edit_location": any(p.code == "edit_location" for p in item.permissions.all()),
             "can_confirm_cash_payments": any(p.code == "confirm_cash_payments" for p in item.permissions.all())}
            for item in assignments
        ]})
    if request.user.role == "admin":
        return error("Administrators can only review and moderate accommodations.", 403)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    if request.method == "POST":
        email = str(body.get("email", "")).strip().lower()
        if not email:
            return error("Enter a Staybnb staff account email address.")
        staff = User.objects.filter(email=email, role="staff", is_active=True).first()
        if not staff:
            return error("No active Staybnb staff account found with that email.")
        if StaffAssignment.objects.filter(staff=staff, accommodation=accommodation).exists():
            return error("That staff account is already assigned to this property.", 409)
        codes = _staff_permission_codes(body)
        with transaction.atomic():
            assignment = StaffAssignment.objects.create(staff=staff, accommodation=accommodation)
            if codes:
                StaffPermission.objects.bulk_create([
                    StaffPermission(assignment=assignment, code=code) for code in codes
                ])
        return JsonResponse({"id": assignment.id}, status=201)
    try:
        assignment = StaffAssignment.objects.get(staff_id=int(body.get("staff_id")), accommodation=accommodation)
    except (StaffAssignment.DoesNotExist, TypeError, ValueError):
        return error("Staff assignment not found.", 404)
    if request.method == "DELETE":
        assignment.delete()
        return JsonResponse({"ok": True})
    codes = _staff_permission_codes(body)
    with transaction.atomic():
        assignment.permissions.all().delete()
        StaffPermission.objects.bulk_create([
            StaffPermission(assignment=assignment, code=code) for code in codes
        ])
    return JsonResponse({"ok": True})


@require_http_methods(["GET", "POST"])
def manage_requests(request):
    if not request.user.is_authenticated:
        return error("Sign in with a property-team account to continue.", 401)
    if request.user.role not in ("owner", "staff"):
        return error("Booking requests are managed by property owners and staff.", 403)
    ids = scoped_accommodations(request.user).values_list("id", flat=True)
    if request.method == "GET":
        bookings = Booking.objects.filter(accommodation_id__in=ids).select_related(
            "accommodation", "seeker", "room"
        )
        inquiries = Inquiry.objects.filter(accommodation_id__in=ids).select_related("accommodation")
        return JsonResponse({
            "bookings": [booking_request_data(item) for item in bookings],
            "inquiries": [inquiry_data(item) for item in inquiries],
            "status_counts": {
                status: bookings.filter(status=status).count()
                for status in ("pending", "approved", "declined", "cancelled", "completed", "terminated")
            },
            "new_inquiries": inquiries.filter(status="new").count(),
        })
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    if body.get("kind") == "booking":
        requested_status = body.get("status")
        if request.user.role == "staff" or requested_status not in ("approved", "declined", "cancelled", "completed", "terminated"):
            return error("You do not have permission to decide this booking.", 403)
        with transaction.atomic():
            booking = Booking.objects.select_for_update().filter(
                pk=body.get("id"), accommodation_id__in=ids
            ).first()
            if not booking:
                return error("Booking not found.", 404)
            if booking.status == "approved" and requested_status in ("cancelled", "completed", "terminated"):
                if request.user.role == "staff":
                    return error("Staff cannot change booking lifecycle status.", 403)
                if requested_status == "cancelled" and booking.payments.exists():
                    return error("This booking has payment records. Use the termination workflow so payment history remains intact.", 409)
                if requested_status == "completed" and (not booking.rental_end or booking.rental_end > timezone.localdate()):
                    return error("A booking cannot be completed before its rental period ends.", 409)
                booking.status = requested_status
                booking.save(update_fields=["status"])
                if booking.room_id:
                    room = Room.objects.select_for_update().get(pk=booking.room_id)
                    recompute_room_status(room)
                return JsonResponse({"ok": True, "status": booking.status})
            if booking.status != "pending":
                return error("This booking has already been reviewed or closed.", 409)
            if requested_status not in ("approved", "declined", "cancelled"):
                return error("Pending requests can only be approved, rejected, or cancelled.", 400)
            if requested_status == "approved":
                if booking.room_id:
                    room = Room.objects.select_for_update().filter(
                        pk=booking.room_id,
                        accommodation_id=booking.accommodation_id,
                    ).first()
                    if not room or room.status == "maintenance":
                        return error("This room is unavailable for booking.", 409)
                    occupied = sum(Booking.objects.filter(room=room, status="approved").values_list("guest_count", flat=True))
                    capacity_based = booking.accommodation.type in CAPACITY_BASED_ROOM_TYPES
                    if capacity_based:
                        if room.status == "occupied" and occupied < room.max_occupants:
                            return error("This room is marked occupied by the property team.", 409)
                        remaining = max(0, room.max_occupants - occupied)
                        if booking.guest_count > remaining:
                            return error(f"Insufficient capacity: only {remaining} {'slot' if remaining == 1 else 'slots'} remain.", 409)
                    elif occupied or room.status == "occupied" or booking.guest_count > room.max_occupants:
                        return error("This room or apartment unit is already reserved or lacks capacity.", 409)
                    # Pending bookings do not reserve slots. Close competing
                    # requests only when the approved booking fills the space.
                    slots_left = max(0, room.max_occupants - occupied - booking.guest_count)
                    if not capacity_based or slots_left == 0:
                        Booking.objects.filter(room_id=booking.room_id, status="pending").exclude(pk=booking.pk).update(status="declined")
                    room.status = "occupied" if (not capacity_based or slots_left == 0) else "available"
                    room.save(update_fields=["status"])
                else:
                    accommodation = Accommodation.objects.select_for_update().get(pk=booking.accommodation_id)
                    if accommodation.type != "House" or booking.guest_count > accommodation.max_occupants:
                        return error("The house booking exceeds its capacity or is not bookable as a whole property.", 409)
                    active = Booking.objects.filter(accommodation=accommodation, room__isnull=True, status="approved").exists()
                    if active:
                        return error("This house is already reserved.", 409)
                    Booking.objects.filter(accommodation=accommodation, room__isnull=True, status="pending").exclude(pk=booking.pk).update(status="declined")
                booking.status = "approved"
                booking.save(update_fields=["status"])
                if booking.rental_total_amount > 0:
                    create_move_in_payment(booking)
            else:
                booking.status = requested_status
                booking.save(update_fields=["status"])
        return JsonResponse({"ok": True, "status": booking.status})
    if body.get("kind") == "inquiry":
        inquiry = Inquiry.objects.filter(pk=body.get("id"), accommodation_id__in=ids).first()
        if not inquiry:
            return error("Inquiry not found.", 404)
        inquiry.status = "answered"
        inquiry.save(update_fields=["status"])
        return JsonResponse({"ok": True})
    return error("Choose a booking or inquiry to update.")


@require_http_methods(["GET", "POST", "PATCH"])
def manage_users(request):
    if not request.user.is_authenticated or request.user.role != "admin":
        return error("Administrator access is required.", 403)
    if request.method == "GET":
        return JsonResponse({"users": [
            {"id": item.id, "name": item.name, "email": item.email, "role": item.role,
             "active": item.is_active, "account_status": account_status_for_user(item),
             "status_reason": item.status_reason, "created_at": item.created_at.isoformat()}
            for item in User.objects.order_by("-id")
        ]})
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    if request.method == "POST":
        name = str(body.get("name", "")).strip()[:80]
        email = normalize_email(body.get("email", ""))
        email_error = email_validation_error(email)
        password = body.get("password", "")
        role = body.get("role")
        if not name:
            return error("Enter a name.")
        if email_error:
            return error(email_error)
        if role not in ("admin", "owner", "staff", "seeker"):
            return error("Choose a valid account role.")
        if not isinstance(password, str) or len(password) < 8:
            return error("Password must be at least 8 characters.")
        if email_is_registered(email):
            return error("That email is already registered.")
        User.objects.create_user(email=email, name=name, password=password, role=role)
        return JsonResponse({"ok": True}, status=201)
    try:
        user = User.objects.get(pk=int(body.get("id")))
    except (User.DoesNotExist, TypeError, ValueError):
        return error("User not found.", 404)
    if user.id == request.user.id:
        return error("You cannot change your own account here.")
    if "active" in body and "account_status" in body:
        return error("Provide account_status instead of both active and account_status.")
    if "account_status" in body:
        account_status = body["account_status"]
        if account_status not in ("active", "suspended", "deactivated"):
            return error("Choose Active, Suspended, or Deactivated.")
        reason = body.get("status_reason", body.get("reason", ""))
        if not isinstance(reason, str):
            return error("The account status reason must be text.")
        user.account_status = account_status
        user.is_active = account_status == "active"
        user.status_reason = reason.strip()[:500] if account_status != "active" else ""
    elif "active" in body:
        if not isinstance(body["active"], bool):
            return error("Active must be true or false.")
        user.account_status = "active" if body["active"] else "deactivated"
        user.is_active = body["active"]
        reason = body.get("status_reason", body.get("reason", ""))
        if not isinstance(reason, str):
            return error("The account status reason must be text.")
        user.status_reason = reason.strip()[:500] if not body["active"] else ""
    elif "status_reason" in body or "reason" in body:
        return error("Choose an account status before providing a reason.")
    if "role" in body:
        if body["role"] not in ("admin", "owner", "staff", "seeker"):
            return error("Choose a valid account role.")
        user.role = body["role"]
    user.save(update_fields=["is_active", "account_status", "status_reason", "role"])
    return JsonResponse({"ok": True})


@require_http_methods(["GET"])
def system_data(request):
    if not request.user.is_authenticated or request.user.role != "admin":
        return error("Administrator access is required.", 403)
    return JsonResponse({
        "counts": {
            "users": User.objects.count(),
            "accommodations": Accommodation.objects.count(),
            "rooms": Room.objects.count(),
            "bookings": Booking.objects.count(),
            "inquiries": Inquiry.objects.count(),
            "staff_assignments": StaffAssignment.objects.count(),
        },
        "database": str(__import__("django.conf", fromlist=["settings"]).settings.DATABASES["default"]["NAME"]),
    })
