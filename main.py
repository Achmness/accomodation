
from map_utils import create_accommodation_map

results = create_accommodation_map()

print("\nAccommodation distances:")

for place in results:
    print(
        f"{place['name']}: "
        f"{place['distance_km']:.2f} km, "
        f"{place['duration_min']:.0f} minutes"
    )

print("\nMap saved as accommodation_map.html")
