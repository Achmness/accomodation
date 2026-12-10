import "./PropertiesPage.css";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useRef, useState } from "react";
import { api } from "../services/api.js";
import useLoad from "../hooks/useLoad.js";
import Notice from "../components/common/Notice.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import LocationMap from "../components/maps/LocationMap.jsx";
import PropertyPreviewCard from "../components/maps/PropertyPreviewCard.jsx";
import GalleryModal from "../components/property/GalleryModal.jsx";
import RoomComparisonModal from "../components/comparison/RoomComparisonModal.jsx";
import { formatPrice } from "../utils/app.js";
import { recordRecentlyViewed } from "../utils/stays.js";
import SuitabilityBadge from "../components/property/SuitabilityBadge.jsx";
import PreferencePanel from "../components/property/PreferencePanel.jsx";
import useComparison from "../hooks/useComparison.js";

function BrowsePage({ user }) {
  const navigate = useNavigate();
  const { count: existingRoomComparisonCount } = useComparison();
  const [params, setParams] = useSearchParams();
  const [hoveredPropertyId, setHoveredPropertyId] = useState(null);
  const [mapPreviewId, setMapPreviewId] = useState(null);
  const [activeProperty, setActiveProperty] = useState(null);
  const [modalTab, setModalTab] = useState("Photos");
  const [openingPropertyId, setOpeningPropertyId] = useState(null);
  const [modalError, setModalError] = useState("");
  const [comparisonNotice, setComparisonNotice] = useState("");
  const [comparedProperties, setComparedProperties] = useState([]);
  const [comparisonModalOpen, setComparisonModalOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(() => params.get("preferences") === "1");
  const [preferenceVersion, setPreferenceVersion] = useState(0);
  const openingRequest = useRef(0);
  const query = params.toString();
  const { data, error, loading } = useLoad(
    () => api(`/api/properties/${query ? `?${query}` : ""}`),
    [query, preferenceVersion],
  );
  const openProperty = async (property, tab = "Photos") => {
    const requestId = ++openingRequest.current;
    recordRecentlyViewed(property.id);
    setOpeningPropertyId(property.id);
    setModalTab(tab);
    setModalError("");
    try {
      const detail = await api(`/api/properties/${property.id}/`);
      if (requestId === openingRequest.current) setActiveProperty(detail.property);
    } catch (openError) {
      if (requestId === openingRequest.current) setModalError(openError.message);
    } finally {
      if (requestId === openingRequest.current) setOpeningPropertyId(null);
    }
  };
  const requestRoom = (room) => {
    if (!activeProperty || (activeProperty.type === "House" ? activeProperty.available < 1 : !room || room.status !== "available")) return;
    const propertyId = activeProperty.id;
    setActiveProperty(null);
    const search = activeProperty.type === "House" ? "" : `?room=${room.id}`;
    navigate(`/properties/${propertyId}${search}`);
    window.requestAnimationFrame(() => window.scrollTo(0, 0));
  };
  const togglePropertyComparison = (property) => {
    const alreadySelected = comparedProperties.some(
      (item) => item.id === property.id,
    );
    if (alreadySelected) {
      setComparedProperties((current) =>
        current.filter((item) => item.id !== property.id),
      );
      setComparisonNotice("");
      return;
    }
    if (comparedProperties.length >= 3) {
      setComparisonNotice(
        "You can compare up to 3 listings. Remove a selected listing before adding another.",
      );
      return;
    }
    setComparedProperties((current) => [...current, property]);
    setComparisonNotice("");
  };
  const previewProperty = mapPreviewId == null
    ? null
    : (data?.results || []).find((property) => property.id === mapPreviewId) || null;
  const previewAvailable = Boolean(
    previewProperty
      && previewProperty.status === "active"
      && previewProperty.available > 0,
  );
  const mapPreviewCard = previewProperty ? (
    <PropertyPreviewCard
      property={previewProperty}
      price={previewProperty.price}
      available={previewAvailable}
      onClose={() => setMapPreviewId(null)}
      to={`/properties/${previewProperty.id}`}
      ctaLabel="View property"
      ctaAriaLabel={`View property details for ${previewProperty.name}`}
      onCta={() => recordRecentlyViewed(previewProperty.id)}
    />
  ) : null;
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
      <section className={`browse${comparedProperties.length >= 2 ? " has-comparison" : ""}`}>
        <div className="browse-container">
          {error && <Notice error>{error}</Notice>}
          {modalError && <Notice error>{modalError}</Notice>}
          {loading ? (
            <p className="empty browse-empty">Finding properties…</p>
          ) : (
            <>
              {user?.role === "seeker" && (
                <section className={`browse-preferences${preferencesOpen ? " is-open" : ""}`}>
                  <button
                    type="button"
                    className="browse-preferences-toggle"
                    aria-expanded={preferencesOpen}
                    onClick={() => setPreferencesOpen((open) => !open)}
                  >
                    <span>
                      <span className="eyebrow">Personal matching</span>
                      <strong>My Preferences</strong>
                    </span>
                    <span aria-hidden="true">{preferencesOpen ? "−" : "+"}</span>
                  </button>
                  {preferencesOpen && (
                    <PreferencePanel onChanged={() => setPreferenceVersion((version) => version + 1)} />
                  )}
                </section>
              )}
              <div className="browse-results">
              {comparisonNotice && (
                <p className="compare-limit-notice" role="status">
                  {comparisonNotice}
                </p>
              )}
              <div className="browse-list" aria-label="Property results">
                {data.results.map((property) => {
                  const isOpening = openingPropertyId === property.id;
                  const compareable = Number(property.rooms) > 0;
                  const location =
                    [property.address, property.city]
                      .filter(Boolean)
                      .join(", ") || "Location not listed";
                  const roomTypes = property.room_types || [];
                  const roomLabel = roomTypes.length
                    ? `${roomTypes.slice(0, 2).join(" · ")}${
                        roomTypes.length > 2
                          ? ` +${roomTypes.length - 2} more`
                          : ""
                      }`
                    : "Room details not listed";
                  const amenities = String(property.facilities || "")
                    .split(/\r?\n/)
                    .map((item) => item.trim())
                    .filter(Boolean);
                  const amenityLabel = amenities.length
                    ? `${amenities.slice(0, 3).join(" · ")}${
                        amenities.length > 3
                          ? ` +${amenities.length - 3} more`
                          : ""
                      }`
                    : "Amenities not listed";
                  const rating = property.rating;
                  const reviewCount = property.review_count || 0;
                  const availability = property.rooms
                    ? `${property.available} of ${property.rooms} ${
                        property.rooms === 1 ? "room" : "rooms"
                      } available`
                    : "No rooms listed";
                  return (
                    <article
                      className={`property-result${
                        hoveredPropertyId === property.id ||
                        mapPreviewId === property.id
                          ? " is-highlighted"
                          : ""
                      }`}
                      key={property.id}
                      onMouseEnter={() => setHoveredPropertyId(property.id)}
                      onMouseLeave={() => setHoveredPropertyId(null)}
                    >
                      <button
                        type="button"
                        className={`property-result-image card-img g${property.id % 4}`}
                        onClick={() => openProperty(property, "Photos")}
                        disabled={isOpening}
                        aria-label={`Open photos for ${property.name}`}
                      >
                        {property.image ? (
                          <img
                            className="property-photo-media"
                            src={property.image}
                            alt={`Photo of ${property.name}`}
                          />
                        ) : (
                          <span className="property-result-image-empty">
                            Photo coming soon
                          </span>
                        )}
                        {property.featured && (
                          <span className="tag">Featured</span>
                        )}
                      </button>
                      <div className="property-result-content">
                        <button
                          type="button"
                          className="property-result-type"
                          onClick={() => openProperty(property, "Info")}
                          disabled={isOpening}
                          aria-label={`${property.type}: open information for ${property.name}`}
                        >
                          {property.type}
                        </button>
                        <h2 className="property-result-title">
                          <button
                            type="button"
                            className="property-result-name"
                            onClick={() => openProperty(property, "Info")}
                            disabled={isOpening}
                            aria-label={`${property.name}: open property information`}
                          >
                            {property.name}
                          </button>
                        </h2>
                        <button
                          type="button"
                          className="property-result-rating"
                          onClick={() => openProperty(property, "Reviews")}
                          disabled={isOpening}
                          aria-label={
                            rating == null
                              ? `No ratings yet for ${property.name}`
                              : `${Number(rating).toFixed(1)} out of 10 from ${reviewCount} ${
                                  reviewCount === 1 ? "review" : "reviews"
                                } for ${property.name}`
                          }
                        >
                          {rating == null ? (
                            <span className="property-result-rating-empty">
                              No ratings yet
                            </span>
                          ) : (
                            <>
                              <span
                                className="property-result-star"
                                aria-hidden="true"
                              >
                                ★
                              </span>
                              <strong>{Number(rating).toFixed(1)}/10</strong>
                              <span>
                                ({reviewCount}{" "}
                                {reviewCount === 1 ? "review" : "reviews"})
                              </span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          className="property-result-meta property-result-location"
                          onClick={() => openProperty(property, "Info")}
                          disabled={isOpening}
                          aria-label={`${location}: open property information`}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 22s8-7.2 8-13a8 8 0 1 0-16 0c0 5.8 8 13 8 13Zm0-10.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5Z" />
                          </svg>
                          <span>{location}</span>
                        </button>
                        <button
                          type="button"
                          className="property-result-meta property-result-room"
                          onClick={() => openProperty(property, "Info")}
                          disabled={isOpening}
                          aria-label={`Room type: ${roomLabel}: open property information`}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M3 18v-5h18v5h-2v2h-2v-2H7v2H5v-2H3Zm2-7V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4H5Zm2 0h4V9H7v2Zm6 0h4V9h-4v2Z" />
                          </svg>
                          <span className="property-result-meta-label">
                            Room type
                          </span>
                          <span>{roomLabel}</span>
                        </button>
                        <button
                          type="button"
                          className="property-result-meta property-result-amenities"
                          onClick={() => openProperty(property, "Info")}
                          disabled={isOpening}
                          aria-label={`Amenities: ${amenityLabel}: open property information`}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.7 7.7-5.4 5.4a1 1 0 0 1-1.4 0l-2.6-2.6 1.4-1.4 1.9 1.9 4.7-4.7 1.4 1.4Z" />
                          </svg>
                          <span className="property-result-meta-label">
                            Amenities
                          </span>
                          <span>{amenityLabel}</span>
                        </button>
                        {compareable && (
                          <button
                            type="button"
                            className={`btn btn-line btn-sm property-result-compare-select${comparedProperties.some((item) => item.id === property.id) ? " is-selected" : ""}`}
                            onClick={() => togglePropertyComparison(property)}
                            aria-pressed={comparedProperties.some(
                              (item) => item.id === property.id,
                            )}
                            aria-label={
                              comparedProperties.some((item) => item.id === property.id)
                                ? `Remove ${property.name} from comparison`
                                : `Compare ${property.name}`
                            }
                          >
                            {comparedProperties.some((item) => item.id === property.id)
                              ? "✓ Selected"
                              : "Compare"}
                          </button>
                        )}
                      </div>
                      <div className="property-result-pricing">
                        <button
                          type="button"
                          className="property-result-price"
                          onClick={() => openProperty(property, "Prices")}
                          disabled={isOpening}
                          aria-label={`${formatPrice(property.price)} per month: open prices for ${property.name}`}
                        >
                          <strong>{formatPrice(property.price)}</strong>
                          <small>per month</small>
                        </button>
                        <p className="property-result-availability">
                          {availability}
                        </p>
                        <SuitabilityBadge
                          suitability={property.suitability}
                          className="property-result-match"
                        />
                      </div>
                    </article>
                  );
                })}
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
                  highlightedId={hoveredPropertyId ?? mapPreviewId}
                  priceBadges
                  zoomControlPosition="bottomright"
                  preview={previewProperty ? { ...previewProperty, card: mapPreviewCard } : null}
                  previewOpen={Boolean(previewProperty)}
                  onMarkerClick={(property) => setMapPreviewId(property.id)}
                />
              </aside>
              </div>
            </>
          )}
        </div>
      </section>
      {comparedProperties.length >= 2 && (
        <aside
          className={`property-compare-bar${existingRoomComparisonCount ? " has-room-comparison" : ""}`}
          aria-label="Listing comparison"
        >
          <strong>{comparedProperties.length} listings selected</strong>
          <div>
            <button
              type="button"
              className="btn btn-line btn-sm"
              onClick={() => {
                setComparedProperties([]);
                setComparisonNotice("");
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => setComparisonModalOpen(true)}
            >
              Compare ({comparedProperties.length})
            </button>
          </div>
        </aside>
      )}
      {comparisonModalOpen && (
        <RoomComparisonModal
          properties={comparedProperties}
          onClose={() => setComparisonModalOpen(false)}
        />
      )}
      {activeProperty && (
        <GalleryModal
          key={`${activeProperty.id}-${modalTab}`}
          property={activeProperty}
          user={user}
          startTab={modalTab}
          onClose={() => setActiveProperty(null)}
          onRequestRoom={requestRoom}
        />
      )}
      <SiteFooter />
    </>
  );
}

export default BrowsePage;
