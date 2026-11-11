from .models import StaffAssignment


def permissions_for(user, accommodation):
    if not user or not user.is_authenticated:
        return None
    if user.role == "admin" or (user.role == "owner" and accommodation.owner_id == user.id):
        return {"details": True, "location": True, "manage": True}
    if user.role == "staff":
        assignment = StaffAssignment.objects.filter(staff=user, accommodation=accommodation).first()
        if assignment:
            return {
                "details": assignment.can_edit_details,
                "location": assignment.can_edit_location,
                "manage": False,
            }
    return None
