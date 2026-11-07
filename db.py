"""SQLite helpers. Plain SQL with ? placeholders (never string-format user input)."""
import os
import sqlite3
from flask import g, current_app


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(current_app.config["DATABASE"])
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


def query(sql, args=(), one=False):
    rows = get_db().execute(sql, args).fetchall()
    return (rows[0] if rows else None) if one else rows


def execute(sql, args=()):
    db = get_db()
    cur = db.execute(sql, args)
    db.commit()
    return cur.lastrowid


def init_db():
    os.makedirs(os.path.dirname(current_app.config["DATABASE"]), exist_ok=True)
    with current_app.open_resource("schema.sql") as f:
        get_db().executescript(f.read().decode())
    columns = {row["name"] for row in query("PRAGMA table_info(accommodations)")}
    for name in ("facilities", "rules"):
        if name not in columns:
            get_db().execute(
                f"ALTER TABLE accommodations ADD COLUMN {name} TEXT NOT NULL DEFAULT ''"
            )
    get_db().commit()


def close_db(e=None):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


def init_app(app):
    app.teardown_appcontext(close_db)


def listings(where="1=1", args=(), order="a.id DESC", limit=None):
    """Accommodations with owner name and room counts. `where`/`order` are server-written."""
    sql = f"""
      SELECT a.*, u.name AS owner_name,
        (SELECT COUNT(*) FROM rooms r WHERE r.accommodation_id = a.id) AS rooms,
        (SELECT COUNT(*) FROM rooms r WHERE r.accommodation_id = a.id AND r.status='available')   AS available,
        (SELECT COUNT(*) FROM rooms r WHERE r.accommodation_id = a.id AND r.status='occupied')    AS occupied,
        (SELECT COUNT(*) FROM rooms r WHERE r.accommodation_id = a.id AND r.status='maintenance') AS maintenance
      FROM accommodations a JOIN users u ON u.id = a.owner_id
      WHERE {where} ORDER BY {order}"""
    if limit:
        sql += f" LIMIT {int(limit)}"
    return query(sql, args)


def points(rows):
    """Map markers: only accommodations that already have a pin."""
    return [dict(id=r["id"], name=r["name"], lat=r["lat"], lng=r["lng"], price=r["price"], type=r["type"])
            for r in rows if r["lat"] is not None and r["lng"] is not None]
