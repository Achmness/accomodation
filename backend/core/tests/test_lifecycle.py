"""End-to-end booking and rental lifecycle coverage.

These tests exercise the full state machine described in the product spec:
request -> approval -> payment deadline -> confirmed/active -> extension ->
checkout, plus capacity, expiry, reconciliation, notifications, and auth.
"""

import json
import os
import threading
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.db import connection
from django.test import Client, TransactionTestCase
from django.utils import timezone

from .common import *  # noqa: F401,F403 - shared test imports/models
from ..lifecycle import (
    expire_unpaid_bookings,
    process_rental_lifecycle,
    send_payment_deadline_reminders,
    send_rental_reminders,
)


class LifecycleTestBase(TestCase):  # noqa: F405 - imported from .common
    def setUp(self):
        self.owner = User.objects.create_user(  # noqa: F405
            "lifecycle-owner@example.test", "Owner Maria", "password-123", role="owner"
        )
        self.staff = User.objects.create_user(  # noqa: F405
            "lifecycle-staff@example.test", "Staff Pedro", "password-123", role="staff"
        )
        self.outsider = User.objects.create_user(  # noqa: F405
            "lifecycle-outsider@example.test", "Outsider Staff", "password-123", role="staff"
        )
        self.seeker = User.objects.create_user(  # noqa: F405
            "lifecycle-seeker@example.test", "Seeker Ana", "password-123", role="seeker"
        )
        self.seeker.identity_verification_status = "approved"
        self.seeker.save(update_fields=["identity_verification_status"])
        self.other_seeker = User.objects.create_user(  # noqa: F405
            "lifecycle-other@example.test", "Other Seeker", "password-123", role="seeker"
        )
        self.accommodation = Accommodation.objects.create(  # noqa: F405
            owner=self.owner,
            name="Lifecycle Stay",
            type="Boarding house",
            city="Minglanilla",
            address="Tulay",
            price=5000,
            max_occupants=6,
            lat=10.26,
            lng=123.8,
            approval_status="approved",
            status="active",
        )
        self.room = Room.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            label="Room A",
            price=5000,
            max_occupants=2,
        )
        self.assignment = StaffAssignment.objects.create(  # noqa: F405
            staff=self.staff, accommodation=self.accommodation
        )
        StaffPermission.objects.create(  # noqa: F405
            assignment=self.assignment, code="confirm_cash_payments"
        )

    def post_json(self, path, body):
        return self.client.post(
            path, data=json.dumps(body), content_type="application/json"
        )

    def request_booking(self, move_in=None, duration=1, guests=1, room=None, **extra):
        payload = {
            "move_in": (move_in or date.today() + timedelta(days=10)).isoformat(),
            "room_id": (room or self.room).id,
            "rental_period": "monthly",
            "rental_duration": duration,
            "guest_count": guests,
        }
        payload.update(extra)
        self.client.force_login(self.seeker)
        return self.post_json(
            f"/api/properties/{self.accommodation.id}/bookings/", payload
        )

    def approve(self, booking_id, user=None):
        self.client.force_login(user or self.owner)
        return self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": booking_id, "status": "approved"},
        )

    def create_approved_booking(self, move_in=None, amount=Decimal("5000")):
        booking = Booking.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=move_in or date.today() + timedelta(days=10),
            rental_end=(move_in or date.today() + timedelta(days=10)) + timedelta(days=30),
            monthly_rent_snapshot=5000,
            rental_unit_price_snapshot=Decimal("5000"),
            rental_total_amount=amount,
            status="awaiting_payment",
            approved_at=timezone.now(),
        )
        return booking

    def add_paid_move_in_schedule(self, booking):
        schedule = PaymentSchedule.objects.create(  # noqa: F405
            booking=booking,
            amount_due=booking.rental_total_amount,
            due_date=booking.move_in,
            status="paid",
            paid_at=timezone.now(),
        )
        Payment.objects.create(  # noqa: F405
            booking=booking,
            schedule=schedule,
            tenant=self.seeker,
            amount=schedule.amount_due,
            method="cash",
            status="paid",
            reference_number=f"PAID-{booking.pk}",
            idempotency_key=f"paid-{booking.pk}",
            paid_at=timezone.now(),
            verified_by=self.owner,
        )
        return schedule


