"""Booking lifecycle, capacity, reminders, and notification helpers.

This module is the single source of truth for:

* which booking statuses reserve room capacity,
* when an unpaid reservation expires,
* when a confirmed booking becomes active,
* rental-end reminders and overdue-checkout alerts,
* persisted, deduplicated notifications.

There is no background worker in this project, so ``process_rental_lifecycle``
is called lazily from authenticated API entry points and can also be run on a
schedule with ``python manage.py process_rental_lifecycle``.
"""

from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.db.utils import IntegrityError
from django.utils import timezone

from .models import (
    Booking,
    BookingExtension,
    Notification,
    Payment,
    PaymentSchedule,
    Room,
    StaffAssignment,
)
from .emailing import queue_email

RESERVED_BOOKING_STATUSES = Booking.RESERVED_STATUSES
# Statuses whose move-in payment can still be created/confirmed while the
# deadline (the move-in date) has not passed.
PAYABLE_BOOKING_STATUSES = ("approved", "awaiting_payment")
ACTIVE_BOOKING_STATUSES = ("approved", "confirmed", "active")
PAID_PAYMENT_STATUSES = ("paid",)
ONLINE_METHODS = ("maya", "xendit", "legacy_online")


# ---------------------------------------------------------------------------
# Notifications
# ---------------------------------------------------------------------------
def notify(user, event_key, title, message, kind="booking", booking=None, property_obj=None):
    """Create a notification once per user/event pair.

    Returns the Notification (existing or new) or ``None`` for anonymous
    recipients. Callers can run repeatedly without creating duplicates.
    """
    if not user or not getattr(user, "pk", None):
        return None
    _created = False
    try:
        notification, _created = Notification.objects.get_or_create(
            user=user,
            event_key=event_key[:160],
            defaults={
                "kind": kind,
                "title": title[:120],
                "message": message[:500],
                "booking": booking,
                "property": property_obj or (booking.accommodation if booking else None),
            },
        )
    except IntegrityError:
        # A concurrent lifecycle run created the same event first.
        notification = Notification.objects.filter(
            user=user, event_key=event_key[:160]
        ).first()
    if notification and _created:
        queue_email(
            user,
            f"notification:{event_key[:140]}",
            title,
            f"Hello {getattr(user, 'name', '')},\n\n{message}\n\nThis is an automated MinglaRent notification.",
        )
    return notification


def team_users(booking):
    """Owner plus every staff member assigned to the booking's property."""
    users = []
    owner = booking.accommodation.owner
    if owner_id := getattr(owner, "pk", None):
        users.append(owner)
    staff_ids = StaffAssignment.objects.filter(
        accommodation_id=booking.accommodation_id
    ).values_list("staff_id", flat=True)
    if staff_ids:
        from .models import User

        users.extend(User.objects.filter(pk__in=staff_ids, is_active=True))
    seen = set()
    unique = []
    for user in users:
        if user.pk in seen:
            continue
        seen.add(user.pk)
        unique.append(user)
    return unique


def notify_team(booking, event_key, title, message, kind="booking"):
    for user in team_users(booking):
        notify(
            user,
            f"{event_key}:user:{user.pk}",
            title,
            message,
            kind=kind,
            booking=booking,
        )


def notify_seeker(booking, event_key, title, message, kind="booking"):
    notify(
        booking.seeker,
        f"{event_key}:user:{booking.seeker_id}",
        title,
        message,
        kind=kind,
        booking=booking,
    )


# ---------------------------------------------------------------------------
# Capacity and money helpers
# ---------------------------------------------------------------------------
def room_occupancy(room):
    return (
        Booking.objects.filter(room=room, status__in=RESERVED_BOOKING_STATUSES)
        .aggregate(total=Sum("guest_count"))["total"]
        or 0
    )


def recompute_room_status(room):
    if room.status == "maintenance":
        return room.status
    occupied = room_occupancy(room)
    if room.accommodation.type in ("Boarding house", "Dormitory"):
        room.status = "occupied" if occupied >= room.max_occupants else "available"
    else:
        room.status = "occupied" if occupied > 0 else "available"
    room.save(update_fields=["status"])
    return room.status


def release_capacity(booking):
    if not booking.room_id:
        return
    room = Room.objects.select_for_update().select_related("accommodation").filter(
        pk=booking.room_id
    ).first()
    if room:
        recompute_room_status(room)


def schedule_is_paid(schedule):
    return schedule.status == "paid" or schedule.payments.filter(status="paid").exists()


def move_in_schedule(booking):
    return booking.payment_schedules.filter(extension__isnull=True).order_by("id").first()


def paid_schedule_ids(booking):
    ids = set(
        booking.payment_schedules.filter(status="paid").values_list("id", flat=True)
    )
    ids.update(
        booking.payments.filter(status="paid").values_list("schedule_id", flat=True)
    )
    return ids


