import calendar
from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from .models import PaymentReceipt, PaymentSchedule


def add_months(day, months):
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
    """Return the booking's single full-rent payment, due before move-in."""
    due = booking.move_in - timedelta(days=1)
    schedule = booking.payment_schedules.order_by("due_date", "id").first()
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
def mark_payment_paid(
    payment,
    verified_by=None,
    provider_payment_id=None,
    paid_at=None,
    amount_received=None,
):
    from .models import Payment

    payment = Payment.objects.select_for_update().select_related("schedule").get(pk=payment.pk)
    if payment.status == "paid":
        return payment
    if payment.status != "pending":
        raise ValueError("Only pending payments can be marked paid.")
    schedule = PaymentSchedule.objects.select_for_update().get(pk=payment.schedule_id)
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
    elif payment.amount < schedule.amount_due:
        raise ValueError("Payment does not cover the full move-in payment.")
    payment.status = "paid"
    payment.paid_at = paid_at or timezone.now()
    payment.verified_by = verified_by
    if provider_payment_id and payment.method == "maya":
        payment.maya_payment_id = provider_payment_id
    if provider_payment_id and payment.method == "xendit":
        payment.xendit_payment_id = provider_payment_id
    payment.save(update_fields=("amount", "status", "paid_at", "verified_by", "maya_payment_id", "xendit_payment_id", "updated_at"))
    if schedule.status != "paid":
        schedule.status = "paid"
        schedule.paid_at = payment.paid_at
        schedule.save(update_fields=("status", "paid_at"))
    PaymentReceipt.objects.get_or_create(payment=payment, defaults={"receipt_number": f"STB-{payment.reference_number}"})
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
    schedules = list(schedules if schedules is not None else booking.payment_schedules.all())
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
