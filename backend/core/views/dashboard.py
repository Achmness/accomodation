from .common import *
from ..rental import cancel_unpaid_post_move_in_bookings, create_move_in_payment, create_extension_payment
from ..lifecycle import (
    extension_available,
    notify_seeker,
    notify_team,
    process_rental_lifecycle,
    release_capacity,
    room_occupancy,
)
from ..models import (
    Accommodation,
    AdminDecisionLog,
    BookingExtension,
    DocumentAccessLog,
    IdentityVerification,
    Notification,
    OwnerApplication,
    Payment,
    PropertyReactivationRequest,
    PropertyRemovalRequest,
    User,
)
from ..verification import (
    WorkflowError,
    document_response,
    identity_data,
    log_decision,
    log_document_access,
    owner_application_data,
    reactivation_data,
    removal_blockers,
    removal_data,
    review_identity,
    review_owner_application,
    review_reactivation,
    review_removal,
    submit_reactivation,
    submit_removal,
)


def workflow_error_response(exc):
    return JsonResponse({"error": exc.message, **exc.details}, status=exc.status)


def request_scoped_accommodations(user):
    """Accommodations whose booking requests this user may review.

    Owners and admins keep their full property scope. Staff are limited to
    properties where they hold the per-property ``manage_requests`` permission.
    """
    qs = scoped_accommodations(user)
    if user.role != "staff":
        return qs
    allowed_ids = [
        item.id
        for item in qs
        if (permissions_for(user, item) or {}).get("requests")
    ]
    return qs.filter(id__in=allowed_ids)


