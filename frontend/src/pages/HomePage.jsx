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
  if (loading) return <main className="page-loading">Loading Staybnb…</main>;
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
            Staybnb helps you understand what truly makes a place worth your
            attention, from its exact location on the map to its rooms, rent and
            neighbourhood.
          </p>
          <Link className="btn btn-accent" to="/properties">
            Explore properties
          </Link>
        </div>
      </section>
      <section className="about" id="about">
        <div className="container about-grid">
          <div className="halves" aria-hidden="true">
            <div className="half" />
            <div className="half" />
          </div>
          <div>
            <span className="eyebrow">About Staybnb</span>
            <h2>
              Finding a place to live is rarely as simple as choosing between
              one address and another.
            </h2>
            <div className="stat-grid">
              <div className="stat">
                <small>Active listings across the city</small>
                <b>{stats.listings}</b>
              </div>
              <div className="stat stat--dark">
                <small>Rooms available to book right now</small>
                <b>{stats.available}</b>
              </div>
              <div className="stat">
                <small>Rooms listed in total</small>
                <b>{stats.rooms}</b>
              </div>
              <div className="stat">
                <small>Verified property owners</small>
                <b>{stats.owners}</b>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="projects" id="properties">
        <div className="container center">
          <span className="eyebrow">Featured properties</span>
          <h2>
            Ready to find
            <br />
            your next place?
          </h2>
        </div>
        <div className="container card-grid">
          {featured.map((property) => (
            <PropertyCard key={property.id} property={property} />
          ))}
          {!featured.length && (
            <p className="empty">
              No listings yet. Owners can add one from their dashboard.
            </p>
          )}
        </div>
        <div className="center">
          <Link className="btn btn-accent" to="/properties">
            See more properties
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
            <Link className="btn btn-accent" to="/properties">
              View all
            </Link>
          </div>
          <div className="cat-grid">
            {TYPES.map((type, index) => (
              <Link
                key={type}
                className={`cat cat--${index + 1}`}
                to={`/properties?type=${encodeURIComponent(type)}`}
              >
                <span>{type}</span>
                <small>{categories[type] || 0} listings</small>
              </Link>
            ))}
          </div>
        </div>
      </section>
      <section className="showcase">
        <div className="container center">
          <h2>
            Not just a listing site,
            <br />
            we see the value in places
          </h2>
        </div>
        <div className="slices" aria-hidden="true">
          <div />
          <div />
          <div />
          <div />
        </div>
        <p className="center caption">
          A curated selection that makes your search more meaningful.
        </p>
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
        <div className="container values-grid">
          <div className="values-intro">
            <span className="eyebrow">Our values</span>
            <p>
              Staybnb takes a different approach. We simplify the search by
              focusing on what is relevant, so you can decide with confidence.
            </p>
          </div>
          <div className="values-title">
            <h2>
              Your next move,
              <br />
              guided by a stronger strategy
            </h2>
          </div>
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
          <div className="vpattern" aria-hidden="true" />
        </div>
      </section>
      <section className="cta" id="contact">
        <div className="cta-media" />
        <div className="cta-panel">
          <h2>
            Staybnb helps you search with more focus and move with more
            confidence.
          </h2>
          <p>
            Looking for a room, or have a property to list? Create an account
            and we'll take it from there.
          </p>
          <div className="cta-actions">
            <Link className="btn btn-accent" to="/register">
              Speak with an advisor
            </Link>
            <a className="btn btn-ghost" href="mailto:help@staybnb.example">
              help@staybnb.example
            </a>
          </div>
        </div>
      </section>
      <SiteFooter />
    </>
  );
}

export default HomePage;
