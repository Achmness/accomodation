import calendar
from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from .emailing import queue_email
from .models import Booking, Payment, PaymentReceipt, PaymentSchedule

# Legacy constant kept for import compatibility. The payment deadline is now
# the move-in date itself; bookings expire on the first day after it.
UNPAID_POST_MOVE_IN_GRACE_DAYS = 0


def add_months(day, months):
    """Add calendar months, clamping to the last valid day of the target month."""
    month_index = day.month - 1 + months
    year = day.year + month_index // 12
    month = month_index % 12 + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def rental_end_date(start, period, duration):
    if period == "daily":
        return start + timedelta(days=duration)
    if period == "weekly":
        return start + timedelta(weeks=duration)
    return add_months(start, duration)


@transaction.atomic
def create_move_in_payment(booking):
    """Return the booking's single full-rent move-in payment.

    The full amount is due through the end of the move-in date. Extension
    schedules are never touched here.
    """
    due = booking.move_in
    schedule = (
        booking.payment_schedules.filter(extension__isnull=True)
        .order_by("due_date", "id")
        .first()
    )
    if schedule:
        updates = []
        if booking.rental_total_amount and schedule.amount_due != booking.rental_total_amount:
            schedule.amount_due = booking.rental_total_amount
            updates.append("amount_due")
        if schedule.due_date != due:
            schedule.due_date = due
            updates.append("due_date")
        if updates:
            schedule.save(update_fields=updates)
        return schedule
    return PaymentSchedule.objects.create(
        booking=booking,
        amount_due=booking.rental_total_amount,
        due_date=due,
    )


@transaction.atomic
def create_extension_payment(extension):
    """Create/reuse the single full payment for an approved extension."""
    booking = extension.booking
    schedule = extension.schedules.order_by("due_date", "id").first()
    if schedule:
        return schedule
    return PaymentSchedule.objects.create(
        booking=booking,
        extension=extension,
        amount_due=extension.amount_due,
        # The extension period starts when the current period ends, so the
        # full extension rent is due by that date.
        due_date=extension.previous_rental_end,
    )


def _notify_after_payment(payment, booking):
    from .lifecycle import notify_seeker, notify_team

    if payment.method == "cash":
        notify_seeker(
            booking,
            f"cash-confirmed:{payment.pk}",
            "Cash payment confirmed",
            f"The property team confirmed receipt of your full cash payment for "
            f"{booking.accommodation.name}.",
            kind="payment",
        )
        return
    notify_seeker(
        booking,
        f"online-verified:{payment.pk}",
        "Online payment verified",
        f"Your online payment for {booking.accommodation.name} was verified.",
        kind="payment",
    )
    notify_team(
        booking,
        f"online-verified:{payment.pk}",
        "Online payment verified",
        f"{booking.seeker.name}'s online payment for {booking.accommodation.name} "
        "was verified by the provider.",
        kind="payment",
    )


def _queue_payment_receipt_email(payment, booking, receipt):
    """Queue one receipt email after a payment is durably confirmed."""
    paid_at = timezone.localtime(payment.paid_at) if payment.paid_at else timezone.localtime()
    method = payment.method.replace("_", " ").title()
    paid_label = (
        f"{paid_at.strftime('%B')} {paid_at.day}, {paid_at.year} "
        f"at {paid_at.strftime('%I:%M %p')} (Asia/Manila)"
    )
    queue_email(
        payment.tenant,
        f"payment-receipt:{payment.pk}",
        "Payment receipt",
        "Your MinglaRent payment has been confirmed.\n\n"
        f"Receipt: {receipt.receipt_number}\n"
        f"Property: {booking.accommodation.name}\n"
        f"Amount paid: {booking.currency} {payment.amount:,.2f}\n"
        f"Payment method: {method}\n"
        f"Paid on: {paid_label}\n\n"
        "You can view or download the receipt from Rental payments in MinglaRent.",
    )


