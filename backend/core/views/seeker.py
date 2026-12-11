from .common import *
from ..feature_views.reviews import booking_review_data
from ..rental import add_months, booking_payment_status
from ..lifecycle import (
    extension_available,
    notify_team,
    payment_deadline,
    payment_state,
    process_rental_lifecycle,
    room_occupancy,
)
from ..models import Notification, BookingExtension
from ..verification import (
    WorkflowError,
    identity_payload,
    owner_application_payload,
    submit_identity,
    submit_owner_application,
)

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
        item.status in ("approved", "completed", "active")
        and item.rental_end
        and item.rental_end < timezone.localdate()
    )
    extension = item.extensions.order_by("-id").first()
    can_pay = (
        item.status in ("awaiting_payment", "approved", "confirmed")
        and payment_state(item) in ("unpaid", "failed")
        and timezone.now() < payment_deadline(item)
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
        "payment_status": booking_payment_status(item),
        "payment_state": payment_state(item),
        "payment_deadline": payment_deadline(item).isoformat(),
        "can_pay": can_pay,
        "can_request_extension": extension_available(item),
        "extension": (
            {
                "id": extension.id,
                "requested_months": extension.requested_months,
                "previous_rental_end": extension.previous_rental_end.isoformat(),
                "requested_end": extension.requested_end.isoformat(),
                "amount_due": str(extension.amount_due),
                "status": extension.status,
                "note": extension.note,
            }
            if extension
            else None
        ),
        "awaiting_checkout": bool(
            item.status in ("approved", "confirmed", "active")
            and item.rental_end
            and item.rental_end < timezone.localdate()
        ),
        "approved_at": item.approved_at.isoformat() if item.approved_at else None,
        "confirmed_at": item.confirmed_at.isoformat() if item.confirmed_at else None,
        "activated_at": item.activated_at.isoformat() if item.activated_at else None,
        "expired_at": item.expired_at.isoformat() if item.expired_at else None,
        "checked_out_at": item.checked_out_at.isoformat() if item.checked_out_at else None,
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


def seeker_notifications(bookings, inquiries, user=None):
    rows = []
    if user is not None:
        for row in Notification.objects.filter(user=user).select_related("booking"):
            rows.append({
                "id": f"notification-{row.id}",
                "kind": row.kind,
                "title": row.title,
                "message": row.message,
                "status": row.booking.status if row.booking_id else None,
                "booking_id": row.booking_id,
                "property_id": row.property_id,
                "created_at": row.created_at.isoformat(),
            })
    # Legacy derived rows keep historical statuses visible without duplicating
    # the persisted notifications created by the new lifecycle.
    for item in bookings:
        if item.status not in ("approved", "cancelled", "terminated"):
            continue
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
    process_rental_lifecycle()
    bookings = list(
        Booking.objects.filter(seeker=request.user)
        .select_related("accommodation", "room", "review")
        .prefetch_related("extensions")
    )
    inquiries = list(
        Inquiry.objects.filter(seeker=request.user, status="answered").select_related("accommodation")
    )
    return JsonResponse({
        "user": user_data(request.user),
        "bookings": [seeker_booking_data(item) for item in bookings],
        "notifications": seeker_notifications(bookings, inquiries, user=request.user),
        "preferences": preference_data(seeker_preference_for(request.user)),
        "preference_options": preference_options(),
        "identity_verification": identity_payload(request.user),
        "owner_application": owner_application_payload(request.user),
        "can_request_booking": request.user.identity_verification_status == "approved",
    })


@require_http_methods(["GET", "POST"])
def seeker_identity(request):
    if not request.user.is_authenticated:
        return error("Sign in to manage your identity verification.", 401)
    if request.user.role != "seeker":
        return error("Only a Seeker account can submit identity verification.", 403)
    if request.method == "GET":
        return JsonResponse({"identity_verification": identity_payload(request.user)})
    post, files = multipart_parts(request)
    try:
        verification = submit_identity(request.user, post, files, request)
    except WorkflowError as exc:
        return JsonResponse({"error": exc.message, **exc.details}, status=exc.status)
    request.user.refresh_from_db()
    return JsonResponse(
        {
            "ok": True,
            "user": user_data(request.user),
            "identity_verification": identity_payload(request.user),
            "verification": verification.id,
        },
        status=201,
    )


@require_http_methods(["GET", "POST"])
def seeker_owner_application(request):
    if not request.user.is_authenticated:
        return error("Sign in to manage your owner application.", 401)
    if request.user.role != "seeker":
        return error(
            "Only a Seeker account can apply to become a Property Owner.", 403
        )
    if not request.user.email_verified:
        return error("Verify your email address before applying to become a Property Owner.", 403)
    if request.method == "GET":
        return JsonResponse(
            {"owner_application": owner_application_payload(request.user)}
        )
    post, files = multipart_parts(request)
    try:
        application = submit_owner_application(request.user, post, files)
    except WorkflowError as exc:
        return JsonResponse({"error": exc.message, **exc.details}, status=exc.status)
    request.user.refresh_from_db()
    return JsonResponse(
        {
            "ok": True,
            "user": user_data(request.user),
            "owner_application": owner_application_payload(request.user),
            "application": application.id,
        },
        status=201,
    )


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


@require_http_methods(["POST"])
def request_extension(request, booking_id):
    if not request.user.is_authenticated:
        return error("Sign in to request an extension.", 401)
    if request.user.role != "seeker":
        return error("A seeker account is required to request an extension.", 403)
    process_rental_lifecycle()
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    try:
        months = int(body.get("months"))
    except (TypeError, ValueError):
        return error("Choose how many additional months you need.")
    if not 1 <= months <= 24:
        return error("Extensions must be between 1 and 24 months.")
    with transaction.atomic():
        booking = (
            Booking.objects.select_for_update(of=("self",))
            .select_related("accommodation", "seeker", "room")
            .filter(pk=booking_id, seeker=request.user)
            .first()
        )
        if not booking:
            return error("Booking not found.", 404)
        if booking.status not in ("approved", "confirmed", "active"):
            return error("Only an active or confirmed rental can be extended.", 409)
        if not booking.rental_end:
            return error("This rental has no end date to extend.", 409)
        if extension_available(booking) is False:
            return error("An extension is already pending or this rental can no longer be extended.", 409)
        previous_end = booking.rental_end
        requested_end = add_months(previous_end, months)
        amount = Decimal(booking.monthly_rent_snapshot) * months
        if amount <= 0:
            return error("This rental has no amount configured for an extension.", 409)
        extension = BookingExtension.objects.create(
            booking=booking,
            requested_months=months,
            previous_rental_end=previous_end,
            requested_end=requested_end,
            amount_due=amount,
            note=str(body.get("note", "")).strip()[:500],
            requested_by=request.user,
        )
        notify_team(
            booking,
            f"extension-requested:{extension.pk}",
            "Extension requested",
            f"{request.user.name} requested a {months}-month extension for "
            f"{booking.accommodation.name}, until {requested_end:%b %d, %Y}.",
            kind="extension",
        )
    return JsonResponse({
        "ok": True,
        "extension": {
            "id": extension.id,
            "requested_months": extension.requested_months,
            "previous_rental_end": extension.previous_rental_end.isoformat(),
            "requested_end": extension.requested_end.isoformat(),
            "amount_due": str(extension.amount_due),
            "status": extension.status,
        },
    }, status=201)


