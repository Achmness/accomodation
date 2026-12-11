import "./HomePage.css";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api.js";
import useLoad from "../hooks/useLoad.js";
import Notice from "../components/common/Notice.jsx";
import PropertyCard from "../components/property/PropertyCard.jsx";
import LocationMap from "../components/maps/LocationMap.jsx";
import PropertyPreviewCard from "../components/maps/PropertyPreviewCard.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import { TYPES } from "../utils/app.js";

function HomePage() {
  const [mapPreviewId, setMapPreviewId] = useState(null);
  const { data, error, loading } = useLoad(() => api("/api/home/"), []);
  if (loading) return <main className="page-loading">Loading MinglaRent…</main>;
  if (error)
    return (
      <main className="container">
        <Notice error>{error}</Notice>
      </main>
    );
  const { stats, featured, categories, markers } = data;
  const mapPreviewProperty =
    markers.find((property) => property.id === mapPreviewId) || null;
  const mapPreviewCard = mapPreviewProperty ? (
    <PropertyPreviewCard
      property={mapPreviewProperty}
      price={mapPreviewProperty.price}
      onClose={() => setMapPreviewId(null)}
      to={`/properties/${mapPreviewProperty.id}`}
      ctaLabel="View listing"
      variant="editorial"
    />
  ) : null;
  return (
    <>
      <section className="hero">
        <div className="hero-media" aria-hidden="true">
          <img src="/static/images/hero-22.jpg" alt="" />
        </div>
        <div className="container hero-copy">
          <h1>Discover a place to stay with more clarity</h1>
          <p>
            MinglaRent helps you understand what truly makes a place worth your
            attention, from its exact location on the map to its rooms, rent and
            neighbourhood.
          </p>
          <Link className="btn btn-accent" to="/properties">
            Explore properties
          </Link>
        </div>
      </section>
      <section className="categories" id="categories">
        <div className="container">
          <div className="cat-head">
            <div>
              <span className="eyebrow">Browse by category</span>
              <h2>
                Browse our
                <br />
                property categories
              </h2>
            </div>
          </div>
          <div className="cat-grid">
            {TYPES.map((type, index) => {
              const count = categories[type] || 0;
              return (
                <Link
                  key={type}
                  className={`cat cat--${index + 1}`}
                  to={`/properties?type=${encodeURIComponent(type)}`}
                >
                  <span>{type}</span>
                  <small>
                    {count} {count === 1 ? "listing" : "listings"}
                  </small>
                </Link>
              );
            })}
          </div>
        </div>
      </section>
      <section className="projects" id="properties">
        <div className="container">
          <div className="cat-head">
            <div>
              <span className="eyebrow">Featured properties</span>
              <h2>
                Ready to find
                <br />
                your next place?
              </h2>
            </div>
            <Link className="btn btn-accent" to="/properties">
              See more properties
            </Link>
          </div>
          <div className="card-grid">
            {featured.map((property) => (
              <PropertyCard key={property.id} property={property} />
            ))}
            {!featured.length && (
              <p className="empty">
                No listings yet. Owners can add one from their dashboard.
              </p>
            )}
          </div>
        </div>
      </section>
      <section className="insights" id="map">
        <div className="container insights-grid">
          <div>
            <h2>
              See exactly where
              <br />
              every place is.
            </h2>
            <ul className="insight-list">
              <li>
                <h3>Pinned by owners</h3>
                <p>
                  Each location is placed on the map by the people who manage
                  it.
                </p>
              </li>
              <li>
                <h3>Check the neighbourhood</h3>
                <p>Zoom in to see roads, schools and transport nearby.</p>
              </li>
              <li>
                <h3>Navigate in one tap</h3>
                <p>Open any listing and get directions from where you are.</p>
              </li>
            </ul>
          </div>
          <LocationMap
            points={markers}
            className="map-frame map-frame--folium"
            highlightedId={mapPreviewId}
            priceBadges
            zoomControlPosition="bottomright"
            preview={
              mapPreviewProperty
                ? { ...mapPreviewProperty, card: mapPreviewCard }
                : null
            }
            previewOpen={Boolean(mapPreviewProperty)}
            onMarkerClick={(property) => setMapPreviewId(property.id)}
          />
        </div>
      </section>
      <section className="values" id="values">
        <div className="container">
          <div className="values-head">
            <div>
              <span className="eyebrow">Our values</span>
              <h2>Why renters choose MinglaRent</h2>
            </div>
            <p className="values-intro">
              MinglaRent takes a different approach. We simplify the search by
              focusing on what is relevant, so you can decide with confidence.
            </p>
          </div>
          <div className="values-grid">
            <article className="vcard">
              <i className="shape" />
              <h3>Verified, not crowded</h3>
              <p>
                A smaller, considered selection beats an endless catalogue. Every
                listing is checked by its owner.
              </p>
            </article>
            <article className="vcard">
              <i className="shape shape--2" />
              <h3>Located, not guessed</h3>
              <p>
                Exact map pins mean no surprises about how far the place is from
                where you need to be.
              </p>
            </article>
            <article className="vcard">
              <i className="shape shape--3" />
              <h3>Transparent, not hidden</h3>
              <p>
                Live room availability and clear monthly prices, updated by the
                property team.
              </p>
            </article>
            <article className="vcard">
              <i className="shape shape--4" />
              <h3>Managed, not abandoned</h3>
              <p>
                Property managers answer inquiries and handle requests, so you are
                never left waiting.
              </p>
            </article>
          </div>
        </div>
      </section>
      <SiteFooter id="contact" />
    </>
  );
}

export default HomePage;
