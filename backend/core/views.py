import json
import re
import secrets
from datetime import date
from pathlib import Path

from django.contrib.auth import authenticate, login as auth_login, logout as auth_logout
from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Avg, Count, Max, Q
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils.dateparse import parse_date
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

from .models import Accommodation, Booking, Inquiry, PropertyImage, Room, StaffAssignment, StaffPermission, User
from .permissions import permissions_for
from .rental import rental_end_date, create_installment_schedule
from .models import RentalPricing

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_UPLOAD_SIZE = 4 * 1024 * 1024
SERVICE_AREA_CITY = "Minglanilla"
# A conservative coordinate envelope around Minglanilla. City validation is
# authoritative in this app; the envelope rejects pins clearly outside it.
SERVICE_AREA_BOUNDS = {
    "lat_min": 10.16,
    "lat_max": 10.32,
    "lng_min": 123.66,
    "lng_max": 123.84,
}


def json_body(request):
    try:
        body = json.loads(request.body or b"{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None
    return body if isinstance(body, dict) else None


def request_data(request):
    if request.content_type and request.content_type.startswith("multipart/form-data"):
        data = request.POST.dict()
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
    return {"id": user.id, "name": user.name, "email": user.email, "role": user.role}


def room_data(room):
    return {"id": room.id, "label": room.label, "price": room.price, "status": room.status,
            "images": [property_image_data(photo) for photo in room.images.all()]}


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


def accommodation_data(accommodation, include_rooms=False):
    rooms = list(accommodation.rooms.all())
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
        "address": accommodation.address,
        "city": accommodation.city,
        "price": accommodation.price,
        "lat": accommodation.lat,
        "lng": accommodation.lng,
        "image": default_storage.url(cover.image) if cover else None,
        "status": accommodation.status,
        "featured": accommodation.featured,
        "rooms": len(rooms),
        "available": sum(room.status == "available" for room in rooms),
        "occupied": sum(room.status == "occupied" for room in rooms),
        "maintenance": sum(room.status == "maintenance" for room in rooms),
        "room_types": list(dict.fromkeys(room.label for room in rooms)),
    }
    if hasattr(accommodation, "review_rating"):
        data["rating"] = round(float(accommodation.review_rating), 1) if accommodation.review_rating is not None else None
        data["review_count"] = accommodation.review_count
    if include_rooms:
        data["room_list"] = [room_data(room) for room in rooms]
        data["images"] = [property_image_data(item) for item in images]
        data["rental_pricing"] = [
            {"id": row.id, "room_id": row.room_id, "period": row.period, "price": str(row.price),
             "minimum_duration": row.minimum_duration, "first_installment_due": row.first_installment_due}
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
        if "price" in body:
            try:
                fields["price"] = max(0, int(body["price"]))
            except (TypeError, ValueError):
                return None, "Price must be a whole number."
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
    if perms.get("admin") and "featured" in body:
        fields["featured"] = bool(body["featured"])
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
        if lat is not None and not (
            SERVICE_AREA_BOUNDS["lat_min"] <= lat <= SERVICE_AREA_BOUNDS["lat_max"]
            and SERVICE_AREA_BOUNDS["lng_min"] <= lng <= SERVICE_AREA_BOUNDS["lng_max"]
        ):
            return "The map pin must be within the Minglanilla service area."
    return None


def validate_property_images(request):
    uploads = request.FILES.getlist("images") or request.FILES.getlist("image")
    category = request.POST.get("photo_category", "general")
    caption = request.POST.get("photo_caption", "").strip()[:160]
    if category not in dict(PropertyImage.CATEGORY_CHOICES):
        return None, None, None, "Choose a valid photo category."
    for image in uploads:
        suffix = Path(image.name).suffix.lower()
        if suffix not in (".jpg", ".jpeg", ".png", ".webp"):
            return None, None, None, "Photos must be JPG, PNG or WEBP files."
        if image.size > MAX_UPLOAD_SIZE:
            return None, None, None, "Each photo must be 4 MB or smaller."
    return uploads, category, caption, None


def save_property_images(accommodation, uploads, category="general", caption=""):
    if not uploads:
        return []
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


@require_http_methods(["POST"])
def login_view(request):
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    user = authenticate(request, username=str(body.get("email", "")).strip().lower(),
                        password=body.get("password", ""))
    if not user:
        return error("Wrong email or password, or the account is deactivated.", 400)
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
    email = str(body.get("email", "")).strip().lower()
    password = body.get("password", "")
    role = body.get("role") if body.get("role") in ("seeker", "owner") else "seeker"
    if not name or not EMAIL_RE.match(email):
        return error("Enter your name and a valid email.")
    if not isinstance(password, str) or len(password) < 8 or password != body.get("confirm"):
        return error("Password must be at least 8 characters and match the confirmation.")
    if User.objects.filter(email=email).exists():
        return error("That email is already registered.")
    user = User.objects.create_user(email=email, name=name, password=password, role=role)
    auth_login(request, user)
    return JsonResponse({"user": user_data(user)}, status=201)


@require_http_methods(["GET"])
def home_data(request):
    active = accommodation_queryset().filter(status="active", city__iexact=SERVICE_AREA_CITY)
    counts = {
        "listings": active.count(),
        "rooms": Room.objects.filter(accommodation__status="active", accommodation__city__iexact=SERVICE_AREA_CITY).count(),
        "available": Room.objects.filter(
            accommodation__status="active", accommodation__city__iexact=SERVICE_AREA_CITY, status="available"
        ).count(),
    }
    categories = {
        item["type"]: item["count"]
        for item in active.values("type").annotate(count=Count("id"))
    }
    featured = active.order_by("-featured", "-id")[:6]
    markers = active.filter(
        lat__gte=SERVICE_AREA_BOUNDS["lat_min"], lat__lte=SERVICE_AREA_BOUNDS["lat_max"],
        lng__gte=SERVICE_AREA_BOUNDS["lng_min"], lng__lte=SERVICE_AREA_BOUNDS["lng_max"],
    )
    return JsonResponse({
        "stats": {**counts, "owners": User.objects.filter(role="owner", is_active=True).count()},
        "categories": categories,
        "featured": [accommodation_data(item) for item in featured],
        "markers": [accommodation_data(item) for item in markers],
        "types": Accommodation.TYPES,
    })


@require_http_methods(["GET"])
def properties(request):
    qs = accommodation_queryset().filter(status="active", city__iexact=SERVICE_AREA_CITY)
    query = request.GET.get("q", "").strip()[:80]
    property_type = request.GET.get("type", "")
    sort = request.GET.get("sort", "newest")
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
    sort = sort if sort in ordering else "newest"
    qs = qs.annotate(review_rating=Avg("reviews__rating"), review_count=Count("reviews")).order_by(*ordering[sort])
    return JsonResponse({
        "results": [accommodation_data(item) for item in qs],
        "types": Accommodation.TYPES,
        "filters": {"q": query, "type": property_type, "sort": sort, "max_price": max_price},
    })


@require_http_methods(["GET"])
def property_detail(request, aid):
    try:
        accommodation = accommodation_queryset().get(pk=aid)
    except Accommodation.DoesNotExist:
        return error("Property not found.", 404)
    if (accommodation.status != "active" or accommodation.city.casefold() != SERVICE_AREA_CITY.casefold()) and not permissions_for(request.user, accommodation):
        return error("Property not found.", 404)
    return JsonResponse({"property": accommodation_data(accommodation, include_rooms=True)})


@require_http_methods(["POST"])
def create_inquiry(request, aid):
    if not Accommodation.objects.filter(pk=aid, status="active", city__iexact=SERVICE_AREA_CITY).exists():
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
        accommodation = Accommodation.objects.get(pk=aid, status="active", city__iexact=SERVICE_AREA_CITY)
    except Accommodation.DoesNotExist:
        return error("Property not found.", 404)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    move_in = parse_date(str(body.get("move_in", "")))
    if not move_in or move_in < timezone.localdate():
        return error("Choose a valid move-in date (today or later).")
    room = None
    room_id = body.get("room_id")
    if room_id not in (None, ""):
        try:
            room_id = int(room_id)
        except (TypeError, ValueError):
            return error("Choose a valid room.")
        room = Room.objects.filter(
            pk=room_id, accommodation=accommodation, status="available"
        ).first()
        if not room:
            return error("That room is no longer available. Choose another room.")
    period = str(body.get("rental_period", "monthly"))
    if period not in ("daily", "weekly", "monthly"):
        return error("Choose daily, weekly or monthly rental.")
    try:
        duration = int(body.get("rental_duration", 1))
        guests = int(body.get("guest_count", 1))
    except (TypeError, ValueError):
        return error("Rental duration and guest count must be whole numbers.")
    if not 1 <= duration <= 24 or not 1 <= guests <= 30:
        return error("Rental duration must be 1–24 periods and guests must be 1–30.")
    pricing = RentalPricing.objects.filter(accommodation=accommodation, room=room, period=period, is_active=True).first()
    if not pricing and period == "monthly":
        legacy_price = room.price if room else accommodation.price
        if legacy_price > 0:
            pricing = RentalPricing.objects.create(accommodation=accommodation, room=room, period="monthly", price=legacy_price)
    if not pricing:
        return error("This property has no active price for the selected rental period.")
    if duration < pricing.minimum_duration:
        return error(f"Minimum rental duration is {pricing.minimum_duration} {period} period(s).")
    try:
        from decimal import Decimal
        unit_price = Decimal(pricing.price)
        total = unit_price * duration
        rental_end = rental_end_date(move_in, period, duration)
    except (ValueError, TypeError):
        return error("The rental details are invalid.")
    booking = Booking.objects.create(
        accommodation=accommodation,
        room=room,
        seeker=request.user,
        move_in=move_in,
        note=str(body.get("note", "")).strip()[:500],
        monthly_rent_snapshot=room.price if room else accommodation.price,
        rental_period=period,
        rental_duration=duration,
        rental_end=rental_end,
        rental_unit_price_snapshot=unit_price,
        rental_total_amount=total,
        guest_count=guests,
        first_installment_due=pricing.first_installment_due,
    )
    return JsonResponse({"ok": True, "id": booking.id, "rental_total_amount": str(total), "currency": "PHP",
                         "rental_end": rental_end.isoformat()}, status=201)


@require_http_methods(["GET"])
def dashboard_home(request):
    if not can_manage_dashboard(request.user):
        return error("Sign in with a property-team account to continue.", 401)
    accommodations = scoped_accommodations(request.user)
    ids = list(accommodations.values_list("id", flat=True))
    bookings = Booking.objects.filter(accommodation_id__in=ids)
    inquiries = Inquiry.objects.filter(accommodation_id__in=ids)
    data = {
        "user": user_data(request.user),
        "accommodations": [accommodation_data(item, include_rooms=True) for item in accommodations],
        "pending_bookings": bookings.filter(status="pending").count(),
        "new_inquiries": inquiries.filter(status="new").count(),
        "booking_requests": [
            {
                "id": item.id, "accommodation_id": item.accommodation_id,
                "accommodation": item.accommodation.name, "seeker": item.seeker.name,
                "email": item.seeker.email, "room": item.room.label if item.room else None,
                "move_in": item.move_in.isoformat(), "note": item.note, "status": item.status,
                "monthly_rent_snapshot": item.monthly_rent_snapshot,
                "rental_period": item.rental_period, "rental_duration": item.rental_duration,
                "rental_end": item.rental_end.isoformat() if item.rental_end else None,
                "rental_total_amount": str(item.rental_total_amount),
            }
            for item in bookings.select_related("accommodation", "seeker", "room")
        ],
        "inquiries": [
            {
                "id": item.id, "accommodation_id": item.accommodation_id,
                "accommodation": item.accommodation.name, "name": item.name,
                "email": item.email, "message": item.message, "status": item.status,
            }
            for item in inquiries.select_related("accommodation")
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
    if request.user.role == "staff":
        return error("Property managers cannot create accommodations.", 403)
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    owner = request.user
    if request.user.role == "admin":
        try:
            owner = User.objects.get(pk=int(body.get("owner_id")), role="owner", is_active=True)
        except (User.DoesNotExist, TypeError, ValueError):
            return error("Select an active property owner.")
    if not str(body.get("name", "")).strip():
        return error("A property name is required.")
    fields, validation_error = property_fields(body, {"details": True, "location": True, "manage": True,
                                                       "admin": request.user.role == "admin"}, creating=True)
    if validation_error:
        return error(validation_error)
    validation_error = validate_service_area(fields, creating=True)
    if validation_error:
        return error(validation_error)
    uploads, category, caption, upload_error = validate_property_images(request)
    if upload_error:
        return error(upload_error)
    accommodation = Accommodation.objects.create(owner=owner, **fields)
    if accommodation.price > 0:
        RentalPricing.objects.get_or_create(accommodation=accommodation, room=None, period="monthly",
            defaults={"price": accommodation.price})
    save_property_images(accommodation, uploads, category, caption)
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
        image_paths = list(accommodation.images.values_list("image", flat=True))
        accommodation.delete()
        for image_path in image_paths:
            default_storage.delete(image_path)
        return JsonResponse({"ok": True})
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    fields, validation_error = property_fields(
        body, {**perms, "admin": request.user.role == "admin"}, current=accommodation
    )
    if validation_error:
        return error(validation_error)
    if any(key in fields for key in ("city", "lat", "lng")):
        validation_error = validate_service_area(fields, current=accommodation)
        if validation_error:
            return error(validation_error)
    uploads = []
    if request.FILES and not perms["details"]:
        return error("You do not have permission to change property photos.", 403)
    uploads, category, caption, upload_error = validate_property_images(request)
    if upload_error:
        return error(upload_error)
    for key, value in fields.items():
        setattr(accommodation, key, value)
    if fields:
        accommodation.save(update_fields=list(fields))
    save_property_images(accommodation, uploads, category, caption)
    return JsonResponse({"property": accommodation_data(accommodation, include_rooms=True)})


@require_http_methods(["GET", "POST", "PATCH", "DELETE"])
def manage_property_images(request, aid):
    accommodation, perms, response = get_authorized_accommodation(request.user, aid)
    if response:
        return response
    if request.method == "GET":
        return JsonResponse({"images": [property_image_data(item) for item in accommodation.images.all()]})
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
        return JsonResponse({"rooms": [room_data(item) for item in accommodation.rooms.all()]})
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    if request.method == "POST":
        label = str(body.get("label", "")).strip()[:40]
        if not label:
            return error("Give the room a label.")
        try:
            price = max(0, int(body.get("price", accommodation.price)))
        except (TypeError, ValueError):
            return error("Price must be a whole number.")
        room = Room.objects.create(accommodation=accommodation, label=label, price=price)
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
        room.delete()
        return JsonResponse({"ok": True})
    status = body.get("status")
    if status not in dict(Room.STATUS_CHOICES):
        return error("Choose a valid room status.")
    room.status = status
    room.save(update_fields=["status"])
    return JsonResponse({"room": room_data(room)})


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
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    if request.method == "POST":
        email = str(body.get("email", "")).strip().lower()
        staff = User.objects.filter(email=email, role="staff", is_active=True).first()
        if not staff:
            return error("No active property-management account with that email.")
        assignment, _ = StaffAssignment.objects.get_or_create(staff=staff, accommodation=accommodation)
        return JsonResponse({"id": assignment.id}, status=201)
    try:
        assignment = StaffAssignment.objects.get(staff_id=int(body.get("staff_id")), accommodation=accommodation)
    except (StaffAssignment.DoesNotExist, TypeError, ValueError):
        return error("Staff assignment not found.", 404)
    if request.method == "DELETE":
        assignment.delete()
        return JsonResponse({"ok": True})
    codes = []
    if body.get("can_edit_details"):
        codes.append("edit_details")
    if body.get("can_edit_location"):
        codes.append("edit_location")
    if body.get("can_confirm_cash_payments"):
        codes.append("confirm_cash_payments")
    with transaction.atomic():
        assignment.permissions.all().delete()
        StaffPermission.objects.bulk_create([
            StaffPermission(assignment=assignment, code=code) for code in codes
        ])
    return JsonResponse({"ok": True})


@require_http_methods(["GET", "POST"])
def manage_requests(request):
    if not can_manage_dashboard(request.user):
        return error("Sign in with a property-team account to continue.", 401)
    ids = scoped_accommodations(request.user).values_list("id", flat=True)
    if request.method == "GET":
        bookings = Booking.objects.filter(accommodation_id__in=ids).select_related(
            "accommodation", "seeker", "room"
        )
        inquiries = Inquiry.objects.filter(accommodation_id__in=ids).select_related("accommodation")
        return JsonResponse({
            "bookings": [
                {"id": item.id, "accommodation_id": item.accommodation_id,
                 "accommodation": item.accommodation.name, "seeker": item.seeker.name,
                 "email": item.seeker.email, "room": item.room.label if item.room else None,
                 "move_in": item.move_in.isoformat(), "note": item.note, "status": item.status,
                 "monthly_rent_snapshot": item.monthly_rent_snapshot,
                 "rental_period": item.rental_period, "rental_duration": item.rental_duration,
                 "rental_end": item.rental_end.isoformat() if item.rental_end else None,
                 "rental_total_amount": str(item.rental_total_amount)}
                for item in bookings
            ],
            "inquiries": [
                {"id": item.id, "accommodation_id": item.accommodation_id,
                 "accommodation": item.accommodation.name, "name": item.name,
                 "email": item.email, "message": item.message, "status": item.status}
                for item in inquiries
            ],
        })
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    if body.get("kind") == "booking":
        if request.user.role == "staff" or body.get("status") not in ("approved", "declined"):
            return error("You do not have permission to decide this booking.", 403)
        with transaction.atomic():
            booking = Booking.objects.select_for_update().filter(
                pk=body.get("id"), accommodation_id__in=ids
            ).first()
            if not booking:
                return error("Booking not found.", 404)
            if booking.status != "pending":
                return error("This booking has already been reviewed.", 409)
            if body["status"] == "approved" and booking.room_id:
                room_updated = Room.objects.filter(
                    pk=booking.room_id, status="available"
                ).update(status="occupied")
                if not room_updated:
                    return error("This room is no longer available.", 409)
                Booking.objects.filter(
                    room_id=booking.room_id,
                    status="pending",
                ).exclude(pk=booking.pk).update(status="declined")
            booking.status = body["status"]
            booking.save(update_fields=["status"])
            if booking.status == "approved" and booking.rental_total_amount > 0:
                create_installment_schedule(booking)
        return JsonResponse({"ok": True})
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
             "active": item.is_active}
            for item in User.objects.order_by("-id")
        ]})
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    if request.method == "POST":
        name = str(body.get("name", "")).strip()[:80]
        email = str(body.get("email", "")).strip().lower()
        password = body.get("password", "")
        role = body.get("role")
        if not name or not EMAIL_RE.match(email) or role not in ("admin", "owner", "staff", "seeker") or not isinstance(password, str) or len(password) < 8:
            return error("Name, valid email, role and an 8+ character password are required.")
        if User.objects.filter(email=email).exists():
            return error("That email already exists.")
        User.objects.create_user(email=email, name=name, password=password, role=role)
        return JsonResponse({"ok": True}, status=201)
    try:
        user = User.objects.get(pk=int(body.get("id")))
    except (User.DoesNotExist, TypeError, ValueError):
        return error("User not found.", 404)
    if user.id == request.user.id:
        return error("You cannot change your own account here.")
    if "active" in body:
        user.is_active = bool(body["active"])
    if "role" in body:
        if body["role"] not in ("admin", "owner", "staff", "seeker"):
            return error("Choose a valid account role.")
        user.role = body["role"]
    user.save(update_fields=["is_active", "role"])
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
