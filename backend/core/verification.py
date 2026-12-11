"""Identity verification, owner applications, and property governance.

This module is the single source of truth for:

* Seeker identity-verification submissions and Admin decisions,
* Seeker -> Owner applications and the role transition,
* Owner property-removal and reactivation requests,
* removal eligibility checks against booking/room obligations,
* private document storage, access logging, and audit history.

Documents are stored outside ``MEDIA_ROOT`` and are only streamed by the
authorized API views in ``views/dashboard.py``.
"""

import mimetypes
import secrets
from pathlib import Path

from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.db import transaction
from django.http import FileResponse
from django.utils import timezone

from .lifecycle import RESERVED_BOOKING_STATUSES, notify
from .models import (
    Accommodation,
    AdminDecisionLog,
    Booking,
    DocumentAccessLog,
    IdentityVerification,
    OwnerApplication,
    PropertyReactivationRequest,
    PropertyRemovalRequest,
    User,
)
from .preferences import MINGLANILLA_BARANGAYS

private_storage = FileSystemStorage(location=settings.PRIVATE_DOCUMENT_ROOT)
ALLOWED_DOCUMENT_SUFFIXES = (".jpg", ".jpeg", ".png", ".webp", ".pdf")
MAX_DOCUMENT_MB = round(settings.IDENTITY_DOCUMENT_MAX_BYTES / (1024 * 1024))


