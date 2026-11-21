import "./LocationMap.css";
import { Link } from "react-router-dom";
import {
  CircleMarker,
  MapContainer,
  Popup,
  TileLayer,
  useMapEvents,
} from "react-leaflet";
import { formatPrice } from "../../utils/app.js";

const MINGLANILLA_CENTER = [10.268, 123.79];

function LocationMap({ points, className = "", highlightedId = null }) {
  const markers = (points || []).filter(
    (item) =>
      item.lat != null &&
      item.lng != null &&
      String(item.city || "").trim().toLowerCase() === "minglanilla" &&
      Number(item.lat) >= 10.16 &&
      Number(item.lat) <= 10.32 &&
      Number(item.lng) >= 123.66 &&
      Number(item.lng) <= 123.84,
  );
  return (
    <div className={`location-map ${className}`}>
      <MapContainer center={MINGLANILLA_CENTER} zoom={12} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {markers.map((point) => (
          <CircleMarker
            key={point.id}
            center={[point.lat, point.lng]}
            radius={point.id === highlightedId ? 11 : 8}
            pathOptions={{
              className: `property-map-marker${point.id === highlightedId ? " is-highlighted" : ""}`,
              color: "#3B2415",
              fillColor: "#EDE2D3",
              fillOpacity: 1,
            }}
          >
            <Popup>
              <Link to={`/properties/${point.id}`}>
                <strong>{point.name}</strong>
                <br />
                {formatPrice(point.price)} / month
              </Link>
            </Popup>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}

export default LocationMap;