class BookingRequestAndApprovalTests(LifecycleTestBase):
    def test_new_request_is_pending_payment_free_and_notifies_owner_and_staff(self):
        move_in = date.today() + timedelta(days=10)
        response = self.request_booking(
            move_in=move_in,
            duration=2,
            guests=1,
            # Spoofed client values must be ignored.
            price=1,
            monthly_rent_snapshot=1,
            rental_total_amount=1,
            rental_end="2000-01-01",
            rental_period="daily",
        )
        self.assertEqual(response.status_code, 201, response.content)
        booking = Booking.objects.get(pk=response.json()["id"])  # noqa: F405
        self.assertEqual(booking.status, "pending")
        self.assertEqual(booking.rental_period, "monthly")
        self.assertEqual(booking.rental_duration, 2)
        self.assertEqual(booking.rental_total_amount, Decimal("10000"))
        self.assertEqual(booking.rental_end, add_months(move_in, 2))  # noqa: F405
        self.assertFalse(PaymentSchedule.objects.filter(booking=booking).exists())  # noqa: F405
        self.assertFalse(Payment.objects.filter(booking=booking).exists())  # noqa: F405
        for user in (self.owner, self.staff):
            self.assertTrue(
                Notification.objects.filter(  # noqa: F405
                    user=user, event_key=f"new-booking:{booking.pk}:user:{user.pk}"
                ).exists()
            )

    def test_approval_reserves_capacity_and_sets_payment_deadline(self):
        created = self.request_booking(guests=2)
        booking_id = created.json()["id"]
        response = self.approve(booking_id)
        self.assertEqual(response.status_code, 200, response.content)
        booking = Booking.objects.get(pk=booking_id)  # noqa: F405
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(booking.status, "awaiting_payment")
        self.assertTrue(booking.approved_at)
        self.assertEqual(booking.payment_schedules.count(), 1)
        schedule = booking.payment_schedules.get()
        self.assertEqual(schedule.amount_due, booking.rental_total_amount)
        self.assertEqual(schedule.due_date, booking.move_in)
        self.assertEqual(self.room.status, "occupied")
        self.assertTrue(
            Notification.objects.filter(  # noqa: F405
                user=self.seeker,
                event_key=f"booking-approved:{booking.pk}:user:{self.seeker.pk}",
            ).exists()
        )
        # Approval is not idempotent through the pending-only endpoint.
        again = self.approve(booking_id)
        self.assertEqual(again.status_code, 409)
        self.assertEqual(PaymentSchedule.objects.filter(booking=booking).count(), 1)  # noqa: F405

    def test_decline_does_not_reserve_or_charge_and_notifies_seeker(self):
        created = self.request_booking()
        booking_id = created.json()["id"]
        self.client.force_login(self.owner)
        response = self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": booking_id, "status": "declined"},
        )
        self.assertEqual(response.status_code, 200)
        booking = Booking.objects.get(pk=booking_id)  # noqa: F405
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(booking.status, "declined")
        self.assertEqual(self.room.status, "available")
        self.assertFalse(booking.payment_schedules.exists())
        self.assertTrue(
            Notification.objects.filter(  # noqa: F405
                user=self.seeker,
                event_key=f"booking-declined:{booking.pk}:user:{self.seeker.pk}",
            ).exists()
        )

    def test_assigned_staff_can_decide_but_outsider_and_seeker_cannot(self):
        first = self.request_booking().json()["id"]
        response = self.approve(first, user=self.staff)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(Booking.objects.get(pk=first).status, "awaiting_payment")  # noqa: F405

        second = Booking.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.other_seeker,
            move_in=date.today() + timedelta(days=10),
            rental_total_amount=Decimal("500"),
        )
        # Room is now full for the boarding-house room (2 slots).
        outsider = self.approve(second.pk, user=self.outsider)
        self.assertEqual(outsider.status_code, 404)
        self.assertEqual(Booking.objects.get(pk=second.pk).status, "pending")  # noqa: F405

        self.client.force_login(self.seeker)
        seeker_attempt = self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": second.pk, "status": "approved"},
        )
        self.assertEqual(seeker_attempt.status_code, 403)

    def test_boarding_house_shared_slots_and_overbooking_prevented(self):
        first = self.request_booking(guests=1).json()["id"]
        second = self.request_booking(guests=1).json()["id"]
        self.assertEqual(self.approve(first).status_code, 200)
        self.assertEqual(self.approve(second).status_code, 200)
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(self.room.status, "occupied")
        third = self.request_booking(guests=1)
        self.assertEqual(third.status_code, 400)
        self.assertIn("only 0 slots", third.json()["error"])
        self.assertEqual(
            Booking.objects.filter(status="awaiting_payment").count(), 2  # noqa: F405
        )

    def test_dormitory_reserves_only_the_requested_spaces(self):
        self.accommodation.type = "Dormitory"
        self.accommodation.save(update_fields=["type"])  # noqa: F405
        self.room.max_occupants = 4
        self.room.save(update_fields=["max_occupants"])  # noqa: F405

        first = self.request_booking(guests=2)
        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual(self.approve(first.json()["id"]).status_code, 200)
        booking = Booking.objects.get(pk=first.json()["id"])  # noqa: F405
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(self.room.status, "available")
        self.assertEqual(Booking.objects.filter(status__in=Booking.RESERVED_STATUSES).count(), 1)  # noqa: F405

        too_many = self.request_booking(guests=3)
        self.assertEqual(too_many.status_code, 400)
        self.assertIn("only 2 slots", too_many.json()["error"])
        second = self.request_booking(guests=2)
        self.assertEqual(second.status_code, 201)
        self.assertEqual(self.approve(second.json()["id"]).status_code, 200)
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(self.room.status, "occupied")


