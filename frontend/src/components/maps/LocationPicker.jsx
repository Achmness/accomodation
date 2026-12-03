import "./LocationPicker.css";
import {
  CircleMarker,
  MapContainer,
  Polygon,
  TileLayer,
  useMapEvents,
} from "react-leaflet";
import {
  clampToMinglanilla,
  MINGLANILLA_CENTER,
  MINGLANILLA_CLAMP_MESSAGE,
  MINGLANILLA_POLYGON,
} from "../../utils/location.js";

function MapClickPicker({ onPick, onClamp }) {
  useMapEvents({
    click(event) {
      const clamped = clampToMinglanilla(
        event.latlng.lat,
        event.latlng.lng,
      );
      onPick(clamped.lat, clamped.lng);
      onClamp?.(clamped.wasClamped);
    },
  });
  return null;
}

function LocationPicker({ lat, lng, onPick, onClamp, notice = "" }) {
  const hasPin =
    lat !== "" &&
    lng !== "" &&
    lat != null &&
    lng != null &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng));
  const center = hasPin ? [Number(lat), Number(lng)] : MINGLANILLA_CENTER;
  return (
    <div className="pin-picker">
      <MapContainer
        key={center.join(",")}
        center={center}
        zoom={hasPin ? 15 : 13}
        scrollWheelZoom
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Polygon
          positions={MINGLANILLA_POLYGON}
          pathOptions={{
            color: "#8B6238",
            weight: 2,
            opacity: 0.8,
            fillColor: "#EAD9BC",
            fillOpacity: 0.12,
          }}
        />
        <MapClickPicker onPick={onPick} onClamp={onClamp} />
        {hasPin && (
          <CircleMarker
            center={center}
            radius={9}
            pathOptions={{
              color: "#3B2415",
              fillColor: "#EDE2D3",
              fillOpacity: 1,
            }}
          />
        )}
      </MapContainer>
      {notice && (
        <p className="pin-picker-notice" role="status">
          {notice}
        </p>
      )}
      <small>
        Click the map to place or move the property pin. Pins outside
        Minglanilla snap back inside. You can also enter coordinates above.
        Property pins must remain within Minglanilla, Cebu.
      </small>
    </div>
  );
}

export default LocationPicker;
