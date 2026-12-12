from .common import *
from .common import (
    _maya_mode_config, _xendit_config, _xendit_error_message,
    _xendit_error_metadata, _can_manage,
)
from ..views.common import scoped_accommodations
from ..rental import create_extension_payment, create_move_in_payment, mark_payment_paid, payment_due_status, refresh_overdue_schedules
from ..lifecycle import (
    move_in_schedule,
    payment_deadline,
    payment_state,
    process_rental_lifecycle,
)
from ..models import BookingExtension, ProviderOperation


def record_provider_failure(provider, operation, reference="", exc=None, attempts=1):
    response = getattr(exc, "response", None)
    status_code = getattr(response, "status_code", None)
    ProviderOperation.objects.create(
        provider=provider, operation=operation, reference=str(reference)[:120],
        status_code=status_code if isinstance(status_code, int) else None,
        attempts=attempts, error_message=str(exc or "External provider request failed")[:500],
    )

def payment_scoped_accommodations(user):
    """Accommodations whose payment records this user may view.

    Staff must hold the per-property ``confirm_cash_payments`` permission;
    owners keep their full property scope.
    """
    qs = scoped_accommodations(user)
    if user.role != "staff":
        return qs
    allowed_ids = [
        item.id
        for item in qs
        if (permissions_for(user, item) or {}).get("payments")
    ]
    return qs.filter(id__in=allowed_ids)


def _payment_access(user, payment):
    if user.role == "admin" or payment.tenant_id == user.id:
        return True
    perms = permissions_for(user, payment.booking.accommodation)
    if not perms:
        return False
    if user.role == "staff":
        return bool(perms.get("payments"))
    return True


def _payment_data(payment):
    schedule = payment.schedule
    paid_amount = payment.amount if payment.status == "paid" else Decimal("0")
    balance = schedule.amount_due - paid_amount
    return {
        "id": payment.id, "booking_id": payment.booking_id,
        "tenant": payment.tenant.name, "tenant_email": payment.tenant.email,
        "amount": str(payment.amount), "method": payment.method,
        "status": payment.status, "reference_number": payment.reference_number,
        "paid_at": payment.paid_at,
        "paid_date": timezone.localtime(payment.paid_at).date() if payment.paid_at else None,
        "verified_by": payment.verified_by.name if payment.verified_by_id else None,
        "created_at": payment.created_at,
        "needs_reconciliation": payment.needs_reconciliation,
        "is_extension": schedule.extension_id is not None,
        "extension_id": schedule.extension_id,
        "receipt_number": getattr(getattr(payment, "receipt", None), "receipt_number", None),
        "property_id": payment.booking.accommodation_id,
        "property": payment.booking.accommodation.name,
        "room": payment.booking.room.label if payment.booking.room_id else None,
        "due_date": schedule.due_date,
        "due_status": payment_due_status(schedule, paid=payment.status == "paid"),
        "amount_due": str(schedule.amount_due), "amount_paid": str(paid_amount),
        "balance": str(max(Decimal("0"), balance).quantize(Decimal("0.01"))), "currency": "PHP",
    }


def _maya_checkout_expired(payment, now=None):
    expires_at = payment.expires_at or payment.created_at + timedelta(hours=1)
    return expires_at <= (now or timezone.now())


def _refresh_maya_payment(payment):
    """Reconcile one pending payment from Maya's authenticated status API.

    This is an explicit return-from-checkout fallback; it never trusts a
    browser return URL or frontend-supplied payment result.
    """
    if payment.method != "maya" or payment.status != "pending" or not payment.maya_payment_id:
        return
    secret_key = os.getenv("MAYA_SECRET_KEY", "")
    if not secret_key:
        return
    try:
        _, api_base = _maya_mode_config()
        response = requests.get(
            f"{api_base}/payments/v1/payments/{payment.maya_payment_id}",
            auth=(secret_key, ""), timeout=5,
        )
        response.raise_for_status()
        verified = response.json()
        if not isinstance(verified, dict):
            return
        provider_id = str(verified.get("id", ""))
        provider_status = str(verified.get("paymentStatus") or verified.get("status") or "")
        if provider_id != payment.maya_payment_id:
            return
        if (str(verified.get("requestReferenceNumber", "")) != payment.reference_number or
                str(verified.get("currency", "")).upper() != "PHP" or
                Decimal(str(verified.get("amount", "-1"))) != payment.amount):
            logger.warning("Maya payment reconciliation did not match local payment %s.", payment.pk)
            return
        with transaction.atomic():
            locked = Payment.objects.select_for_update().select_related("schedule").get(pk=payment.pk)
            if locked.status != "pending":
                return
            if provider_status == "PAYMENT_SUCCESS" and verified.get("isPaid") is True:
                mark_payment_paid(locked, provider_payment_id=provider_id)
            elif provider_status in ("PAYMENT_FAILED", "PAYMENT_EXPIRED", "PAYMENT_CANCELLED"):
                locked.status = {"PAYMENT_FAILED": "failed", "PAYMENT_EXPIRED": "expired",
                                 "PAYMENT_CANCELLED": "cancelled"}[provider_status]
                locked.save(update_fields=("status", "updated_at"))
    except (requests.RequestException, ValueError, TypeError, KeyError, IntegrityError) as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        record_provider_failure("maya", "GET /payments", getattr(payment, "maya_payment_id", ""), exc)
        logger.warning("Maya payment reconciliation failed for payment %s: status=%s", payment.pk, status_code)


