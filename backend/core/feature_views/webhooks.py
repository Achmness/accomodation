from .common import *
from .common import (
    _maya_flatten, _verify_maya_signature, _xendit_callback_valid,
)
from .payments import _xendit_request, _xendit_session_matches, _xendit_payment_matches

@api_view(["POST"])
def maya_webhook(request):
    if request.method != "POST":
        return JsonResponse({"error": "POST required."}, status=405)
    try:
        payload = json.loads(request.body)
    except (ValueError, TypeError):
        return JsonResponse({"error": "Invalid webhook payload."}, status=400)
    if not isinstance(payload, dict) or not _verify_maya_signature(
        payload,
        request.headers.get("X-Maya-Webhook-Signature", ""),
        request.headers.get("X-Maya-Webhook-Timestamp", ""),
    ):
        return JsonResponse({"error": "Invalid webhook signature."}, status=400)
    try:
        provider_id = payload["id"]
        provider_status = str(payload.get("paymentStatus") or payload.get("status") or "")
        if not isinstance(provider_id, str) or not provider_id.strip() or not provider_status:
            raise KeyError("paymentStatus")
        event_id = f"maya:{provider_id}:{provider_status}"
    except (KeyError, TypeError):
        return JsonResponse({"error": "Invalid webhook payload."}, status=400)
    try:
        event_row, created = PaymentWebhookEvent.objects.get_or_create(event_id=event_id,
            defaults={"event_type": provider_status, "payload_sha256": hashlib.sha256(request.body).hexdigest()})
    except IntegrityError:
        event_row = PaymentWebhookEvent.objects.get(event_id=event_id)
        created = False
    if not created and event_row.processing_status == "processed":
        return JsonResponse({"ok": True, "duplicate": True})
    with transaction.atomic():
        event_row = PaymentWebhookEvent.objects.select_for_update().get(pk=event_row.pk)
        if event_row.processing_status == "processed":
            return JsonResponse({"ok": True, "duplicate": True})

        if provider_status not in ("PAYMENT_SUCCESS", "PAYMENT_FAILED", "PAYMENT_EXPIRED", "PAYMENT_CANCELLED"):
            event_row.processing_status = "processed"
            event_row.processed_at = timezone.now()
            event_row.save(update_fields=("processing_status", "processed_at"))
            return JsonResponse({"ok": True, "ignored": True})

        def reject_event(reason):
            event_row.processing_status = "failed"
            event_row.error_message = reason
            event_row.save(update_fields=("processing_status", "error_message"))
            logger.warning("Maya webhook event %s was recorded but not applied: %s", event_id, reason)
            return JsonResponse({"ok": True, "recorded": True})

        provider_reference = payload.get("requestReferenceNumber")
        if not isinstance(provider_reference, str) or not provider_reference:
            return reject_event("Missing request reference.")
        if str(payload.get("currency", "")).upper() != "PHP":
            return reject_event("Currency mismatch.")
        try:
            amount = Decimal(str(payload["amount"]))
        except (KeyError, InvalidOperation, TypeError, ValueError):
            return reject_event("Invalid payment amount.")
        if not amount.is_finite() or amount <= 0:
            return reject_event("Invalid payment amount.")
        if provider_status == "PAYMENT_SUCCESS" and payload.get("isPaid") is not True:
            return reject_event("Successful event is not marked paid.")

        payment = Payment.objects.select_for_update().select_related("schedule").filter(
            method="maya", reference_number=provider_reference
        ).first()
        if not payment:
            return reject_event("No matching payment.")
        if payment.maya_payment_id and payment.maya_payment_id != provider_id:
            return reject_event("Payment ID mismatch.")
        if amount != payment.amount:
            return reject_event("Payment amount mismatch.")

        if payment.status in ("pending", "expired"):
            if provider_status == "PAYMENT_SUCCESS":
                try:
                    mark_payment_paid(payment, provider_payment_id=provider_id)
                except ValueError as exc:
                    return reject_event(str(exc))
            else:
                payment.maya_payment_id = provider_id
                payment.status = {
                    "PAYMENT_FAILED": "failed",
                    "PAYMENT_EXPIRED": "expired",
                    "PAYMENT_CANCELLED": "cancelled",
                }[provider_status]
                payment.save(update_fields=("maya_payment_id", "status", "updated_at"))

        event_row.processing_status = "processed"
        event_row.processed_at = timezone.now()
        event_row.error_message = ""
        event_row.save(update_fields=("processing_status", "processed_at", "error_message"))
    return JsonResponse({"ok": True})