class PaymentLifecycleTests(LifecycleTestBase):
    @patch.dict(os.environ, {
        "XENDIT_MODE": "test",
        "XENDIT_SECRET_KEY": "test-secret",
        "XENDIT_WEBHOOK_TOKEN": "callback-token",
    })
    @patch("core.feature_views.requests.post")
    def test_online_payment_requires_verified_webhook_not_return_url(self, post):
        booking = self.create_approved_booking()
        post.return_value = SimpleNamespace(  # noqa: F405
            json=lambda: {
                "payment_session_id": "ps-123456789012345678901234",
                "payment_link_url": "https://checkout-staging.xendit.co/sessions/test",
                "expires_at": (timezone.now() + timedelta(minutes=30)).isoformat(),
            },
            raise_for_status=lambda: None,
        )
        self.client.force_login(self.seeker)
        created = self.post_json(f"/api/payments/bookings/{booking.id}/xendit/", {})
        self.assertEqual(created.status_code, 201, created.content)
        payment = Payment.objects.get(booking=booking)  # noqa: F405
        self.assertEqual(payment.status, "pending")
        self.assertEqual(payment.amount, booking.rental_total_amount)

        # Returning from checkout never marks the booking paid.
        returned = self.client.get("/api/payments/xendit/return/")
        self.assertEqual(returned.status_code, 302)
        booking.refresh_from_db()  # noqa: F405
        payment.refresh_from_db()  # noqa: F405
        self.assertEqual(booking.status, "awaiting_payment")
        self.assertEqual(payment.status, "pending")

        session = {
            "payment_session_id": payment.xendit_session_id,
            "reference_id": payment.reference_number,
            "amount": 5000,
            "currency": "PHP",
            "country": "PH",
            "status": "COMPLETED",
            "payment_id": "py-123456789012345678901234567890123456",
        }
        provider_payment = {
            "payment_id": session["payment_id"],
            "reference_id": payment.reference_number,
            "currency": "PHP",
            "request_amount": 5000,
            "status": "SUCCEEDED",
        }
        payload = {
            "event": "payment_session.completed",
            "data": {"payment_session_id": payment.xendit_session_id},
        }
        with patch("core.feature_views.requests.request") as request:
            request.side_effect = [
                SimpleNamespace(json=lambda: session, raise_for_status=lambda: None),  # noqa: F405
                SimpleNamespace(json=lambda: provider_payment, raise_for_status=lambda: None),  # noqa: F405
            ]
            first = self.client.post(
                "/api/webhooks/xendit/",
                data=json.dumps(payload),
                content_type="application/json",
                HTTP_X_CALLBACK_TOKEN="callback-token",
            )
            duplicate = self.client.post(
                "/api/webhooks/xendit/",
                data=json.dumps(payload),
                content_type="application/json",
                HTTP_X_CALLBACK_TOKEN="callback-token",
            )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(duplicate.status_code, 200)
        self.assertTrue(duplicate.json().get("duplicate"))
        payment.refresh_from_db()  # noqa: F405
        booking.refresh_from_db()  # noqa: F405
        self.assertEqual(payment.status, "paid")
        self.assertEqual(booking.status, "confirmed")
        self.assertEqual(booking.payment_schedules.get().status, "paid")
        self.assertTrue(
            Notification.objects.filter(  # noqa: F405
                user=self.seeker,
                event_key=f"online-verified:{payment.pk}:user:{self.seeker.pk}",
            ).exists()
        )

    def test_cash_stays_pending_until_exact_full_amount_is_confirmed(self):
        booking = self.create_approved_booking()
        self.client.force_login(self.seeker)
        created = self.post_json(f"/api/payments/bookings/{booking.id}/cash/", {})
        self.assertEqual(created.status_code, 201, created.content)
        payment = Payment.objects.get(booking=booking)  # noqa: F405
        self.assertEqual(payment.status, "pending")
        booking.refresh_from_db()  # noqa: F405
        self.assertEqual(booking.status, "awaiting_payment")

        # Staff without confirm permission is rejected.
        self.assignment.permissions.filter(code="confirm_cash_payments").delete()
        self.client.force_login(self.staff)
        denied = self.post_json(
            f"/api/payments/{payment.id}/cash-confirm/",
            {"amount_received": "5000.00", "payment_date": date.today().isoformat()},
        )
        self.assertEqual(denied.status_code, 403)

        # The owner cannot accept a partial amount or a future date.
        self.client.force_login(self.owner)
        partial = self.post_json(
            f"/api/payments/{payment.id}/cash-confirm/",
            {"amount_received": "4999.00", "payment_date": date.today().isoformat()},
        )
        self.assertEqual(partial.status_code, 409)
        future = self.post_json(
            f"/api/payments/{payment.id}/cash-confirm/",
            {
                "amount_received": "5000.00",
                "payment_date": (date.today() + timedelta(days=1)).isoformat(),
            },
        )
        self.assertEqual(future.status_code, 400)

        confirmed = self.post_json(
            f"/api/payments/{payment.id}/cash-confirm/",
            {"amount_received": "5000.00", "payment_date": date.today().isoformat()},
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.content)
        payment.refresh_from_db()  # noqa: F405
        booking.refresh_from_db()  # noqa: F405
        self.assertEqual(payment.status, "paid")
        self.assertEqual(payment.verified_by_id, self.owner.id)
        self.assertEqual(payment.amount, Decimal("5000.00"))
        self.assertEqual(booking.status, "confirmed")
        self.assertTrue(PaymentReceipt.objects.filter(payment=payment).exists())  # noqa: F405
        self.assertTrue(
            Notification.objects.filter(  # noqa: F405
                user=self.seeker, event_key=f"cash-confirmed:{payment.pk}:user:{self.seeker.pk}"
            ).exists()
        )
        # Repeating the confirmation is idempotent.
        repeated = self.post_json(
            f"/api/payments/{payment.id}/cash-confirm/",
            {"amount_received": "5000.00", "payment_date": date.today().isoformat()},
        )
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(PaymentReceipt.objects.filter(payment=payment).count(), 1)  # noqa: F405

    def test_cash_is_blocked_after_move_in_and_booking_expires(self):
        move_in = date.today() - timedelta(days=1)
        booking = self.create_approved_booking(move_in=move_in)
        schedule = PaymentSchedule.objects.create(  # noqa: F405
            booking=booking, amount_due=Decimal("5000"), due_date=move_in
        )
        payment = Payment.objects.create(  # noqa: F405
            booking=booking,
            schedule=schedule,
            tenant=self.seeker,
            amount=Decimal("5000"),
            method="cash",
            status="pending",
            reference_number="CASH-LATE-1",
            idempotency_key="cash-late-1",
        )
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])  # noqa: F405
        self.client.force_login(self.owner)
        response = self.post_json(
            f"/api/payments/{payment.id}/cash-confirm/",
            {"amount_received": "5000.00", "payment_date": move_in.isoformat()},
        )
        self.assertEqual(response.status_code, 409, response.content)
        booking.refresh_from_db()  # noqa: F405
        payment.refresh_from_db()  # noqa: F405
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(booking.status, "expired")
        self.assertEqual(payment.status, "expired")
        self.assertEqual(self.room.status, "available")

    def test_confirmed_becomes_active_only_when_move_in_arrives(self):
        move_in = date.today() + timedelta(days=3)
        booking = self.create_approved_booking(move_in=move_in)
        create_move_in_payment(booking)  # noqa: F405
        payment = Payment.objects.create(  # noqa: F405
            booking=booking,
            schedule=booking.payment_schedules.get(),
            tenant=self.seeker,
            amount=Decimal("5000"),
            method="cash",
            status="pending",
            reference_number="CASH-CONFIRM-1",
            idempotency_key="cash-confirm-1",
        )
        self.client.force_login(self.owner)
        confirmed = self.post_json(
            f"/api/payments/{payment.id}/cash-confirm/",
            {"amount_received": "5000.00", "payment_date": date.today().isoformat()},
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.content)
        booking.refresh_from_db()  # noqa: F405
        self.assertEqual(booking.status, "confirmed")
        self.assertFalse(booking.activated_at)

        with patch("django.utils.timezone.localdate", return_value=move_in):
            result = process_rental_lifecycle()
            self.client.force_login(self.seeker)
            data = self.client.get("/api/seeker/").json()
        booking.refresh_from_db()  # noqa: F405
        self.assertEqual(booking.status, "active")
        self.assertTrue(booking.activated_at)
        self.assertGreaterEqual(result["activated"], 1)
        row = next(item for item in data["bookings"] if item["id"] == booking.id)
        self.assertEqual(row["status"], "active")

    @patch.dict(os.environ, {
        "XENDIT_MODE": "test",
        "XENDIT_SECRET_KEY": "test-secret",
        "XENDIT_WEBHOOK_TOKEN": "callback-token",
    })
    def test_post_expiry_provider_confirmation_is_reconciled_not_reserved(self):
        move_in = date.today() - timedelta(days=1)
        booking = self.create_approved_booking(move_in=move_in)
        schedule = PaymentSchedule.objects.create(  # noqa: F405
            booking=booking, amount_due=Decimal("5000"), due_date=move_in
        )
        payment = Payment.objects.create(  # noqa: F405
            booking=booking,
            schedule=schedule,
            tenant=self.seeker,
            amount=Decimal("5000"),
            method="xendit",
            status="pending",
            reference_number="XENDIT-LATE-1",
            idempotency_key="xendit-late-1",
            xendit_session_id="ps-late-12345678901234567890123",
        )
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])  # noqa: F405
        expired = expire_unpaid_bookings(today=date.today())
        self.assertEqual(expired, 1)
        booking.refresh_from_db()  # noqa: F405
        payment.refresh_from_db()  # noqa: F405
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(booking.status, "expired")
        self.assertEqual(payment.status, "expired")
        self.assertEqual(self.room.status, "available")

        session = {
            "payment_session_id": payment.xendit_session_id,
            "reference_id": payment.reference_number,
            "amount": 5000,
            "currency": "PHP",
            "country": "PH",
            "status": "COMPLETED",
            "payment_id": "py-late-123456789012345678901234567890",
        }
        provider_payment = {
            "payment_id": session["payment_id"],
            "reference_id": payment.reference_number,
            "currency": "PHP",
            "request_amount": 5000,
            "status": "SUCCEEDED",
        }
        with patch("core.feature_views.requests.request") as request:
            request.side_effect = [
                SimpleNamespace(json=lambda: session, raise_for_status=lambda: None),  # noqa: F405
                SimpleNamespace(json=lambda: provider_payment, raise_for_status=lambda: None),  # noqa: F405
            ]
            response = self.client.post(
                "/api/webhooks/xendit/",
                data=json.dumps({
                    "event": "payment_session.completed",
                    "data": {"payment_session_id": payment.xendit_session_id},
                }),
                content_type="application/json",
                HTTP_X_CALLBACK_TOKEN="callback-token",
            )
        self.assertEqual(response.status_code, 200, response.content)
        payment.refresh_from_db()  # noqa: F405
        booking.refresh_from_db()  # noqa: F405
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(payment.status, "paid")
        self.assertTrue(payment.needs_reconciliation)
        self.assertEqual(booking.status, "expired")
        self.assertEqual(self.room.status, "available")
        self.assertTrue(
            Notification.objects.filter(  # noqa: F405
                user=self.owner, event_key=f"late-payment:{payment.pk}:user:{self.owner.pk}"
            ).exists()
        )


