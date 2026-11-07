"""Staff-side dashboards for admin, owner and property manager (staff).

Permission summary (rules live in security.perms):
  admin  - everything
  owner  - own accommodations: details, location pin, rooms, staff access, requests
  staff  - assigned accommodations: rooms/availability + inquiries always;
           details / location only when granted; cannot approve bookings or delete
"""
import os
import secrets
from flask import Blueprint, render_template, request, redirect, url_for, flash, g, abort, current_app
from werkzeug.security import generate_password_hash
from config import TYPES, ROLES, ROOM_STATUS
from db import query, execute, listings, points
from security import get_accommodation_for, perms
from routes.auth import EMAIL

bp = Blueprint("dashboard", __name__, url_prefix="/dashboard")


@bp.before_request
def gate():
    if not g.user:
        return redirect(url_for("auth.login", next=request.path))
    if g.user["role"] not in ("admin", "owner", "staff"):
        abort(403)


# ---------- scoping helpers ----------
def scoped(u):
    if u["role"] == "admin":
        return listings()
    if u["role"] == "owner":
        return listings("a.owner_id=?", (u["id"],))
    return listings("a.id IN (SELECT accommodation_id FROM staff_assignments WHERE staff_id=?)", (u["id"],))


def marks(ids):
    return "(" + ",".join("?" * len(ids)) + ")" if ids else "(NULL)"


def counts(ids):
    m = marks(ids)
    b = query(f"SELECT COUNT(*) n FROM bookings WHERE status='pending' AND accommodation_id IN {m}", ids, one=True)["n"]
    i = query(f"SELECT COUNT(*) n FROM inquiries WHERE status='new' AND accommodation_id IN {m}", ids, one=True)["n"]
    return b, i


def admin_only():
    if g.user["role"] != "admin":
        abort(403)


@bp.context_processor
def inject():
    b, i = counts([a["id"] for a in scoped(g.user)])
    return {"pending": b + i}


# ---------- overview (one per role) ----------
@bp.route("/")
def home():
    u, accs = g.user, scoped(g.user)
    b, i = counts([a["id"] for a in accs])
    base = dict(accs=accs, points=points(accs), bookings=b, inquiries=i)
    if u["role"] == "admin":
        roles = {r["role"]: r["n"] for r in query("SELECT role, COUNT(*) n FROM users GROUP BY role")}
        active = sum(1 for a in accs if a["status"] == "active")
        recent = query("SELECT * FROM users ORDER BY id DESC LIMIT 6")
        return render_template("dashboard/admin.html", roles=roles, active=active, recent=recent, **base)
    if u["role"] == "owner":
        return render_template("dashboard/owner.html", **base)
    room_map = {a["id"]: query("SELECT * FROM rooms WHERE accommodation_id=? ORDER BY label", (a["id"],)) for a in accs}
    return render_template("dashboard/manager.html", room_map=room_map,
                           pm={a["id"]: perms(u, a) for a in accs}, **base)


# ---------- accommodations ----------
def num(v, lim):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if -lim <= x <= lim else None


def collect(p):
    """Read only the form fields this user is allowed to change."""
    f, d = request.form, {}
    if p.get("details"):
        d.update(name=f.get("name", "").strip()[:120],
                 type=f.get("type") if f.get("type") in TYPES else TYPES[0],
                 description=f.get("description", "").strip()[:2000],
                 facilities=f.get("facilities", "").strip()[:3000],
                 rules=f.get("rules", "").strip()[:3000],
                 address=f.get("address", "").strip()[:200],
                 city=f.get("city", "").strip()[:80],
                 price=max(0, f.get("price", 0, type=int)))
    if p.get("location"):
        d.update(lat=num(f.get("lat"), 90), lng=num(f.get("lng"), 180))
    if p.get("manage"):
        d["status"] = "inactive" if f.get("status") == "inactive" else "active"
    if p.get("admin"):
        d["featured"] = 1 if f.get("featured") else 0
    return d


def save_image(file):
    if not file or not file.filename:
        return None
    ext = file.filename.rsplit(".", 1)[-1].lower()
    if ext not in {"jpg", "jpeg", "png", "webp"}:
        flash("Photo must be a JPG, PNG or WEBP.", "error")
        return None
    name = f"{secrets.token_hex(8)}.{ext}"
    os.makedirs(current_app.config["UPLOAD_FOLDER"], exist_ok=True)
    file.save(os.path.join(current_app.config["UPLOAD_FOLDER"], name))
    return name


@bp.route("/accommodations")
def accommodation_list():
    return render_template("dashboard/accommodations.html", rows=[(a, perms(g.user, a)) for a in scoped(g.user)])


