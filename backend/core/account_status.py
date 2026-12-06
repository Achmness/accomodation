def account_status_for_user(user):
    if user.account_status in ("suspended", "deactivated"):
        return user.account_status
    return "active" if user.is_active else "deactivated"


def account_status_message(user):
    status = account_status_for_user(user)
    if status == "suspended":
        message = "Your account is suspended and cannot sign in or use Staybnb."
    else:
        message = "Your account is deactivated and cannot sign in or use Staybnb."
    if user.status_reason:
        message += f" Reason: {user.status_reason}"
    return message
