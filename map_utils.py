
# map_utils.py

from html import escape

import folium
import requests

OSRM_URL = "https://router.project-osrm.org/route/v1/driving"
DEFAULT_ORIGIN_LAT = 10.2447
DEFAULT_ORIGIN_LON = 123.7965

# Sample accommodation data — replace with your database records
ACCOMMODATIONS = [
    {
        "name": "Accommodation A",
        "address": "Cebu City",
        "lat": 10.3157,
        "lon": 123.8854,
        "price": 5000,
    },
    {
        "name": "Accommodation B",
        "address": "Lahug, Cebu City",
        "lat": 10.3300,
        "lon": 123.9000,
        "price": 6500,
    },
    {
        "name": "Accommodation C",
        "address": "Mandaue City",
        "lat": 10.3236,
        "lon": 123.9220,
        "price": 4500,
    },
]


def get_route(origin_lat, origin_lon, dest_lat, dest_lon):
    """Get road distance, duration, and route geometry from OSRM."""

    url = (
        f"{OSRM_URL}/"
        f"{origin_lon},{origin_lat};{dest_lon},{dest_lat}"
    )

    try:
        response = requests.get(
            url,
            params={"overview": "full", "geometries": "geojson"},
            timeout=15,
        )
        response.raise_for_status()
        data = response.json()

        if data.get("code") != "Ok" or not data.get("routes"):
            return None

        route = data["routes"][0]

        return {
            "distance_km": route["distance"] / 1000,
            "duration_min": route["duration"] / 60,
            "coordinates": route["geometry"]["coordinates"],
        }

    except (requests.RequestException, ValueError, KeyError):
        return None


def build_accommodation_map(
    user_lat=DEFAULT_ORIGIN_LAT,
    user_lon=DEFAULT_ORIGIN_LON,
    accommodations=None,
):
    """Build a map and return road-route results for the supplied accommodations."""

    map_view = folium.Map(
        location=[user_lat, user_lon],
        zoom_start=13,
        tiles="https://tile.openstreetmap.de/{z}/{x}/{y}.png",
        attr=(
            '&copy; <a href="https://www.openstreetmap.org/copyright">'
            "OpenStreetMap</a> contributors, tiles "
            '<a href="https://www.openstreetmap.de/">openstreetmap.de</a>'
        ),
    )

    # User's starting location
    folium.Marker(
        [user_lat, user_lon],
        popup="Starting location",
        tooltip="Starting location",
        icon=folium.Icon(color="blue", icon="user"),
    ).add_to(map_view)

    results = []

    places = ACCOMMODATIONS if accommodations is None else accommodations
    for place in places:
        route = get_route(
            user_lat,
            user_lon,
            place["lat"],
            place["lon"],
        )

        if route:
            distance = route["distance_km"]
            duration = route["duration_min"]

            popup = (
                f"<b>{escape(str(place['name']))}</b><br>"
                f"Address: {escape(str(place['address']))}<br>"
                f"Monthly price: ₱{place['price']:,}<br>"
                f"Road distance: {distance:.2f} km<br>"
                f"Estimated drive: {duration:.0f} minutes"
            )

            # OSRM coordinates are [longitude, latitude].
            # Folium expects [latitude, longitude].
            route_points = [
                [lat, lon]
                for lon, lat in route["coordinates"]
            ]

            folium.PolyLine(
                route_points,
                color="blue",
                weight=4,
                opacity=0.8,
                tooltip=f"{distance:.2f} km",
            ).add_to(map_view)

            results.append({
                "name": place["name"],
                "distance_km": distance,
                "duration_min": duration,
            })

        else:
            popup = (
                f"<b>{escape(str(place['name']))}</b><br>"
                f"Address: {escape(str(place['address']))}<br>"
                f"Monthly price: ₱{place['price']:,}<br>"
                "Road route currently unavailable."
            )

        folium.Marker(
            [place["lat"], place["lon"]],
            popup=folium.Popup(popup, max_width=300),
            tooltip=escape(str(place["name"])),
            icon=folium.Icon(color="green", icon="home"),
        ).add_to(map_view)

    results.sort(key=lambda item: item["distance_km"])
    return map_view, results


def create_accommodation_map(
    user_lat=DEFAULT_ORIGIN_LAT,
    user_lon=DEFAULT_ORIGIN_LON,
):
    """Create and save a map for the standalone main.py example."""
    map_view, results = build_accommodation_map(user_lat, user_lon)
    map_view.save("accommodation_map.html")
    return results
