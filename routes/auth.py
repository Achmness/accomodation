"""Login, logout and self-registration (seekers and owners only)."""
import re
from flask import Blueprint, render_template, request, redirect, url_for, flash, session
from werkzeug.security import check_password_hash, generate_password_hash
from db import query, execute

bp = Blueprint("auth", __name__)
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def home_for(u):
    return url_for("dashboard.home") if u["role"] in ("admin", "owner", "staff") else url_for("public.home")


@bp.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        u = query("SELECT * FROM users WHERE email=?", (email,), one=True)
        if u and u["active"] and check_password_hash(u["password_hash"], request.form.get("password", "")):
            session.clear()
            session["uid"] = u["id"]
            nxt = request.args.get("next", "")
            ok = nxt.startswith("/") and not nxt.startswith("//") and "\\" not in nxt
            return redirect(nxt if ok else home_for(u))
        flash("Wrong email or password, or the account is deactivated.", "error")
    return render_template("auth/login.html")


@bp.post("/logout")
def logout():
    session.clear()
    return redirect(url_for("public.home"))


@bp.route("/register", methods=["GET", "POST"])
def register():
    if request.method == "POST":
        f = request.form
        name, email, pw = f.get("name", "").strip()[:80], f.get("email", "").strip().lower(), f.get("password", "")
        role = f.get("role") if f.get("role") in ("seeker", "owner") else "seeker"
        if not name or not EMAIL.match(email):
            flash("Enter your name and a valid email.", "error")
        elif len(pw) < 8 or pw != f.get("confirm", ""):
            flash("Password must be at least 8 characters and match the confirmation.", "error")
        elif query("SELECT 1 FROM users WHERE email=?", (email,), one=True):
            flash("That email is already registered.", "error")
        else:
            uid = execute("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
                          (name, email, generate_password_hash(pw), role))
            session.clear()
            session["uid"] = uid
            flash("Welcome to Staybnb!", "ok")
            return redirect(home_for({"role": role}))
    return render_template("auth/register.html")
