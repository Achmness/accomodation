"""Reliable, deduplicated transactional email delivery for MinglaRent."""

import logging
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.utils import timezone

from .models import EmailDelivery, User

logger = logging.getLogger("core.emailing")
MAX_ATTEMPTS = 3
RETRY_AFTER = timedelta(minutes=5)


def _subject(subject):
    return f"MinglaRent · {subject}"[:200]


def queue_email(user, event_key, subject, body):
    """Create one delivery row and send it after the surrounding commit."""
    if not user or not user.email:
        return None
    try:
        delivery, created = EmailDelivery.objects.get_or_create(
            user=user,
            event_key=event_key[:160],
            defaults={"subject": _subject(subject), "body": body},
        )
    except IntegrityError:
        delivery = EmailDelivery.objects.filter(user=user, event_key=event_key[:160]).first()
        created = False
    if created:
        transaction.on_commit(lambda delivery_id=delivery.pk: deliver_email(delivery_id))
    return delivery


def deliver_email(delivery_id):
    delivery = EmailDelivery.objects.filter(pk=delivery_id).first()
    if not delivery or delivery.status == "sent" or delivery.attempts >= MAX_ATTEMPTS:
        return False
    now = timezone.now()
    if delivery.last_attempt_at and now - delivery.last_attempt_at < RETRY_AFTER:
        return False
    delivery.attempts += 1
    delivery.last_attempt_at = now
    try:
        sent = send_mail(
            delivery.subject,
            delivery.body,
            settings.DEFAULT_FROM_EMAIL,
            [delivery.user.email],
            fail_silently=False,
        )
        if not sent:
            raise RuntimeError("Email backend did not accept the message.")
        delivery.status = "sent"
        delivery.sent_at = timezone.now()
        delivery.last_error = ""
    except Exception as exc:  # SMTP/provider errors must not undo business data.
        delivery.status = "failed"
        delivery.last_error = str(exc)[:500]
        logger.warning("MinglaRent email delivery failed for %s: %s", delivery.pk, delivery.last_error)
        delivery.save(update_fields=("status", "attempts", "last_attempt_at", "last_error"))
        return False
    delivery.save(update_fields=("status", "attempts", "last_attempt_at", "sent_at", "last_error"))
    return True


def retry_failed_email_deliveries():
    cutoff = timezone.now() - RETRY_AFTER
    rows = EmailDelivery.objects.filter(status="failed", attempts__lt=MAX_ATTEMPTS).filter(
        last_attempt_at__isnull=True
    ) | EmailDelivery.objects.filter(status="failed", attempts__lt=MAX_ATTEMPTS, last_attempt_at__lte=cutoff)
    return sum(1 for row in rows[:200] if deliver_email(row.pk))


def send_account_email(user, event_key, subject, body):
    return queue_email(user, event_key, subject, body)
