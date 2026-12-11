from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models
from django.db.models import Q


class UserManager(BaseUserManager):
    def create_user(self, email, name, password=None, role="seeker", **extra_fields):
        if not email:
            raise ValueError("An email address is required.")
        # Accounts created directly as owners (Admin-created or demo seeding)
        # are already approved. Seeker-initiated applications go through
        # OwnerApplication, which sets the status when it is submitted.
        if role == "owner":
            extra_fields.setdefault("owner_application_status", "approved")
        # Directly provisioned accounts (demo/admin fixtures and existing
        # internal callers) remain usable; public registration passes the
        # pending values explicitly.
        extra_fields.setdefault("can_login", True)
        extra_fields.setdefault("status", "active")
        user = self.model(email=self.normalize_email(email).lower(), name=name, role=role, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email, name, password=None, **extra_fields):
        extra_fields.setdefault("role", "admin")
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        return self.create_user(email, name, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    ROLE_CHOICES = [(role, role.title()) for role in ("admin", "owner", "staff", "seeker")]
    OWNER_APPLICATION_STATUS_CHOICES = [
        ("not_applied", "Not applied"),
        ("approved", "Approved"),
        ("pending", "Pending"),
        ("rejected", "Rejected"),
    ]
    IDENTITY_VERIFICATION_STATUS_CHOICES = [
        ("not_submitted", "Not submitted"),
        ("pending", "Pending verification"),
        ("approved", "Verified"),
        ("rejected", "Rejected"),
    ]
    ACCOUNT_STATUS_CHOICES = [
        ("active", "Active"),
        ("suspended", "Suspended"),
        ("deactivated", "Deactivated"),
    ]

    password = models.CharField(max_length=256, verbose_name="password")
    name = models.CharField(max_length=80)
    email = models.EmailField(unique=True)
    # Existing accounts remain compatible (the default is verified); newly
    # registered accounts explicitly opt into email verification.
    email_verified = models.BooleanField(default=True)
    can_login = models.BooleanField(default=False)
    phone = models.CharField(max_length=32, blank=True, default="")
    # Stored as a media path/URL (same approach as PropertyImage.image) so the
    # project does not need Pillow just to show a profile photo.
    avatar = models.CharField(max_length=255, blank=True, default="")
    role = models.CharField(max_length=10, choices=ROLE_CHOICES, default="seeker")
    # is_active is kept in sync with account_status for Django's auth backend.
    is_active = models.BooleanField(default=True)
    account_status = models.CharField(
        max_length=12, choices=ACCOUNT_STATUS_CHOICES, default="active"
    )
    REGISTRATION_STATUS_CHOICES = [
        ("pending_verification", "Pending verification"),
        ("pending_approval", "Pending approval"),
        ("active", "Active"),
        ("rejected", "Rejected"),
    ]
    status = models.CharField(
        max_length=24, choices=REGISTRATION_STATUS_CHOICES, default="pending_verification"
    )
    status_reason = models.CharField(max_length=500, blank=True, default="")
    owner_application_status = models.CharField(
        max_length=12, choices=OWNER_APPLICATION_STATUS_CHOICES, default="not_applied"
    )
    owner_rejection_reason = models.CharField(max_length=500, blank=True, default="")
    identity_verification_status = models.CharField(
        max_length=14,
        choices=IDENTITY_VERIFICATION_STATUS_CHOICES,
        default="not_submitted",
    )
    identity_rejection_reason = models.CharField(max_length=500, blank=True, default="")
    is_staff = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["name"]
    objects = UserManager()

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(role__in=("admin", "owner", "staff", "seeker")),
                name="user_role_valid",
            ),
            models.CheckConstraint(
                condition=Q(account_status__in=("active", "suspended", "deactivated")),
                name="user_account_status_valid",
            ),
            models.CheckConstraint(
                condition=Q(status__in=("pending_verification", "pending_approval", "active", "rejected")),
                name="user_registration_status_valid",
            ),
            models.CheckConstraint(
                condition=Q(owner_application_status__in=("not_applied", "approved", "pending", "rejected")),
                name="user_owner_application_status_valid",
            ),
            models.CheckConstraint(
                condition=(
                    Q(account_status="active", is_active=True)
                    | Q(account_status__in=("suspended", "deactivated"), is_active=False)
                ),
                name="user_account_status_active_match",
            ),
        ]
        indexes = [
            models.Index(fields=["role", "is_active"], name="user_role_active_idx"),
            models.Index(fields=["account_status"], name="user_account_status_idx"),
            models.Index(fields=["status", "can_login"], name="user_login_status_idx"),
            models.Index(fields=["role", "owner_application_status"], name="user_owner_application_idx"),
            models.Index(fields=["identity_verification_status"], name="user_identity_status_idx"),
        ]

    def __str__(self):
        return self.name


class EmailChangeRequest(models.Model):
    """One-time confirmation request for changing a user's login email."""

    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="email_change_requests"
    )
    new_email = models.EmailField()
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    confirmed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [
            models.Index(fields=["user", "confirmed_at"], name="email_change_user_idx"),
            models.Index(fields=["expires_at"], name="email_change_expiry_idx"),
        ]