def _xendit_request(method, path):
    _, api_base, secret_key = _xendit_config()
    headers = {"Accept": "application/json"}
    if path.startswith("/v3/payments/"):
        headers["api-version"] = "2024-11-11"
    last_exc = None
    for attempt in range(1, 3):
        try:
            response = requests.request(method, f"{api_base}{path}", auth=(secret_key, ""),
                                        headers=headers, timeout=8)
            code = getattr(response, "status_code", 200)
            if code in (429, 500, 502, 503, 504) and attempt < 2:
                time.sleep(0.25 * (2 ** (attempt - 1)))
                continue
            response.raise_for_status()
            payload = response.json()
            if not isinstance(payload, dict):
                raise ValueError("Xendit returned a malformed response.")
            return payload
        except (requests.RequestException, ValueError, TypeError) as exc:
            last_exc = exc
            code = getattr(getattr(exc, "response", None), "status_code", 0)
            if attempt < 2 and code in (429, 500, 502, 503, 504):
                time.sleep(0.25 * (2 ** (attempt - 1)))
                continue
            break
    record_provider_failure("xendit", f"{method.upper()} {path.split('?')[0]}", path, last_exc, attempt)
    raise last_exc


def _xendit_session_matches(payment, session):
    try:
        return (
            str(session.get("payment_session_id", "")) == payment.xendit_session_id and
            str(session.get("reference_id", "")) == payment.reference_number and
            str(session.get("currency", "")).upper() == "PHP" and
            str(session.get("country", "")).upper() == "PH" and
            Decimal(str(session.get("amount", "-1"))) == payment.amount
        )
    except (InvalidOperation, TypeError, ValueError):
        return False


def _xendit_payment_matches(payment, session, provider_payment):
    try:
        payment_id = str(provider_payment.get("payment_id", ""))
        return (
            payment_id == str(session.get("payment_id", "")) and
            str(provider_payment.get("reference_id", "")) == payment.reference_number and
            str(provider_payment.get("currency", "")).upper() == "PHP" and
            Decimal(str(provider_payment.get("request_amount", "-1"))) == payment.amount and
            str(provider_payment.get("status", "")).upper() == "SUCCEEDED"
        )
    except (InvalidOperation, TypeError, ValueError):
        return False


def _refresh_xendit_payment(payment):
    """Reconcile a return from checkout using authenticated Xendit reads."""
    if payment.method != "xendit" or payment.status != "pending" or not payment.xendit_session_id:
        return
    try:
        session = _xendit_request("GET", f"/sessions/{payment.xendit_session_id}")
        if not _xendit_session_matches(payment, session):
            logger.warning("Xendit session did not match local payment %s.", payment.pk)
            return
        session_status = str(session.get("status", "")).upper()
        if session_status in ("EXPIRED", "CANCELED"):
            with transaction.atomic():
                locked = Payment.objects.select_for_update().get(pk=payment.pk)
                if locked.status == "pending":
                    locked.status = "expired" if session_status == "EXPIRED" else "cancelled"
                    locked.save(update_fields=("status", "updated_at"))
            return
        provider_id = session.get("payment_id")
        if session_status != "COMPLETED" or not isinstance(provider_id, str) or not provider_id:
            return
        provider_payment = _xendit_request("GET", f"/v3/payments/{provider_id}")
        if not _xendit_payment_matches(payment, session, provider_payment):
            logger.warning("Xendit payment did not match local payment %s.", payment.pk)
            return
        with transaction.atomic():
            locked = Payment.objects.select_for_update().get(pk=payment.pk)
            if locked.status == "pending":
                mark_payment_paid(locked, provider_payment_id=provider_id)
    except (requests.RequestException, ValueError, TypeError, KeyError, IntegrityError) as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        logger.warning("Xendit payment reconciliation failed for payment %s: status=%s", payment.pk, status_code)