def dashboard_home(request):
    if not can_manage_dashboard(request.user):
        return error("Sign in with a property-team account to continue.", 401)
    if request.user.role != "admin":
        process_rental_lifecycle()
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
        data["review_counts"] = {
            "pending_seeker_verifications": User.objects.filter(
                identity_verification_status="pending"
            ).count(),
            "pending_owner_applications": OwnerApplication.objects.filter(
                status="pending"
            ).count(),
            "pending_property_approvals": Accommodation.objects.filter(
                approval_status="pending", listing_state="listed"
            ).count(),
            "pending_removal_requests": PropertyRemovalRequest.objects.filter(
                status="pending"
            ).count(),
            "pending_reactivation_requests": PropertyReactivationRequest.objects.filter(
                status="pending"
            ).count(),
        }
        data["recent_users"] = [
            {"id": user.id, "name": user.name, "email": user.email, "role": user.role}
            for user in User.objects.order_by("-id")[:6]
        ]
    else:
        ids = list(accommodations.values_list("id", flat=True))
        request_ids = list(
            request_scoped_accommodations(request.user).values_list("id", flat=True)
        )
        bookings = Booking.objects.filter(accommodation_id__in=request_ids)
        inquiries = Inquiry.objects.filter(accommodation_id__in=request_ids)
        extensions = BookingExtension.objects.filter(
            booking__accommodation_id__in=request_ids
        ).select_related("booking__seeker", "booking__accommodation", "booking__room")
        removal_rows = (
            PropertyRemovalRequest.objects.filter(accommodation_id__in=ids)
            .select_related("accommodation", "accommodation__owner", "reviewed_by")
            .order_by("-id")[:50]
        )
        reactivation_rows = (
            PropertyReactivationRequest.objects.filter(accommodation_id__in=ids)
            .select_related("accommodation", "accommodation__owner", "reviewed_by")
            .order_by("-id")[:50]
        )
        data.update({
            "pending_bookings": bookings.filter(status="pending").count(),
            "pending_extensions": extensions.filter(status="pending").count(),
            "new_inquiries": inquiries.filter(status="new").count(),
            "booking_requests": [
                booking_request_data(item)
                for item in bookings.select_related("accommodation", "seeker", "room")
            ],
            "extensions": [
                {
                    "id": row.id,
                    "booking_id": row.booking_id,
                    "seeker": row.booking.seeker.name,
                    "accommodation": row.booking.accommodation.name,
                    "room": row.booking.room.label if row.booking.room_id else None,
                    "requested_months": row.requested_months,
                    "previous_rental_end": row.previous_rental_end.isoformat(),
                    "requested_end": row.requested_end.isoformat(),
                    "amount_due": str(row.amount_due),
                    "status": row.status,
                    "note": row.note,
                    "created_at": row.created_at.isoformat(),
                }
                for row in extensions
            ],
            "inquiries": [
                inquiry_data(item)
                for item in inquiries.select_related("accommodation")
            ],
            "property_removal_requests": [removal_data(row) for row in removal_rows],
            "property_reactivation_requests": [reactivation_data(row) for row in reactivation_rows],
            "notifications": [
                {
                    "id": row.id,
                    "kind": row.kind,
                    "title": row.title,
                    "message": row.message,
                    "booking_id": row.booking_id,
                    "property_id": row.property_id,
                    "created_at": row.created_at.isoformat(),
                }
                for row in Notification.objects.filter(user=request.user)[:50]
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
        return error(
            "Properties cannot be permanently deleted. Submit a property removal request "
            "for Admin review instead.",
            405,
        )
    if request.user.role == "admin":
        return error("Administrators can only review and moderate accommodations.", 403)
    if request.user.role == "staff":
        return error("Staff have view-only access to assigned accommodations.", 403)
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
        occupied = sum(Booking.objects.filter(accommodation=accommodation, room__isnull=True, status__in=Booking.RESERVED_STATUSES).values_list("guest_count", flat=True))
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
        # Read back the persisted values so the response reflects any
        # service-area normalization performed during validation.
        accommodation.refresh_from_db()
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
            previous_status = accommodation.approval_status
            accommodation.approval_status = approval_status
            accommodation.rejection_reason = (
                reason.strip()[:500] if approval_status == "rejected" else ""
            )
            if approval_status != "approved":
                accommodation.featured = False
            accommodation.save(
                update_fields=("approval_status", "rejection_reason", "featured")
            )
            log_decision(
                request.user,
                f"property_moderate_{approval_status}",
                "accommodation",
                accommodation.pk,
                reason.strip(),
                previous_status,
                approval_status,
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
    if request.method == "DELETE" and not perms["manage"]:
        return error("You do not have permission to remove rooms.", 403)
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    def room_field_error(field, message):
        return JsonResponse(
            {"error": "Please correct the highlighted fields.", "fields": {field: message}},
            status=400,
        )
    # POST creates a room unless a room_id is supplied, in which case the
    # documented POST/PATCH contract treats it as an update.
    if request.method == "POST" and not body.get("room_id"):
        label = room_body_label(body)
        if not label:
            return JsonResponse({"error": "Please complete all required fields.", "fields": {"label": "Enter a room or unit name."}}, status=400)
        raw_price = body.get("price", body.get("monthly_price", ""))
        price_text = str(raw_price).strip()
        if price_text:
            try:
                price = int(price_text)
            except (TypeError, ValueError):
                return JsonResponse({"error": "Please correct the highlighted fields.", "fields": {"price": "Price must be a whole number greater than zero."}}, status=400)
            if price <= 0:
                return JsonResponse({"error": "Please correct the highlighted fields.", "fields": {"price": "Price must be greater than zero."}}, status=400)
        else:
            # An empty price intentionally falls back to the property's monthly
            # rent, as described by the add-room form.
            price = int(accommodation.price)
        status = body.get("status", "available")
        if status not in dict(Room.STATUS_CHOICES):
            return error("Choose a valid room status.")
        room_type = room_choice_key(body.get("room_type", ""), Room.ROOM_TYPE_CHOICES)
        if not room_type or room_type == "not_specified":
            return room_field_error("room_type", "Choose a room type or setup.")
        if room_type not in dict(Room.ROOM_TYPE_CHOICES):
            return room_field_error("room_type", "Choose a valid room type.")
        floor = room_choice_key(body.get("floor", ""), Room.FLOOR_CHOICES)
        if not floor or floor == "not_specified":
            return room_field_error("floor", "Choose a floor level.")
        if floor not in dict(Room.FLOOR_CHOICES):
            return room_field_error("floor", "Choose a valid floor / level.")
        cr_type = room_choice_key(body.get("cr_type", ""), Room.CR_TYPE_CHOICES)
        if not cr_type or cr_type == "not_specified":
            return room_field_error("cr_type", "Choose a comfort room setup.")
        if cr_type not in dict(Room.CR_TYPE_CHOICES):
            return room_field_error("cr_type", "Choose a valid comfort room setup.")
        gender_policy = room_choice_key(
            body.get("gender_policy", ""), Room.GENDER_POLICY_CHOICES
        )
        if gender_policy and gender_policy not in dict(Room.GENDER_POLICY_CHOICES):
            return room_field_error("gender_policy", "Choose a valid gender preference.")
        electricity_billing = room_choice_key(
            body.get("electricity_billing", ""), Room.ELECTRICITY_BILLING_CHOICES
        )
        if not electricity_billing:
            return room_field_error("electricity_billing", "Choose an electricity billing option.")
        if electricity_billing not in dict(Room.ELECTRICITY_BILLING_CHOICES):
            return room_field_error("electricity_billing", "Choose a valid electricity billing option.")
        water_billing = room_choice_key(
            body.get("water_billing", ""), Room.WATER_BILLING_CHOICES
        )
        if not water_billing:
            return room_field_error("water_billing", "Choose a water billing option.")
        if water_billing not in dict(Room.WATER_BILLING_CHOICES):
            return room_field_error("water_billing", "Choose a valid water billing option.")
        inclusions = parse_room_inclusions(body.get("inclusions", []))
        if accommodation.type == "House":
            return error("House listings do not have bookable rooms.")
        fields = {}
        capacity_text = str(body.get("max_occupants", "")).strip()
        try:
            max_occupants = int(capacity_text)
        except (TypeError, ValueError):
            fields["max_occupants"] = "Maximum occupants must be a whole number between 1 and 30."
            max_occupants = 0
        if not 1 <= max_occupants <= 30:
            fields["max_occupants"] = "Maximum occupants must be a whole number between 1 and 30."
        try:
            bedrooms = int(str(body.get("bedrooms", 0)).strip() or 0)
        except (TypeError, ValueError):
            fields["bedrooms"] = "Bedrooms must be a whole number from 0 to 100."
            bedrooms = 0
        if not 0 <= bedrooms <= 100:
            fields["bedrooms"] = "Bedrooms must be a whole number from 0 to 100."
        try:
            bathrooms = int(str(body.get("bathrooms", 0)).strip() or 0)
        except (TypeError, ValueError):
            fields["bathrooms"] = "Bathrooms must be a whole number from 0 to 100."
            bathrooms = 0
        if not 0 <= bathrooms <= 100:
            fields["bathrooms"] = "Bathrooms must be a whole number from 0 to 100."
        if fields:
            return JsonResponse({"error": "Please correct the highlighted fields.", "fields": fields}, status=400)
        room = Room.objects.create(accommodation=accommodation, label=label,
            room_type=room_type, floor=floor, cr_type=cr_type,
            gender_policy=gender_policy, inclusions=inclusions,
            electricity_billing=electricity_billing, water_billing=water_billing,
            description=str(body.get("description", "")).strip()[:1000],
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
            if Booking.objects.filter(room=room, status__in=("pending",) + Booking.RESERVED_STATUSES).exists():
                return error("This room or unit has a pending or active booking and cannot be deleted. Resolve the request first.", 409)
            room.delete()
        return JsonResponse({"ok": True})
    updates = {}
    if any(key in body for key in ("label", "name", "room_number", "room_name")):
        label = room_body_label(body)
        if not label:
            return error("Give the room a label.")
        updates["label"] = label
    if "description" in body:
        updates["description"] = str(body["description"]).strip()[:1000]
    if "room_type" in body:
        room_type = room_choice_key(body["room_type"], Room.ROOM_TYPE_CHOICES)
        if not room_type or room_type == "not_specified":
            return room_field_error("room_type", "Choose a room type or setup.")
        if room_type not in dict(Room.ROOM_TYPE_CHOICES):
            return room_field_error("room_type", "Choose a valid room type.")
        updates["room_type"] = room_type
    for field, choices, message in (
        ("floor", Room.FLOOR_CHOICES, "Choose a valid floor / level."),
        ("cr_type", Room.CR_TYPE_CHOICES, "Choose a valid comfort room setup."),
        ("gender_policy", Room.GENDER_POLICY_CHOICES, "Choose a valid gender preference."),
    ):
        if field in body:
            value = room_choice_key(body[field], choices)
            if not value or value == "not_specified":
                return room_field_error(field, message.replace("Choose a valid", "Choose"))
            if value not in dict(choices):
                return room_field_error(field, message)
            updates[field] = value
    for field, choices, message in (
        ("electricity_billing", Room.ELECTRICITY_BILLING_CHOICES, "Choose a valid electricity billing option."),
        ("water_billing", Room.WATER_BILLING_CHOICES, "Choose a valid water billing option."),
    ):
        if field in body:
            value = room_choice_key(body[field], choices)
            if not value:
                return room_field_error(field, message.replace("valid ", ""))
            if value not in dict(choices):
                return room_field_error(field, message)
            updates[field] = value
    if "inclusions" in body:
        updates["inclusions"] = parse_room_inclusions(body["inclusions"])
    for key, minimum, maximum in (("max_occupants", 1, 30), ("bedrooms", 0, 100), ("bathrooms", 0, 100)):
        if key in body:
            try:
                value = int(body[key])
            except (TypeError, ValueError):
                return error(f"{key.replace('_', ' ').title()} must be a whole number.")
            if not minimum <= value <= maximum:
                return error(f"{key.replace('_', ' ').title()} must be between {minimum} and {maximum}.")
            updates[key] = value
    if "price" in body or "monthly_price" in body:
        try:
            raw_price = body.get("price")
            if raw_price in (None, ""):
                raw_price = body.get("monthly_price")
            value = int(raw_price)
        except (TypeError, ValueError):
            return room_field_error("price", "Price must be a whole number greater than zero.")
        if value <= 0:
            return room_field_error("price", "Price must be greater than zero.")
        updates["price"] = value
    if "status" in body:
        if body["status"] not in dict(Room.STATUS_CHOICES):
            return error("Choose a valid room status.")
        updates["status"] = body["status"]
    if not updates:
        return error("Choose a room field to update.")
    with transaction.atomic():
        room = Room.objects.select_for_update().get(pk=room.pk)
        requested_capacity = updates.get("max_occupants", room.max_occupants)
        reserved_occupants = sum(Booking.objects.filter(room=room, status__in=Booking.RESERVED_STATUSES).filter(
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
    if body.get("can_manage_requests"):
        codes.append("manage_requests")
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
             "can_manage_requests": any(p.code == "manage_requests" for p in item.permissions.all()),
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
            return error("Enter a MinglaRent staff account email address.")
        staff = User.objects.filter(email=email, role="staff", is_active=True).first()
        if not staff:
            return error("No active MinglaRent staff account found with that email.")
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
    if not can_manage_dashboard(request.user) or request.user.role not in ("owner", "staff"):
        return error("Booking requests are managed by property owners and staff.", 403)
    ids = list(request_scoped_accommodations(request.user).values_list("id", flat=True))
    if request.user.role == "staff" and not ids:
        return error("You do not have permission to manage booking requests.", 403)
    if request.method == "GET":
        process_rental_lifecycle()
        bookings = Booking.objects.filter(accommodation_id__in=ids).select_related(
            "accommodation", "seeker", "room", "checkout_confirmed_by"
        )
        inquiries = Inquiry.objects.filter(accommodation_id__in=ids).select_related("accommodation")
        extensions = BookingExtension.objects.filter(
            booking__accommodation_id__in=ids
        ).select_related("booking__seeker", "booking__accommodation", "requested_by")
        return JsonResponse({
            "bookings": [booking_request_data(item) for item in bookings],
            "inquiries": [inquiry_data(item) for item in inquiries],
            "extensions": [
                {
                    "id": row.id,
                    "booking_id": row.booking_id,
                    "seeker": row.booking.seeker.name,
                    "accommodation": row.booking.accommodation.name,
                    "room": row.booking.room.label if row.booking.room_id else None,
                    "requested_months": row.requested_months,
                    "previous_rental_end": row.previous_rental_end.isoformat(),
                    "requested_end": row.requested_end.isoformat(),
                    "amount_due": str(row.amount_due),
                    "status": row.status,
                    "note": row.note,
                    "created_at": row.created_at.isoformat(),
                }
                for row in extensions
            ],
            "status_counts": {
                status: bookings.filter(status=status).count()
                for status in (
                    "pending",
                    "awaiting_payment",
                    "confirmed",
                    "active",
                    "expired",
                    "declined",
                    "completed",
                    "approved",
                    "cancelled",
                    "terminated",
                )
            },
            "new_inquiries": inquiries.filter(status="new").count(),
        })
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    if body.get("kind") == "booking":
        requested_status = body.get("status")
        aliases = {
            "approve": "awaiting_payment",
            "approved": "awaiting_payment",
            "awaiting_payment": "awaiting_payment",
            "decline": "declined",
            "declined": "declined",
            "cancel": "cancelled",
            "cancelled": "cancelled",
            "complete": "completed",
            "completed": "completed",
            "terminate": "terminated",
            "terminated": "terminated",
            "active": "active",
        }
        target = aliases.get(requested_status)
        if not target:
            return error("Choose approve, decline, cancel, complete, or terminate.", 400)
        with transaction.atomic():
            preview = (
                Booking.objects.filter(pk=body.get("id"), accommodation_id__in=ids)
                .values("id", "room_id", "accommodation_id")
                .first()
            )
            if not preview:
                return error("Booking not found.", 404)
            # Lock the shared resource first. Concurrent approvals then
            # serialise on the room/property before touching booking rows,
            # which also avoids deadlocks when one approval auto-declines a
            # competing pending request.
            locked_room = None
            locked_accommodation = None
            if target == "awaiting_payment":
                if preview["room_id"]:
                    locked_room = Room.objects.select_for_update().filter(
                        pk=preview["room_id"],
                        accommodation_id=preview["accommodation_id"],
                    ).first()
                else:
                    locked_accommodation = Accommodation.objects.select_for_update().filter(
                        pk=preview["accommodation_id"]
                    ).first()
            booking = Booking.objects.select_for_update(of=("self",)).filter(
                pk=preview["id"]
            ).select_related("accommodation", "room", "seeker").first()
            if not booking:
                return error("Booking not found.", 404)

            if target == "awaiting_payment":
                if booking.status != "pending":
                    return error("Only pending requests can be approved.", 409)
                if booking.room_id:
                    room = locked_room
                    if not room or room.status == "maintenance":
                        return error("This room is unavailable for booking.", 409)
                    occupied = room_occupancy(room)
                    capacity_based = booking.accommodation.type in CAPACITY_BASED_ROOM_TYPES
                    if capacity_based:
                        if room.status == "occupied" and occupied < room.max_occupants:
                            return error("This room is marked occupied by the property team.", 409)
                        remaining = max(0, room.max_occupants - occupied)
                        if booking.guest_count > remaining:
                            return error(f"Insufficient capacity: only {remaining} {'slot' if remaining == 1 else 'slots'} remain.", 409)
                    elif occupied or room.status == "occupied" or booking.guest_count > room.max_occupants:
                        return error("This room or apartment unit is already reserved or lacks capacity.", 409)
                    slots_left = max(0, room.max_occupants - occupied - booking.guest_count)
                    if not capacity_based or slots_left == 0:
                        Booking.objects.filter(room_id=booking.room_id, status="pending").exclude(pk=booking.pk).update(status="declined")
                    room.status = "occupied" if (not capacity_based or slots_left == 0) else "available"
                    room.save(update_fields=["status"])
                else:
                    accommodation = locked_accommodation
                    if not accommodation:
                        return error("This property is unavailable for booking.", 409)
                    if accommodation.type != "House" or booking.guest_count > accommodation.max_occupants:
                        return error("The house booking exceeds its capacity or is not bookable as a whole property.", 409)
                    active = Booking.objects.filter(
                        accommodation=accommodation,
                        room__isnull=True,
                        status__in=Booking.RESERVED_STATUSES,
                    ).exists()
                    if active:
                        return error("This house is already reserved.", 409)
                    Booking.objects.filter(accommodation=accommodation, room__isnull=True, status="pending").exclude(pk=booking.pk).update(status="declined")
                booking.status = "awaiting_payment"
                booking.approved_at = timezone.now()
                booking.save(update_fields=["status", "approved_at"])
                if booking.rental_total_amount > 0:
                    create_move_in_payment(booking)
                notify_seeker(
                    booking,
                    f"booking-approved:{booking.pk}",
                    "Booking approved – payment required",
                    f"Your booking for {booking.accommodation.name} was approved. "
                    f"Pay the full amount of ₱{booking.rental_total_amount:,.2f} by "
                    f"{payment_deadline(booking):%b %d, %Y at %I:%M %p} to confirm your stay.",
                    kind="booking",
                )
                notify_team(
                    booking,
                    f"booking-approved:{booking.pk}",
                    "Booking approved",
                    f"{booking.seeker.name}'s booking at {booking.accommodation.name} "
                    "is now awaiting payment.",
                    kind="booking",
                )
                return JsonResponse({"ok": True, "status": booking.status})

            if target == "declined":
                if booking.status != "pending":
                    return error("This booking has already been reviewed or closed.", 409)
                booking.status = "declined"
                booking.save(update_fields=["status"])
                notify_seeker(
                    booking,
                    f"booking-declined:{booking.pk}",
                    "Booking declined",
                    f"The property team declined your booking request for "
                    f"{booking.accommodation.name}.",
                    kind="booking",
                )
                return JsonResponse({"ok": True, "status": booking.status})

            if target in ("cancelled", "completed", "terminated", "active"):
                if target == "active":
                    return error("Bookings become active automatically once paid and the move-in date arrives.", 409)
                if booking.status in ("pending", "awaiting_payment"):
                    if target != "cancelled":
                        return error("Pending requests can only be cancelled.", 409)
                    booking.status = "cancelled"
                    booking.save(update_fields=["status"])
                    Payment.objects.filter(booking=booking, status="pending").update(status="expired")
                    release_capacity(booking)
                    notify_seeker(
                        booking,
                        f"booking-cancelled:{booking.pk}",
                        "Booking cancelled",
                        f"Your booking for {booking.accommodation.name} was cancelled.",
                        kind="booking",
                    )
                    return JsonResponse({"ok": True, "status": booking.status})
                if booking.status in Booking.RESERVED_STATUSES:
                    if target == "cancelled" and booking.payments.exists():
                        return error("This booking has payment records. Use the termination workflow so payment history remains intact.", 409)
                    if target == "completed" and (not booking.rental_end or booking.rental_end > timezone.localdate()):
                        return error("A booking cannot be completed before its rental period ends.", 409)
                    booking.status = {"cancelled": "cancelled", "completed": "completed", "terminated": "terminated"}[target]
                    if target == "completed":
                        booking.checked_out_at = timezone.now()
                        booking.checkout_confirmed_by = request.user
                        booking.save(update_fields=["status", "checked_out_at", "checkout_confirmed_by"])
                        notify_seeker(
                            booking,
                            f"checkout-confirmed:{booking.pk}",
                            "Checkout confirmed",
                            f"Your stay at {booking.accommodation.name} is now complete. "
                            "Thank you for using MinglaRent.",
                            kind="checkout",
                        )
                    else:
                        booking.save(update_fields=["status"])
                    release_capacity(booking)
                    return JsonResponse({"ok": True, "status": booking.status})
                return error("This booking cannot be changed from its current status.", 409)
        return error("This booking cannot be changed from its current status.", 409)
    if body.get("kind") == "inquiry":
        inquiry = Inquiry.objects.filter(pk=body.get("id"), accommodation_id__in=ids).first()
        if not inquiry:
            return error("Inquiry not found.", 404)
        inquiry.status = "answered"
        inquiry.save(update_fields=["status"])
        return JsonResponse({"ok": True})
    return error("Choose a booking or inquiry to update.")


@require_http_methods(["GET", "POST"])
def manage_booking_extensions(request):
    if not request.user.is_authenticated:
        return error("Sign in with a property-team account to continue.", 401)
    if not can_manage_dashboard(request.user) or request.user.role not in ("owner", "staff"):
        return error("Extensions are reviewed by property owners and staff.", 403)
    ids = list(request_scoped_accommodations(request.user).values_list("id", flat=True))
    if request.user.role == "staff" and not ids:
        return error("You do not have permission to manage booking requests.", 403)
    if request.method == "GET":
        rows = BookingExtension.objects.filter(
            booking__accommodation_id__in=ids
        ).select_related("booking__seeker", "booking__accommodation", "booking__room")
        return JsonResponse({
            "extensions": [
                {
                    "id": row.id,
                    "booking_id": row.booking_id,
                    "seeker": row.booking.seeker.name,
                    "accommodation": row.booking.accommodation.name,
                    "room": row.booking.room.label if row.booking.room_id else None,
                    "requested_months": row.requested_months,
                    "previous_rental_end": row.previous_rental_end.isoformat(),
                    "requested_end": row.requested_end.isoformat(),
                    "amount_due": str(row.amount_due),
                    "status": row.status,
                    "note": row.note,
                    "created_at": row.created_at.isoformat(),
                }
                for row in rows
            ]
        })
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    extension_id = body.get("id")
    decision = body.get("status")
    if decision in ("approve", "approved"):
        decision = "approved"
    if decision in ("decline", "declined"):
        decision = "declined"
    if decision not in ("approved", "declined"):
        return error("Choose approve or decline.", 400)
    with transaction.atomic():
        extension = BookingExtension.objects.select_for_update().filter(
            pk=extension_id, booking__accommodation_id__in=ids
        ).select_related("booking__accommodation", "booking__seeker").first()
        if not extension:
            return error("Extension request not found.", 404)
        if extension.status != "pending":
            return error("This extension has already been reviewed.", 409)
        booking = Booking.objects.select_for_update().get(pk=extension.booking_id)
        extension.status = decision
        extension.decided_by = request.user
        extension.decided_at = timezone.now()
        if decision == "approved":
            booking.rental_end = extension.requested_end
            booking.save(update_fields=["rental_end"])
            create_extension_payment(extension)
            notify_seeker(
                booking,
                f"extension-approved:{extension.pk}",
                "Extension approved – payment required",
                f"Your rental extension at {booking.accommodation.name} was approved "
                f"until {extension.requested_end:%b %d, %Y}. Pay ₱{extension.amount_due:,.2f} "
                f"by {extension.previous_rental_end:%b %d, %Y} to keep the space.",
                kind="extension",
            )
        else:
            notify_seeker(
                booking,
                f"extension-declined:{extension.pk}",
                "Extension declined",
                f"Your extension request for {booking.accommodation.name} was declined. "
                f"Your rental still ends on {booking.rental_end:%b %d, %Y}.",
                kind="extension",
            )
        extension.save(update_fields=("status", "decided_by", "decided_at"))
    return JsonResponse({"ok": True, "status": extension.status})


@require_http_methods(["POST"])
def confirm_checkout(request, booking_id):
    if not request.user.is_authenticated:
        return error("Sign in with a property-team account to continue.", 401)
    if not can_manage_dashboard(request.user) or request.user.role not in ("owner", "staff"):
        return error("Checkout is confirmed by property owners and staff.", 403)
    ids = list(request_scoped_accommodations(request.user).values_list("id", flat=True))
    if request.user.role == "staff" and not ids:
        return error("You do not have permission to manage booking requests.", 403)
    with transaction.atomic():
        booking = Booking.objects.select_for_update(of=("self",)).filter(
            pk=booking_id, accommodation_id__in=ids
        ).select_related("accommodation", "seeker", "room").first()
        if not booking:
            return error("Booking not found.", 404)
        if booking.status not in Booking.RESERVED_STATUSES:
            return error("Only an occupied rental can be checked out.", 409)
        if booking.rental_end and booking.rental_end > timezone.localdate():
            return error("Checkout cannot be confirmed before the rental end date.", 409)
        booking.status = "completed"
        booking.checked_out_at = timezone.now()
        booking.checkout_confirmed_by = request.user
        booking.save(update_fields=("status", "checked_out_at", "checkout_confirmed_by"))
        release_capacity(booking)
        notify_seeker(
            booking,
            f"checkout-confirmed:{booking.pk}",
            "Checkout confirmed",
            f"Your stay at {booking.accommodation.name} is complete. "
            "Thank you for using MinglaRent.",
            kind="checkout",
        )
        notify_team(
            booking,
            f"checkout-confirmed:{booking.pk}",
            "Checkout confirmed",
            f"{booking.seeker.name}'s room at {booking.accommodation.name} has been "
            "released for new bookings.",
            kind="checkout",
        )
    return JsonResponse({"ok": True, "status": booking.status})





@require_http_methods(["GET", "POST", "PATCH"])
def manage_users(request):
    if not request.user.is_authenticated or request.user.role != "admin":
        return error("Administrator access is required.", 403)
    if request.method == "GET":
        users = list(User.objects.order_by("-id"))
        applications = OwnerApplication.objects.select_related("user", "reviewed_by").order_by("-id")
        latest_applications = {}
        for application in applications:
            latest_applications.setdefault(application.user_id, application)
        return JsonResponse({"users": [
            {"id": item.id, "name": item.name, "email": item.email, "role": item.role,
             "active": item.is_active, "account_status": account_status_for_user(item),
             "email_verified": item.email_verified, "can_login": item.can_login,
             "status": item.status,
             "status_reason": item.status_reason,
             "owner_application_status": latest_applications[item.id].status
             if item.id in latest_applications else item.owner_application_status,
             "owner_rejection_reason": latest_applications[item.id].rejection_reason
             if item.id in latest_applications else item.owner_rejection_reason,
             "identity_verification_status": item.identity_verification_status,
             "identity_rejection_reason": item.identity_rejection_reason,
             "created_at": item.created_at.isoformat(),
             "owner_application": owner_application_data(latest_applications[item.id])
             if item.id in latest_applications else None}
            for item in users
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
    latest_application = (
        OwnerApplication.objects.filter(user=user).order_by("-id").first()
    )
    application_action = body.get("owner_application_action")
    if application_action is not None:
        if application_action not in ("approve", "reject"):
            return error("Choose a valid owner application action.")
        application = (
            OwnerApplication.objects.filter(user=user, status="pending")
            .order_by("-id")
            .first()
        )
        if not application:
            return error("Only pending owner applications can be reviewed.", 409)
        reason = body.get("rejection_reason", "")
        if not isinstance(reason, str):
            return error("The rejection reason must be text.")
        try:
            reviewed = review_owner_application(
                request.user, application.pk, application_action, reason
            )
        except WorkflowError as exc:
            return workflow_error_response(exc)
        return JsonResponse({"ok": True, "application": owner_application_data(reviewed)})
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
        next_role = body["role"]
        if next_role == "owner":
            application_status = (
                latest_application.status
                if latest_application is not None
                else user.owner_application_status
            )
            if application_status != "approved":
                return error("Only an approved owner application can be assigned the Owner role.", 409)
        if next_role == "owner" and user.role != "owner":
            # An explicit Admin role assignment is an approved Owner account.
            user.owner_application_status = "approved"
            user.owner_rejection_reason = ""
            if user.email_verified and user.account_status == "active":
                user.can_login = True
                user.status = "active"
        elif next_role != "owner":
            user.owner_application_status = "not_applied"
            user.owner_rejection_reason = ""
        user.role = next_role
    if "account_status" in body or "active" in body:
        if user.account_status == "active" and user.email_verified:
            user.can_login = True
            user.status = "active"
        elif user.account_status != "active":
            user.can_login = False
        elif not user.email_verified:
            user.can_login = False
            user.status = "pending_verification"
    user.save(update_fields=[
        "is_active", "account_status", "status_reason", "role",
        "owner_application_status", "owner_rejection_reason", "can_login", "status",
    ])
    return JsonResponse({"ok": True})


@require_http_methods(["POST"])
def activate_user_login(request, user_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return error("Administrator access is required.", 403)
    user = User.objects.filter(pk=user_id).first()
    if not user:
        return error("User not found.", 404)
    if not user.email_verified:
        return error("The user must verify their email before activation.", 409)
    user.can_login = True
    user.status = "active"
    user.account_status = "active"
    user.is_active = True
    user.save(update_fields=("can_login", "status", "account_status", "is_active"))
    return JsonResponse({"ok": True, "user": user_data(user)})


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


# ---------------------------------------------------------------------------
# Admin review: Seeker identity verification
# ---------------------------------------------------------------------------
@require_http_methods(["GET", "POST"])
def identity_verifications(request):
    if not request.user.is_authenticated or request.user.role != "admin":
        return error("Administrator access is required.", 403)
    if request.method == "GET":
        rows = IdentityVerification.objects.select_related("user", "reviewed_by")
        status_filter = request.GET.get("status", "")
        if status_filter in ("pending", "approved", "rejected"):
            rows = rows.filter(status=status_filter)
        return JsonResponse({"verifications": [
            {
                **identity_data(row),
                "user_id": row.user_id,
                "name": row.user.name,
                "email": row.user.email,
                "account_status": account_status_for_user(row.user),
            }
            for row in rows.order_by("-id")[:200]
        ]})
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    try:
        row = review_identity(
            request.user,
            body.get("id"),
            body.get("action"),
            body.get("rejection_reason", ""),
        )
    except WorkflowError as exc:
        return workflow_error_response(exc)
    return JsonResponse({"ok": True, "verification": identity_data(row)})


@require_http_methods(["GET"])
def identity_document(request, verification_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return error("Only administrators can view Seeker identity documents.", 403)
    row = IdentityVerification.objects.filter(pk=verification_id).first()
    side = request.GET.get("side", "front").lower()
    if not row or row.purged_at:
        return error("Document not found.", 404)
    path = row.document_back if side == "back" else row.document
    filename = row.original_filename_back if side == "back" else row.original_filename
    if not path:
        return error("Document not found.", 404)
    response = document_response(path, filename)
    if response is None:
        return error("Document not found.", 404)
    log_document_access(request.user, "seeker_identity", row.pk, request)
    return response


# ---------------------------------------------------------------------------
# Admin review: Owner applications
# ---------------------------------------------------------------------------
def _owner_application_row(row):
    return {
        **owner_application_data(row),
        "user_id": row.user_id,
        "name": row.user.name,
        "email": row.user.email,
        "account_status": account_status_for_user(row.user),
        "identity_verified": row.user.identity_verification_status == "approved",
    }


@require_http_methods(["GET", "POST"])
def owner_applications(request):
    if not request.user.is_authenticated or request.user.role != "admin":
        return error("Administrator access is required.", 403)
    if request.method == "GET":
        rows = OwnerApplication.objects.select_related("user", "reviewed_by")
        status_filter = request.GET.get("status", "")
        if status_filter in ("pending", "approved", "rejected"):
            rows = rows.filter(status=status_filter)
        return JsonResponse({"applications": [
            _owner_application_row(row) for row in rows.order_by("-id")[:200]
        ]})
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    try:
        row = review_owner_application(
            request.user,
            body.get("id"),
            body.get("action"),
            body.get("rejection_reason", ""),
        )
    except WorkflowError as exc:
        return workflow_error_response(exc)
    return JsonResponse({"ok": True, "application": _owner_application_row(row)})


@require_http_methods(["GET"])
def owner_application_document(request, application_id, kind):
    if not request.user.is_authenticated:
        return error("Sign in to continue.", 401)
    row = OwnerApplication.objects.select_related("user").filter(pk=application_id).first()
    if not row:
        return error("Application not found.", 404)
    if kind in ("id", "id-back") and request.user.role != "admin":
        return error("Only administrators can view government-issued ID documents.", 403)
    if request.user.role != "admin" and request.user.id != row.user_id:
        return error("You do not have permission to view this document.", 403)
    if kind == "proof":
        path, filename = row.proof_document, row.proof_original_filename
    elif kind == "id":
        if row.id_reused_verified_identity:
            verification = (
                IdentityVerification.objects.filter(
                    user=row.user, status="approved", purged_at__isnull=True
                ).order_by("-id").first()
            )
            path = verification.document if verification else ""
            filename = verification.original_filename if verification else ""
        else:
            path, filename = row.id_document, row.id_original_filename
    elif kind == "id-back":
        path, filename = row.id_document_back, row.id_original_filename_back
    else:
        return error("Choose id or proof.", 400)
    if not path or row.purged_at:
        return error("Document not found.", 404)
    response = document_response(path, filename)
    if response is None:
        return error("Document not found.", 404)
    log_document_access(request.user, "owner_application", row.pk, request)
    return response


# ---------------------------------------------------------------------------
# Property removal / reactivation requests
# ---------------------------------------------------------------------------
@require_http_methods(["GET", "POST"])
def property_requests(request):
    if not request.user.is_authenticated:
        return error("Sign in to continue.", 401)
    if request.method == "GET":
        if request.user.role == "admin":
            removals = PropertyRemovalRequest.objects.select_related(
                "accommodation", "accommodation__owner", "reviewed_by"
            )
            reactivations = PropertyReactivationRequest.objects.select_related(
                "accommodation", "accommodation__owner", "reviewed_by"
            )
        elif request.user.role in ("owner", "staff"):
            ids = scoped_accommodations(request.user).values_list("id", flat=True)
            removals = PropertyRemovalRequest.objects.filter(
                accommodation_id__in=ids
            ).select_related("accommodation", "accommodation__owner", "reviewed_by")
            reactivations = PropertyReactivationRequest.objects.filter(
                accommodation_id__in=ids
            ).select_related("accommodation", "accommodation__owner", "reviewed_by")
        else:
            return error("Only property teams can view property requests.", 403)
        status_filter = request.GET.get("status", "")
        if status_filter in ("pending", "approved", "rejected"):
            removals = removals.filter(status=status_filter)
            reactivations = reactivations.filter(status=status_filter)
        return JsonResponse({
            "removals": [removal_data(row) for row in removals.order_by("-id")[:200]],
            "reactivations": [reactivation_data(row) for row in reactivations.order_by("-id")[:200]],
        })

    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    kind = body.get("kind")
    action = body.get("action")
    if request.user.role == "admin" and action in ("approve", "reject"):
        try:
            if kind == "removal":
                row = review_removal(
                    request.user, body.get("id"), action, body.get("rejection_reason", "")
                )
                return JsonResponse({"ok": True, "request": removal_data(row)})
            if kind == "reactivation":
                row = review_reactivation(
                    request.user, body.get("id"), action, body.get("rejection_reason", "")
                )
                return JsonResponse({"ok": True, "request": reactivation_data(row)})
        except WorkflowError as exc:
            return workflow_error_response(exc)
        return error("Choose removal or reactivation.")

    if request.user.role != "owner":
        return error("Only property owners can submit property requests.", 403)
    try:
        accommodation_id = int(body.get("accommodation_id"))
    except (TypeError, ValueError):
        return error("Choose a property.")
    accommodation = Accommodation.objects.filter(pk=accommodation_id).first()
    if not accommodation:
        return error("Property not found.", 404)
    try:
        if kind == "removal":
            row = submit_removal(
                request.user,
                accommodation,
                body.get("reason"),
                body.get("explanation", ""),
            )
            return JsonResponse({"ok": True, "request": removal_data(row)}, status=201)
        if kind == "reactivation":
            row = submit_reactivation(request.user, accommodation, body.get("note", ""))
            return JsonResponse({"ok": True, "request": reactivation_data(row)}, status=201)
    except WorkflowError as exc:
        return workflow_error_response(exc)
    return error("Choose removal or reactivation.")

