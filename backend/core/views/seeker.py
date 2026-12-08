from .common import *
from ..feature_views.reviews import booking_review_data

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