class EmailVerificationToken(models.Model):
    """Single-use, expiring token for confirming a newly registered email."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="email_verification_tokens")
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["user", "used_at"], name="email_verify_user_idx"),
                   models.Index(fields=["expires_at"], name="email_verify_expiry_idx")]


class EmailVerificationCode(models.Model):
    """Hashed, single-use six-digit Gmail verification code."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="email_verification_codes")
    code_hash = models.CharField(max_length=64)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=["user", "consumed_at", "expires_at"], name="email_code_active_idx"),
            models.Index(fields=["expires_at"], name="email_code_expiry_idx"),
        ]


class PasswordResetToken(models.Model):
    """Hashed, single-use password reset token."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="password_reset_tokens")
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    request_ip = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["user", "used_at"], name="password_reset_user_idx"),
                   models.Index(fields=["created_at"], name="password_reset_created_idx"),
                   models.Index(fields=["expires_at"], name="password_reset_expiry_idx")]


class EmailDelivery(models.Model):
    """Durable email delivery attempt linked to an in-app event."""
    STATUS_CHOICES = [(value, value.title()) for value in ("pending", "sent", "failed")]
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="email_deliveries")
    event_key = models.CharField(max_length=160)
    subject = models.CharField(max_length=200)
    body = models.TextField()
    status = models.CharField(max_length=8, choices=STATUS_CHOICES, default="pending")
    attempts = models.PositiveSmallIntegerField(default=0)
    last_attempt_at = models.DateTimeField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "event_key"], name="unique_email_delivery_event")]
        indexes = [models.Index(fields=["status", "created_at"], name="email_delivery_status_idx")]


class ProviderOperation(models.Model):
    """Safe diagnostics for external-provider failures; never stores secrets."""
    provider = models.CharField(max_length=32)
    operation = models.CharField(max_length=80)
    reference = models.CharField(max_length=120, blank=True, default="")
    status_code = models.PositiveSmallIntegerField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=1)
    error_message = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    last_attempt_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["provider", "operation", "created_at"], name="provider_op_recent_idx")]


class Accommodation(models.Model):
    TYPES = ("Boarding house", "Apartment", "House", "Dormitory")
    STATUS_CHOICES = [("active", "Active"), ("inactive", "Inactive")]
    LISTING_STATE_CHOICES = [
        ("listed", "Listed"),
        ("temporarily_unlisted", "Temporarily unlisted"),
    ]
    APPROVAL_CHOICES = [
        ("pending", "Pending review"),
        ("approved", "Approved"),
        ("unpublished", "Unpublished"),
        ("rejected", "Rejected"),
    ]

    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="accommodations")
    name = models.CharField(max_length=120)
    type = models.CharField(max_length=40, default="Boarding house")
    description = models.CharField(max_length=2000, blank=True, default="")
    facilities = models.CharField(max_length=3000, blank=True, default="")
    rules = models.CharField(max_length=3000, blank=True, default="")
    # Free-form feature tags the owner adds beyond the standard amenity catalog,
    # e.g. "Female only", "Sub-meter", "Near highway". Used by suitability matching.
    custom_tags = models.JSONField(default=list, blank=True)
    address = models.CharField(max_length=200, blank=True, default="")
    barangay = models.CharField(max_length=80, blank=True, default="")
    city = models.CharField(max_length=80, blank=True, default="")
    price = models.PositiveIntegerField(default=0)
    # House-level occupancy and layout; for room-based properties, room-level fields apply.
    max_occupants = models.PositiveSmallIntegerField(default=1)
    bedrooms = models.PositiveSmallIntegerField(default=0)
    bathrooms = models.PositiveSmallIntegerField(default=0)
    lat = models.FloatField(null=True, blank=True)
    lng = models.FloatField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="active")
    # Owner-requested removal makes a listing Temporarily Unlisted without
    # deleting it. This is separate from Admin moderation (approval_status).
    listing_state = models.CharField(
        max_length=24, choices=LISTING_STATE_CHOICES, default="listed"
    )
    approval_status = models.CharField(
        max_length=12, choices=APPROVAL_CHOICES, default="pending"
    )
    rejection_reason = models.CharField(max_length=500, blank=True, default="")
    featured = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["status", "type", "price"], name="accom_status_type_price_idx"),
            models.Index(fields=["status", "-featured", "-id"], name="accom_status_featured_idx"),
            models.Index(fields=["status", "-id"], name="accom_status_newest_idx"),
            models.Index(fields=["approval_status", "status"], name="accom_approval_status_idx"),
            models.Index(fields=["listing_state", "status"], name="accom_listing_state_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=("active", "inactive")),
                name="accom_status_valid",
            ),
            models.CheckConstraint(
                condition=Q(approval_status__in=("pending", "approved", "unpublished", "rejected")),
                name="accom_approval_status_valid",
            ),
            models.CheckConstraint(
                condition=Q(listing_state__in=("listed", "temporarily_unlisted")),
                name="accom_listing_state_valid",
            ),
            models.CheckConstraint(
                condition=Q(type__in=("Boarding house", "Apartment", "House", "Dormitory")),
                name="accom_type_valid",
            ),
            models.CheckConstraint(
                condition=Q(lat__isnull=True) | Q(lat__gte=-90, lat__lte=90),
                name="accom_lat_valid",
            ),
            models.CheckConstraint(
                condition=Q(lng__isnull=True) | Q(lng__gte=-180, lng__lte=180),
                name="accom_lng_valid",
            ),
            models.CheckConstraint(condition=Q(max_occupants__gte=1), name="accom_capacity_positive"),
        ]

    def __str__(self):
        return self.name


class Room(models.Model):
    STATUS_CHOICES = [(status, status.title()) for status in ("available", "occupied", "maintenance")]
    ROOM_TYPE_CHOICES = [
        ("single", "Single room"),
        ("shared", "Shared room"),
        ("bunk", "Bunk bedspace"),
        ("studio", "Studio"),
    ]
    FLOOR_CHOICES = [
        ("", "Not specified"),
        ("ground", "Ground floor"),
        ("2nd", "2nd floor"),
        ("3rd", "3rd floor"),
        ("4th_plus", "4th floor+"),
    ]
    CR_TYPE_CHOICES = [
        ("", "Not specified"),
        ("private", "Private CR"),
        ("shared", "Shared CR"),
        ("common_outside", "Common / Outside CR"),
    ]
    GENDER_POLICY_CHOICES = [
        ("", "Any / Co-ed"),
        ("female", "Female only"),
        ("male", "Male only"),
    ]
    ELECTRICITY_BILLING_CHOICES = [
        ("sub_metered", "Sub-metered"),
        ("included", "Included in rent"),
        ("shared_split", "Shared / split bill"),
    ]
    WATER_BILLING_CHOICES = [
        ("included", "Included in rent"),
        ("sub_metered", "Sub-metered"),
        ("shared_split", "Shared / split bill"),
    ]
    INCLUSION_OPTIONS = (
        "Wi-Fi",
        "Bedframe",
        "Mattress",
        "Cabinet / Wardrobe",
        "Study desk & chair",
        "Electric fan",
        "Aircon",
        "Sub-metered electricity",
    )

    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="rooms", db_index=False)
    label = models.CharField(max_length=40)
    room_type = models.CharField(max_length=20, choices=ROOM_TYPE_CHOICES, blank=True, default="")
    floor = models.CharField(max_length=20, choices=FLOOR_CHOICES, blank=True, default="")
    cr_type = models.CharField(max_length=20, choices=CR_TYPE_CHOICES, blank=True, default="")
    gender_policy = models.CharField(max_length=20, choices=GENDER_POLICY_CHOICES, blank=True, default="")
    electricity_billing = models.CharField(max_length=20, choices=ELECTRICITY_BILLING_CHOICES, blank=True, default="")
    water_billing = models.CharField(max_length=20, choices=WATER_BILLING_CHOICES, blank=True, default="")
    inclusions = models.JSONField(default=list, blank=True)
    description = models.CharField(max_length=1000, blank=True, default="")
    price = models.PositiveIntegerField(default=0)
    max_occupants = models.PositiveSmallIntegerField(default=1)
    bedrooms = models.PositiveSmallIntegerField(default=0)
    bathrooms = models.PositiveSmallIntegerField(default=0)
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default="available")

    class Meta:
        ordering = ["label"]
        indexes = [models.Index(fields=["accommodation", "status"], name="room_accom_status_idx")]
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=("available", "occupied", "maintenance")),
                name="room_status_valid",
            ),
            models.CheckConstraint(condition=Q(max_occupants__gte=1), name="room_capacity_positive"),
        ]


class SeekerPreference(models.Model):
    """Saved accommodation-search preferences for a seeker account."""

    user = models.OneToOneField(
        User, on_delete=models.CASCADE, related_name="preferences"
    )
    min_budget = models.PositiveIntegerField(null=True, blank=True)
    max_budget = models.PositiveIntegerField(null=True, blank=True)
    barangay = models.CharField(max_length=80, blank=True, default="")
    accommodation_type = models.CharField(max_length=40, blank=True, default="")
    number_of_occupants = models.PositiveSmallIntegerField(default=1)
    planned_stay_months = models.PositiveSmallIntegerField(default=1)
    destination_key = models.CharField(max_length=40, blank=True, default="")
    destination_label = models.CharField(max_length=120, blank=True, default="")
    destination_lat = models.FloatField(null=True, blank=True)
    destination_lng = models.FloatField(null=True, blank=True)
    amenities = models.JSONField(default=list, blank=True)
    # Optional free-form needs the seeker types in ("Female only", "Sub-meter", ...).
    custom_tags = models.JSONField(default=list, blank=True)
    wants_visitors_allowed = models.BooleanField(default=False)
    has_pets = models.BooleanField(default=False)
    accepts_curfew = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(number_of_occupants__gte=1),
                name="seeker_pref_occupants_positive",
            ),
            models.CheckConstraint(
                condition=Q(planned_stay_months__gte=1),
                name="seeker_pref_stay_positive",
            ),
            models.CheckConstraint(
                condition=(
                    Q(min_budget__isnull=True)
                    | Q(max_budget__isnull=True)
                    | Q(min_budget__lte=models.F("max_budget"))
                ),
                name="seeker_pref_budget_order",
            ),
        ]

    def __str__(self):
        return f"Preferences for {self.user.name}"


class StaffAssignment(models.Model):
    staff = models.ForeignKey(User, on_delete=models.CASCADE, related_name="assignments", db_index=False)
    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="staff_assignments")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("staff", "accommodation"), name="unique_staff_accommodation")
        ]


class StaffPermission(models.Model):
    PERMISSION_CHOICES = (
        ("edit_details", "Edit property details"),
        ("edit_location", "Edit property location"),
        ("confirm_cash_payments", "Confirm cash payments"),
    )

    assignment = models.ForeignKey(StaffAssignment, on_delete=models.CASCADE, related_name="permissions", db_index=False)
    code = models.CharField(max_length=24, choices=PERMISSION_CHOICES)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("assignment", "code"), name="unique_assignment_permission"),
            models.CheckConstraint(
                condition=Q(code__in=("edit_details", "edit_location", "confirm_cash_payments")),
                name="staff_permission_code_valid",
            ),
        ]


class PropertyImage(models.Model):
    CATEGORY_CHOICES = (
        ("general", "General"),
        ("exterior", "Exterior"),
        ("room", "Room"),
        ("bathroom", "Bathroom"),
        ("kitchen", "Kitchen"),
        ("dining", "Dining"),
        ("building", "Building & facilities"),
        ("facility", "Facility"),
        ("common_area", "Common area"),
        ("other", "Other"),
    )

    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="images", db_index=False)
    room = models.ForeignKey("Room", null=True, blank=True, on_delete=models.SET_NULL, related_name="images")
    image = models.CharField(max_length=255)
    caption = models.CharField(max_length=160, blank=True, default="")
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, default="general")
    sort_order = models.PositiveIntegerField(default=0)
    is_cover = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["sort_order", "id"]
        indexes = [models.Index(fields=["accommodation", "sort_order", "id"], name="propimage_order_idx")]
        constraints = [
            models.CheckConstraint(
                condition=Q(category__in=("general", "exterior", "room", "bathroom", "kitchen", "dining", "building", "facility", "common_area", "other")),
                name="property_image_category_valid",
            ),
            models.UniqueConstraint(
                fields=("accommodation",),
                condition=Q(is_cover=True),
                name="unique_accommodation_cover_image",
            ),
        ]


class Inquiry(models.Model):
    STATUS_CHOICES = [("new", "New"), ("answered", "Answered")]

    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="inquiries", db_index=False)
    seeker = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="inquiries")
    name = models.CharField(max_length=80)
    email = models.EmailField(max_length=120)
    message = models.CharField(max_length=1500)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="new")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["accommodation", "status"], name="inquiry_accom_status_idx")]
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=("new", "answered")),
                name="inquiry_status_valid",
            ),
        ]


class Booking(models.Model):
    # `approved` and `cancelled`/`terminated` are retained for legacy rows and
    # backwards-compatible API reads. New bookings move through the explicit
    # lifecycle statuses below.
    STATUS_CHOICES = [
        (status, label)
        for status, label in (
            ("pending", "Pending"),
            ("awaiting_payment", "Awaiting payment"),
            ("confirmed", "Confirmed"),
            ("active", "Active"),
            ("expired", "Expired – unpaid"),
            ("declined", "Declined"),
            ("completed", "Completed"),
            ("approved", "Approved (legacy)"),
            ("cancelled", "Cancelled"),
            ("terminated", "Terminated"),
        )
    ]
    # Statuses that hold room capacity. A reservation exists from the moment
    # the owner approves until the rental is checked out or the unpaid
    # reservation expires.
    RESERVED_STATUSES = ("approved", "awaiting_payment", "confirmed", "active")
    RENTAL_PERIOD_CHOICES = [(period, period.title()) for period in ("daily", "weekly", "monthly")]

    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="bookings", db_index=False)
    room = models.ForeignKey(Room, null=True, blank=True, on_delete=models.SET_NULL, related_name="bookings", db_index=False)
    seeker = models.ForeignKey(User, on_delete=models.CASCADE, related_name="bookings")
    move_in = models.DateField()
    note = models.CharField(max_length=500, blank=True, default="")
    monthly_rent_snapshot = models.PositiveBigIntegerField(default=0)
    rental_period = models.CharField(max_length=8, choices=RENTAL_PERIOD_CHOICES, default="monthly")
    rental_duration = models.PositiveSmallIntegerField(default=1)
    rental_end = models.DateField(null=True, blank=True)
    rental_unit_price_snapshot = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    rental_total_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    currency = models.CharField(max_length=3, default="PHP")
    guest_count = models.PositiveSmallIntegerField(default=1)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default="pending")
    cancellation_reason = models.CharField(max_length=40, blank=True, default="")
    approved_at = models.DateTimeField(null=True, blank=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    activated_at = models.DateTimeField(null=True, blank=True)
    expired_at = models.DateTimeField(null=True, blank=True)
    checked_out_at = models.DateTimeField(null=True, blank=True)
    checkout_confirmed_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="confirmed_checkouts"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["accommodation", "status"], name="booking_accom_status_idx"),
            models.Index(fields=["room", "status"], name="booking_room_status_idx"),
            models.Index(fields=["status", "move_in"], name="booking_status_movein_idx"),
            models.Index(fields=["status", "rental_end"], name="booking_status_end_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=("pending", "awaiting_payment", "confirmed", "active", "expired", "declined", "completed", "approved", "cancelled", "terminated")),
                name="booking_status_valid",
            ),
            models.CheckConstraint(condition=Q(rental_period__in=("daily", "weekly", "monthly")), name="booking_period_valid"),
            models.CheckConstraint(condition=Q(rental_duration__gte=1), name="booking_duration_positive"),
            models.CheckConstraint(condition=Q(rental_unit_price_snapshot__gte=0) & Q(rental_total_amount__gte=0), name="booking_amounts_nonnegative"),
            models.CheckConstraint(condition=Q(guest_count__gte=1), name="booking_guest_count_positive"),
        ]


class BookingExtension(models.Model):
    """A seeker-requested extension of an existing rental period.

    Extensions never create a new Booking. Approving one updates the existing
    booking's rental end date and adds a dedicated PaymentSchedule, so the
    original move-in payment and history stay intact.
    """

    STATUS_CHOICES = [
        (status, label)
        for status, label in (
            ("pending", "Pending"),
            ("approved", "Approved"),
            ("declined", "Declined"),
            ("paid", "Paid"),
            ("cancelled", "Cancelled"),
        )
    ]

    booking = models.ForeignKey(Booking, on_delete=models.PROTECT, related_name="extensions")
    requested_months = models.PositiveSmallIntegerField()
    previous_rental_end = models.DateField()
    requested_end = models.DateField()
    amount_due = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    note = models.CharField(max_length=500, blank=True, default="")
    requested_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="requested_extensions")
    decided_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="decided_extensions")
    decided_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.CheckConstraint(condition=Q(requested_months__gte=1, requested_months__lte=24), name="extension_months_valid"),
            models.CheckConstraint(condition=Q(amount_due__gte=0), name="extension_amount_nonnegative"),
            models.CheckConstraint(condition=Q(status__in=("pending", "approved", "declined", "paid", "cancelled")), name="extension_status_valid"),
        ]
        indexes = [models.Index(fields=("booking", "status"), name="extension_booking_status_idx")]


class RentalPricing(models.Model):
    PERIOD_CHOICES = Booking.RENTAL_PERIOD_CHOICES
    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="rental_pricing")
    room = models.ForeignKey(Room, null=True, blank=True, on_delete=models.CASCADE, related_name="rental_pricing")
    period = models.CharField(max_length=8, choices=PERIOD_CHOICES)
    price = models.DecimalField(max_digits=12, decimal_places=2)
    minimum_duration = models.PositiveSmallIntegerField(default=1)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(period__in=("daily", "weekly", "monthly")), name="pricing_period_valid"),
            models.CheckConstraint(condition=Q(price__gt=0), name="pricing_price_positive"),
            models.CheckConstraint(condition=Q(minimum_duration__gte=1), name="pricing_min_duration_positive"),
            models.UniqueConstraint(fields=("accommodation", "period"), condition=Q(room__isnull=True, is_active=True), name="unique_property_rental_period"),
            models.UniqueConstraint(fields=("room", "period"), condition=Q(room__isnull=False, is_active=True), name="unique_room_rental_period"),
        ]
        indexes = [models.Index(fields=("accommodation", "is_active", "period"), name="pricing_accom_active_idx")]

    def clean(self):
        from django.core.exceptions import ValidationError
        if self.room_id and self.room.accommodation_id != self.accommodation_id:
            raise ValidationError("The selected room must belong to this accommodation.")


class PaymentSchedule(models.Model):
    """A full-rent obligation.

    A booking has exactly one move-in schedule (``extension`` is null) plus at
    most one schedule per approved extension. Installments are not modelled.
    """

    STATUS_CHOICES = [(status, status.title()) for status in ("pending", "paid", "overdue")]
    booking = models.ForeignKey(Booking, on_delete=models.PROTECT, related_name="payment_schedules")
    extension = models.ForeignKey(
        BookingExtension, null=True, blank=True, on_delete=models.PROTECT, related_name="schedules"
    )
    amount_due = models.DecimalField(max_digits=12, decimal_places=2)
    due_date = models.DateField()
    status = models.CharField(max_length=8, choices=STATUS_CHOICES, default="pending")
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    class Meta:
        ordering = ("due_date", "id")
        constraints = [
            models.CheckConstraint(condition=Q(amount_due__gt=0), name="move_in_payment_amount_positive"),
            models.CheckConstraint(condition=Q(status__in=("pending", "paid", "overdue")), name="move_in_payment_status_valid"),
            models.UniqueConstraint(fields=("booking",), condition=Q(extension__isnull=True), name="unique_move_in_schedule"),
            models.UniqueConstraint(fields=("extension",), condition=Q(extension__isnull=False), name="unique_extension_schedule"),
        ]
        indexes = [models.Index(fields=("status", "due_date"), name="schedule_status_due_idx")]


class Payment(models.Model):
    METHOD_CHOICES = [(value, value.replace("_", " ").title()) for value in ("cash", "maya", "xendit", "legacy_online")]
    STATUS_CHOICES = [(value, value.title()) for value in ("pending", "paid", "failed", "expired", "cancelled", "refunded")]
    booking = models.ForeignKey(Booking, on_delete=models.PROTECT, related_name="payments")
    schedule = models.ForeignKey(PaymentSchedule, on_delete=models.PROTECT, related_name="payments")
    tenant = models.ForeignKey(User, on_delete=models.PROTECT, related_name="payments")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(max_length=20, choices=METHOD_CHOICES)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    reference_number = models.CharField(max_length=40, unique=True)
    idempotency_key = models.CharField(max_length=80, unique=True, null=True, blank=True)
    legacy_online_checkout_id = models.CharField(max_length=100, null=True, blank=True, unique=True)
    legacy_online_payment_id = models.CharField(max_length=100, null=True, blank=True, unique=True)
    maya_payment_id = models.CharField(max_length=100, null=True, blank=True, unique=True)
    xendit_session_id = models.CharField(max_length=100, null=True, blank=True, unique=True)
    xendit_payment_id = models.CharField(max_length=100, null=True, blank=True, unique=True)
    checkout_url = models.URLField(max_length=500, blank=True, default="")
    verified_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="verified_payments")
    paid_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    # Set when a provider confirms money after the booking was already
    # expired. The funds are recorded but capacity is NOT re-reserved; staff
    # must reconcile/refund manually.
    needs_reconciliation = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="payment_amount_positive"),
            models.CheckConstraint(condition=Q(method__in=("cash", "maya", "xendit", "legacy_online")), name="payment_method_valid"),
            models.CheckConstraint(condition=Q(status__in=("pending", "paid", "failed", "expired", "cancelled", "refunded")), name="payment_status_valid"),
            models.UniqueConstraint(fields=("schedule",), condition=Q(status="pending"), name="unique_pending_schedule_payment"),
            models.UniqueConstraint(fields=("schedule",), condition=Q(status="paid"), name="unique_paid_schedule_payment"),
        ]
        indexes = [models.Index(fields=("tenant", "-created_at"), name="payment_tenant_recent_idx"), models.Index(fields=("status", "method"), name="payment_status_method_idx")]


class PaymentReceipt(models.Model):
    payment = models.OneToOneField(Payment, on_delete=models.PROTECT, related_name="receipt")
    receipt_number = models.CharField(max_length=40, unique=True)
    issued_at = models.DateTimeField(auto_now_add=True)


class PaymentWebhookEvent(models.Model):
    STATUS_CHOICES = [(value, value.title()) for value in ("received", "processed", "failed")]
    event_id = models.CharField(max_length=120, unique=True)
    event_type = models.CharField(max_length=120)
    processing_status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="received")
    payload_sha256 = models.CharField(max_length=64)
    received_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)
    error_message = models.CharField(max_length=300, blank=True, default="")
    class Meta:
        indexes = [models.Index(fields=("processing_status", "received_at"), name="webhook_status_received_idx")]


class Notification(models.Model):
    """Persisted, deduplicated user notification.

    ``event_key`` is unique per user so lazy server-side jobs and API calls can
    safely run repeatedly without spamming recipients.
    """

    KIND_CHOICES = [
        (kind, label)
        for kind, label in (
            ("booking", "Booking"),
            ("payment", "Payment"),
            ("rental", "Rental"),
            ("extension", "Extension"),
            ("checkout", "Checkout"),
            ("account", "Account"),
            ("property", "Property"),
        )
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="notifications")
    kind = models.CharField(max_length=12, choices=KIND_CHOICES, default="booking")
    event_key = models.CharField(max_length=160)
    title = models.CharField(max_length=120)
    message = models.CharField(max_length=500)
    booking = models.ForeignKey(Booking, null=True, blank=True, on_delete=models.CASCADE, related_name="notifications")
    property = models.ForeignKey(Accommodation, null=True, blank=True, on_delete=models.CASCADE, related_name="notifications")
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [models.UniqueConstraint(fields=("user", "event_key"), name="unique_notification_event")]
        indexes = [models.Index(fields=("user", "-created_at"), name="notification_user_recent_idx")]


class IdentityVerification(models.Model):
    """A Seeker's government-issued ID submission and review history.

    The current status is denormalized on ``User.identity_verification_status``
    so every booking gate reads one source without joining history rows. Each
    submission remains here so rejected applicants can resubmit while the old
    decision is preserved.
    """

    STATUS_CHOICES = [
        ("pending", "Pending verification"),
        ("approved", "Verified"),
        ("rejected", "Rejected"),
    ]
    ID_TYPE_CHOICES = [
        ("philippine_passport", "Philippine passport"),
        ("drivers_license", "Driver's license"),
        ("umid", "UMID"),
        ("sss", "SSS ID"),
        ("philhealth", "PhilHealth ID"),
        ("prc", "PRC ID"),
        ("postal", "Postal ID"),
        ("voter", "Voter's ID"),
        ("national_id", "Philippine national ID (PhilSys)"),
        ("other", "Other government-issued ID"),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="identity_verifications")
    id_type = models.CharField(max_length=32, choices=ID_TYPE_CHOICES)
    document = models.CharField(max_length=255)
    original_filename = models.CharField(max_length=255, blank=True, default="")
    document_back = models.CharField(max_length=255, blank=True, default="")
    original_filename_back = models.CharField(max_length=255, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    rejection_reason = models.CharField(max_length=500, blank=True, default="")
    consent_accepted_at = models.DateTimeField(null=True, blank=True)
    submitted_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="reviewed_identity_verifications",
    )
    purged_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=("pending", "approved", "rejected")),
                name="identity_status_valid",
            ),
        ]
        indexes = [
            models.Index(fields=["user", "status"], name="identity_user_status_idx"),
            models.Index(fields=["status", "-submitted_at"], name="identity_status_recent_idx"),
        ]


class OwnerApplication(models.Model):
    """A Seeker's application to become a Property Owner."""

    STATUS_CHOICES = [
        ("pending", "Pending review"),
        ("approved", "Approved"),
        ("rejected", "Rejected"),
    ]
    PROOF_TYPE_CHOICES = [
        ("ownership", "Proof of property ownership"),
        ("authorization", "Authorization to rent or manage"),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="owner_applications")
    full_name = models.CharField(max_length=80)
    contact_number = models.CharField(max_length=32)
    property_name = models.CharField(max_length=120)
    property_address = models.CharField(max_length=240)
    barangay = models.CharField(max_length=80)
    city = models.CharField(max_length=80, default="Minglanilla")
    property_type = models.CharField(max_length=40, blank=True, default="")
    id_type = models.CharField(max_length=32, choices=IdentityVerification.ID_TYPE_CHOICES, blank=True, default="")
    id_document = models.CharField(max_length=255, blank=True, default="")
    id_original_filename = models.CharField(max_length=255, blank=True, default="")
    id_document_back = models.CharField(max_length=255, blank=True, default="")
    id_original_filename_back = models.CharField(max_length=255, blank=True, default="")
    id_reused_verified_identity = models.BooleanField(default=False)
    proof_type = models.CharField(max_length=16, choices=PROOF_TYPE_CHOICES)
    proof_document = models.CharField(max_length=255)
    proof_original_filename = models.CharField(max_length=255, blank=True, default="")
    note = models.CharField(max_length=1000, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    rejection_reason = models.CharField(max_length=500, blank=True, default="")
    submitted_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="reviewed_owner_applications",
    )
    purged_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=("pending", "approved", "rejected")),
                name="owner_application_status_valid",
            ),
            models.UniqueConstraint(
                fields=("user",),
                condition=Q(status="pending"),
                name="one_pending_owner_application_per_user",
            ),
        ]
        indexes = [
            models.Index(fields=["status", "-submitted_at"], name="owner_app_status_recent_idx"),
        ]


