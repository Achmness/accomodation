import "./PropertyCard.css";
import { Link } from "react-router-dom";
import { formatPrice } from "../utils/app.js";
import SuitabilityBadge from "../components/property/SuitabilityBadge.jsx";

function PropertyCard({ property }) {
  const location = [property.address, property.city].filter(Boolean).join(", ");

  return (
    <Link className="card" to={`/properties/${property.id}`}>
      <div className={`card-img g${property.id % 4}`}>
        {property.image ? (
          <img className="property-photo-media" src={property.image} alt="" />
        ) : (
          <div className="property-photo-placeholder" aria-hidden="true">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M4 14.5 16 5l12 9.5v13H19v-8h-6v8H4z" />
            </svg>
            <span>Photo coming soon</span>
          </div>
        )}
        {property.featured && <span className="tag">Featured</span>}
        <SuitabilityBadge
          suitability={property.suitability}
          className="card-suitability"
        />
      </div>
      <div className="card-row">
        <h3>{property.name}</h3>
        <span className="card-price">
          <strong>{formatPrice(property.price)}</strong>
          <small>per month</small>
        </span>
      </div>
      <p className="card-location">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 22s8-7.2 8-13a8 8 0 1 0-16 0c0 5.8 8 13 8 13Zm0-10.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5Z" />
        </svg>
        <span>{location}</span>
      </p>
    </Link>
  );
}

export default PropertyCard;
