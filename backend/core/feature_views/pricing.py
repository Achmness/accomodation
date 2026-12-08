from .common import *
from .common import _can_manage, _property, _pricing_payload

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