def paid_total(booking):
    ids = paid_schedule_ids(booking)
    if not ids:
        return Decimal("0")
    return (
        booking.payment_schedules.filter(id__in=ids).aggregate(total=Sum("amount_due"))[
            "total"
        ]
        or Decimal("0")
    )


def booking_is_fully_paid(booking):
    schedule = move_in_schedule(booking)
    if schedule:
        return schedule_is_paid(schedule)
    if booking.rental_total_amount <= 0:
        return True
    return paid_total(booking) >= booking.rental_total_amount


def payment_state(booking):
    """Booking-level payment status: Unpaid/Processing/Paid/Failed/Refunded."""
    schedule = move_in_schedule(booking)
    if schedule is None:
        if booking.rental_total_amount <= 0:
            return "paid"
        return "unpaid"
    if schedule_is_paid(schedule):
        return "paid"
    attempts = Payment.objects.filter(schedule=schedule)
    if attempts.filter(method__in=ONLINE_METHODS, status="pending").exists():
        return "processing"
    if attempts.filter(status="refunded").exists():
        return "refunded"
    if attempts.filter(status="failed").exists():
        return "failed"
    return "unpaid"


def payment_deadline(booking):
    """Return the exact 24-hour payment deadline after approval."""
    if booking.approved_at:
        return booking.approved_at + timedelta(hours=24)
    # Legacy rows without an approval timestamp retain a safe, end-of-day
    # fallback instead of becoming immediately unpayable.
    return timezone.make_aware(datetime.combine(booking.move_in, time.max))


def is_past_payment_deadline(booking, today=None):
    if today is None:
        reference = timezone.now()
    elif isinstance(today, datetime):
        reference = today if timezone.is_aware(today) else timezone.make_aware(today)
    else:
        reference = timezone.make_aware(datetime.combine(today, time.max))
    return reference >= payment_deadline(booking)


# ---------------------------------------------------------------------------
# Lifecycle transitions
# ---------------------------------------------------------------------------
def _activate(booking, now=None):
    booking.status = "active"
    booking.activated_at = now or timezone.now()
    booking.save(update_fields=("status", "activated_at"))


def _confirm(booking, now=None):
    booking.status = "confirmed"
    if not booking.confirmed_at:
        booking.confirmed_at = now or timezone.now()
    booking.save(update_fields=("status", "confirmed_at"))


def activate_due_bookings(today=None, queryset=None):
    """Move fully paid, arrival-due bookings to Active."""
    today = today or timezone.localdate()
    qs = queryset if queryset is not None else Booking.objects.filter(
        status="confirmed", move_in__lte=today
    )
    activated = 0
    for booking in qs.select_related("accommodation").select_for_update():
        if booking.status != "confirmed" or booking.move_in > today:
            continue
        if not booking_is_fully_paid(booking):
            continue
        _activate(booking)
        notify_seeker(
            booking,
            f"rental-started:{booking.pk}",
            "Rental started",
            f"Your rental at {booking.accommodation.name} is now active. "
            f"It ends on {booking.rental_end:%b %d, %Y}." if booking.rental_end
            else f"Your rental at {booking.accommodation.name} is now active.",
            kind="rental",
        )
        activated += 1
    return activated


@transaction.atomic
def expire_unpaid_bookings(today=None, queryset=None):
    """Expire unpaid reservations once their 24-hour approval window ends."""
    reference = timezone.now()
    if today is not None:
        reference = timezone.make_aware(datetime.combine(today, time.max))
    qs = queryset if queryset is not None else Booking.objects.filter(
        status__in=("approved", "awaiting_payment")
    )
    expired = 0
    now = timezone.now()
    for candidate in qs.select_related("room", "accommodation", "seeker"):
        with transaction.atomic():
            booking = (
                Booking.objects.select_for_update(of=("self",))
                .select_related("room", "accommodation", "seeker")
                .filter(pk=candidate.pk)
                .first()
            )
            if not booking or booking.status not in ("approved", "awaiting_payment"):
                continue
            if payment_deadline(booking) > reference:
                continue
            if booking.rental_total_amount <= 0:
                # Nothing to pay; a legacy approved row with no amount would
                # otherwise be expired incorrectly.
                continue
            if booking_is_fully_paid(booking):
                # Payment landed; normalise the status instead of expiring.
                if booking.move_in <= today:
                    _activate(booking, now=now)
                else:
                    _confirm(booking, now=now)
                continue
            booking.status = "expired"
            booking.expired_at = now
            booking.cancellation_reason = "unpaid_payment_deadline"
            booking.save(
                update_fields=("status", "expired_at", "cancellation_reason")
            )
            # Pending checkout attempts must not be payable after expiry.
            Payment.objects.filter(
                booking=booking,
                schedule__extension__isnull=True,
                status="pending",
            ).update(status="expired", updated_at=now)
            release_capacity(booking)
            notify_seeker(
                booking,
                f"booking-expired:{booking.pk}",
                "Booking expired – unpaid",
                f"Your booking at {booking.accommodation.name} expired because "
                f"the full rent was not verified by {booking.move_in:%b %d, %Y}. "
                "The reserved space has been released; submit a new booking request "
                "if you still want the room.",
                kind="booking",
            )
            notify_team(
                booking,
                f"booking-expired:{booking.pk}",
                "Booking expired – unpaid",
                f"{booking.seeker.name}'s booking at {booking.accommodation.name} "
                f"expired unpaid. The reserved space is now available.",
                kind="booking",
            )
            expired += 1
    return expired


