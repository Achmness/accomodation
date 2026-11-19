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

function LocationMap({ points, className = "", highlightedId = null }) {
  const markers = (points || []).filter(
    (item) => item.lat != null && item.lng != null,
  );
  return (
    <div className={`location-map ${className}`}>
      <MapContainer center={[10.3157, 123.8854]} zoom={11} scrollWheelZoom>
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
              color: "#583714",
              fillColor: "#ffeb97",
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