class PropertyRemovalRequest(models.Model):
    """An Owner's request to temporarily unlist a property (never delete it)."""

    REASON_CHOICES = [
        ("maintenance", "Needs maintenance"),
        ("renovation", "Under renovation"),
        ("unavailable", "Temporarily unavailable"),
        ("no_longer_renting", "Owner no longer wants to rent the property"),
        ("ownership_change", "Property ownership or management change"),
        ("other", "Other"),
    ]
    STATUS_CHOICES = [
        ("pending", "Pending review"),
        ("approved", "Approved"),
        ("rejected", "Rejected"),
    ]

    accommodation = models.ForeignKey(
        Accommodation, on_delete=models.PROTECT, related_name="removal_requests"
    )
    requested_by = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name="property_removal_requests"
    )
    reason = models.CharField(max_length=24, choices=REASON_CHOICES)
    explanation = models.CharField(max_length=1000, blank=True, default="")
    approval_status_before = models.CharField(max_length=12, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    rejection_reason = models.CharField(max_length=500, blank=True, default="")
    submitted_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="reviewed_removal_requests",
    )

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=("pending", "approved", "rejected")),
                name="removal_request_status_valid",
            ),
            models.UniqueConstraint(
                fields=("accommodation",),
                condition=Q(status="pending"),
                name="one_pending_removal_per_property",
            ),
        ]
        indexes = [
            models.Index(fields=["status", "-submitted_at"], name="removal_status_recent_idx"),
        ]


