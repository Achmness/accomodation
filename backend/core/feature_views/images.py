from .common import *
from .common import _can_manage, _property

@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def property_images(request, aid):
    property_obj = Accommodation.objects.filter(pk=aid).first()
    if not property_obj:
        return Response({"error": "Property not found."}, status=404)
    if request.method == "GET" and not (
        property_obj.status == "active"
        and property_obj.approval_status == "approved"
    ) and not permissions_for(request.user, property_obj):
        return Response({"error": "Property not found."}, status=404)
    images = property_obj.images.select_related("room").all()
    category = request.query_params.get("category")
    if category:
        images = images.filter(category=category)
    if request.method == "GET":
        from django.core.files.storage import default_storage
        return Response({"images": [{"id": img.id, "url": default_storage.url(img.image),
            "caption": img.caption, "category": img.category, "room_id": img.room_id,
            "room_label": img.room.label if img.room_id else None, "sort_order": img.sort_order,
            "is_cover": img.is_cover} for img in images]})
    if (
        not request.user.is_authenticated
        or request.user.role == "admin"
        or not _can_manage(request.user, property_obj)
    ):
        return Response({"error": "You do not have permission to upload photos."}, status=403)
    uploads = request.FILES.getlist("images")
    default_category = request.data.get("category", "general") or "general"
    default_caption = str(request.data.get("caption", ""))[:160]
    # Per-file metadata is sent as parallel arrays (aligned by upload index).
    getlist = getattr(request.data, "getlist", lambda key: [])
    categories = getlist("categories") or getlist("categories[]")
    captions = getlist("captions") or getlist("captions[]")
    room_id = request.data.get("room_id") or None
    if default_category not in dict(PropertyImage.CATEGORY_CHOICES):
        return Response({"error": "Choose a valid image category."}, status=400)
    if not uploads:
        return Response({"error": "Upload at least one image."}, status=400)
    room = None
    if room_id:
        room = Room.objects.filter(pk=room_id, accommodation=property_obj).first()
        if not room:
            return Response({"error": "Room not found for this accommodation."}, status=400)
    from django.core.files.storage import default_storage
    from pathlib import Path
    created = []
    metadata = []
    for index, upload in enumerate(uploads):
        category = categories[index] if index < len(categories) and categories[index] else default_category
        category = str(category).strip() or default_category
        caption = captions[index] if index < len(captions) else default_caption
        caption = str(caption)[:160]
        if category not in dict(PropertyImage.CATEGORY_CHOICES):
            return Response({"error": "Choose a valid image category."}, status=400)
        if Path(upload.name).suffix.lower() not in ALLOWED_IMAGE_SUFFIXES:
            return Response({"error": "Images must be JPG, PNG or WEBP files."}, status=400)
        size_error = image_size_error(upload)
        if size_error:
            return Response({"error": size_error}, status=400)
        metadata.append((category, caption))
    last_order = images.order_by("-sort_order").values_list("sort_order", flat=True).first()
    next_order = (last_order if last_order is not None else -1) + 1
    with transaction.atomic():
        for index, upload in enumerate(uploads):
            category, caption = metadata[index]
            name = default_storage.save(f"uploads/{secrets.token_hex(8)}{Path(upload.name).suffix.lower()}", upload)
            created.append(PropertyImage.objects.create(accommodation=property_obj, room=room, image=name,
                category=category, caption=caption, sort_order=next_order+index,
                is_cover=(not property_obj.images.filter(is_cover=True).exists() and index == 0)))
    return Response({"images": [{"id": img.id, "url": default_storage.url(img.image), "caption": img.caption,
        "category": img.category, "room_id": img.room_id, "sort_order": img.sort_order, "is_cover": img.is_cover}
        for img in created]}, status=201)


@api_view(["PUT", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def property_image_detail(request, aid, image_id):
    property_obj = Accommodation.objects.filter(pk=aid).first()
    image = PropertyImage.objects.filter(pk=image_id, accommodation_id=aid).first()
    if not property_obj or not image:
        return Response({"error": "Image not found."}, status=404)
    if request.user.role == "admin" or not _can_manage(request.user, property_obj):
        return Response({"error": "You do not have permission to manage this image."}, status=403)
    if request.method == "DELETE":
        from django.core.files.storage import default_storage
        old_file, was_cover = image.image, image.is_cover
        with transaction.atomic():
            image.delete()
            if was_cover:
                replacement = property_obj.images.order_by("sort_order", "id").first()
                if replacement:
                    replacement.is_cover = True
                    replacement.save(update_fields=("is_cover",))
        default_storage.delete(old_file)
        return Response(status=204)
    if "category" in request.data:
        if request.data["category"] not in dict(PropertyImage.CATEGORY_CHOICES):
            return Response({"error": "Choose a valid image category."}, status=400)
        image.category = request.data["category"]
    if "caption" in request.data:
        image.caption = str(request.data["caption"])[:160]
    if "sort_order" in request.data:
        try:
            image.sort_order = max(0, int(request.data["sort_order"]))
        except (TypeError, ValueError):
            return Response({"error": "Image order must be nonnegative."}, status=400)
    if "room_id" in request.data:
        room_id = request.data.get("room_id") or None
        room = Room.objects.filter(pk=room_id, accommodation=property_obj).first() if room_id else None
        if room_id and not room:
            return Response({"error": "Room must belong to this accommodation."}, status=400)
        image.room = room
    if "is_cover" in request.data:
        flag = request.data.get("is_cover") in (True, "true", "1", 1)
        with transaction.atomic():
            if flag:
                PropertyImage.objects.filter(accommodation=property_obj, is_cover=True).exclude(pk=image.pk).update(is_cover=False)
            image.is_cover = flag
            image.save()
    else:
        image.save()
    from django.core.files.storage import default_storage
    return Response({"id": image.id, "url": default_storage.url(image.image), "caption": image.caption,
        "category": image.category, "room_id": image.room_id, "sort_order": image.sort_order, "is_cover": image.is_cover})