def _payment_context(request):
    # An approved booking must always expose its move-in payment. Backfill any
    # record that is missing one (for example, approval raced an older deploy).
    missing = Booking.objects.filter(
        seeker=request.user,
        status__in=("approved", "awaiting_payment"),
        rental_total_amount__gt=0,
        payment_schedules__isnull=True,
    )
    for booking in missing:
        create_move_in_payment(booking)
    schedules = PaymentSchedule.objects.filter(booking__seeker=request.user).select_related(
        "booking__accommodation", "booking__room", "extension"
    )
    refresh_overdue_schedules(schedules)
    return schedules.order_by("due_date", "id")


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def tenant_payments(request):
    if request.user.role != "seeker":
        return Response({"error": "Seeker account required."}, status=403)
    process_rental_lifecycle()
    schedules = list(_payment_context(request))
    schedules_by_booking = {}
    for row in schedules:
        schedules_by_booking.setdefault(row.booking_id, []).append(row)
    bookings = []
    today = timezone.localdate()
    for booking_id, rows in schedules_by_booking.items():
        booking = rows[0].booking
        move_in = next((row for row in rows if row.extension_id is None), None)
        payment_status = booking_payment_status(
            booking, [move_in] if move_in else rows
        )
        expired_unpaid = booking.status == "expired"
        if expired_unpaid:
            payment_status = "expired_unpaid"
        extension = booking.extensions.order_by("-id").first()
        unpaid_rows = [row for row in rows if row.status != "paid"]
        bookings.append({
            "id": booking.id,
            "property_id": booking.accommodation_id,
            "property": booking.accommodation.name,
            "room": booking.room.label if booking.room_id else None,
            "rental_total": str(booking.rental_total_amount),
            "currency": booking.currency,
            "payment_status": payment_status,
            "payment_state": payment_state(booking),
            "amount_due": str(sum((row.amount_due for row in unpaid_rows), Decimal("0"))),
            "due_date": (move_in.due_date if move_in else rows[0].due_date).isoformat(),
            "payment_deadline": payment_deadline(booking).isoformat(),
            "move_in": booking.move_in.isoformat(),
            "rental_end": booking.rental_end.isoformat() if booking.rental_end else None,
            "expired_unpaid": expired_unpaid,
            "auto_cancelled_unpaid": expired_unpaid,
            "can_pay": (
                booking.status in ("approved", "awaiting_payment")
                and payment_status != "paid"
                and timezone.now() < payment_deadline(booking)
            ),
            "can_pay_extension": bool(
                extension
                and extension.status == "approved"
                and any(row.extension_id == extension.id and row.status != "paid" for row in rows)
                and extension
                and today <= extension.previous_rental_end
            ),
            "extension": (
                {
                    "id": extension.id,
                    "status": extension.status,
                    "requested_months": extension.requested_months,
                    "previous_rental_end": extension.previous_rental_end.isoformat(),
                    "requested_end": extension.requested_end.isoformat(),
                    "amount_due": str(extension.amount_due),
                }
                if extension
                else None
            ),
            "status": booking.status,
        })
    payments = Payment.objects.filter(tenant=request.user).select_related("booking__accommodation", "schedule", "tenant").prefetch_related("receipt").order_by("-created_at")
    if request.query_params.get("refresh_online") == "1":
        for payment in payments.filter(method="xendit", status="pending").exclude(xendit_session_id="")[:5]:
            _refresh_xendit_payment(payment)
        for payment in payments.filter(method="maya", status="pending").exclude(maya_payment_id="")[:5]:
            _refresh_maya_payment(payment)
        payments = Payment.objects.filter(tenant=request.user).select_related(
            "booking__accommodation", "schedule", "tenant"
        ).prefetch_related("receipt").order_by("-created_at")
    elif request.query_params.get("refresh_maya") == "1":
        pending_maya = payments.filter(method="maya", status="pending").exclude(maya_payment_id="")[:5]
        for payment in pending_maya:
            _refresh_maya_payment(payment)
        payments = Payment.objects.filter(tenant=request.user).select_related(
            "booking__accommodation", "schedule", "tenant"
        ).prefetch_related("receipt").order_by("-created_at")
    xendit_verification_pending = payments.filter(method="xendit", status="pending").exists()
    booking_ids = [row["id"] for row in bookings]
    all_schedules = PaymentSchedule.objects.filter(
        booking_id__in=booking_ids,
        booking__status__in=("approved", "awaiting_payment", "confirmed", "active"),
    )
    amount_due_total = sum(
        (row.amount_due for row in all_schedules.exclude(status="paid")), Decimal("0")
    )
    overdue_total = sum(
        (
            row.amount_due
            for row in all_schedules.exclude(status="paid")
            if row.due_date < today
        ),
        Decimal("0"),
    )
    paid_total = sum(
        (
            payment.amount
            for payment in payments
            if payment.status == "paid" and not payment.needs_reconciliation
        ),
        Decimal("0"),
    )
    response = Response({
        "bookings": bookings,
        "payments": [_payment_data(p) for p in payments],
        "summary": {
            "amount_due": str(amount_due_total.quantize(Decimal("0.01"))),
            "overdue": str(overdue_total.quantize(Decimal("0.01"))),
            "paid": str(paid_total.quantize(Decimal("0.01"))),
        },
        "xendit_verification_pending": xendit_verification_pending,
    })
    # Payment state changes on approval/webhook; never let the browser reuse a
    # stale list that was cached before the booking was approved.
    response["Cache-Control"] = "no-store"
    return response


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_payment(request, booking_id, method):
    if request.user.role != "seeker" or method not in ("cash", "xendit"):
        return Response({"error": "A seeker account and supported payment method are required."}, status=403)
    process_rental_lifecycle()
    with transaction.atomic():
        booking = Booking.objects.select_for_update().select_related("accommodation").filter(
            pk=booking_id, seeker=request.user
        ).first()
        if not booking:
            return Response({"error": "Booking not found."}, status=404)
        if booking.status == "expired":
            return Response({
                "error": "This booking expired because the full rent was not verified by the move-in deadline. Submit a new booking request if you still want the room."
            }, status=409)
        if booking.status not in ("approved", "awaiting_payment"):
            return Response({"error": "Payment becomes available only after the property team approves the booking."}, status=409)
        today = timezone.localdate()
        if timezone.now() >= payment_deadline(booking):
            return Response({
                "error": "The payment deadline has passed. This reservation will be expired by the server."
            }, status=409)
        schedule = create_move_in_payment(booking)
        refresh_overdue_schedules(PaymentSchedule.objects.filter(pk=schedule.pk))
        schedule.refresh_from_db(fields=("status",))
        if schedule.status == "paid" or Payment.objects.filter(booking=booking, status="paid").exists():
            return Response({"error": "This booking is already paid."}, status=409)
        if schedule.status not in ("pending", "overdue"):
            return Response({"error": "This move-in payment is not payable."}, status=409)
        # Superseded installment checkouts must not block the full-rent payment.
        Payment.objects.filter(schedule=schedule, status="pending").exclude(
            amount=schedule.amount_due
        ).update(status="expired")
        existing = Payment.objects.filter(schedule=schedule, status="pending").first()
        if existing and existing.method == method:
            if method == "xendit" and existing.expires_at and existing.expires_at <= timezone.now():
                existing.status = "expired"
                existing.save(update_fields=("status", "updated_at"))
                existing = None
            else:
                result = {
                    "payment": _payment_data(existing),
                    "checkout_url": existing.checkout_url or None,
                    "message": "A payment of this method is already pending.",
                }
                if method == "xendit":
                    result["checkout_id"] = existing.xendit_session_id
                return Response(result)
        if existing:
            return Response({"error": f"A {existing.method} payment is already pending. Cancel or resolve it before choosing another method."}, status=409)
        reference = f"STB-{secrets.token_hex(12).upper()}"
        idem = f"staybnb-booking-{booking.pk}-{method}-{secrets.token_hex(8)}"
        try:
            with transaction.atomic():
                payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=request.user,
                    amount=schedule.amount_due, method=method, reference_number=reference, idempotency_key=idem)
        except IntegrityError:
            return Response({"error": "A payment is already pending for this move-in payment."}, status=409)
    if method == "cash":
        return Response({"payment": _payment_data(payment), "message": "Pending cash payment created. Pay the owner or authorized staff in person."}, status=201)
    try:
        mode, api_base, secret_key = _xendit_config()
    except ValueError as exc:
        payment.status = "failed"
        payment.save(update_fields=("status", "updated_at"))
        return Response({"error": str(exc)}, status=503)
    return_base_url = (os.getenv("XENDIT_RETURN_BASE_URL", "").strip().rstrip("/") or
                       os.getenv("WEBHOOK_BASE_URL", "").strip().rstrip("/"))
    session_payload = {
        "reference_id": reference,
        "session_type": "PAY",
        "mode": "PAYMENT_LINK",
        "amount": float(payment.amount),
        "currency": "PHP",
        "country": "PH",
        "locale": "en",
        "description": f"{booking.accommodation.name} move-in rent",
        "metadata": {"staybnb_payment_id": str(payment.pk), "booking_id": str(booking.pk)},
    }
    # Return through the public Django origin, then redirect the browser to the
    # configured frontend. The return URL only refreshes verified state; it
    # never marks the payment as paid.
    if return_base_url.startswith("https://"):
        return_url = f"{return_base_url}/api/payments/xendit/return/"
        session_payload["success_return_url"] = return_url
        session_payload["cancel_return_url"] = return_url
    try:
        response = requests.post(
            f"{api_base}/sessions", auth=(secret_key, ""), timeout=20,
            headers={"Idempotency-key": payment.reference_number},
            json=session_payload,
        )
        response.raise_for_status()
        result = response.json()
        session_id = result["payment_session_id"]
        checkout_url = result["payment_link_url"]
        if not isinstance(session_id, str) or not session_id or not isinstance(checkout_url, str) or not checkout_url.startswith("https://"):
            raise ValueError("Invalid Payment Session response.")
        payment.xendit_session_id = session_id
        payment.checkout_url = checkout_url
        payment.expires_at = parse_datetime(result.get("expires_at", "")) or timezone.now() + timedelta(minutes=30)
        payment.save(update_fields=("xendit_session_id", "checkout_url", "expires_at", "updated_at"))
    except (requests.RequestException, KeyError, ValueError, TypeError) as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        error_code, validation_paths = _xendit_error_metadata(getattr(exc, "response", None))
        logger.warning(
            "Xendit checkout failed for payment %s (booking %s): mode=%s status=%s error_code=%s validation_paths=%s",
            payment.pk, booking.pk, mode, status_code, error_code, validation_paths,
        )
        record_provider_failure("xendit", "POST /sessions", payment.reference_number, exc)
        payment.status = "failed"
        payment.save(update_fields=("status", "updated_at"))
        return Response({"error": _xendit_error_message(status_code)}, status=502)
    except Exception:
        logger.warning("Xendit checkout response was invalid for payment %s (booking %s).", payment.pk, booking.pk)
        payment.status = "failed"
        payment.save(update_fields=("status", "updated_at"))
        return Response({"error": "Xendit returned an invalid checkout response. Please try again or choose cash."}, status=502)
    return Response({
        "payment": _payment_data(payment),
        "checkout_id": payment.xendit_session_id,
        "checkout_url": payment.checkout_url,
    }, status=201)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_extension_payment_request(request, extension_id, method):
    """Create a cash or online payment for an approved extension."""
    if request.user.role != "seeker" or method not in ("cash", "xendit"):
        return Response({"error": "A seeker account and supported payment method are required."}, status=403)
    process_rental_lifecycle()
    with transaction.atomic():
        extension = BookingExtension.objects.select_for_update().select_related(
            "booking__accommodation"
        ).filter(pk=extension_id, booking__seeker=request.user).first()
        if not extension:
            return Response({"error": "Extension request not found."}, status=404)
        if extension.status != "approved":
            return Response({"error": "This extension is not awaiting payment."}, status=409)
        booking = extension.booking
        schedule = create_extension_payment(extension)
        refresh_overdue_schedules(PaymentSchedule.objects.filter(pk=schedule.pk))
        schedule.refresh_from_db(fields=("status",))
        if schedule.status == "paid":
            return Response({"error": "This extension is already paid."}, status=409)
        if timezone.localdate() > schedule.due_date:
            return Response({"error": "The extension payment deadline has passed."}, status=409)
        Payment.objects.filter(schedule=schedule, status="pending").exclude(
            amount=schedule.amount_due
        ).update(status="expired")
        existing = Payment.objects.filter(schedule=schedule, status="pending").first()
        if existing and existing.method == method:
            result = {
                "payment": _payment_data(existing),
                "checkout_url": existing.checkout_url or None,
                "message": "A payment of this method is already pending.",
            }
            if method == "xendit":
                result["checkout_id"] = existing.xendit_session_id
            return Response(result)
        if existing:
            return Response({"error": f"A {existing.method} payment is already pending."}, status=409)
        reference = f"STB-{secrets.token_hex(12).upper()}"
        idem = f"staybnb-extension-{extension.pk}-{method}-{secrets.token_hex(8)}"
        try:
            with transaction.atomic():
                payment = Payment.objects.create(
                    booking=booking,
                    schedule=schedule,
                    tenant=request.user,
                    amount=schedule.amount_due,
                    method=method,
                    reference_number=reference,
                    idempotency_key=idem,
                )
        except IntegrityError:
            return Response({"error": "A payment is already pending for this extension."}, status=409)
    if method == "cash":
        return Response({
            "payment": _payment_data(payment),
            "message": "Cash payment created. Pay the owner or authorized staff in person.",
        }, status=201)
    try:
        mode, api_base, secret_key = _xendit_config()
    except ValueError as exc:
        payment.status = "failed"
        payment.save(update_fields=("status", "updated_at"))
        return Response({"error": str(exc)}, status=503)
    return_base_url = (os.getenv("XENDIT_RETURN_BASE_URL", "").strip().rstrip("/") or
                       os.getenv("WEBHOOK_BASE_URL", "").strip().rstrip("/"))
    session_payload = {
        "reference_id": reference,
        "session_type": "PAY",
        "mode": "PAYMENT_LINK",
        "amount": float(payment.amount),
        "currency": "PHP",
        "country": "PH",
        "locale": "en",
        "description": f"{booking.accommodation.name} rental extension",
        "metadata": {"staybnb_payment_id": str(payment.pk), "booking_id": str(booking.pk),
                     "extension_id": str(extension.pk)},
    }
    if return_base_url.startswith("https://"):
        return_url = f"{return_base_url}/api/payments/xendit/return/"
        session_payload["success_return_url"] = return_url
        session_payload["cancel_return_url"] = return_url
    try:
        response = requests.post(f"{api_base}/sessions", auth=(secret_key, ""), timeout=20,
                                 json=session_payload)
        response.raise_for_status()
        result = response.json()
        session_id = result["payment_session_id"]
        checkout_url = result["payment_link_url"]
        if not isinstance(session_id, str) or not session_id or not isinstance(checkout_url, str) or not checkout_url.startswith("https://"):
            raise ValueError("Invalid Payment Session response.")
        payment.xendit_session_id = session_id
        payment.checkout_url = checkout_url
        payment.expires_at = parse_datetime(result.get("expires_at", "")) or timezone.now() + timedelta(minutes=30)
        payment.save(update_fields=("xendit_session_id", "checkout_url", "expires_at", "updated_at"))
    except (requests.RequestException, KeyError, ValueError, TypeError) as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        logger.warning(
            "Xendit extension checkout failed for payment %s (extension %s): mode=%s status=%s",
            payment.pk, extension.pk, mode, status_code,
        )
        payment.status = "failed"
        payment.save(update_fields=("status", "updated_at"))
        return Response({"error": _xendit_error_message(status_code)}, status=502)
    return Response({
        "payment": _payment_data(payment),
        "checkout_id": payment.xendit_session_id,
        "checkout_url": payment.checkout_url,
    }, status=201)