class PropertyReactivationRequest(models.Model):
    """An Owner's request to relist a Temporarily Unlisted property."""

    STATUS_CHOICES = [
        ("pending", "Pending review"),
        ("approved", "Approved"),
        ("rejected", "Rejected"),
    ]

    accommodation = models.ForeignKey(
        Accommodation, on_delete=models.PROTECT, related_name="reactivation_requests"
    )
    requested_by = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name="property_reactivation_requests"
    )
    note = models.CharField(max_length=1000)
    previous_approval_status = models.CharField(max_length=12, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    rejection_reason = models.CharField(max_length=500, blank=True, default="")
    submitted_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="reviewed_reactivation_requests",
    )

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=("pending", "approved", "rejected")),
                name="reactivation_request_status_valid",
            ),
            models.UniqueConstraint(
                fields=("accommodation",),
                condition=Q(status="pending"),
                name="one_pending_reactivation_per_property",
            ),
        ]
        indexes = [
            models.Index(fields=["status", "-submitted_at"], name="reactivation_status_recent_idx"),
        ]


class AdminDecisionLog(models.Model):
    """Audit trail for identity, owner-application, and property decisions."""

    actor = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="admin_decisions"
    )
    action = models.CharField(max_length=48)
    target_type = models.CharField(max_length=32)
    target_id = models.PositiveBigIntegerField()
    reason = models.CharField(max_length=500, blank=True, default="")
    previous_status = models.CharField(max_length=32, blank=True, default="")
    new_status = models.CharField(max_length=32, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["target_type", "target_id"], name="admin_log_target_idx"),
        ]


