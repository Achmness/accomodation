from .common import *
from .common import _property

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
        pk=booking_id, seeker=user, status__in=("approved", "completed", "active")
    ).first()


def _stay_has_ended(booking):
    return bool(booking.rental_end and booking.rental_end < timezone.localdate())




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
        seeker=request.user, status__in=("approved", "completed", "active"), rental_end__lte=timezone.localdate()).first()
    if not booking:
        return Response({"error": "A completed booking is required."}, status=403)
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
    rows = Booking.objects.filter(accommodation_id=aid, seeker=request.user, status__in=("approved", "completed", "active"),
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



