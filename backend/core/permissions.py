from .models import StaffAssignment


def permissions_for(user, accommodation):
    if not user or not user.is_authenticated:
        return None
    if user.role == "admin" or (
        user.role == "owner"
        and user.owner_application_status == "approved"
        and accommodation.owner_id == user.id
    ):
        return {"details": True, "location": True, "manage": True, "confirm_payments": True}
    if user.role == "staff":
        assignment = StaffAssignment.objects.filter(staff=user, accommodation=accommodation).first()
        if assignment:
            codes = set(assignment.permissions.values_list("code", flat=True))
            return {
                "details": "edit_details" in codes,
                "location": "edit_location" in codes,
                "manage": False,
                "confirm_payments": "confirm_cash_payments" in codes,
            }
    return None