class DocumentAccessLog(models.Model):
    """Audit trail for every private document view."""

    DOCUMENT_TYPE_CHOICES = [
        ("seeker_identity", "Seeker identity"),
        ("owner_application", "Owner application"),
    ]

    actor = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="document_accesses"
    )
    document_type = models.CharField(max_length=24, choices=DOCUMENT_TYPE_CHOICES)
    document_id = models.PositiveBigIntegerField()
    action = models.CharField(max_length=16, default="view")
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["document_type", "document_id"], name="doc_access_document_idx"),
        ]


class Review(models.Model):
    booking = models.OneToOneField(Booking, on_delete=models.PROTECT, related_name="review")
    accommodation = models.ForeignKey(Accommodation, on_delete=models.PROTECT, related_name="reviews")
    reviewer = models.ForeignKey(User, on_delete=models.PROTECT, related_name="reviews")
    rating = models.PositiveSmallIntegerField()
    review_text = models.TextField(max_length=4000)
    language = models.CharField(max_length=35, default="Other")
    display_name = models.CharField(max_length=80, blank=True, default="")
    source = models.CharField(max_length=80, blank=True, default="Staybnb")
    facilities_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    room_comfort_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    cleanliness_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    food_drinks_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    staff_service_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    location_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    # Seeker dashboard review flow (1-5 stars). The legacy 1-10 rating fields
    # above remain for the listing/gallery review UI and are derived on save.
    overall_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    accuracy_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    communication_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    value_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    tags = models.TextField(blank=True, default="")
    comment = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    class Meta:
        ordering = ("-created_at", "-id")
        constraints = [models.CheckConstraint(condition=Q(rating__gte=1, rating__lte=10), name="review_rating_1_10")] + [
            models.CheckConstraint(condition=Q(**{f"{field}__isnull": True}) | Q(**{f"{field}__gte": 1, f"{field}__lte": 10}), name=f"review_{field}_1_10")
            for field in ("facilities_rating", "room_comfort_rating", "cleanliness_rating", "food_drinks_rating", "staff_service_rating", "location_rating")
        ] + [
            models.CheckConstraint(condition=Q(**{f"{field}__isnull": True}) | Q(**{f"{field}__gte": 1, f"{field}__lte": 5}), name=f"review_{field}_1_5")
            for field in ("overall_rating", "accuracy_rating", "communication_rating", "value_rating")
        ]
        indexes = [models.Index(fields=("accommodation", "-created_at"), name="review_accom_recent_idx"), models.Index(fields=("accommodation", "rating"), name="review_accom_rating_idx"), models.Index(fields=("accommodation", "language"), name="review_accom_lang_idx")]


class ReviewSummaryFeedback(models.Model):
    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="review_summary_feedback")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="review_summary_feedback")
    helpful = models.BooleanField()
    updated_at = models.DateTimeField(auto_now=True)
    class Meta:
        constraints = [models.UniqueConstraint(fields=("accommodation", "user"), name="unique_summary_feedback_user")]