class ExtensionLifecycleTests(LifecycleTestBase):
    def _active_booking(self, rental_end):
        booking = self.create_approved_booking(move_in=date.today() - timedelta(days=30))
        booking.rental_end = rental_end
        booking.monthly_rent_snapshot = 5000
        booking.status = "active"
        booking.save(update_fields=["rental_end", "monthly_rent_snapshot", "status"])
        self.add_paid_move_in_schedule(booking)
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])  # noqa: F405
        return booking

    def test_extension_request_approve_payment_and_history(self):
        previous_end = date(2027, 1, 31)
        booking = self._active_booking(previous_end)
        self.client.force_login(self.seeker)
        requested = self.post_json(
            f"/api/bookings/{booking.id}/extensions/", {"months": 1, "note": "Staying longer"}
        )
        self.assertEqual(requested.status_code, 201, requested.content)
        extension = BookingExtension.objects.get(booking=booking)  # noqa: F405
        self.assertEqual(extension.status, "pending")
        self.assertEqual(extension.previous_rental_end, previous_end)
        # Month-end clamping uses the single backend calendar-month helper.
        self.assertEqual(extension.requested_end, date(2027, 2, 28))
        self.assertEqual(extension.amount_due, Decimal("5000"))
        self.assertTrue(
            Notification.objects.filter(  # noqa: F405
                user=self.owner,
                event_key=f"extension-requested:{extension.pk}:user:{self.owner.pk}",
            ).exists()
        )
        duplicate = self.post_json(
            f"/api/bookings/{booking.id}/extensions/", {"months": 1}
        )
        self.assertEqual(duplicate.status_code, 409)

        # Not payable until approved.
        self.client.force_login(self.seeker)
        early = self.post_json(f"/api/payments/extensions/{extension.id}/cash/", {})
        self.assertEqual(early.status_code, 409)

        self.client.force_login(self.staff)
        approved = self.post_json(
            "/api/dashboard/extensions/", {"id": extension.id, "status": "approve"}
        )
        self.assertEqual(approved.status_code, 200, approved.content)
        extension.refresh_from_db()  # noqa: F405
        booking.refresh_from_db()  # noqa: F405
        self.assertEqual(extension.status, "approved")
        self.assertEqual(extension.decided_by_id, self.staff.id)
        self.assertEqual(booking.rental_end, date(2027, 2, 28))
        extension_schedule = extension.schedules.get()
        self.assertEqual(extension_schedule.amount_due, Decimal("5000"))
        self.assertEqual(extension_schedule.due_date, previous_end)
        # The original move-in payment and booking history are preserved.
        self.assertEqual(booking.payment_schedules.filter(extension__isnull=True).count(), 1)
        self.assertEqual(Booking.objects.filter(pk=booking.pk).count(), 1)  # noqa: F405

        with patch("django.utils.timezone.localdate", return_value=previous_end):
            self.client.force_login(self.seeker)
            created = self.post_json(f"/api/payments/extensions/{extension.id}/cash/", {})
            self.assertEqual(created.status_code, 201, created.content)
            payment = Payment.objects.get(schedule=extension_schedule)  # noqa: F405
            self.assertEqual(payment.status, "pending")
            self.client.force_login(self.owner)
            confirmed = self.post_json(
                f"/api/payments/{payment.id}/cash-confirm/",
                {
                    "amount_received": "5000.00",
                    "payment_date": previous_end.isoformat(),
                },
            )
        self.assertEqual(confirmed.status_code, 200, confirmed.content)
        extension.refresh_from_db()  # noqa: F405
        booking.refresh_from_db()  # noqa: F405
        payment.refresh_from_db()  # noqa: F405
        extension_schedule.refresh_from_db()  # noqa: F405
        self.assertEqual(extension.status, "paid")
        self.assertEqual(extension_schedule.status, "paid")
        self.assertEqual(payment.status, "paid")
        self.assertEqual(booking.rental_end, date(2027, 2, 28))
        self.assertEqual(booking.status, "active")
        self.assertTrue(PaymentReceipt.objects.filter(payment=payment).exists())  # noqa: F405

    def test_declined_extension_keeps_original_end_date(self):
        previous_end = date(2027, 1, 31)
        booking = self._active_booking(previous_end)
        self.client.force_login(self.seeker)
        requested = self.post_json(
            f"/api/bookings/{booking.id}/extensions/", {"months": 2}
        )
        self.assertEqual(requested.status_code, 201, requested.content)
        extension_id = requested.json()["extension"]["id"]
        self.client.force_login(self.owner)
        declined = self.post_json(
            "/api/dashboard/extensions/", {"id": extension_id, "status": "decline"}
        )
        self.assertEqual(declined.status_code, 200, declined.content)
        extension = BookingExtension.objects.get(pk=extension_id)  # noqa: F405
        booking.refresh_from_db()  # noqa: F405
        self.assertEqual(extension.status, "declined")
        self.assertEqual(booking.rental_end, previous_end)
        self.assertFalse(extension.schedules.exists())
        self.assertEqual(extension.decided_by_id, self.owner.id)

    def test_another_seeker_cannot_request_or_pay_an_extension(self):
        booking = self._active_booking(date.today() + timedelta(days=20))
        self.client.force_login(self.seeker)
        requested = self.post_json(
            f"/api/bookings/{booking.id}/extensions/", {"months": 1}
        )
        extension_id = requested.json()["extension"]["id"]
        self.client.force_login(self.other_seeker)
        denied = self.post_json(
            f"/api/bookings/{booking.id}/extensions/", {"months": 1}
        )
        self.assertEqual(denied.status_code, 404)
        pay = self.post_json(f"/api/payments/extensions/{extension_id}/cash/", {})
        self.assertEqual(pay.status_code, 404)


