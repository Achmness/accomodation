"""Login state, CSRF protection and the permission rules for the three staff-side roles."""
import secrets
from flask import session, g, abort, request
from db import query


def load_user():
    uid = session.get("uid")
    g.user = query("SELECT * FROM users WHERE id=? AND active=1", (uid,), one=True) if uid else None


def csrf_token():
    if "csrf" not in session:
        session["csrf"] = secrets.token_hex(16)
    return session["csrf"]


def check_csrf():
    if request.method == "POST":
        sent = request.form.get("csrf", "").encode()
        if not sent or not secrets.compare_digest(sent, session.get("csrf", "").encode()):
            abort(400, "Your session expired. Go back, refresh the page and try again.")


def perms(user, acc):
    """What `user` may do with accommodation `acc`. Returns None when there is no access.

    admin                  -> everything, on every accommodation
    owner (of this one)    -> everything on their own accommodations
    staff (assigned)       -> rooms, availability and inquiries always;
                              editing details / location only if the owner or admin granted it
    """
    if not user:
        return None
    if user["role"] == "admin" or (user["role"] == "owner" and acc["owner_id"] == user["id"]):
        return dict(details=True, location=True, manage=True)
    if user["role"] == "staff":
        a = query("SELECT * FROM staff_assignments WHERE staff_id=? AND accommodation_id=?",
                  (user["id"], acc["id"]), one=True)
        if a:
            return dict(details=bool(a["can_edit_details"]), location=bool(a["can_edit_location"]), manage=False)
    return None


def get_accommodation_for(user, aid, need=None):
    """Load accommodation `aid` or stop with 404/403. `need` is 'details', 'location' or 'manage'."""
    acc = query("SELECT * FROM accommodations WHERE id=?", (aid,), one=True)
    if not acc:
        abort(404)
    p = perms(user, acc)
    if not p or (need and not p[need]):
        abort(403)
    return acc, p
