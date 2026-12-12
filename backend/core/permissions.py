from .models import StaffAssignment


def permissions_for(user, accommodation):
    if (
        not user
        or not user.is_authenticated
        or not user.is_active
        or getattr(user, "account_status", "active") != "active"
    ):
        return None
    if user.role == "admin" or (
        user.role == "owner"
        and user.owner_application_status == "approved"
        and accommodation.owner_id == user.id
    ):
        return {
            "details": True,
            "location": True,
            "manage": True,
            "requests": True,
            "payments": True,
            "confirm_payments": True,
        }
    if user.role == "staff":
        assignment = StaffAssignment.objects.filter(
            staff=user, accommodation=accommodation
        ).first()
        if assignment:
            codes = set(assignment.permissions.values_list("code", flat=True))
            # Staff always have read-only access to their assigned
            # accommodations. Only request handling and cash confirmation are
            # configurable, and they never grant property-management rights.
            can_confirm_cash = "confirm_cash_payments" in codes
            return {
                "details": False,
                "location": False,
                "manage": False,
                "requests": "manage_requests" in codes,
                "payments": can_confirm_cash,
                "confirm_payments": can_confirm_cash,
            }
    return None
