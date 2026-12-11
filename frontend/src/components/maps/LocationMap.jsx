import "./LocationMap.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { divIcon } from "leaflet";
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  Popup,
  TileLayer,
  ZoomControl,
  useMap,
} from "react-leaflet";
import { formatPrice } from "../../utils/app.js";
import { MINGLANILLA_POLYGON } from "../../utils/location.js";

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

function MapRef({ mapRef }) {
  const map = useMap();

  useEffect(() => {
    if (!mapRef) return undefined;
    mapRef.current = map;
    return () => {
      if (mapRef.current === map) mapRef.current = null;
    };
  }, [map, mapRef]);

  return null;
}

function hasCoordinates(item) {
  return (
    item.lat != null &&
    item.lng != null &&
    Number.isFinite(Number(item.lat)) &&
    Number.isFinite(Number(item.lng))
  );
}

function PreviewAnchor({ point, children }) {
  const map = useMap();
  const anchorRef = useRef(null);
  const [position, setPosition] = useState(null);

  useEffect(() => {
    const update = () => {
      const next = map.latLngToContainerPoint([point.lat, point.lng]);
      const size = map.getSize();
      const card = anchorRef.current;
      const width = Math.min(card?.offsetWidth || 340, Math.max(0, size.x - 16));
      const height = card?.offsetHeight || 160;
      const halfWidth = width / 2;
      const aboveTop = next.y - height - 12;
      const belowTop = next.y + 12;
      const canPlaceAbove = aboveTop >= 8;
      const canPlaceBelow = belowTop + height <= size.y - 8;
      const placeBelow =
        !canPlaceAbove &&
        (canPlaceBelow || size.y - next.y > next.y);
      const maxTop = Math.max(8, size.y - height - 8);
      setPosition({
        x: Math.min(
          Math.max(next.x, halfWidth + 8),
          Math.max(halfWidth + 8, size.x - halfWidth - 8),
        ),
        y: Math.min(
          Math.max(placeBelow ? belowTop : aboveTop, 8),
          maxTop,
        ),
      });
    };
    update();
    map.on("move zoom resize", update);
    let observer;
    if (anchorRef.current && "ResizeObserver" in window) {
      observer = new ResizeObserver(update);
      observer.observe(anchorRef.current);
    }
    return () => {
      map.off("move zoom resize", update);
      observer?.disconnect();
    };
  }, [map, point.lat, point.lng]);

  return (
    <div
      ref={anchorRef}
      className="property-map-preview-anchor"
      style={{
        left: position?.x ?? 0,
        top: position?.y ?? 0,
        visibility: position ? "visible" : "hidden",
      }}
    >
      {children}
    </div>
  );
}

function PriceMarker({ point, onSelect, highlighted = false }) {
  const icon = useMemo(
    () =>
      divIcon({
        className: `property-price-icon${highlighted ? " is-highlighted" : ""}`,
        html: `<span class="property-price-marker"><span class="property-price-pill${
          highlighted ? " is-highlighted" : ""
        }">${escapeHtml(
          formatPrice(point.price),
        )}</span><span class="property-price-pin" aria-hidden="true"></span></span>`,
        iconSize: [180, 58],
        iconAnchor: [90, 58],
      }),
    [point.price, highlighted],
  );

  return (
    <Marker
      position={[point.lat, point.lng]}
      icon={icon}
      zIndexOffset={highlighted ? 1000 : 0}
      eventHandlers={onSelect ? { click: () => onSelect(point) } : undefined}
    />
  );
}

function AdminStatusMarker({ point, onSelect, highlighted = false }) {
  const icon = useMemo(() => {
    const state =
      point.status !== "active" || Number(point.available ?? 1) <= 0
        ? "inactive"
        : "active";
    return divIcon({
      className: "atlas-location-icon",
      html: `<span class="atlas-location-pin atlas-location-pin--${state}${
        highlighted ? " is-highlighted" : ""
      }" aria-hidden="true"><span></span></span>`,
      iconSize: [32, 40],
      iconAnchor: [16, 38],
    });
  }, [point.lat, point.lng, point.status, point.available, highlighted]);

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
  onMarkerClick,
  showAllPoints = false,
  adminStatusPins = false,
  showServiceBoundary = false,
  mapRef,
}) {
  const markers = (points || []).filter(
    showAllPoints ? hasCoordinates : isServiceAreaPoint,
  );
  const previewPoint =
    preview &&
    previewOpen &&
    preview.card &&
    hasCoordinates(preview) &&
    (showAllPoints || isServiceAreaPoint(preview))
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
        <MapRef mapRef={mapRef} />
        {showServiceBoundary && (
          <Polygon
            positions={MINGLANILLA_POLYGON}
            pathOptions={{
              color: "#B0683B",
              weight: 2,
              opacity: 0.75,
              fillColor: "#B0683B",
              fillOpacity: 0.035,
              dashArray: "6 6",
            }}
            interactive={false}
          />
        )}
        {markers.map((point) =>
          adminStatusPins ? (
            <AdminStatusMarker
              key={point.id}
              point={point}
              onSelect={onMarkerClick}
              highlighted={point.id === highlightedId}
            />
          ) : priceBadges ? (
            <PriceMarker
              key={point.id}
              point={point}
              onSelect={onMarkerClick}
              highlighted={point.id === highlightedId}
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
          <PreviewAnchor point={previewPoint}>{previewPoint.card}</PreviewAnchor>
        )}
      </MapContainer>
    </div>
  );
}

export default LocationMap;