@bp.route("/accommodations/new", methods=["GET", "POST"])
def accommodation_new():
    u = g.user
    if u["role"] == "staff":
        abort(403)
    is_admin = u["role"] == "admin"
    owners = query("SELECT id, name FROM users WHERE role='owner' AND active=1 ORDER BY name") if is_admin else []
    full = dict(details=True, location=True, manage=True)
    if request.method == "POST":
        data = collect({**full, "admin": is_admin})
        if not data["name"]:
            flash("Give the accommodation a name.", "error")
        else:
            owner_id = request.form.get("owner_id", type=int)
            cols = {"owner_id": owner_id if is_admin and owner_id in {o["id"] for o in owners} else u["id"],
                    **data, "image": save_image(request.files.get("image"))}
            aid = execute(f"INSERT INTO accommodations ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})",
                          tuple(cols.values()))
            flash("Accommodation created. Drop its pin on the map below.", "ok")
            return redirect(url_for("dashboard.accommodation_edit", aid=aid))
    return render_template("dashboard/accommodation_form.html", acc=None, p=full, owners=owners,
                           types=TYPES, is_admin=is_admin)


@bp.route("/accommodations/<int:aid>/edit", methods=["GET", "POST"])
def accommodation_edit(aid):
    acc, p = get_accommodation_for(g.user, aid)
    if request.method == "POST":
        if not (p["details"] or p["location"]):
            abort(403)
        data = collect({**p, "admin": g.user["role"] == "admin"})
        if "name" in data and not data["name"]:
            flash("Name can't be empty.", "error")
        else:
            img = save_image(request.files.get("image")) if p["details"] else None
            if img:
                data["image"] = img
            if data:
                execute("UPDATE accommodations SET " + ",".join(f"{k}=?" for k in data) + " WHERE id=?",
                        (*data.values(), aid))
            flash("Saved.", "ok")
            return redirect(url_for("dashboard.accommodation_edit", aid=aid))
    return render_template("dashboard/accommodation_form.html", acc=acc, p=p, owners=[], types=TYPES,
                           is_admin=g.user["role"] == "admin")


@bp.post("/accommodations/<int:aid>/delete")
def accommodation_delete(aid):
    get_accommodation_for(g.user, aid, "manage")
    execute("DELETE FROM accommodations WHERE id=?", (aid,))
    flash("Accommodation deleted.", "ok")
    return redirect(url_for("dashboard.accommodation_list"))


# ---------- rooms ----------
@bp.route("/accommodations/<int:aid>/rooms", methods=["GET", "POST"])
def room_list(aid):
    acc, p = get_accommodation_for(g.user, aid)
    if request.method == "POST":
        label = request.form.get("label", "").strip()[:40]
        if label:
            execute("INSERT INTO rooms (accommodation_id, label, price) VALUES (?,?,?)",
                    (aid, label, max(0, request.form.get("price", acc["price"], type=int))))
        else:
            flash("Give the room a label, e.g. Room 4.", "error")
        return redirect(url_for("dashboard.room_list", aid=aid))
    rooms = query("SELECT * FROM rooms WHERE accommodation_id=? ORDER BY label", (aid,))
    return render_template("dashboard/rooms.html", acc=acc, p=p, rooms=rooms)


def room_for(rid, need=None):
    r = query("SELECT * FROM rooms WHERE id=?", (rid,), one=True)
    if not r:
        abort(404)
    acc, p = get_accommodation_for(g.user, r["accommodation_id"], need)
    return r, acc


@bp.post("/rooms/<int:rid>/status")
def room_status(rid):
    r, acc = room_for(rid)
    if request.form.get("status") in ROOM_STATUS:
        execute("UPDATE rooms SET status=? WHERE id=?", (request.form["status"], rid))
    if request.form.get("back") == "home":
        return redirect(url_for("dashboard.home"))
    return redirect(url_for("dashboard.room_list", aid=acc["id"]))


@bp.post("/rooms/<int:rid>/delete")
def room_delete(rid):
    r, acc = room_for(rid, "manage")
    execute("DELETE FROM rooms WHERE id=?", (rid,))
    return redirect(url_for("dashboard.room_list", aid=acc["id"]))


# ---------- staff access (owner / admin grant what a property manager may edit) ----------
@bp.route("/accommodations/<int:aid>/staff", methods=["GET", "POST"])
def staff_access(aid):
    acc, p = get_accommodation_for(g.user, aid, "manage")
    if request.method == "POST":
        f, action = request.form, request.form.get("action")
        if action == "add":
            s = query("SELECT id FROM users WHERE email=? AND role='staff' AND active=1",
                      (f.get("email", "").strip().lower(),), one=True)
            if s:
                execute("INSERT OR IGNORE INTO staff_assignments (staff_id, accommodation_id) VALUES (?,?)", (s["id"], aid))
            else:
                flash("No active property-management account with that email. Ask the admin to create one.", "error")
        else:
            sid = f.get("staff_id", type=int)
            if action == "save":
                execute("UPDATE staff_assignments SET can_edit_details=?, can_edit_location=? "
                        "WHERE staff_id=? AND accommodation_id=?",
                        (1 if f.get("details") else 0, 1 if f.get("location") else 0, sid, aid))
                flash("Access updated.", "ok")
            elif action == "remove":
                execute("DELETE FROM staff_assignments WHERE staff_id=? AND accommodation_id=?", (sid, aid))
        return redirect(url_for("dashboard.staff_access", aid=aid))
    team = query("SELECT s.*, u.name, u.email FROM staff_assignments s JOIN users u ON u.id=s.staff_id "
                 "WHERE s.accommodation_id=? ORDER BY u.name", (aid,))
    return render_template("dashboard/staff.html", acc=acc, team=team)


