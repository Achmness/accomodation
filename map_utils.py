
# map_utils.py

import folium
import requests

OSRM_URL = "https://router.project-osrm.org/route/v1/driving"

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


def create_accommodation_map(user_lat, user_lon):
    """Create a map with the user, accommodations, and road routes."""

    map_view = folium.Map(
        location=[user_lat, user_lon],
        zoom_start=13,
        tiles="OpenStreetMap",
    )

    # User's starting location
    folium.Marker(
        [user_lat, user_lon],
        popup="Your location",
        tooltip="Your location",
        icon=folium.Icon(color="blue", icon="user"),
    ).add_to(map_view)

    results = []

    for place in ACCOMMODATIONS:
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
                f"<b>{place['name']}</b><br>"
                f"Address: {place['address']}<br>"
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
                f"<b>{place['name']}</b><br>"
                f"Address: {place['address']}<br>"
                f"Monthly price: ₱{place['price']:,}<br>"
                "Road route currently unavailable."
            )

        folium.Marker(
            [place["lat"], place["lon"]],
            popup=folium.Popup(popup, max_width=300),
            tooltip=place["name"],
            icon=folium.Icon(color="green", icon="home"),
        ).add_to(map_view)

    # Save the map as an HTML file
    map_view.save("accommodation_map.html")

    # Closest by road distance first
    results.sort(key=lambda item: item["distance_km"])

    return results