class ReminderAndCheckoutTests(LifecycleTestBase):
    def test_rental_reminders_fire_at_7_3_1_and_0_days_without_duplicates(self):
        end = date.today() + timedelta(days=7)
        booking = Booking.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=end - timedelta(days=30),
            rental_end=end,
            monthly_rent_snapshot=5000,
            rental_total_amount=Decimal("5000"),
            status="active",
        )
        for offset in (7, 7, 3, 1, 0):
            send_rental_reminders(today=end - timedelta(days=offset))
        for days in (7, 3, 1, 0):
            self.assertEqual(
                Notification.objects.filter(  # noqa: F405
                    user=self.seeker,
                    event_key=f"rental-ending:{booking.pk}:{days}:user:{self.seeker.pk}",
                ).count(),
                1,
            )
        send_rental_reminders(today=end + timedelta(days=1))
        self.assertTrue(
            Notification.objects.filter(  # noqa: F405
                user=self.owner,
                event_key=(
                    f"checkout-needed:{booking.pk}:{(end + timedelta(days=1)).isoformat()}"
                    f":user:{self.owner.pk}"
                ),
            ).exists()
        )

    def test_payment_deadline_reminders_are_deduplicated(self):
        booking = self.create_approved_booking(move_in=date.today() + timedelta(days=3))
        for today in (
            booking.move_in - timedelta(days=3),
            booking.move_in - timedelta(days=3),
            booking.move_in - timedelta(days=1),
            booking.move_in,
        ):
            send_payment_deadline_reminders(today=today)
        for days in (3, 1, 0):
            self.assertEqual(
                Notification.objects.filter(  # noqa: F405
                    user=self.seeker,
                    event_key=f"payment-deadline:{booking.pk}:{days}:user:{self.seeker.pk}",
                ).count(),
                1,
            )

    def test_checkout_must_be_confirmed_and_releases_capacity(self):
        self.room.max_occupants = 1
        self.room.save(update_fields=["max_occupants"])  # noqa: F405
        end = date.today() - timedelta(days=1)
        booking = Booking.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=end - timedelta(days=30),
            rental_end=end,
            monthly_rent_snapshot=5000,
            rental_total_amount=Decimal("5000"),
            status="active",
        )
        self.add_paid_move_in_schedule(booking)
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])  # noqa: F405

        self.client.force_login(self.seeker)
        data = self.client.get("/api/seeker/").json()
        row = next(item for item in data["bookings"] if item["id"] == booking.id)
        self.assertEqual(row["status"], "active")
        self.assertTrue(row["awaiting_checkout"])
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(self.room.status, "occupied")

        future = Booking.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.other_seeker,
            move_in=date.today() - timedelta(days=2),
            rental_end=date.today() + timedelta(days=5),
            rental_total_amount=Decimal("5000"),
            status="active",
        )
        self.client.force_login(self.owner)
        early = self.post_json(f"/api/dashboard/bookings/{future.id}/checkout/", {})
        self.assertEqual(early.status_code, 409)

        outsider_client = Client()
        outsider_client.force_login(self.outsider)
        denied = outsider_client.post(f"/api/dashboard/bookings/{booking.id}/checkout/")
        self.assertEqual(denied.status_code, 404)

        confirmed = self.post_json(
            f"/api/dashboard/bookings/{booking.id}/checkout/", {}
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.content)
        booking.refresh_from_db()  # noqa: F405
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(booking.status, "completed")
        self.assertTrue(booking.checked_out_at)
        self.assertEqual(booking.checkout_confirmed_by_id, self.owner.id)
        self.assertEqual(self.room.status, "occupied")  # future booking still occupies it
        self.assertTrue(
            Notification.objects.filter(  # noqa: F405
                user=self.seeker,
                event_key=f"checkout-confirmed:{booking.pk}:user:{self.seeker.pk}",
            ).exists()
        )


