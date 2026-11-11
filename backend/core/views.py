import json
import re
import secrets
from datetime import date
from pathlib import Path

from django.contrib.auth import authenticate, login as auth_login, logout as auth_logout
from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Count, Q
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils.dateparse import parse_date
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

from .models import Accommodation, Booking, Inquiry, Room, StaffAssignment, User
from .permissions import permissions_for

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_UPLOAD_SIZE = 4 * 1024 * 1024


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
    return {"id": room.id, "label": room.label, "price": room.price, "status": room.status}


def accommodation_data(accommodation, include_rooms=False):
    rooms = list(accommodation.rooms.all())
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
        "image": f"/media/uploads/{accommodation.image}" if accommodation.image else None,
        "status": accommodation.status,
        "featured": accommodation.featured,
        "rooms": len(rooms),
        "available": sum(room.status == "available" for room in rooms),
        "occupied": sum(room.status == "occupied" for room in rooms),
        "maintenance": sum(room.status == "maintenance" for room in rooms),
    }
    if include_rooms:
        data["room_list"] = [room_data(room) for room in rooms]
    return data


def accommodation_queryset():
    return Accommodation.objects.select_related("owner").prefetch_related("rooms")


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


def property_fields(body, perms, creating=False):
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
                fields[key] = str(body[key]).strip()[:limit]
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


def save_property_image(request):
    image = request.FILES.get("image")
    if not image:
        return None, None
    suffix = Path(image.name).suffix.lower()
    if suffix not in (".jpg", ".jpeg", ".png", ".webp"):
        return None, "Photo must be a JPG, PNG or WEBP."
    if image.size > MAX_UPLOAD_SIZE:
        return None, "Photo must be 4 MB or smaller."
    filename = f"{secrets.token_hex(8)}{suffix}"
    return default_storage.save(f"uploads/{filename}", image).split("/")[-1], None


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
    active = accommodation_queryset().filter(status="active")
    counts = {
        "listings": active.count(),
        "rooms": Room.objects.filter(accommodation__status="active").count(),
        "available": Room.objects.filter(
            accommodation__status="active", status="available"
        ).count(),
    }
    categories = {
        item["type"]: item["count"]
        for item in active.values("type").annotate(count=Count("id"))
    }
    featured = active.order_by("-featured", "-id")[:6]
    markers = active.exclude(lat__isnull=True).exclude(lng__isnull=True)
    return JsonResponse({
        "stats": {**counts, "owners": User.objects.filter(role="owner", is_active=True).count()},
        "categories": categories,
        "featured": [accommodation_data(item) for item in featured],
        "markers": [accommodation_data(item) for item in markers],
        "types": Accommodation.TYPES,
    })


@require_http_methods(["GET"])
def properties(request):
    qs = accommodation_queryset().filter(status="active")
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
    qs = qs.order_by(*ordering[sort])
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
    if accommodation.status != "active" and not permissions_for(request.user, accommodation):
        return error("Property not found.", 404)
    return JsonResponse({"property": accommodation_data(accommodation, include_rooms=True)})


@require_http_methods(["POST"])
def create_inquiry(request, aid):
    if not Accommodation.objects.filter(pk=aid, status="active").exists():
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
        accommodation = Accommodation.objects.get(pk=aid, status="active")
    except Accommodation.DoesNotExist:
        return error("Property not found.", 404)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    move_in = parse_date(str(body.get("move_in", "")))
    if not move_in or move_in < date.today():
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
    booking = Booking.objects.create(
        accommodation=accommodation,
        room=room,
        seeker=request.user,
        move_in=move_in,
        note=str(body.get("note", "")).strip()[:500],
    )
    return JsonResponse({"ok": True, "id": booking.id}, status=201)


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
    image, upload_error = save_property_image(request)
    if upload_error:
        return error(upload_error)
    accommodation = Accommodation.objects.create(owner=owner, image=image, **fields)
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
        accommodation.delete()
        return JsonResponse({"ok": True})
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    fields, validation_error = property_fields(
        body, {**perms, "admin": request.user.role == "admin"}
    )
    if validation_error:
        return error(validation_error)
    image, upload_error = save_property_image(request)
    if upload_error:
        return error(upload_error)
    if image and perms["details"]:
        fields["image"] = image
    for key, value in fields.items():
        setattr(accommodation, key, value)
    if fields:
        accommodation.save(update_fields=list(fields))
    return JsonResponse({"property": accommodation_data(accommodation, include_rooms=True)})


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
        assignments = StaffAssignment.objects.filter(accommodation=accommodation).select_related("staff")
        return JsonResponse({"staff": [
            {"id": item.staff_id, "name": item.staff.name, "email": item.staff.email,
             "can_edit_details": item.can_edit_details, "can_edit_location": item.can_edit_location}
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
    assignment.can_edit_details = bool(body.get("can_edit_details"))
    assignment.can_edit_location = bool(body.get("can_edit_location"))
    assignment.save(update_fields=["can_edit_details", "can_edit_location"])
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
                 "move_in": item.move_in.isoformat(), "note": item.note, "status": item.status}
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
            booking.status = body["status"]
            booking.save(update_fields=["status"])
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
