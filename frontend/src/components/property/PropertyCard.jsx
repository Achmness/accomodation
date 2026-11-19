import "./PropertyCard.css";
import { Link } from "react-router-dom";
import { formatPrice } from "../../utils/app.js";

function PropertyCard({ property }) {
  return (
    <Link className="card" to={`/properties/${property.id}`}>
      <div
        className={`card-img g${property.id % 4}`}
        style={
          property.image
            ? { backgroundImage: `url("${property.image}")` }
            : undefined
        }
      >
        {property.featured && <span className="tag">Featured</span>}
      </div>
      <div className="card-row">
        <h3>{property.name}</h3>
        <span>{formatPrice(property.price)}</span>
      </div>
      <p>{[property.address, property.city].filter(Boolean).join(", ")}</p>
    </Link>
  );
}

export default PropertyCard;
