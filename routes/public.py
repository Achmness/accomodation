"""Public website: home, browse, listing page, inquiries and booking requests."""
import re
from datetime import date
from flask import Blueprint, render_template, request, redirect, url_for, flash, g, abort
from config import TYPES
from db import query, execute, listings, points
from map_utils import build_accommodation_map
from security import perms

bp = Blueprint("public", __name__)
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
ACTIVE = "a.status='active'"


@bp.route("/")
def home():
    rows = listings(ACTIVE)
    featured = listings(ACTIVE, order="a.featured DESC, a.id DESC", limit=6)

    cats = {r["type"]: r["n"] for r in query(
        "SELECT type, COUNT(*) n FROM accommodations WHERE status='active' GROUP BY type")}
    stats = dict(
        listings=len(rows),
        rooms=sum(a["rooms"] for a in rows),
        available=sum(a["available"] for a in rows),
        owners=query("SELECT COUNT(*) n FROM users WHERE role='owner' AND active=1", one=True)["n"],
    )
    return render_template("public/home.html", featured=featured, cats=cats, stats=stats,
                           types=TYPES, points=points(rows))


@bp.route("/map/embed")
def map_embed():
    rows = listings(
        "a.status='active' AND a.lat IS NOT NULL AND a.lng IS NOT NULL",
        order="a.name",
    )
    map_places = [
        {
            "name": place["name"],
            "address": ", ".join(
                part for part in (place["address"], place["city"]) if part
            ),
            "lat": place["lat"],
            "lon": place["lng"],
            "price": place["price"],
        }
        for place in rows
    ]
    map_view, _ = build_accommodation_map(accommodations=map_places)
    return map_view.get_root().render()


@bp.route("/properties")
def browse():
    q = request.args.get("q", "").strip()[:80]
    t = request.args.get("type", "")
    sort = request.args.get("sort", "newest")
    max_price = request.args.get("max_price", type=int)
    where, args = [ACTIVE], []
    if q:
        where.append("(a.name LIKE ? OR a.city LIKE ? OR a.address LIKE ?)")
        args += [f"%{q}%"] * 3
    if t in TYPES:
        where.append("a.type=?")
        args.append(t)
    if max_price is not None and max_price > 0:
        where.append("a.price<=?")
        args.append(max_price)

    orders = {
        "newest": "a.id DESC",
        "price_low": "a.price ASC, a.id DESC",
        "price_high": "a.price DESC, a.id DESC",
        "name": "a.name COLLATE NOCASE ASC",
    }
    if sort not in orders:
        sort = "newest"

    rows = listings(" AND ".join(where), args, order=orders[sort])
    return render_template(
        "public/browse.html",
        rows=rows,
        points=points(rows),
        q=q,
        t=t if t in TYPES else "",
        types=TYPES,
        sort=sort,
        max_price=max_price if max_price and max_price > 0 else "",
    )


def active_or_404(aid):
    rows = listings("a.id=?", (aid,))
    if not rows or (rows[0]["status"] != "active" and not perms(g.user, rows[0])):
        abort(404)
    return rows[0]


@bp.route("/listing/<int:aid>")
def detail(aid):
    a = active_or_404(aid)
    rooms = query("SELECT * FROM rooms WHERE accommodation_id=? ORDER BY label", (aid,))
    return render_template("public/detail.html", a=a, rooms=rooms, points=points([a]),
                           today=date.today().isoformat())


@bp.post("/listing/<int:aid>/inquire")
def inquire(aid):
    active_or_404(aid)
    f = request.form
    name, email, msg = f.get("name", "").strip()[:80], f.get("email", "").strip()[:120], f.get("message", "").strip()[:1500]
    if not name or not EMAIL.match(email) or len(msg) < 5:
        flash("Please fill in your name, a valid email and a short message.", "error")
    else:
        execute("INSERT INTO inquiries (accommodation_id, seeker_id, name, email, message) VALUES (?,?,?,?,?)",
                (aid, g.user["id"] if g.user else None, name, email, msg))
        flash("Message sent. The property team will get back to you.", "ok")
    return redirect(url_for("public.detail", aid=aid) + "#contact")


@bp.post("/listing/<int:aid>/book")
def book(aid):
    active_or_404(aid)
    if not g.user:
        flash("Log in or create an account to request a booking.", "warn")
        return redirect(url_for("auth.login", next=url_for("public.detail", aid=aid)))
    if g.user["role"] != "seeker":
        flash("Only accommodation-seeker accounts can request bookings.", "error")
        return redirect(url_for("public.detail", aid=aid))
    f = request.form
    try:
        move_in = date.fromisoformat(f.get("move_in", ""))
        assert move_in >= date.today()
    except (ValueError, AssertionError):
        flash("Choose a valid move-in date (today or later).", "error")
        return redirect(url_for("public.detail", aid=aid) + "#contact")
    room_id = f.get("room_id", type=int)
    if room_id and not query("SELECT 1 FROM rooms WHERE id=? AND accommodation_id=? AND status='available'",
                             (room_id, aid), one=True):
        room_id = None
    execute("INSERT INTO bookings (accommodation_id, room_id, seeker_id, move_in, note) VALUES (?,?,?,?,?)",
            (aid, room_id, g.user["id"], move_in.isoformat(), f.get("note", "").strip()[:500]))
    flash("Booking request sent. You'll hear back once it's reviewed.", "ok")
    return redirect(url_for("public.detail", aid=aid))