def send_rental_reminders(today=None, queryset=None):
    """Send 7/3/1/0-day rental-end reminders and overdue-checkout alerts."""
    today = today or timezone.localdate()
    qs = queryset if queryset is not None else Booking.objects.filter(
        status__in=("confirmed", "active"), rental_end__isnull=False
    )
    sent = 0
    for booking in qs.select_related("accommodation", "seeker"):
        if booking.status not in ("confirmed", "active"):
            continue
        days = (booking.rental_end - today).days
        if days in (7, 3, 1, 0):
            when = {
                7: "in 7 days",
                3: "in 3 days",
                1: "tomorrow",
                0: "today",
            }[days]
            event = f"rental-ending:{booking.pk}:{days}"
            notify_seeker(
                booking,
                event,
                "Rental ending soon",
                f"Your rental at {booking.accommodation.name} ends {when} "
                f"({booking.rental_end:%b %d, %Y}). Request an extension or prepare "
                "for checkout.",
                kind="rental",
            )
            notify_team(
                booking,
                event,
                "Rental ending soon",
                f"{booking.seeker.name}'s rental at {booking.accommodation.name} "
                f"ends {when} ({booking.rental_end:%b %d, %Y}).",
                kind="rental",
            )
            sent += 1
        if booking.status == "active" and booking.rental_end < today:
            event = f"checkout-needed:{booking.pk}:{today.isoformat()}"
            notify_team(
                booking,
                event,
                "Checkout confirmation needed",
                f"{booking.seeker.name}'s rental at {booking.accommodation.name} "
                f"ended on {booking.rental_end:%b %d, %Y}. Confirm checkout once the "
                "seeker has left so the space can be released.",
                kind="checkout",
            )
    return sent


def send_payment_deadline_reminders(today=None, queryset=None):
    """Warn unpaid reservations 3/1/0 days before the approval deadline."""
    reference = timezone.now()
    if today is not None:
        reference = timezone.make_aware(datetime.combine(today, time.max))
    qs = queryset if queryset is not None else Booking.objects.filter(
        status__in=("approved", "awaiting_payment")
    )
    sent = 0
    for booking in qs.select_related("accommodation", "seeker"):
        if booking.status not in ("approved", "awaiting_payment"):
            continue
        if booking_is_fully_paid(booking):
            continue
        remaining = payment_deadline(booking) - reference
        if remaining.total_seconds() <= 0:
            continue
        days = remaining.days
        if days not in (3, 1, 0):
            continue
        when = {3: "in 3 days", 1: "tomorrow", 0: "today"}[days]
        event = f"payment-deadline:{booking.pk}:{days}"
        notify_seeker(
            booking,
            event,
            "Payment deadline approaching",
            f"The full rent for {booking.accommodation.name} is due {when} "
            f"({payment_deadline(booking):%b %d, %Y at %I:%M %p}). Your reservation expires "
            "if payment is not verified.",
            kind="payment",
        )
        notify_team(
            booking,
            event,
            "Payment deadline approaching",
            f"{booking.seeker.name}'s booking at {booking.accommodation.name} is "
            f"still unpaid; the deadline is {when} ({payment_deadline(booking):%b %d, %Y at %I:%M %p}).",
            kind="payment",
        )
        sent += 1
    return sent


def process_rental_lifecycle(today=None):
    """Run all lazy server-side lifecycle jobs. Safe to call repeatedly."""
    run_date = today or timezone.localdate()
    with transaction.atomic():
        expired = expire_unpaid_bookings(today=today)
        activated = activate_due_bookings(today=run_date)
        reminders = send_rental_reminders(today=run_date)
        payment_reminders = send_payment_deadline_reminders(today=run_date)
    return {
        "expired": expired,
        "activated": activated,
        "reminders": reminders,
        "payment_reminders": payment_reminders,
    }


# ---------------------------------------------------------------------------
# Extensions
# ---------------------------------------------------------------------------
def extension_available(booking, today=None):
    today = today or timezone.localdate()
    if booking.status not in ("approved", "confirmed", "active"):
        return False
    if not booking.rental_end:
        return False
    if today > booking.rental_end:
        return False
    if booking.extensions.filter(status__in=("pending", "approved")).exists():
        return False
    return True
