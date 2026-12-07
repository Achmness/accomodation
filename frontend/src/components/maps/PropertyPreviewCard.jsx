import "./PropertyPreviewCard.css";
import { Link } from "react-router-dom";
import { formatPrice } from "../../utils/app.js";
import SuitabilityBadge from "../property/SuitabilityBadge.jsx";

function coverImageFor(property) {
  const images = property.images || [];
  const cover = images.find((image) => image.is_cover && !image.room_id)
    || images.find((image) => !image.room_id)
    || images[0];
  return cover?.url || property.image || "";
}

function PropertyPreviewCard({
  property,
  price,
  available,
  onClose,
  to = "",
  ctaLabel = "View property",
  onCta,
  ctaAriaLabel,
  variant = "standard",
}) {
  const coverImage = coverImageFor(property);
  const rate = price ?? property.price;
  const editorial = variant === "editorial";
  const canNavigate = Boolean(to);
  const canScroll = Boolean(available && onCta);
  const rateLabel = rate != null && Number(rate) > 0
    ? `From ${formatPrice(rate)} / month`
    : "Contact owner";
  const buttonClass = "btn btn-accent btn-sm";
  const locationLabel = editorial
    ? [
        property.barangay || property.address,
        property.city || "Minglanilla",
      ]
        .filter(Boolean)
        .join(", ")
    : [property.address, property.city].filter(Boolean).join(", ") || "Location not listed";
  return (
    <article
      className={`map-property-card${editorial ? " map-property-card--editorial" : ""}`}
      aria-label={`${property.name} summary`}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="map-property-card-close"
        onClick={onClose}
        aria-label="Hide property summary"
      >
        ×
      </button>
      <div className="map-property-card-media">
        {coverImage ? (
          <img src={coverImage} alt="" />
        ) : (
          <span className="map-property-card-placeholder" aria-hidden="true">
            ⌂
          </span>
        )}
      </div>
      <div className="map-property-card-body">
        <SuitabilityBadge
          suitability={property.suitability}
          className="map-property-card-suitability"
        />
        {editorial ? (
          <>
            <h3>{property.name}</h3>
            <span className="map-property-card-location">{locationLabel}</span>
            <strong className="map-property-card-price">{rateLabel}</strong>
            {canNavigate && (
              <Link
                className="map-property-card-link"
                to={to}
                onClick={onCta}
              >
                {ctaLabel}
              </Link>
            )}
          </>
        ) : (
          <>
            <span className="map-property-card-eyebrow">
              {[property.type, locationLabel].filter(Boolean).join(" · ")}
            </span>
            <h3>{property.name}</h3>
            <div className="map-property-card-meta">
              <span
                className={`map-property-card-status ${
                  available ? "is-available" : "is-unavailable"
                }`}
              >
                {available ? "Available" : "Unavailable"}
              </span>
              <strong>{rateLabel}</strong>
            </div>
            {canNavigate ? (
              <Link
                className={buttonClass}
                to={to}
                onClick={onCta}
                aria-label={ctaAriaLabel || ctaLabel}
              >
                {ctaLabel}
              </Link>
            ) : onCta ? (
              <button
                type="button"
                className={buttonClass}
                onClick={onCta}
                disabled={!canScroll}
                aria-label={ctaAriaLabel || ctaLabel}
              >
                {ctaLabel}
              </button>
            ) : null}
          </>
        )}
      </div>
    </article>
  );
}

export default PropertyPreviewCard;