class WorkflowError(Exception):
    """A business-rule failure with an optional machine-readable payload."""

    def __init__(self, message, status=400, details=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.details = details or {}


# ---------------------------------------------------------------------------
# Private document helpers
# ---------------------------------------------------------------------------
def validate_document(upload):
    if upload is None:
        return "Choose a document to upload."
    if upload.size > settings.IDENTITY_DOCUMENT_MAX_BYTES:
        return f"Each document must be {MAX_DOCUMENT_MB} MB or smaller."
    suffix = Path(upload.name).suffix.lower()
    if suffix not in ALLOWED_DOCUMENT_SUFFIXES:
        return "Documents must be JPG, PNG, WEBP, or PDF files."
    header = upload.read(12)
    upload.seek(0)
    if suffix == ".pdf":
        if not header.startswith(b"%PDF"):
            return "The selected file is not a valid PDF."
        return None
    signatures = {
        ".png": header.startswith(b"\x89PNG\r\n\x1a\n"),
        ".jpg": header.startswith(b"\xff\xd8\xff"),
        ".jpeg": header.startswith(b"\xff\xd8\xff"),
        ".webp": header.startswith(b"RIFF") and header[8:12] == b"WEBP",
    }
    if not signatures.get(suffix):
        return "The selected file is not a valid image."
    return None


def save_document(upload, folder):
    suffix = Path(upload.name).suffix.lower()
    path = f"{folder}/{secrets.token_hex(16)}{suffix}"
    saved = private_storage.save(path, upload)
    return saved, upload.name[:255]


def delete_document(path):
    if path and private_storage.exists(path):
        private_storage.delete(path)


def document_response(path, filename=""):
    if not path or not private_storage.exists(path):
        return None
    content_type, _encoding = mimetypes.guess_type(filename or path)
    return FileResponse(
        private_storage.open(path, "rb"),
        as_attachment=False,
        filename=Path(filename or path).name,
        content_type=content_type or "application/octet-stream",
    )


def log_document_access(actor, document_type, document_id, request):
    DocumentAccessLog.objects.create(
        actor=actor,
        document_type=document_type,
        document_id=document_id,
        action="view",
        ip_address=request.META.get("REMOTE_ADDR") or None,
    )


def log_decision(actor, action, target_type, target_id, reason="", previous="", new=""):
    AdminDecisionLog.objects.create(
        actor=actor,
        action=action,
        target_type=target_type,
        target_id=target_id,
        reason=(reason or "")[:500],
        previous_status=(previous or "")[:32],
        new_status=(new or "")[:32],
    )


def notify_admins(event_key, title, message, kind="account", property_obj=None):
    for admin in User.objects.filter(role="admin", is_active=True):
        notify(
            admin,
            f"{event_key}:user:{admin.pk}",
            title,
            message,
            kind=kind,
            property_obj=property_obj,
        )


# ---------------------------------------------------------------------------
# Serializers
# ---------------------------------------------------------------------------
def identity_data(verification):
    if not verification:
        return None
    is_resubmission = verification.user.identity_verifications.filter(
        id__lt=verification.id, status="rejected"
    ).exists()
    return {
        "id": verification.id,
        "id_type": verification.id_type,
        "id_type_label": dict(IdentityVerification.ID_TYPE_CHOICES).get(
            verification.id_type, verification.id_type
        ),
        "status": verification.status,
        "display_status": "resubmitted" if verification.status == "pending" and is_resubmission else verification.status,
        "is_resubmission": is_resubmission,
        "rejection_reason": verification.rejection_reason,
        "original_filename": verification.original_filename,
        "original_filename_back": verification.original_filename_back,
        "submitted_at": verification.submitted_at.isoformat(),
        "reviewed_at": verification.reviewed_at.isoformat() if verification.reviewed_at else None,
        "reviewed_by": verification.reviewed_by.name if verification.reviewed_by_id else None,
        "document_available": bool(verification.document and not verification.purged_at),
        "document_back_available": bool(verification.document_back and not verification.purged_at),
    }


def owner_application_data(application):
    if not application:
        return None
    is_resubmission = application.user.owner_applications.filter(
        id__lt=application.id, status="rejected"
    ).exists()
    return {
        "id": application.id,
        "status": application.status,
        "display_status": "resubmitted" if application.status == "pending" and is_resubmission else application.status,
        "is_resubmission": is_resubmission,
        "full_name": application.full_name,
        "contact_number": application.contact_number,
        "property_name": application.property_name,
        "property_address": application.property_address,
        "barangay": application.barangay,
        "city": application.city,
        "property_type": application.property_type,
        "proof_type": application.proof_type,
        "proof_type_label": dict(OwnerApplication.PROOF_TYPE_CHOICES).get(
            application.proof_type, application.proof_type
        ),
        "id_type": application.id_type,
        "id_reused_verified_identity": application.id_reused_verified_identity,
        "note": application.note,
        "rejection_reason": application.rejection_reason,
        "submitted_at": application.submitted_at.isoformat(),
        "reviewed_at": application.reviewed_at.isoformat() if application.reviewed_at else None,
        "reviewed_by": application.reviewed_by.name if application.reviewed_by_id else None,
        "id_document_available": bool(
            (application.id_document or application.id_reused_verified_identity)
            and not application.purged_at
        ),
        "id_document_back_available": bool(
            application.id_document_back and not application.purged_at
        ),
        "proof_document_available": bool(
            application.proof_document and not application.purged_at
        ),
    }


def current_identity(user):
    return user.identity_verifications.order_by("-id").first()


def current_owner_application(user):
    return user.owner_applications.order_by("-id").first()


def identity_payload(user):
    return {
        "status": user.identity_verification_status,
        "rejection_reason": user.identity_rejection_reason,
        "can_submit": user.identity_verification_status in ("not_submitted", "rejected"),
        "latest": identity_data(current_identity(user)),
        "history": [identity_data(row) for row in user.identity_verifications.order_by("-id")[:10]],
    }


def owner_application_payload(user):
    return {
        "status": user.owner_application_status,
        "rejection_reason": user.owner_rejection_reason,
        "latest": owner_application_data(current_owner_application(user)),
        "history": [owner_application_data(row) for row in user.owner_applications.order_by("-id")[:10]],
        "identity_verified": user.identity_verification_status == "approved",
    }


# ---------------------------------------------------------------------------
# Seeker identity verification
# ---------------------------------------------------------------------------
@transaction.atomic
def submit_identity(user, post, files, request=None):
    if user.role != "seeker":
        raise WorkflowError("Only a Seeker account can submit identity verification.", 403)
    if user.identity_verification_status == "approved":
        raise WorkflowError("Your identity is already verified.")
    if user.identity_verification_status == "pending":
        raise WorkflowError("Your identity verification is already pending review.", 409)
    id_type = str(post.get("id_type", "")).strip()
    if id_type not in dict(IdentityVerification.ID_TYPE_CHOICES):
        raise WorkflowError("Choose a valid government-issued ID type.")
    consent = str(post.get("consent", "")).lower() in ("1", "true", "yes", "on")
    if not consent:
        raise WorkflowError("Please confirm that you consent to identity verification.")
    front_upload = files.get("document_front") or files.get("document")
    back_upload = files.get("document_back")
    error = validate_document(front_upload)
    if error:
        raise WorkflowError(f"Front ID: {error}")
    if back_upload is not None:
        error = validate_document(back_upload)
        if error:
            raise WorkflowError(f"Back ID: {error}")
    saved, original = save_document(front_upload, "identity")
    saved_back, original_back = (
        save_document(back_upload, "identity") if back_upload is not None else ("", "")
    )
    try:
        verification = IdentityVerification.objects.create(
            user=user,
            id_type=id_type,
            document=saved,
            original_filename=original,
            document_back=saved_back,
            original_filename_back=original_back,
            consent_accepted_at=timezone.now(),
        )
        user.identity_verification_status = "pending"
        user.identity_rejection_reason = ""
        user.save(update_fields=("identity_verification_status", "identity_rejection_reason"))
    except Exception:
        delete_document(saved)
        delete_document(saved_back)
        raise
    notify_admins(
        f"identity-submitted:{verification.pk}",
        "Identity verification submitted",
        f"{user.name} submitted identity verification and is waiting for review.",
        kind="account",
    )
    return verification


@transaction.atomic
def review_identity(admin, verification_id, action, reason=""):
    try:
        verification = (
            IdentityVerification.objects.select_for_update()
            .select_related("user")
            .get(pk=verification_id)
        )
    except IdentityVerification.DoesNotExist:
        raise WorkflowError("Identity verification not found.", 404)
    if verification.status != "pending":
        raise WorkflowError("Only a pending identity verification can be reviewed.", 409)
    if action not in ("approve", "reject"):
        raise WorkflowError("Choose approve or reject.")
    reason = (reason or "").strip()[:500]
    if action == "reject" and not reason:
        raise WorkflowError("A rejection reason is required.")
    user = verification.user
    previous = verification.status
    verification.reviewed_by = admin
    verification.reviewed_at = timezone.now()
    if action == "approve":
        verification.status = "approved"
        verification.rejection_reason = ""
        user.identity_verification_status = "approved"
        user.identity_rejection_reason = ""
        title = "Identity verified"
        message = "Your identity verification was approved. You can now submit booking requests."
    else:
        verification.status = "rejected"
        verification.rejection_reason = reason
        user.identity_verification_status = "rejected"
        user.identity_rejection_reason = reason
        title = "Identity verification rejected"
        message = f"Your identity verification was rejected. Reason: {reason}"
    verification.save(update_fields=("status", "rejection_reason", "reviewed_by", "reviewed_at"))
    user.save(update_fields=("identity_verification_status", "identity_rejection_reason"))
    log_decision(
        admin,
        f"identity_{action}",
        "identity_verification",
        verification.pk,
        reason,
        previous,
        verification.status,
    )
    notify(
        user,
        f"identity-{verification.status}:{verification.pk}",
        title,
        message,
        kind="account",
    )
    return verification


# ---------------------------------------------------------------------------
# Owner application
# ---------------------------------------------------------------------------
@transaction.atomic
def submit_owner_application(user, post, files):
    if user.role != "seeker":
        raise WorkflowError("Only a Seeker account can apply to become a Property Owner.", 403)
    if OwnerApplication.objects.filter(user=user, status="pending").exists():
        raise WorkflowError("Your owner application is already pending review.", 409)
    full_name = str(post.get("full_name", "")).strip()[:80]
    contact_number = str(post.get("contact_number", "")).strip()[:32]
    property_name = str(post.get("property_name", "")).strip()[:120]
    property_address = str(post.get("property_address", "")).strip()[:240]
    barangay = str(post.get("barangay", "")).strip()[:80]
    city = str(post.get("city", "")).strip()[:80]
    property_type = str(post.get("property_type", "")).strip()[:40]
    proof_type = str(post.get("proof_type", "")).strip()
    note = str(post.get("note", "")).strip()[:1000]
    if not full_name:
        raise WorkflowError("Enter your full legal name.")
    if len(contact_number) < 7:
        raise WorkflowError("Enter a contact number.")
    if not property_name or not property_address:
        raise WorkflowError("Enter the property name and address.")
    if barangay not in MINGLANILLA_BARANGAYS:
        raise WorkflowError("Choose a Minglanilla barangay from the list.")
    if city.casefold() != "minglanilla":
        raise WorkflowError("City must be Minglanilla.")
    if property_type and property_type not in Accommodation.TYPES:
        raise WorkflowError("Choose a valid accommodation type.")
    if proof_type not in dict(OwnerApplication.PROOF_TYPE_CHOICES):
        raise WorkflowError("Choose whether you own the property or are authorized to manage it.")

    proof_upload = files.get("proof_document")
    proof_error = validate_document(proof_upload)
    if proof_error:
        raise WorkflowError(f"Proof of ownership or authorization: {proof_error}")

    id_upload = files.get("id_document_front") or files.get("id_document")
    id_back_upload = files.get("id_document_back")
    id_reused = False
    id_type = str(post.get("id_type", "")).strip()
    if id_upload:
        id_error = validate_document(id_upload)
        if id_error:
            raise WorkflowError(f"Government-issued ID: {id_error}")
        back_error = validate_document(id_back_upload)
        if back_error:
            raise WorkflowError(f"Government-issued ID back: {back_error}")
        if id_type not in dict(IdentityVerification.ID_TYPE_CHOICES):
            raise WorkflowError("Choose a valid government-issued ID type.")
    elif user.identity_verification_status == "approved":
        id_reused = True
        id_type = ""
    else:
        raise WorkflowError(
            "Upload a government-issued ID, or complete identity verification first."
        )

    saved_files = []
    try:
        if not id_reused:
            id_path, id_original = save_document(id_upload, "owner-applications")
            back_path, back_original = save_document(id_back_upload, "owner-applications")
            saved_files.extend((id_path, back_path))
        else:
            id_path, id_original, back_path, back_original = "", "", "", ""
        proof_path, proof_original = save_document(proof_upload, "owner-applications")
        saved_files.append(proof_path)
        application = OwnerApplication.objects.create(
            user=user,
            full_name=full_name,
            contact_number=contact_number,
            property_name=property_name,
            property_address=property_address,
            barangay=barangay,
            city=city,
            property_type=property_type,
            id_type=id_type,
            id_document=id_path,
            id_original_filename=id_original,
            id_document_back=back_path,
            id_original_filename_back=back_original,
            id_reused_verified_identity=id_reused,
            proof_type=proof_type,
            proof_document=proof_path,
            proof_original_filename=proof_original,
            note=note,
        )
        user.owner_application_status = "pending"
        user.owner_rejection_reason = ""
        user.save(update_fields=("owner_application_status", "owner_rejection_reason"))
    except Exception:
        for path in saved_files:
            delete_document(path)
        raise
    notify_admins(
        f"owner-application-submitted:{application.pk}",
        "Owner application submitted",
        f"{user.name} applied to become a Property Owner for {property_name}.",
        kind="account",
    )
    return application


@transaction.atomic
def review_owner_application(admin, application_id, action, reason=""):
    try:
        application = (
            OwnerApplication.objects.select_for_update()
            .select_related("user")
            .get(pk=application_id)
        )
    except OwnerApplication.DoesNotExist:
        raise WorkflowError("Owner application not found.", 404)
    if application.status != "pending":
        raise WorkflowError("Only a pending owner application can be reviewed.", 409)
    if action not in ("approve", "reject"):
        raise WorkflowError("Choose approve or reject.")
    reason = (reason or "").strip()[:500]
    if action == "reject" and not reason:
        raise WorkflowError("A rejection reason is required.")
    user = (
        User.objects.select_for_update().select_related().get(pk=application.user_id)
    )
    previous = application.status
    application.reviewed_by = admin
    application.reviewed_at = timezone.now()
    if action == "approve":
        if not user.email_verified:
            raise WorkflowError("The applicant must verify their email before approval.", 409)
        application.status = "approved"
        application.rejection_reason = ""
        user.role = "owner"
        user.owner_application_status = "approved"
        user.owner_rejection_reason = ""
        user.can_login = True
        user.status = "active"
        user.account_status = "active"
        user.is_active = True
        title = "Owner application approved"
        message = (
            "Your application was approved. Your account is now a Property Owner account "
            "and your Owner Dashboard is available. Your history and login stay the same."
        )
    else:
        application.status = "rejected"
        application.rejection_reason = reason
        user.owner_application_status = "rejected"
        user.owner_rejection_reason = reason
        title = "Owner application rejected"
        message = f"Your owner application was rejected. Reason: {reason}"
    application.save(update_fields=("status", "rejection_reason", "reviewed_by", "reviewed_at"))
    user.save(update_fields=(
        "role", "owner_application_status", "owner_rejection_reason",
        "can_login", "status", "account_status", "is_active",
    ))
    log_decision(
        admin,
        f"owner_application_{action}",
        "owner_application",
        application.pk,
        reason,
        previous,
        application.status,
    )
    notify(
        user,
        f"owner-application-{application.status}:{application.pk}",
        title,
        message,
        kind="account",
    )
    return application


# ---------------------------------------------------------------------------
# Property removal and reactivation
# ---------------------------------------------------------------------------
def removal_blockers(accommodation):
    today = timezone.localdate()
    bookings = Booking.objects.filter(accommodation=accommodation)
    pending_requests = bookings.filter(status="pending").count()
    reserved = bookings.filter(status__in=RESERVED_BOOKING_STATUSES)
    reserved_bookings = reserved.count()
    active_tenants = reserved.filter(status="active").count()
    future_bookings = reserved.filter(move_in__gt=today).count()
    occupied_rooms = accommodation.rooms.filter(status="occupied").count()
    blockers = []
    if pending_requests:
        blockers.append(
            f"{pending_requests} pending booking request{'s' if pending_requests != 1 else ''} must be resolved"
        )
    if reserved_bookings:
        blockers.append(
            f"{reserved_bookings} booking{'s' if reserved_bookings != 1 else ''} still reserve room capacity"
        )
    if active_tenants:
        blockers.append(
            f"{active_tenants} active tenant{'s' if active_tenants != 1 else ''} still occupy the property"
        )
    if future_bookings:
        blockers.append(
            f"{future_bookings} future booking{'s' if future_bookings != 1 else ''} are confirmed or reserved"
        )
    if occupied_rooms:
        blockers.append(
            f"{occupied_rooms} room{'s' if occupied_rooms != 1 else ''} are marked occupied"
        )
    return {
        "pending_requests": pending_requests,
        "reserved_bookings": reserved_bookings,
        "active_tenants": active_tenants,
        "future_bookings": future_bookings,
        "occupied_rooms": occupied_rooms,
        "blockers": blockers,
        "eligible": not blockers,
    }


def removal_data(request_row):
    return {
        "id": request_row.id,
        "kind": "removal",
        "accommodation_id": request_row.accommodation_id,
        "property": request_row.accommodation.name,
        "owner": request_row.accommodation.owner.name,
        "owner_id": request_row.accommodation.owner_id,
        "reason": request_row.reason,
        "reason_label": dict(PropertyRemovalRequest.REASON_CHOICES).get(
            request_row.reason, request_row.reason
        ),
        "explanation": request_row.explanation,
        "status": request_row.status,
        "rejection_reason": request_row.rejection_reason,
        "submitted_at": request_row.submitted_at.isoformat(),
        "reviewed_at": request_row.reviewed_at.isoformat() if request_row.reviewed_at else None,
        "reviewed_by": request_row.reviewed_by.name if request_row.reviewed_by_id else None,
        "eligibility": removal_blockers(request_row.accommodation)
        if request_row.status == "pending"
        else None,
    }


def reactivation_data(request_row):
    return {
        "id": request_row.id,
        "kind": "reactivation",
        "accommodation_id": request_row.accommodation_id,
        "property": request_row.accommodation.name,
        "owner": request_row.accommodation.owner.name,
        "owner_id": request_row.accommodation.owner_id,
        "note": request_row.note,
        "status": request_row.status,
        "previous_approval_status": request_row.previous_approval_status,
        "current_approval_status": request_row.accommodation.approval_status,
        "rejection_reason": request_row.rejection_reason,
        "submitted_at": request_row.submitted_at.isoformat(),
        "reviewed_at": request_row.reviewed_at.isoformat() if request_row.reviewed_at else None,
        "reviewed_by": request_row.reviewed_by.name if request_row.reviewed_by_id else None,
    }


@transaction.atomic
def submit_removal(user, accommodation, reason, explanation=""):
    if user.role != "owner" or accommodation.owner_id != user.id:
        raise WorkflowError("Only the property owner can request removal.", 403)
    if accommodation.listing_state != "listed":
        raise WorkflowError("This listing is already temporarily unlisted.", 409)
    if PropertyRemovalRequest.objects.filter(
        accommodation=accommodation, status="pending"
    ).exists():
        raise WorkflowError("A removal request is already pending for this property.", 409)
    if reason not in dict(PropertyRemovalRequest.REASON_CHOICES):
        raise WorkflowError("Choose a valid reason for removal.")
    explanation = (explanation or "").strip()[:1000]
    if reason == "other" and not explanation:
        raise WorkflowError("Explain the reason for removing this property.")
    request_row = PropertyRemovalRequest.objects.create(
        accommodation=accommodation,
        requested_by=user,
        reason=reason,
        explanation=explanation,
        approval_status_before=accommodation.approval_status,
    )
    notify_admins(
        f"property-removal-submitted:{request_row.pk}",
        "Property removal requested",
        f"{user.name} requested removal of {accommodation.name}.",
        kind="property",
        property_obj=accommodation,
    )
    return request_row


@transaction.atomic
def review_removal(admin, request_id, action, reason=""):
    try:
        request_row = (
            PropertyRemovalRequest.objects.select_for_update()
            .select_related("accommodation", "accommodation__owner")
            .get(pk=request_id)
        )
    except PropertyRemovalRequest.DoesNotExist:
        raise WorkflowError("Removal request not found.", 404)
    if request_row.status != "pending":
        raise WorkflowError("Only a pending removal request can be reviewed.", 409)
    if action not in ("approve", "reject"):
        raise WorkflowError("Choose approve or reject.")
    reason = (reason or "").strip()[:500]
    if action == "reject" and not reason:
        raise WorkflowError("A rejection reason is required.")
    previous = request_row.status
    if action == "approve":
        accommodation = (
            Accommodation.objects.select_for_update()
            .get(pk=request_row.accommodation_id)
        )
        blockers = removal_blockers(accommodation)
        if not blockers["eligible"]:
            raise WorkflowError(
                "This property cannot be removed yet. Resolve the blocking bookings first.",
                409,
                {"eligibility": blockers},
            )
        request_row.status = "approved"
        accommodation.listing_state = "temporarily_unlisted"
        accommodation.featured = False
        accommodation.save(update_fields=("listing_state", "featured"))
        title = "Property temporarily unlisted"
        message = (
            f"{accommodation.name} was temporarily unlisted after Admin approval. "
            "Your records remain available. You can request reactivation later."
        )
    else:
        request_row.status = "rejected"
        request_row.rejection_reason = reason
        title = "Property removal rejected"
        message = f"Your removal request for {request_row.accommodation.name} was rejected. Reason: {reason}"
    request_row.reviewed_by = admin
    request_row.reviewed_at = timezone.now()
    request_row.save(update_fields=("status", "rejection_reason", "reviewed_by", "reviewed_at"))
    log_decision(
        admin,
        f"property_removal_{action}",
        "property_removal",
        request_row.pk,
        reason,
        previous,
        request_row.status,
    )
    notify(
        request_row.accommodation.owner,
        f"property-removal-{request_row.status}:{request_row.pk}",
        title,
        message,
        kind="property",
        property_obj=request_row.accommodation,
    )
    return request_row


@transaction.atomic
def submit_reactivation(user, accommodation, note):
    if user.role != "owner" or accommodation.owner_id != user.id:
        raise WorkflowError("Only the property owner can request reactivation.", 403)
    if accommodation.listing_state != "temporarily_unlisted":
        raise WorkflowError("Only a temporarily unlisted property can be reactivated.", 409)
    if PropertyReactivationRequest.objects.filter(
        accommodation=accommodation, status="pending"
    ).exists():
        raise WorkflowError("A reactivation request is already pending for this property.", 409)
    note = (note or "").strip()[:1000]
    if not note:
        raise WorkflowError("Confirm that the property is ready and add a short explanation.")
    request_row = PropertyReactivationRequest.objects.create(
        accommodation=accommodation,
        requested_by=user,
        note=note,
        previous_approval_status=accommodation.approval_status,
    )
    notify_admins(
        f"property-reactivation-submitted:{request_row.pk}",
        "Property reactivation requested",
        f"{user.name} requested reactivation of {accommodation.name}.",
        kind="property",
        property_obj=accommodation,
    )
    return request_row


@transaction.atomic
def review_reactivation(admin, request_id, action, reason=""):
    try:
        request_row = (
            PropertyReactivationRequest.objects.select_for_update()
            .select_related("accommodation", "accommodation__owner")
            .get(pk=request_id)
        )
    except PropertyReactivationRequest.DoesNotExist:
        raise WorkflowError("Reactivation request not found.", 404)
    if request_row.status != "pending":
        raise WorkflowError("Only a pending reactivation request can be reviewed.", 409)
    if action not in ("approve", "reject"):
        raise WorkflowError("Choose approve or reject.")
    reason = (reason or "").strip()[:500]
    if action == "reject" and not reason:
        raise WorkflowError("A rejection reason is required.")
    previous = request_row.status
    if action == "approve":
        accommodation = (
            Accommodation.objects.select_for_update()
            .get(pk=request_row.accommodation_id)
        )
        request_row.status = "approved"
        accommodation.listing_state = "listed"
        # A property that was approved before removal can return directly to
        # Approved. Anything else must go through the normal listing review.
        accommodation.approval_status = (
            "approved"
            if request_row.previous_approval_status == "approved"
            else "pending"
        )
        if accommodation.approval_status != "approved":
            accommodation.rejection_reason = ""
        accommodation.save(update_fields=("listing_state", "approval_status", "rejection_reason"))
        title = "Property reactivation approved"
        if accommodation.approval_status == "approved":
            message = f"{accommodation.name} is listed again and publicly visible."
        else:
            message = (
                f"{accommodation.name} was restored to listing review. It will be public "
                "after Admin approves the listing."
            )
    else:
        request_row.status = "rejected"
        request_row.rejection_reason = reason
        title = "Property reactivation rejected"
        message = f"Your reactivation request for {request_row.accommodation.name} was rejected. Reason: {reason}"
    request_row.reviewed_by = admin
    request_row.reviewed_at = timezone.now()
    request_row.save(update_fields=("status", "rejection_reason", "reviewed_by", "reviewed_at"))
    log_decision(
        admin,
        f"property_reactivation_{action}",
        "property_reactivation",
        request_row.pk,
        reason,
        previous,
        request_row.status,
    )
    notify(
        request_row.accommodation.owner,
        f"property-reactivation-{request_row.status}:{request_row.pk}",
        title,
        message,
        kind="property",
        property_obj=request_row.accommodation,
    )
    return request_row
