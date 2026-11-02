
from map_utils import create_accommodation_map

# Sample starting location
# Replace these with the user's actual coordinates.
user_lat = 10.3157
user_lon = 123.8854

results = create_accommodation_map(user_lat, user_lon)

print("\nAccommodation distances:")

for place in results:
    print(
        f"{place['name']}: "
        f"{place['distance_km']:.2f} km, "
        f"{place['duration_min']:.0f} minutes"
    )

print("\nMap saved as accommodation_map.html")
