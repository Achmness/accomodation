from .common import *
from ..lifecycle import notify_team, room_occupancy

def home_data(request):
    active = accommodation_queryset().filter(
        status="active", approval_status="approved", listing_state="listed",
        city__iexact=SERVICE_AREA_CITY
    )
    counts = {
        "listings": active.count(),
        "rooms": Room.objects.filter(
            accommodation__status="active",
            accommodation__approval_status="approved",
            accommodation__listing_state="listed",
            accommodation__city__iexact=SERVICE_AREA_CITY,
        ).count(),
        "available": Room.objects.filter(
            accommodation__status="active",
            accommodation__approval_status="approved",
            accommodation__listing_state="listed",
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
        status="active", approval_status="approved", listing_state="listed",
        city__iexact=SERVICE_AREA_CITY
    )
    query = request.GET.get("q", "").strip()[:80]
    property_type = request.GET.get("type", "")
    requested_sort = request.GET.get("sort", "")
    if query:
        qs = qs.filter(
            Q(name__icontains=query)
            | Q(city__icontains=query)
            | Q(address__icontains=query)
            | Q(barangay__icontains=query)
        )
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
        or accommodation.listing_state != "listed"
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
        pk=aid, status="active", approval_status="approved", listing_state="listed",
        city__iexact=SERVICE_AREA_CITY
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
    if not request.user.email_verified:
        return JsonResponse({"error": "Verify your email address before submitting a booking request.", "code": "email_verification_required"}, status=403)
    if request.user.identity_verification_status != "approved":
        return JsonResponse(
            {
                "error": "Complete Identity Verification before submitting a booking request.",
                "code": "identity_verification_required",
            },
            status=403,
        )
    try:
        accommodation = Accommodation.objects.get(
            pk=aid, status="active", approval_status="approved", listing_state="listed",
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
        occupied = room_occupancy(room)
        if room.status == "occupied" and occupied < room.max_occupants:
            return error("That room is marked occupied by the property team.")
        remaining = max(0, room.max_occupants - occupied)
        if guests > remaining:
            return error(f"This room has only {remaining} {'slot' if remaining == 1 else 'slots'} remaining.")
    elif room:
        active = Booking.objects.filter(room=room, status__in=Booking.RESERVED_STATUSES).exists()
        if active or room.status == "occupied":
            return error("That room or apartment unit is already reserved.")
    else:
        active = Booking.objects.filter(accommodation=accommodation, room__isnull=True, status__in=Booking.RESERVED_STATUSES).exists()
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
    notify_team(
        booking,
        f"new-booking:{booking.pk}",
        "New booking request",
        f"{request.user.name} requested {booking.room.label if booking.room_id else 'the whole property'} "
        f"at {accommodation.name}, moving in on {move_in:%b %d, %Y}.",
        kind="booking",
    )
    return JsonResponse({"ok": True, "id": booking.id, "rental_total_amount": str(total), "currency": "PHP",
                         "rental_end": rental_end.isoformat()}, status=201)



