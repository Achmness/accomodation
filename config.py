"""Settings. Values come from the .env file (see .env.example)."""
import os
from dotenv import load_dotenv

load_dotenv()
BASE = os.path.abspath(os.path.dirname(__file__))

TYPES = ["Boarding house", "Apartment", "House", "Dormitory"]
ROLES = ["admin", "owner", "staff", "seeker"]
ROOM_STATUS = ["available", "occupied", "maintenance"]


class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-me")
    DATABASE = os.getenv("DATABASE", os.path.join(BASE, "instance", "staybnb.db"))
    GOOGLE_MAPS_API_KEY = os.getenv("GOOGLE_MAPS_API_KEY", "")
    UPLOAD_FOLDER = os.path.join(BASE, "static", "uploads")
    MAX_CONTENT_LENGTH = 4 * 1024 * 1024
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
