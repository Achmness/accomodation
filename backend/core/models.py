from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models


class UserManager(BaseUserManager):
    def create_user(self, email, name, password=None, role="seeker", **extra_fields):
        if not email:
            raise ValueError("An email address is required.")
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

    name = models.CharField(max_length=80)
    email = models.EmailField(unique=True)
    role = models.CharField(max_length=10, choices=ROLE_CHOICES, default="seeker")
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["name"]
    objects = UserManager()

    def __str__(self):
        return self.name


class Accommodation(models.Model):
    TYPES = ("Boarding house", "Apartment", "House", "Dormitory")
    STATUS_CHOICES = [("active", "Active"), ("inactive", "Inactive")]

    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="accommodations")
    name = models.CharField(max_length=120)
    type = models.CharField(max_length=40, default="Boarding house")
    description = models.CharField(max_length=2000, blank=True, default="")
    facilities = models.CharField(max_length=3000, blank=True, default="")
    rules = models.CharField(max_length=3000, blank=True, default="")
    address = models.CharField(max_length=200, blank=True, default="")
    city = models.CharField(max_length=80, blank=True, default="")
    price = models.PositiveIntegerField(default=0)
    lat = models.FloatField(null=True, blank=True)
    lng = models.FloatField(null=True, blank=True)
    image = models.CharField(max_length=255, blank=True, null=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="active")
    featured = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]

    def __str__(self):
        return self.name


class Room(models.Model):
    STATUS_CHOICES = [(status, status.title()) for status in ("available", "occupied", "maintenance")]

    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="rooms")
    label = models.CharField(max_length=40)
    price = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default="available")

    class Meta:
        ordering = ["label"]


class StaffAssignment(models.Model):
    staff = models.ForeignKey(User, on_delete=models.CASCADE, related_name="assignments")
    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="staff_assignments")
    can_edit_details = models.BooleanField(default=False)
    can_edit_location = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("staff", "accommodation"), name="unique_staff_accommodation")
        ]


class Inquiry(models.Model):
    STATUS_CHOICES = [("new", "New"), ("answered", "Answered")]

    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="inquiries")
    seeker = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="inquiries")
    name = models.CharField(max_length=80)
    email = models.EmailField(max_length=120)
    message = models.CharField(max_length=1500)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="new")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]


class Booking(models.Model):
    STATUS_CHOICES = [(status, status.title()) for status in ("pending", "approved", "declined")]

    accommodation = models.ForeignKey(Accommodation, on_delete=models.CASCADE, related_name="bookings")
    room = models.ForeignKey(Room, null=True, blank=True, on_delete=models.SET_NULL, related_name="bookings")
    seeker = models.ForeignKey(User, on_delete=models.CASCADE, related_name="bookings")
    move_in = models.DateField()
    note = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