@transaction.atomic
def mark_payment_paid(
    payment,
    verified_by=None,
    provider_payment_id=None,
    paid_at=None,
    amount_received=None,
):
    """Mark a pending payment paid after verification.

    Handles both the move-in schedule and extension schedules. A payment that
    is confirmed by the provider after the booking expired is recorded with
    ``needs_reconciliation`` instead of re-reserving capacity.
    """
    payment = (
        Payment.objects.select_for_update()
        .select_related("schedule", "booking__accommodation")
        .get(pk=payment.pk)
    )
    if payment.status == "paid":
        return payment
    if payment.status not in ("pending", "expired"):
        raise ValueError("Only pending payments can be marked paid.")
    if payment.status == "expired" and not provider_payment_id:
        # Cash reported after the deadline is never accepted; only a verified
        # online provider confirmation can settle an expired online attempt.
        raise ValueError("This payment has expired and can no longer be confirmed.")
    schedule = PaymentSchedule.objects.select_for_update().get(pk=payment.schedule_id)
    booking = Booking.objects.select_for_update().get(pk=payment.booking_id)
    is_extension = schedule.extension_id is not None
    extension = None

    if is_extension:
        from .models import BookingExtension

        extension = BookingExtension.objects.select_for_update().get(
            pk=schedule.extension_id
        )
        if extension.booking_id != booking.pk:
            raise ValueError("This extension payment does not belong to the booking.")
        if extension.status not in ("approved", "paid"):
            raise ValueError("This extension is no longer payable.")
        if booking.status not in ("approved", "confirmed", "active"):
            raise ValueError("This rental is no longer active.")
    else:
        if booking.status == "expired":
            # Safe reconciliation path: record the money but never resurrect
            # the released reservation automatically.
            now = paid_at or timezone.now()
            payment.status = "paid"
            payment.paid_at = now
            payment.verified_by = verified_by
            payment.needs_reconciliation = True
            if provider_payment_id and payment.method == "maya":
                payment.maya_payment_id = provider_payment_id
            if provider_payment_id and payment.method == "xendit":
                payment.xendit_payment_id = provider_payment_id
            payment.save(
                update_fields=(
                    "status",
                    "paid_at",
                    "verified_by",
                    "needs_reconciliation",
                    "maya_payment_id",
                    "xendit_payment_id",
                    "updated_at",
                )
            )
            receipt, _ = PaymentReceipt.objects.get_or_create(
                payment=payment,
                defaults={"receipt_number": f"STB-{payment.reference_number}"},
            )
            _queue_payment_receipt_email(payment, booking, receipt)
            from .lifecycle import notify_seeker, notify_team

            notify_seeker(
                booking,
                f"late-payment:{payment.pk}",
                "Payment received after expiry",
                f"A payment for {booking.accommodation.name} arrived after the "
                "booking expired. The property team will contact you to reconcile "
                "or refund it; the reservation is not automatically restored.",
                kind="payment",
            )
            notify_team(
                booking,
                f"late-payment:{payment.pk}",
                "Late payment needs reconciliation",
                f"{booking.seeker.name}'s payment for {booking.accommodation.name} "
                "was confirmed after the booking expired. Review it and refund or "
                "arrange a new booking.",
                kind="payment",
            )
            return payment
        if booking.status not in ("approved", "awaiting_payment", "confirmed", "active"):
            raise ValueError("This booking is no longer active and cannot be settled.")
        if schedule.status == "paid":
            raise ValueError("This move-in payment has already been settled.")
        if Payment.objects.filter(schedule=schedule, status="paid").exclude(pk=payment.pk).exists():
            raise ValueError("This move-in payment has already been settled.")

    if payment.method == "cash":
        if amount_received is None or paid_at is None:
            raise ValueError("Cash confirmation requires the amount received and payment date.")
        if amount_received != schedule.amount_due:
            raise ValueError("The amount received must equal the full outstanding balance.")
        payment.amount = amount_received
    elif payment.amount != schedule.amount_due:
        raise ValueError("Payment does not cover the full amount due.")

    payment.status = "paid"
    payment.paid_at = paid_at or timezone.now()
    payment.verified_by = verified_by
    if provider_payment_id and payment.method == "maya":
        payment.maya_payment_id = provider_payment_id
    if provider_payment_id and payment.method == "xendit":
        payment.xendit_payment_id = provider_payment_id
    payment.save(
        update_fields=(
            "amount",
            "status",
            "paid_at",
            "verified_by",
            "maya_payment_id",
            "xendit_payment_id",
            "updated_at",
        )
    )
    if schedule.status != "paid":
        schedule.status = "paid"
        schedule.paid_at = payment.paid_at
        schedule.save(update_fields=("status", "paid_at"))

    if is_extension:
        extension.status = "paid"
        extension.save(update_fields=("status",))
    else:
        booking.confirmed_at = booking.confirmed_at or payment.paid_at
        update_fields = ["confirmed_at"]
        # Legacy `approved` rows keep their status so old records/tests remain
        # stable. New bookings advance to Confirmed/Active explicitly.
        if booking.status == "awaiting_payment":
            if booking.move_in <= timezone.localdate():
                booking.status = "active"
                booking.activated_at = payment.paid_at
                update_fields.extend(["status", "activated_at"])
            else:
                booking.status = "confirmed"
                update_fields.append("status")
        booking.save(update_fields=update_fields)

    receipt, _ = PaymentReceipt.objects.get_or_create(
        payment=payment, defaults={"receipt_number": f"STB-{payment.reference_number}"}
    )
    _queue_payment_receipt_email(payment, booking, receipt)
    _notify_after_payment(payment, booking)
    return payment


def refresh_overdue_schedules(queryset=None):
    qs = queryset if queryset is not None else PaymentSchedule.objects.all()
    today = timezone.localdate()
    newly_overdue = qs.filter(status="pending", due_date__lt=today).update(status="overdue")
    no_longer_overdue = qs.filter(status="overdue", due_date__gte=today).update(status="pending")
    return newly_overdue + no_longer_overdue


def payment_due_status(schedule, today=None, paid=False):
    if paid or schedule.status == "paid":
        return "paid"
    today = today or timezone.localdate()
    if schedule.due_date < today:
        return "overdue"
    if schedule.due_date == today:
        return "due"
    return "upcoming"


def booking_payment_status(booking, schedules=None):
    """Legacy move-in payment status used by the existing UI/tests."""
    schedules = list(
        schedules
        if schedules is not None
        else booking.payment_schedules.filter(extension__isnull=True)
    )
    if not schedules:
        return "unpaid"
    paid_schedule_ids = {row.id for row in schedules if row.status == "paid"}
    paid_schedule_ids.update(
        booking.payments.filter(status="paid").values_list("schedule_id", flat=True)
    )
    paid = sum(
        (row.amount_due for row in schedules if row.id in paid_schedule_ids),
        Decimal("0"),
    )
    if booking.rental_total_amount > 0 and paid >= booking.rental_total_amount:
        return "paid"
    outstanding = [row for row in schedules if row.id not in paid_schedule_ids]
    today = timezone.localdate()
    if any(payment_due_status(row, today=today) == "overdue" for row in outstanding):
        return "overdue"
    if paid > 0:
        return "partially_paid"
    if any(payment_due_status(row, today=today) == "due" for row in outstanding):
        return "due"
    return "unpaid"


def cancel_unpaid_post_move_in_bookings(today=None, queryset=None):
    """Backwards-compatible wrapper for the server-side expiration job."""
    from .lifecycle import expire_unpaid_bookings

    return expire_unpaid_bookings(today=today, queryset=queryset)