# ---------- inquiries and booking requests ----------
@bp.route("/requests")
def request_list():
    m = marks([a["id"] for a in scoped(g.user)])
    ids = [a["id"] for a in scoped(g.user)]
    bookings = query(f"""SELECT b.*, a.name AS acc, u.name AS seeker, u.email AS email, r.label AS room
        FROM bookings b JOIN accommodations a ON a.id=b.accommodation_id JOIN users u ON u.id=b.seeker_id
        LEFT JOIN rooms r ON r.id=b.room_id WHERE b.accommodation_id IN {m}
        ORDER BY b.status='pending' DESC, b.id DESC""", ids)
    inquiries = query(f"""SELECT i.*, a.name AS acc FROM inquiries i JOIN accommodations a ON a.id=i.accommodation_id
        WHERE i.accommodation_id IN {m} ORDER BY i.status='new' DESC, i.id DESC""", ids)
    return render_template("dashboard/requests.html", bookings=bookings, inquiries=inquiries,
                           can_decide=g.user["role"] in ("admin", "owner"))


@bp.post("/requests/booking/<int:bid>")
def booking_decide(bid):
    b = query("SELECT * FROM bookings WHERE id=?", (bid,), one=True) or abort(404)
    get_accommodation_for(g.user, b["accommodation_id"], "manage")      # owner/admin only
    s = request.form.get("status")
    if s in ("approved", "declined"):
        execute("UPDATE bookings SET status=? WHERE id=?", (s, bid))
        if s == "approved" and b["room_id"]:
            execute("UPDATE rooms SET status='occupied' WHERE id=? AND status='available'", (b["room_id"],))
    return redirect(url_for("dashboard.request_list") + "#bookings")


@bp.post("/requests/inquiry/<int:iid>")
def inquiry_answer(iid):
    i = query("SELECT * FROM inquiries WHERE id=?", (iid,), one=True) or abort(404)
    get_accommodation_for(g.user, i["accommodation_id"])
    execute("UPDATE inquiries SET status='answered' WHERE id=?", (iid,))
    return redirect(url_for("dashboard.request_list") + "#inquiries")


# ---------- location atlas ----------
@bp.route("/map")
def atlas():
    accs = scoped(g.user)
    return render_template("dashboard/atlas.html", points=points(accs),
                           rows=[(a, perms(g.user, a)) for a in accs])


# ---------- admin: users and system ----------
@bp.route("/users")
def users():
    admin_only()
    return render_template("dashboard/users.html", users=query("SELECT * FROM users ORDER BY id DESC"))


@bp.post("/users/new")
def user_new():
    admin_only()
    f = request.form
    name, email, pw = f.get("name", "").strip()[:80], f.get("email", "").strip().lower(), f.get("password", "")
    role = f.get("role")
    if not name or not EMAIL.match(email) or role not in ROLES or len(pw) < 8:
        flash("Name, valid email, role and an 8+ character password are required.", "error")
    elif query("SELECT 1 FROM users WHERE email=?", (email,), one=True):
        flash("That email already exists.", "error")
    else:
        execute("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
                (name, email, generate_password_hash(pw), role))
        flash(f"Account created for {name}.", "ok")
    return redirect(url_for("dashboard.users") + "#create")


@bp.post("/users/<int:uid>/toggle")
def user_toggle(uid):
    admin_only()
    if uid == g.user["id"]:
        flash("You can't deactivate your own account.", "error")
    else:
        execute("UPDATE users SET active = 1 - active WHERE id=?", (uid,))
    return redirect(url_for("dashboard.users"))


@bp.post("/users/<int:uid>/role")
def user_role(uid):
    admin_only()
    role = request.form.get("role")
    if uid == g.user["id"] or role not in ROLES:
        flash("That role change isn't allowed.", "error")
    else:
        execute("UPDATE users SET role=? WHERE id=?", (role, uid))
    return redirect(url_for("dashboard.users"))


@bp.route("/system")
def system():
    admin_only()
    tables = {t: query(f"SELECT COUNT(*) n FROM {t}", one=True)["n"]
              for t in ("users", "accommodations", "rooms", "bookings", "inquiries", "staff_assignments")}
    path = current_app.config["DATABASE"]
    return render_template("dashboard/system.html", tables=tables, dbpath=path,
                           dbsize=max(1, os.path.getsize(path) // 1024))