@csrf_exempt
def xendit_webhook(request):
    """Verify Xendit callback token and reconcile Payment Session events."""
    if request.method != "POST":
        return JsonResponse({"error": "POST required."}, status=405)
    if not os.getenv("XENDIT_WEBHOOK_TOKEN", "").strip():
        return JsonResponse({"error": "Webhook verification is not configured."}, status=503)
    if not _xendit_callback_valid(request):
        return JsonResponse({"error": "Invalid webhook token."}, status=401)
    try:
        payload = json.loads(request.body)
    except (ValueError, TypeError):
        return JsonResponse({"error": "Invalid webhook payload."}, status=400)
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), dict):
        return JsonResponse({"error": "Invalid webhook payload."}, status=400)

    event_type = str(payload.get("event", ""))
    data = payload["data"]
    # Xendit Payment Session webhook payloads use `payment_session_id` in the
    # current schema; some Dashboard test/example payloads use `id` instead.
    session_id = data.get("payment_session_id") or data.get("id")
    if not isinstance(session_id, str) or not session_id:
        return JsonResponse({"error": "Missing payment session reference."}, status=400)
    webhook_id = request.headers.get("webhook-id", "").strip()
    event_id = f"xendit:{webhook_id}" if webhook_id else f"xendit:{event_type}:{session_id}"
    if len(event_id) > 120:
        event_id = f"xendit:{hashlib.sha256(event_id.encode()).hexdigest()}"
    try:
        event_row, created = PaymentWebhookEvent.objects.get_or_create(
            event_id=event_id,
            defaults={"event_type": event_type or "unknown",
                      "payload_sha256": hashlib.sha256(request.body).hexdigest()},
        )
    except IntegrityError:
        event_row = PaymentWebhookEvent.objects.get(event_id=event_id)
        created = False
    if not created and event_row.processing_status == "processed":
        return JsonResponse({"ok": True, "duplicate": True})

    with transaction.atomic():
        event_row = PaymentWebhookEvent.objects.select_for_update().get(pk=event_row.pk)
        if event_row.processing_status == "processed":
            return JsonResponse({"ok": True, "duplicate": True})

        def reject_event(reason):
            event_row.processing_status = "failed"
            event_row.error_message = reason[:300]
            event_row.save(update_fields=("processing_status", "error_message"))
            logger.warning("Xendit webhook event %s was recorded but not applied: %s", event_id, reason)
            return JsonResponse({"ok": True, "recorded": True})

        if event_type not in ("payment_session.completed", "payment_session.expired"):
            event_row.processing_status = "processed"
            event_row.processed_at = timezone.now()
            event_row.save(update_fields=("processing_status", "processed_at"))
            return JsonResponse({"ok": True, "ignored": True})
        payment = Payment.objects.select_for_update().filter(
            method="xendit", xendit_session_id=session_id
        ).first()
        if not payment:
            # Dashboard test deliveries use generic sample IDs rather than an
            # actual Staybnb session. Acknowledge them without touching records.
            event_row.processing_status = "processed"
            event_row.processed_at = timezone.now()
            event_row.error_message = "No matching MinglaRent Xendit payment."
            event_row.save(update_fields=("processing_status", "processed_at", "error_message"))
            return JsonResponse({"ok": True, "ignored": True})
        try:
            session = _xendit_request("GET", f"/sessions/{session_id}")
        except (requests.RequestException, ValueError, TypeError):
            return JsonResponse({"error": "Could not verify Xendit session yet."}, status=503)
        if not _xendit_session_matches(payment, session):
            return reject_event("Session reference, country, currency, or amount mismatch.")
        provider_status = str(session.get("status", "")).upper()
        if event_type == "payment_session.expired":
            if provider_status != "EXPIRED":
                return reject_event("Session is not expired in Xendit's API.")
            if payment.status == "pending":
                payment.status = "expired"
                payment.save(update_fields=("status", "updated_at"))
        else:
            if provider_status != "COMPLETED":
                return reject_event("Session is not completed in Xendit's API.")
            provider_id = session.get("payment_id")
            if not isinstance(provider_id, str) or not provider_id:
                return reject_event("Completed session has no payment ID.")
            try:
                provider_payment = _xendit_request("GET", f"/v3/payments/{provider_id}")
            except (requests.RequestException, ValueError, TypeError):
                return JsonResponse({"error": "Could not verify Xendit payment yet."}, status=503)
            if not _xendit_payment_matches(payment, session, provider_payment):
                return reject_event("Underlying payment is not successful or did not match the booking payment.")
            if payment.xendit_payment_id and payment.xendit_payment_id != provider_id:
                return reject_event("Xendit payment ID mismatch.")
            if payment.status in ("pending", "expired"):
                try:
                    mark_payment_paid(payment, provider_payment_id=provider_id)
                except ValueError as exc:
                    return reject_event(str(exc))
        event_row.processing_status = "processed"
        event_row.processed_at = timezone.now()
        event_row.error_message = ""
        event_row.save(update_fields=("processing_status", "processed_at", "error_message"))
    return JsonResponse({"ok": True})