def xendit_return(request):
    """Return the browser to the seeker's Rental payments dashboard tab."""
    app_base_url = os.getenv("APP_BASE_URL", os.getenv(
        "FRONTEND_BASE_URL", "http://localhost:5173"
    )).strip().rstrip("/")
    return HttpResponseRedirect(
        f"{app_base_url}/my-staybnb?tab=payments&payment=return"
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def confirm_cash_payment(request, payment_id):
    payment = Payment.objects.select_related(
        "booking__accommodation", "schedule__extension"
    ).filter(pk=payment_id, method="cash").first()
    if not payment:
        return Response({"error": "Cash payment not found."}, status=404)
    if request.user.role not in ("owner", "staff") or not _can_manage(
        request.user, payment.booking.accommodation, "confirm_payments"
    ):
        return Response({"error": "You are not authorized to confirm cash for this property."}, status=403)
    process_rental_lifecycle()
    payment.booking.refresh_from_db(fields=("status",))
    schedule = payment.schedule
    deadline = schedule.due_date
    today = timezone.localdate()
    is_extension = schedule.extension_id is not None
    if is_extension:
        if schedule.extension.status != "approved" or payment.booking.status not in (
            "approved",
            "confirmed",
            "active",
        ):
            return Response({"error": "This extension payment can no longer be confirmed."}, status=409)
    elif payment.booking.status not in ("approved", "awaiting_payment", "confirmed", "active"):
        return Response({"error": "This booking can no longer accept a cash payment."}, status=409)
    if payment.status != "paid" and today > deadline:
        return Response({
            "error": "Cash can be confirmed only through the payment deadline (the move-in date for the first payment, or the rental end date for an extension)."
        }, status=409)
    if not isinstance(request.data, dict):
        return Response({"error": "A JSON object is required."}, status=400)
    raw_amount = request.data.get("amount_received")
    raw_payment_date = request.data.get("payment_date")
    if raw_amount in (None, "") or not raw_payment_date:
        return Response({
            "error": "Enter the actual amount received and the payment date."
        }, status=400)
    try:
        amount_received = Decimal(str(raw_amount))
    except (InvalidOperation, TypeError, ValueError):
        return Response({"error": "Enter a valid amount received."}, status=400)
    if not amount_received.is_finite() or amount_received <= 0:
        return Response({"error": "Enter a valid amount received."}, status=400)
    try:
        payment_date = date.fromisoformat(str(raw_payment_date))
    except (TypeError, ValueError):
        return Response({"error": "Enter a valid payment date."}, status=400)
    if payment_date > timezone.localdate():
        return Response({"error": "Payment date cannot be in the future."}, status=400)
    if payment_date > deadline:
        return Response({"error": "Payment must have been received by the payment deadline."}, status=409)
    paid_at = timezone.make_aware(
        datetime.combine(payment_date, datetime_time.min),
        timezone.get_current_timezone(),
    )
    try:
        payment = mark_payment_paid(
            payment,
            verified_by=request.user,
            paid_at=paid_at,
            amount_received=amount_received,
        )
    except ValueError as exc:
        return Response({"error": str(exc)}, status=409)
    return Response({"payment": _payment_data(payment)})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def payment_detail(request, payment_id):
    payment = Payment.objects.select_related("booking__accommodation", "schedule", "tenant").prefetch_related("receipt").filter(pk=payment_id).first()
    if not payment:
        return Response({"error": "Payment not found."}, status=404)
    if not _payment_access(request.user, payment):
        return Response({"error": "You cannot access this payment."}, status=403)
    return Response(_payment_data(payment))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def cancel_online_payment(request, payment_id):
    payment = Payment.objects.filter(pk=payment_id, tenant=request.user,
        method__in=("maya", "xendit"), status="pending").first()
    if not payment:
        return Response({"error": "Pending online payment not found."}, status=404)
    try:
        if payment.method == "xendit":
            if not payment.xendit_session_id:
                return Response({"error": "Xendit checkout has not finished setup."}, status=409)
            _, api_base, secret_key = _xendit_config()
            response = requests.post(f"{api_base}/sessions/{payment.xendit_session_id}/cancel",
                                     auth=(secret_key, ""), timeout=20)
        else:
            if not payment.maya_payment_id:
                return Response({"error": "Historical Maya checkout has no provider reference."}, status=409)
            key = os.getenv("MAYA_SECRET_KEY", "")
            if not key:
                return Response({"error": "Historical Maya checkout cancellation is not configured."}, status=503)
            _, api_base = _maya_mode_config()
            response = requests.post(f"{api_base}/payments/v1/payments/{payment.maya_payment_id}/cancel",
                                     auth=(key, ""), timeout=20)
        response.raise_for_status()
    except (requests.RequestException, ValueError):
        return Response({"error": "The online provider could not confirm cancellation. Check payment status before retrying."}, status=502)
    with transaction.atomic():
        payment = Payment.objects.select_for_update().get(pk=payment_id)
        if payment.status != "pending":
            return Response({"error": "Payment status changed while the checkout was expiring."}, status=409)
        payment.status = "cancelled"
        payment.save(update_fields=("status", "updated_at"))
    return Response({"ok": True, "payment": _payment_data(payment)})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def payment_receipt(request, payment_id):
    payment = Payment.objects.select_related("booking__accommodation", "tenant", "schedule", "verified_by").prefetch_related("receipt").filter(pk=payment_id).first()
    if not payment or not _payment_access(request.user, payment):
        return Response({"error": "Receipt not found."}, status=404)
    if payment.status != "paid" or not hasattr(payment, "receipt"):
        return Response({"error": "A receipt is available only after successful payment."}, status=404)
    receipt = {"brand": "MinglaRent", "receipt_number": payment.receipt.receipt_number,
        "tenant": payment.tenant.name, "accommodation": payment.booking.accommodation.name,
        "booking_reference": f"STB-BOOKING-{payment.booking_id}", "payment_reference": payment.reference_number,
        "due_date": payment.schedule.due_date, "amount": str(payment.amount), "currency": "PHP",
        "method": payment.method, "payment_date": payment.paid_at, "verified_by": payment.verified_by.name if payment.verified_by_id else None,
        "status": payment.status}
    if request.query_params.get("download") == "1":
        rows = "".join(f"<tr><th>{escape(str(label))}</th><td>{escape(str(value or '—'))}</td></tr>" for label, value in receipt.items())
        html = f"<!doctype html><meta charset='utf-8'><title>MinglaRent receipt</title><style>body{{font:16px Arial,sans-serif;max-width:720px;margin:40px auto;color:#24352a}}h1{{color:#24583a}}table{{width:100%;border-collapse:collapse}}th,td{{text-align:left;padding:12px;border-bottom:1px solid #ddd}}th{{width:42%}}@media print{{button{{display:none}}}}</style><h1>MinglaRent</h1><h2>Payment receipt</h2><table>{rows}</table><button onclick='window.print()'>Print receipt</button>"
        response = HttpResponse(html, content_type="text/html; charset=utf-8")
        response["Content-Disposition"] = f"attachment; filename={payment.receipt.receipt_number}.html"
        return response
    return Response(receipt)


def _team_payments(user):
    qs = Payment.objects.select_related("booking__accommodation", "booking__room", "tenant", "schedule", "verified_by").prefetch_related("receipt")
    if user.role == "admin":
        return qs
    if user.role in ("owner", "staff"):
        # Owners are limited to approved ownership; staff to assigned
        # properties where they also hold the cash-payments permission.
        return qs.filter(
            booking__accommodation_id__in=payment_scoped_accommodations(user).values("id")
        )
    return qs.none()


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def team_payment_dashboard(request):
    if (
        not request.user.is_active
        or getattr(request.user, "account_status", "active") != "active"
        or request.user.role not in ("owner", "staff")
    ):
        return Response({"error": "Property team account required."}, status=403)
    property_scope = payment_scoped_accommodations(request.user)
    if request.user.role == "staff" and not property_scope.exists():
        return Response(
            {"error": "You do not have permission to view payments."}, status=403
        )
    process_rental_lifecycle()
    qs = _team_payments(request.user)
    payments = list(qs.order_by("-created_at")[:200])
    schedules = PaymentSchedule.objects.filter(booking__accommodation__in=property_scope)
    refresh_overdue_schedules(schedules)
    today = timezone.localdate()
    outstanding_schedules = schedules.exclude(status="paid").exclude(
        payments__status="paid"
    )
    paid = qs.filter(status="paid")
    collected = paid.aggregate(total=Sum("amount"), cash=Sum("amount", filter=Q(method="cash")),
                               online=Sum("amount", filter=Q(method__in=("maya", "xendit", "legacy_online"))))
    monthly = paid.filter(paid_at__year=today.year, paid_at__month=today.month).aggregate(total=Sum("amount"))
    pending = qs.filter(status="pending")
    pending_amount = pending.aggregate(total=Sum("amount"))["total"]
    overdue_schedules = outstanding_schedules.filter(due_date__lt=today)
    overdue_amount = overdue_schedules.aggregate(total=Sum("amount_due"))["total"]
    overdue_payments = qs.filter(
        schedule_id__in=overdue_schedules.values("id")
    ).exclude(status="paid")
    return Response({
        "totals": {
            "collected": str(collected["total"] or Decimal("0")),
            "cash_collected": str(collected["cash"] or Decimal("0")),
            "online_collected": str(collected["online"] or Decimal("0")),
            "monthly_revenue": str(monthly["total"] or Decimal("0")),
            "pending_amount": str(pending_amount or Decimal("0")),
            "pending_count": pending.count(),
            "pending_cash": pending.filter(method="cash").count(),
            "overdue_amount": str(overdue_amount or Decimal("0")),
            "overdue": overdue_schedules.count(),
            "failed": qs.filter(status="failed").count(),
            "refunded": qs.filter(status="refunded").count(),
        },
        "counts": {
            "all": qs.count(),
            "paid": paid.count(),
            "pending": pending.count(),
            "overdue": overdue_payments.count(),
            "failed": qs.filter(status="failed").count(),
            "refunded": qs.filter(status="refunded").count(),
            "expired": qs.filter(status="expired").count(),
        },
        "properties": list(property_scope.order_by("name").values("id", "name")),
        "upcoming": list(outstanding_schedules.filter(due_date__gte=today, due_date__lte=today+timedelta(days=30)).select_related("booking__seeker", "booking__accommodation").order_by("due_date").values("id", "booking__seeker__name", "booking__accommodation__name", "due_date", "amount_due")[:100]),
        "overdue_schedules": list(overdue_schedules.select_related(
            "booking__seeker", "booking__accommodation", "booking__room"
        ).order_by("due_date").values(
            "id", "booking_id", "booking__seeker__name",
            "booking__accommodation__name", "booking__room__label",
            "due_date", "amount_due",
        )[:100]),
        "payments": [_payment_data(p) | {
            "can_confirm": p.method == "cash" and p.status == "pending" and (
                request.user.role == "admin" or _can_manage(request.user, p.booking.accommodation, "confirm_payments")
            ) and payment_due_status(p.schedule) != "paid" and p.schedule.due_date >= today
        } for p in payments],
    })

