import "./LocationPicker.css";
import {
  CircleMarker,
  MapContainer,
  TileLayer,
  useMapEvents,
} from "react-leaflet";

function MapClickPicker({ onPick }) {
  useMapEvents({
    click(event) {
      onPick(event.latlng.lat, event.latlng.lng);
    },
  });
  return null;
}

function LocationPicker({ lat, lng, onPick }) {
  const hasPin =
    lat !== "" &&
    lng !== "" &&
    lat != null &&
    lng != null &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng));
  const center = hasPin ? [Number(lat), Number(lng)] : [10.3157, 123.8854];
  return (
    <div className="pin-picker">
      <MapContainer
        key={center.join(",")}
        center={center}
        zoom={hasPin ? 15 : 11}
        scrollWheelZoom
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapClickPicker onPick={onPick} />
        {hasPin && (
          <CircleMarker
            center={center}
            radius={9}
            pathOptions={{
              color: "#583714",
              fillColor: "#ffeb97",
              fillOpacity: 1,
            }}
          />
        )}
      </MapContainer>
      <small>
        Click the map to place or move the property pin. You can also enter
        coordinates above.
      </small>
    </div>
  );
}

export default LocationPicker;