class ConcurrentApprovalTests(TransactionTestCase):
    """Two owners/staff approving the last space at the same time."""

    reset_sequences = True

    def setUp(self):
        self.owner = User.objects.create_user(  # noqa: F405
            "concurrent-owner@example.test", "Owner", "password-123", role="owner"
        )
        self.seeker_a = User.objects.create_user(  # noqa: F405
            "concurrent-a@example.test", "Seeker A", "password-123", role="seeker"
        )
        self.seeker_b = User.objects.create_user(  # noqa: F405
            "concurrent-b@example.test", "Seeker B", "password-123", role="seeker"
        )
        self.accommodation = Accommodation.objects.create(  # noqa: F405
            owner=self.owner,
            name="Concurrent Stay",
            type="Boarding house",
            city="Minglanilla",
            address="Tulay",
            price=5000,
            lat=10.26,
            lng=123.8,
            approval_status="approved",
            status="active",
        )
        self.room = Room.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            label="Only Room",
            price=5000,
            max_occupants=1,
        )

    def test_simultaneous_approvals_cannot_overbook(self):
        first = Booking.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker_a,
            move_in=date.today() + timedelta(days=10),
            rental_total_amount=Decimal("5000"),
        )
        second = Booking.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker_b,
            move_in=date.today() + timedelta(days=10),
            rental_total_amount=Decimal("5000"),
        )
        clients = []
        for _ in range(2):
            client = Client()
            client.force_login(self.owner)
            clients.append(client)
        barrier = threading.Barrier(2)
        results = []

        def approve(client, booking_id):
            try:
                barrier.wait(timeout=10)
                response = client.post(
                    "/api/dashboard/requests/",
                    data=json.dumps(
                        {"kind": "booking", "id": booking_id, "status": "approved"}
                    ),
                    content_type="application/json",
                )
                results.append(response.status_code)
            finally:
                connection.close()

        threads = [
            threading.Thread(target=approve, args=(clients[0], first.pk)),
            threading.Thread(target=approve, args=(clients[1], second.pk)),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(sorted(results), [200, 409])
        self.assertEqual(
            Booking.objects.filter(  # noqa: F405
                status="awaiting_payment", room=self.room
            ).count(),
            1,
        )
        self.room.refresh_from_db()  # noqa: F405
        self.assertEqual(self.room.status, "occupied")
