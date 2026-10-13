"""Fill the database with demo data.  Run once:  python seed.py"""
from app import app
from db import execute, query
from werkzeug.security import generate_password_hash as h

with app.app_context():
    if query("SELECT 1 FROM users LIMIT 1"):
        raise SystemExit("Database already has data, nothing changed. Delete instance/staybnb.db to start over.")

    def user(name, email, pw, role):
        return execute("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)", (name, email, h(pw), role))

    admin = user("Site Admin", "admin@staybnb.test", "Admin#2026", "admin")
    maria = user("Maria Santos", "maria@staybnb.test", "Owner#2026", "owner")
    juan = user("Juan Dela Cruz", "juan@staybnb.test", "Owner#2026", "owner")
    pedro = user("Pedro Reyes", "pedro@staybnb.test", "Staff#2026", "staff")
    ana = user("Ana Lopez", "ana@staybnb.test", "Seeker#2026", "seeker")
    luis = user("Luis Tan", "luis@staybnb.test", "Seeker#2026", "seeker")

    def acc(owner, name, typ, addr, city, price, lat, lng, feat=0):
        return execute("""INSERT INTO accommodations
            (owner_id,name,type,description,address,city,price,lat,lng,featured) VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (owner, name, typ, f"{name}: clean, secure and close to schools, offices and transport.",
             addr, city, price, lat, lng, feat))

    abc = acc(maria, "ABC Apartment", "Apartment", "A. S. Fortuna St", "Mandaue City", 6500, 10.3236, 123.9223, 1)
    acc(maria, "Sunrise Boarding House", "Boarding house", "Osmena Blvd", "Cebu City", 3200, 10.3157, 123.8854, 1)
    acc(maria, "Lahug Residences", "Apartment", "Salinas Drive", "Cebu City", 8800, 10.3326, 123.9068, 1)
    acc(juan, "Banilad Student Dorm", "Dormitory", "Gov. M. Cuenco Ave", "Cebu City", 2400, 10.3410, 123.9120)
    acc(juan, "Talamban Family House", "House", "Talamban Road", "Cebu City", 14500, 10.3600, 123.9150)
    acc(juan, "Mactan Studio Row", "Apartment", "Pajo", "Lapu-Lapu City", 5200, 10.3103, 123.9494)

    # ABC Apartment: 3 available, 5 occupied, 1 maintenance
    room_ids = []
    for n, st in enumerate(["available"] * 3 + ["occupied"] * 5 + ["maintenance"], 1):
        room_ids.append(execute("INSERT INTO rooms (accommodation_id,label,price,status) VALUES (?,?,?,?)",
                                (abc, f"Room {n}", 6500, st)))
    # Pedro manages ABC Apartment and may move the pin but not rewrite the listing details
    execute("INSERT INTO staff_assignments (staff_id,accommodation_id,can_edit_details,can_edit_location) VALUES (?,?,0,1)",
            (pedro, abc))
    for seeker in (ana, luis, ana):
        execute("INSERT INTO bookings (accommodation_id,room_id,seeker_id,move_in,note) VALUES (?,?,?,date('now','+14 day'),?)",
                (abc, room_ids[0], seeker, "Looking for a quiet room near work."))
    for n in range(5):
        execute("INSERT INTO inquiries (accommodation_id,name,email,message) VALUES (?,?,?,?)",
                (abc, f"Guest {n+1}", f"guest{n+1}@example.com", "Is parking included, and are pets allowed?"))

    print("Seeded. Demo logins:")
    for e, p in [("admin@staybnb.test", "Admin#2026"), ("maria@staybnb.test", "Owner#2026"),
                 ("pedro@staybnb.test", "Staff#2026"), ("ana@staybnb.test", "Seeker#2026")]:
        print(f"  {e:22} {p}")
