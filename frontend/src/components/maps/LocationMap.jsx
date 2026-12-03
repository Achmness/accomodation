import "./LocationMap.css";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { divIcon } from "leaflet";
import {
  CircleMarker,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  ZoomControl,
  useMap,
} from "react-leaflet";
import { formatPrice } from "../../utils/app.js";

const MINGLANILLA_CENTER = [10.247, 123.8];

function isServiceAreaPoint(item) {
  return (
    item.lat != null &&
    item.lng != null &&
    String(item.city || "").trim().toLowerCase() === "minglanilla" &&
    Number(item.lat) >= 10.16 &&
    Number(item.lat) <= 10.32 &&
    Number(item.lng) >= 123.66 &&
    Number(item.lng) <= 123.84
  );
}

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}

function MapResizer({ invalidateKey }) {
  const map = useMap();

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => map.invalidateSize());
    return () => window.cancelAnimationFrame(frame);
  }, [map, invalidateKey]);

  useEffect(() => {
    const container = map.getContainer();
    if (!("ResizeObserver" in window)) return undefined;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);

  return null;
}

function PreviewAnchor({ point, preferAbove = false, children }) {
  const map = useMap();
  const [position, setPosition] = useState(null);
  const [below, setBelow] = useState(false);

  useEffect(() => {
    const update = () => {
      const next = map.latLngToContainerPoint([point.lat, point.lng]);
      const size = map.getSize();
      const half = Math.min(170, Math.max(0, size.x / 2 - 12));
      setBelow(!preferAbove && next.y < 210);
      setPosition({
        x: Math.min(Math.max(next.x, half), Math.max(half, size.x - half)),
        y: next.y,
      });
    };
    update();
    map.on("move zoom resize", update);
    return () => map.off("move zoom resize", update);
  }, [map, point.lat, point.lng, preferAbove]);

  if (!position) return null;
  return (
    <div
      className={`property-map-preview-anchor${below ? " is-below" : ""}`}
      style={{ left: position.x, top: position.y }}
    >
      {children}
    </div>
  );
}

function PriceMarker({ point, onSelect }) {
  const icon = useMemo(
    () =>
      divIcon({
        className: "property-price-icon",
        html: `<span class="property-price-marker"><span class="property-price-pill">${escapeHtml(
          formatPrice(point.price),
        )}</span><span class="property-price-pin" aria-hidden="true"></span></span>`,
        iconSize: [180, 58],
        iconAnchor: [90, 58],
      }),
    [point.price],
  );

  return (
    <Marker
      position={[point.lat, point.lng]}
      icon={icon}
      eventHandlers={onSelect ? { click: () => onSelect(point) } : undefined}
    />
  );
}

function LocationMap({
  points,
  className = "",
  highlightedId = null,
  center,
  zoom = 14,
  zoomControlPosition = "topleft",
  invalidateKey,
  priceBadges = false,
  preview = null,
  previewOpen = true,
  previewPlacement = "auto",
  onMarkerClick,
}) {
  const markers = (points || []).filter(isServiceAreaPoint);
  const previewPoint =
    preview && previewOpen && preview.card && isServiceAreaPoint(preview)
      ? preview
      : null;

  return (
    <div className={`location-map ${className}`}>
      <MapContainer
        center={center || MINGLANILLA_CENTER}
        zoom={zoom}
        scrollWheelZoom
        zoomControl={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <ZoomControl position={zoomControlPosition} />
        <MapResizer invalidateKey={invalidateKey} />
        {markers.map((point) =>
          priceBadges ? (
            <PriceMarker
              key={point.id}
              point={point}
              onSelect={onMarkerClick}
            />
          ) : (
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
          ),
        )}
        {previewPoint && (
          <PreviewAnchor
            point={previewPoint}
            preferAbove={previewPlacement === "above"}
          >
            {previewPoint.card}
          </PreviewAnchor>
        )}
      </MapContainer>
    </div>
  );
}

export default LocationMap;
