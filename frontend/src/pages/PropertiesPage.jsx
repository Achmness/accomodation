import "./PropertiesPage.css";
import { Link, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { api } from "../services/api.js";
import useLoad from "../hooks/useLoad.js";
import Notice from "../components/common/Notice.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import LocationMap from "../components/maps/LocationMap.jsx";
import { formatPrice } from "../utils/app.js";

function BrowsePage() {
  const [params, setParams] = useSearchParams();
  const [hoveredPropertyId, setHoveredPropertyId] = useState(null);
  const query = params.toString();
  const { data, error, loading } = useLoad(
    () => api(`/api/properties/${query ? `?${query}` : ""}`),
    [query],
  );
  if (error)
    return (
      <main className="browse">
        <div className="browse-container">
          <Notice error>{error}</Notice>
          <Link to="/">Return home</Link>
        </div>
        <SiteFooter />
      </main>
    );
  return (
    <>
      <section className="browse">
        <div className="browse-container">
          {error && <Notice error>{error}</Notice>}
          {loading ? (
            <p className="empty browse-empty">Finding properties…</p>
          ) : (
            <div className="browse-results">
              <div className="browse-list" aria-label="Property results">
                {data.results.map((property) => (
                  <article
                    className="property-result"
                    key={property.id}
                    onMouseEnter={() => setHoveredPropertyId(property.id)}
                    onMouseLeave={() => setHoveredPropertyId(null)}
                  >
                    <Link
                      className={`property-result-image card-img g${property.id % 4}`}
                      to={`/properties/${property.id}`}
                      aria-label={`View ${property.name}`}
                    >
                      {property.image && (
                        <img
                          className="property-photo-media"
                          src={property.image}
                          alt=""
                        />
                      )}
                      {property.featured && (
                        <span className="tag">Featured</span>
                      )}
                    </Link>
                    <div className="property-result-content">
                      <div className="property-result-title">
                        <div>
                          <span className="property-type">{property.type}</span>
                          <h2>
                            <Link to={`/properties/${property.id}`}>
                              {property.name}
                            </Link>
                          </h2>
                        </div>
                        <p className="property-price">
                          {formatPrice(property.price)}
                          <small>/ month</small>
                        </p>
                      </div>
                      <p className="property-location">
                        {[property.address, property.city]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                      <p className="property-description">
                        {property.description ||
                          "Contact the property team for more details."}
                      </p>
                      <p className="property-availability">
                        <strong>{property.available}</strong> of{" "}
                        {property.rooms} rooms available
                      </p>
                      <Link
                        className="btn btn-line btn-sm"
                        to={`/properties/${property.id}`}
                      >
                        View property
                      </Link>
                    </div>
                  </article>
                ))}
                {!data.results.length && (
                  <p className="empty browse-empty">
                    No properties match those filters. Try changing your search.
                  </p>
                )}
              </div>
              <aside
                className="browse-map-panel"
                aria-label="Map of properties"
              >
                <LocationMap
                  points={data.results}
                  className="browse-map"
                  highlightedId={hoveredPropertyId}
                />
              </aside>
            </div>
          )}
        </div>
      </section>
      <SiteFooter />
    </>
  );
}

export default BrowsePage;
