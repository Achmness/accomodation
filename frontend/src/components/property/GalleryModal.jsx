import "./GalleryModal.css";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../services/api.js";
import LocationMap from "../maps/LocationMap.jsx";
import { formatPrice } from "../../utils/app.js";
import {
  isFavorite,
  setFavorite,
} from "../../utils/stays.js";
import { floorLabel, crTypeLabel, genderPolicyLabel, electricityBillingLabel, waterBillingLabel } from "../../utils/rooms.js";
import CompareToggle from "../comparison/CompareToggle.jsx";

const categoryLabels = {
  room: "Rooms",
  bathroom: "Bathroom",
  exterior: "Building & Facilities",
  building: "Building & Facilities",
  facility: "Building & Facilities",
  common_area: "Building & Facilities",
  kitchen: "Dining",
  dining: "Dining",
  general: "All Photos",
  other: "All Photos",
};
const tabs = ["Prices", "Photos", "Reviews", "Info", "Map"];
const amenityLabels = {
  wifi: "Wi-Fi",
  aircon: "Air conditioning",
  private_cr: "Private CR",
  kitchen: "Kitchen access",
  laundry: "Laundry area",
  parking: "Parking",
};
const infoLines = (value) =>
  String(value || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
const descriptionParagraphs = (value) =>
  String(value || "")
    .split(/\n\s*\n|\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

function ReviewsPanel({ property, user }) {
  const [summary, setSummary] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [languages, setLanguages] = useState([]);
  const [filters, setFilters] = useState({
    sort: "relevant",
    rating: "all",
    language: "all",
  });
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [eligible, setEligible] = useState([]);
  const [category, setCategory] = useState("full");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingReview, setEditingReview] = useState(null);
  const load = async (nextPage = 1, reset = true) => {
    const query = new URLSearchParams({
      ...filters,
      page: String(nextPage),
      page_size: "8",
    });
    const [list, aggregate] = await Promise.all([
      api(`/api/properties/${property.id}/reviews/?${query}`),
      api(`/api/properties/${property.id}/reviews/summary/`),
    ]);
    setSummary(aggregate);
    setLanguages(list.languages || []);
    setReviews((old) => (reset ? list.results : [...old, ...list.results]));
    setPage(nextPage);
    setHasMore(Boolean(list.next));
  };
  useEffect(() => {
    load().catch((e) => setNotice(e.message));
  }, [property.id, filters.sort, filters.rating, filters.language]);
  useEffect(() => {
    if (user?.role === "seeker")
      api(`/api/properties/${property.id}/reviews/eligible/`)
        .then((d) => setEligible(d.bookings))
        .catch(() => {});
  }, [property.id, user?.id]);
  const summaryData = summary?.summary?.categories?.[category];
  return (
    <div className="gallery-reviews">
      <header className="review-score">
        <strong>
          {summary?.rating == null ? "—" : `${summary.rating}/10`}
        </strong>
        <span>{summary?.rating_description || "No ratings yet"}</span>
        <small>
          {summary?.total || 0} ratings · {summary?.verified || 0} verified
          reviews
        </small>
      </header>
      <section className="review-summary">
        <h3>Guest feedback summary</h3>
        <div className="review-summary-filters">
          {[
            ["full", "Full Summary"],
            ["facilities", "Facilities & Amenities"],
            ["room_comfort", "Room Comfort"],
            ["food_drinks", "Food & Drinks"],
            ["staff_service", "Staff & Service"],
            ["location_accessibility", "Location & Accessibility"],
          ].map(([key, label]) => (
            <button
              key={key}
              className={category === key ? "selected" : ""}
              onClick={() => setCategory(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {summary?.summary?.available ? (
          summaryData?.available === false ? (
            <p>Not enough guest feedback in this category yet.</p>
          ) : (
            <>
              <p>
                {summaryData?.count
                  ? `${summaryData.count} genuine review${summaryData.count === 1 ? "" : "s"} · average ${summaryData.average_rating ?? summaryData.average}/10`
                  : "No category-specific ratings have been submitted yet."}
              </p>
              {(summaryData?.examples || []).map((item, index) => (
                <blockquote key={`${item.guest}-${index}`}>
                  “{item.text}” <small>— {item.guest}</small>
                </blockquote>
              ))}
            </>
          )
        ) : (
          <p>Summary will appear after at least three verified reviews.</p>
        )}
        {summary?.summary?.available && (
          <div className="review-helpful">
            Was this summary helpful?{" "}
            <button
              onClick={() =>
                api(`/api/properties/${property.id}/reviews/helpful/`, {
                  method: "POST",
                  body: { helpful: true },
                }).then(() => setNotice("Thanks for your feedback."))
              }
              disabled={!user}
            >
              Yes
            </button>
            <button
              onClick={() =>
                api(`/api/properties/${property.id}/reviews/helpful/`, {
                  method: "POST",
                  body: { helpful: false },
                }).then(() => setNotice("Thanks for your feedback."))
              }
              disabled={!user}
            >
              No
            </button>
          </div>
        )}
      </section>
      <section className="review-distribution">
        <h3>Rating distribution</h3>
        {(summary?.distribution || []).map((band) => (
          <div className="rating-bar" key={band.key}>
            <span>{band.label}</span>
            <div>
              <i style={{ width: `${band.percentage}%` }} />
            </div>
            <small>{band.percentage}%</small>
          </div>
        ))}
      </section>
      {eligible.length > 0 && user?.role === "seeker" && (
        <form
          className="review-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            setBusy(true);
            const data = Object.fromEntries(new FormData(form));
            try {
              await api(`/api/properties/${property.id}/reviews/submit/`, {
                method: "POST",
                body: data,
              });
              setNotice("Your verified review was submitted.");
              setEligible([]);
              await load();
              form.reset();
            } catch (err) {
              setNotice(err.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <h3>Review your completed stay</h3>
          <label>
            Completed booking
            <select name="booking_id" required>
              {eligible.map((b) => (
                <option value={b.id} key={b.id}>
                  Booking #{b.id} · {b.move_in}
                </option>
              ))}
            </select>
          </label>
          <label>
            Rating (1–10)
            <input name="rating" type="number" min="1" max="10" required />
          </label>
          <label>
            Language
            <input name="language" defaultValue="English" maxLength="35" />
          </label>
          <label>
            Your review
            <textarea
              name="review_text"
              minLength="5"
              maxLength="4000"
              required
            />
          </label>
          <div className="review-category-inputs">
            {[
              ["facilities_rating", "Facilities"],
              ["room_comfort_rating", "Room comfort"],
              ["cleanliness_rating", "Cleanliness"],
              ["staff_service_rating", "Staff service"],
              ["location_rating", "Location"],
            ].map(([key, label]) => (
              <label key={key}>
                {label}
                <input name={key} type="number" min="1" max="10" />
              </label>
            ))}
          </div>
          <button className="btn btn-dark" disabled={busy}>
            {busy ? "Submitting…" : "Submit review"}
          </button>
        </form>
      )}
      <div className="review-controls">
        <label>
          Sort by
          <select
            value={filters.sort}
            onChange={(e) => setFilters({ ...filters, sort: e.target.value })}
          >
            <option value="relevant">Most Relevant</option>
            <option value="newest">Newest</option>
            <option value="highest">Highest Rating</option>
            <option value="lowest">Lowest Rating</option>
          </select>
        </label>
        <label>
          Guest rating
          <select
            value={filters.rating}
            onChange={(e) => setFilters({ ...filters, rating: e.target.value })}
          >
            <option value="all">All</option>
            {["excellent", "very_good", "good", "fair", "poor"].map((x) => (
              <option key={x} value={x}>
                {x.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label>
          Language
          <select
            value={filters.language}
            onChange={(e) =>
              setFilters({ ...filters, language: e.target.value })
            }
          >
            <option value="all">All</option>
            {languages.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <button
          onClick={() =>
            setFilters({ sort: "relevant", rating: "all", language: "all" })
          }
        >
          Reset all filters
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {reviews.map((r) => (
        <article className="guest-review" key={r.id}>
          <header>
            <strong>{r.rating}/10</strong>
            <span>{r.guest_name}</span>
            <small>
              {new Date(r.review_date).toLocaleDateString()} · {r.language}
            </small>
          </header>
          <span className="verified-review">✓ Verified booking</span>
          {editingReview === r.id ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const body = Object.fromEntries(new FormData(e.currentTarget));
                try {
                  await api(`/api/reviews/${r.id}/`, { method: "PATCH", body });
                  setEditingReview(null);
                  await load();
                } catch (err) {
                  setNotice(err.message);
                }
              }}
            >
              <label>
                Rating
                <input
                  name="rating"
                  type="number"
                  min="1"
                  max="10"
                  defaultValue={r.rating}
                />
              </label>
              <label>
                Language
                <input name="language" defaultValue={r.language} />
              </label>
              <label>
                Review
                <textarea name="review_text" defaultValue={r.review_text} />
              </label>
              <button className="btn btn-dark btn-sm">Save review</button>
              <button
                type="button"
                className="btn btn-line btn-sm"
                onClick={() => setEditingReview(null)}
              >
                Cancel
              </button>
            </form>
          ) : (
            <>
              <p>{r.review_text}</p>
              {r.source && <small>Source: {r.source}</small>}
            </>
          )}
          {r.is_mine && (
            <div className="review-owner-actions">
              <button
                className="btn btn-line btn-sm"
                onClick={() => setEditingReview(r.id)}
              >
                Edit
              </button>
              <button
                className="btn btn-line btn-sm"
                onClick={async () => {
                  if (!window.confirm("Delete your review?")) return;
                  try {
                    await api(`/api/reviews/${r.id}/`, { method: "DELETE" });
                    await load();
                  } catch (err) {
                    setNotice(err.message);
                  }
                }}
              >
                Delete
              </button>
            </div>
          )}
        </article>
      ))}
      {!reviews.length && (
        <p className="empty">No guest reviews have been submitted yet.</p>
      )}
      {hasMore && (
        <button
          className="btn btn-line"
          onClick={() =>
            load(page + 1, false).catch((e) => setNotice(e.message))
          }
        >
          Show more
        </button>
      )}
    </div>
  );
}

function InfoTab({ property }) {
  const facilities = infoLines(property.facilities);
  const rules = infoLines(property.rules);
  const amenities = property.available_amenities || [];
  const pricing = (property.rental_pricing || []).filter(
    (row) => row.period && row.price != null,
  );
  const hasFacts = Boolean(
    property.custom_tags?.length ||
    property.max_occupants ||
    property.bedrooms ||
    property.bathrooms,
  );
  const hasContent = Boolean(
    property.description ||
    facilities.length ||
    rules.length ||
    amenities.length ||
    pricing.length ||
    hasFacts,
  );

  return (
    <section className="gallery-info gallery-info--organized">
      {property.description && (
        <section className="info-section info-section--description">
          <span className="info-kicker">About this property</span>
          <h3>Property description</h3>
          <div className="info-description">
            {descriptionParagraphs(property.description).map(
              (paragraph, index) => (
                <p key={`${paragraph}-${index}`}>{paragraph}</p>
              ),
            )}
          </div>
        </section>
      )}

      {(amenities.length || facilities.length) > 0 && (
        <section className="info-section">
          <span className="info-kicker">What&apos;s included</span>
          <h3>Amenities</h3>
          {amenities.length > 0 && (
            <div className="info-amenities">
              {amenities.map((key) => {
                const label = amenityLabels[key] || key.replaceAll("_", " ");
                return (
                  <div className="info-amenity" key={key}>
                    <span>{label}</span>
                  </div>
                );
              })}
            </div>
          )}
          {facilities.length > 0 && (
            <ul className="info-facility-notes">
              {facilities.map((facility, index) => (
                <li key={`${facility}-${index}`}>{facility}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {rules.length > 0 && (
        <section className="info-section">
          <span className="info-kicker">Good to know</span>
          <h3>Rules &amp; policy</h3>
          <ul className="info-rules">
            {rules.map((rule, index) => (
              <li key={`${rule}-${index}`}>
                <span aria-hidden="true">✓</span>
                {rule}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!hasContent && (
        <p className="empty">
          No additional property information has been provided.
        </p>
      )}
    </section>
  );
}

export default function GalleryModal({
  property,
  user,
  onClose,
  startTab = "Photos",
  photosOnly = false,
  onChangeImage,
  onRequestRoom,
}) {
  const images = useMemo(
    () => [
      ...(property.images || []).filter((img) => !img.room_id),
      ...(property.room_list || []).flatMap((room) =>
        (room.images || []).map((img) => ({ ...img, room_label: room.label })),
      ),
    ],
    [property],
  );
  const categories = useMemo(() => {
    const counts = { "All Photos": images.length };
    images.forEach((i) => {
      const label = categoryLabels[i.category] || "All Photos";
      if (label !== "All Photos") counts[label] = (counts[label] || 0) + 1;
    });
    return Object.entries(counts);
  }, [images]);
  const [tab, setTab] = useState(startTab);
  const [filter, setFilter] = useState("All Photos");
  const [viewer, setViewer] = useState(-1);
  const favoriteScope = user?.id || "guest";
  const [favorite, setFavoriteState] = useState(() => isFavorite(property.id, favoriteScope));
  const [shared, setShared] = useState("");
  const [previewOpen, setPreviewOpen] = useState(true);
  const activeTab = photosOnly ? "Photos" : tab;
  const pricesView = !photosOnly && activeTab === "Prices";
  const rooms = property.room_list || [];
  const monthlyPricingRows = (property.rental_pricing || []).filter(
    (row) => row.period === "monthly",
  );
  const monthlyPricing =
    monthlyPricingRows.find((row) => row.room_id == null) ??
    monthlyPricingRows[0];
  const pricedRooms = rooms.filter((room) => Number(room.price) > 0);
  const availablePricedRooms = pricedRooms.filter(
    (room) => room.status === "available",
  );
  const roomRatePool = availablePricedRooms.length
    ? availablePricedRooms
    : pricedRooms;
  const roomRateValues = roomRatePool
    .map((room) => Number(room.price))
    .filter((price) => Number.isFinite(price) && price > 0);
  const roomRates = Array.from(new Set(roomRateValues)).sort((a, b) => a - b);
  const hasMultipleRoomRates = roomRates.length > 1;
  const minRoomRate = roomRates.length ? roomRates[0] : null;
  const maxRoomRate = roomRates.length ? roomRates[roomRates.length - 1] : null;
  const monthlyRate = minRoomRate ?? monthlyPricing?.price ?? property.price;
  const minimumMonthlyDuration = monthlyPricing?.minimum_duration ?? 1;
  const hasMonthlyRate =
    monthlyRate !== null &&
    monthlyRate !== undefined &&
    monthlyRate !== "" &&
    Number.isFinite(Number(monthlyRate)) &&
    Number(monthlyRate) > 0;
  const rateUnit = property.type === "Dormitory" ? "person / month" : "month";
  const formatRoomLabel = (room) => {
    const label = String(room?.label || "").trim();
    if (!label) return `Room ${room?.id ?? ""}`.trim();
    return /^\d+$/.test(label) ? `Room ${label}` : label;
  };
  const formatRoomSlots = (room) => {
    const slots = Number(room?.slots_remaining ?? room?.max_occupants);
    if (!Number.isFinite(slots) || slots <= 0) return "";
    const capacity = Number(room?.max_occupants);
    if (Number.isFinite(capacity) && capacity > slots) {
      return `${slots} of ${capacity} ${capacity === 1 ? "slot" : "slots"} available`;
    }
    return `${slots} ${slots === 1 ? "slot" : "slots"} available`;
  };
  const availableRoomCount =
    property.type === "House"
      ? property.available
      : rooms.filter((room) => room.status === "available").length;
  const isPropertyAvailable =
    property.status === "active" && Number(property.available) > 0;
  const firstAvailableRoom = rooms.find((room) => room.status === "available");
  const requestBooking = () => {
    if (!isPropertyAvailable) return;
    if (pricesView) {
      document
        .getElementById("available-rooms-title")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (!onRequestRoom) return;
    if (property.type === "House") {
      onRequestRoom(null);
      return;
    }
    if (firstAvailableRoom) onRequestRoom(firstAvailableRoom);
  };
  const shown = images.filter(
    (i) =>
      filter === "All Photos" ||
      (categoryLabels[i.category] || "All Photos") === filter,
  );
  useEffect(() => {
    if (activeTab === "Map") setPreviewOpen(true);
  }, [activeTab]);
  useEffect(() => {
    const handle = (e) => {
      if (e.key === "Escape") {
        if (viewer >= 0) setViewer(-1);
        else onClose();
      }
      if (viewer >= 0 && e.key === "ArrowRight")
        setViewer((v) => (v + 1) % shown.length);
      if (viewer >= 0 && e.key === "ArrowLeft")
        setViewer((v) => (v - 1 + shown.length) % shown.length);
    };
    window.addEventListener("keydown", handle);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handle);
      document.body.style.overflow = "";
    };
  }, [viewer, shown.length, onClose]);
  const toggleFavorite = () => {
    const value = !favorite;
    setFavoriteState(value);
    setFavorite(property.id, value, favoriteScope);
  };
  const mapPreview = (
    <article
      className="map-preview-card"
      aria-label={`${property.name} summary`}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="map-preview-close"
        onClick={() => setPreviewOpen(false)}
        aria-label="Hide property summary"
      >
        ×
      </button>
      <div className="map-preview-media">
        {property.image ? (
          <img src={property.image} alt="" />
        ) : (
          <span className="map-preview-placeholder" aria-hidden="true">
            ⌂
          </span>
        )}
      </div>
      <div className="map-preview-body">
        <span className="map-preview-type">
          {property.type}
          {property.city ? ` · ${property.city}` : ""}
        </span>
        <h3>{property.name}</h3>
        <div className="map-preview-meta">
          <span
            className={`room-availability${isPropertyAvailable ? " is-available" : " is-unavailable"}`}
          >
            {isPropertyAvailable ? "Available" : "Unavailable"}
          </span>
          <strong>
            {hasMonthlyRate
              ? `From ${formatPrice(monthlyRate)} / ${rateUnit}`
              : "Contact owner"}
          </strong>
        </div>
        <button
          type="button"
          className="btn btn-accent btn-sm"
          onClick={requestBooking}
          disabled={!isPropertyAvailable || !onRequestRoom}
        >
          {isPropertyAvailable ? "Request booking" : "Unavailable"}
        </button>
      </div>
    </article>
  );
  return (
    <div
      className="gallery-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={
        photosOnly
          ? `${property.name} photo gallery`
          : `${property.name} gallery`
      }
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`gallery-modal${pricesView ? " gallery-modal--prices" : ""}`}
      >
        <header className="gallery-header">
          <div>
            <h2>{property.name}</h2>
            <small>
              {property.address}
              {property.city ? `, ${property.city}` : ""}
            </small>
          </div>
          <div className="gallery-header-actions">
            {!photosOnly && (
              <span className="gallery-header-rate">
                <strong>
                  {hasMonthlyRate
                    ? `From ${formatPrice(monthlyRate)}`
                    : "Contact owner"}
                </strong>
                {hasMonthlyRate && <small> / {rateUnit}</small>}
              </span>
            )}
            {!photosOnly && onRequestRoom && (
              <button
                className="btn btn-accent btn-sm gallery-header-book"
                type="button"
                onClick={requestBooking}
                disabled={!isPropertyAvailable}
              >
                {isPropertyAvailable ? "Request booking" : "Unavailable"}
              </button>
            )}
            <button
              onClick={async () => {
                try {
                  if (navigator.share)
                    await navigator.share({
                      title: property.name,
                      url: location.href,
                    });
                  else {
                    await navigator.clipboard.writeText(location.href);
                    setShared("Link copied");
                  }
                } catch {}
              }}
              aria-label="Share property"
            >
              ↗ Share
            </button>
            <button
              onClick={toggleFavorite}
              aria-pressed={favorite}
              aria-label="Favorite property"
            >
              {favorite ? "♥" : "♡"} Favorite
            </button>
          </div>
          <button
            className="gallery-close"
            onClick={onClose}
            aria-label="Close gallery"
            title="Close"
          >
            ×
          </button>
        </header>
        {!photosOnly && (
          <nav className="gallery-tabs" aria-label="Property details tabs">
            {tabs.map((x) => (
              <button
                key={x}
                className={tab === x ? "active" : ""}
                onClick={() => setTab(x)}
              >
                {x}
              </button>
            ))}
          </nav>
        )}
        {shared && <small role="status">{shared}</small>}
        <div
          className={`gallery-body${!photosOnly && activeTab === "Map" ? " gallery-body--map" : ""}`}
        >
          {activeTab === "Photos" && (
            <>
              <nav className="gallery-categories" aria-label="Photo categories">
                {categories.map(([name, count]) => (
                  <button
                    key={name}
                    className={filter === name ? "active" : ""}
                    onClick={() => setFilter(name)}
                  >
                    {name} ({count})
                  </button>
                ))}
              </nav>
              <div className="gallery-grid">
                {shown.map((img, index) => (
                  <button
                    key={img.id}
                    className={`gallery-image g${index % 7}`}
                    onClick={() => setViewer(index)}
                  >
                    <img
                      className="property-photo-media"
                      src={img.url}
                      alt={
                        img.caption ||
                        `${property.name} ${categoryLabels[img.category] || "photo"}`
                      }
                    />
                    <span>
                      {img.caption ||
                        img.room_label ||
                        categoryLabels[img.category] ||
                        ""}
                    </span>
                  </button>
                ))}
              </div>
              {!shown.length && (
                <p className="empty">No photos in this category yet.</p>
              )}
            </>
          )}
          {!photosOnly && activeTab === "Reviews" && (
            <ReviewsPanel property={property} user={user} />
          )}
          {!photosOnly && activeTab === "Prices" && (
            <section className="gallery-info gallery-prices">
              <article className="monthly-rate-card">
                <span className="monthly-rate-icon" aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <ellipse cx="12" cy="5" rx="7" ry="2.5" />
                    <path d="M5 5v4c0 1.4 3.1 2.5 7 2.5S19 10.4 19 9V5M5 9v4c0 1.4 3.1 2.5 7 2.5S19 14.4 19 13M5 13v4c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-4" />
                  </svg>
                </span>
                <div className="monthly-rate-copy">
                  <span className="eyebrow">Starting monthly rate</span>
                  <strong>
                    {hasMonthlyRate ? (
                      hasMultipleRoomRates ? (
                        <>
                          {formatPrice(minRoomRate)} –{" "}
                          {formatPrice(maxRoomRate)} <small>/ {rateUnit}</small>
                        </>
                      ) : (
                        <>
                          Starts at {formatPrice(minRoomRate ?? monthlyRate)}{" "}
                          <small>/ {rateUnit}</small>
                        </>
                      )
                    ) : (
                      <small>
                        Contact the owner for the current monthly rate.
                      </small>
                    )}
                  </strong>
                  <p>
                    Minimum stay: {minimumMonthlyDuration}{" "}
                    {minimumMonthlyDuration === 1 ? "month" : "months"} · Exact
                    monthly rate varies by room below.
                  </p>
                </div>
              </article>
              <section
                className="available-rooms"
                aria-labelledby="available-rooms-title"
              >
                <header className="available-rooms-heading">
                  <h3 id="available-rooms-title">
                    {property.type === "House"
                      ? "House availability"
                      : property.type === "Apartment"
                        ? "Available Apartment Units"
                        : "Available Rooms"}
                  </h3>
                  <span className="available-room-count">
                    {availableRoomCount} of{" "}
                    {property.type === "House" ? 1 : rooms.length}{" "}
                    {property.type === "House"
                      ? "house"
                      : property.type === "Apartment"
                        ? "units"
                        : "rooms"}{" "}
                    available
                  </span>
                </header>
                {property.type === "House" ? (
                  <article
                    className={`price-room-card${property.available ? "" : " is-unavailable"}`}
                  >
                    <span className="price-room-icon" aria-hidden="true">
                      ⌂
                    </span>
                    <div className="price-room-info">
                      <h4>Entire house</h4>
                      <span
                        className={`room-availability${property.available ? " is-available" : " is-unavailable"}`}
                      >
                        {property.available ? "Available" : "Reserved"}
                      </span>
                      <small>
                        Capacity: {property.max_occupants} · {property.bedrooms}{" "}
                        bedrooms · {property.bathrooms} bathrooms
                      </small>
                    </div>
                    <div className="price-room-action">
                      <span className="price-room-rate">
                        {hasMonthlyRate ? (
                          <>
                            {formatPrice(monthlyRate)} <small>/ month</small>
                          </>
                        ) : (
                          <small>Rate on request</small>
                        )}
                      </span>
                      <button
                        type="button"
                        className="btn btn-accent btn-sm"
                        disabled={!property.available || !onRequestRoom}
                        onClick={() => onRequestRoom?.(null)}
                      >
                        {property.available ? "Request this house" : "Reserved"}
                      </button>
                      <CompareToggle
                        property={property}
                        disabled={!property.available}
                      />
                    </div>
                  </article>
                ) : rooms.length ? (
                  <div className="price-room-grid">
                    {rooms.map((room) => {
                      const isAvailable = room.status === "available";
                      const status =
                        room.status === "maintenance"
                          ? "Under Maintenance"
                          : property.type === "Dormitory"
                            ? "Fully Occupied"
                            : property.type === "Apartment"
                              ? "Reserved"
                              : "Occupied";
                      const slots = formatRoomSlots(room);
                      const roomMeta = [
                        floorLabel(room.floor),
                        crTypeLabel(room.cr_type),
                        genderPolicyLabel(room.gender_policy),
                        electricityBillingLabel(room.electricity_billing),
                        waterBillingLabel(room.water_billing),
                      ].filter(Boolean);
                      return (
                        <article
                          className={`price-room-card${isAvailable ? "" : " is-unavailable"}`}
                          key={room.id}
                        >
                          <span className="price-room-icon" aria-hidden="true">
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.7"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M3 19v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8" />
                              <path d="M3 15h18M5 9V6a2 2 0 0 1 2-2h3v5M14 9V4h3a2 2 0 0 1 2 2v5M3 19v2M21 19v2" />
                            </svg>
                          </span>
                          <div className="price-room-info">
                            <h4>{formatRoomLabel(room)}</h4>
                            <div className="price-room-meta">
                              <span
                                className={`room-availability${isAvailable ? " is-available" : " is-unavailable"}`}
                              >
                                {isAvailable ? "Available" : status}
                              </span>
                              {slots && (
                                <span className="price-room-slots">
                                  {slots}
                                </span>
                              )}
                            </div>
                            {roomMeta.length > 0 && (
                              <small>{roomMeta.join(" · ")}</small>
                            )}
                            {(room.inclusions || []).length > 0 && (
                              <div className="price-room-inclusions">
                                {room.inclusions.map((item) => (
                                  <span key={item}>{item}</span>
                                ))}
                              </div>
                            )}
                            {property.type === "Dormitory" && (
                              <small>
                                {room.occupied_slots} / {room.max_occupants}{" "}
                                occupants
                              </small>
                            )}
                          </div>
                          <div className="price-room-action">
                            <span className="price-room-rate">
                              {Number(room.price) > 0 ? (
                                <>
                                  {formatPrice(room.price)}{" "}
                                  <small>
                                    /{" "}
                                    {property.type === "Dormitory"
                                      ? "person / "
                                      : ""}
                                    month
                                  </small>
                                </>
                              ) : (
                                <small>Rate on request</small>
                              )}
                            </span>
                            <button
                              type="button"
                              className="btn btn-accent btn-sm"
                              disabled={!isAvailable || !onRequestRoom}
                              onClick={() => onRequestRoom?.(room)}
                            >
                              {isAvailable
                                ? "Request this room"
                                : "Unavailable"}
                            </button>
                            <CompareToggle
                              property={property}
                              room={room}
                              disabled={!isAvailable}
                            />
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <p className="empty">
                    No rooms have been listed for this property yet.
                  </p>
                )}
              </section>
              <p className="price-room-note">
                {property.type === "House"
                  ? "Request the whole house to continue with your booking."
                  : "Choose a room or unit to continue with your booking request."}
              </p>
            </section>
          )}
          {!photosOnly && activeTab === "Info" && (
            <InfoTab property={property} />
          )}
          {!photosOnly && activeTab === "Map" && (
            <section className="gallery-map">
              {property.lat != null && property.lng != null ? (
                <LocationMap
                  points={[property]}
                  className="gallery-map-canvas"
                  center={[property.lat, property.lng]}
                  zoom={16}
                  zoomControlPosition="bottomright"
                  invalidateKey={`${property.id}-${activeTab}`}
                  priceBadges
                  preview={{ ...property, card: mapPreview }}
                  previewOpen={previewOpen}
                  onMarkerClick={() => setPreviewOpen(true)}
                />
              ) : (
                <p className="gallery-map-empty">
                  Location has not been pinned yet.
                </p>
              )}
            </section>
          )}
        </div>
      </div>
      {viewer >= 0 && shown[viewer] && (
        <div className="image-viewer" role="dialog" aria-modal="true">
          <button className="viewer-close" onClick={() => setViewer(-1)}>
            ×
          </button>
          <button
            className="viewer-prev"
            onClick={() =>
              setViewer((viewer - 1 + shown.length) % shown.length)
            }
            aria-label="Previous photo"
          >
            ‹
          </button>
          <figure>
            <img
              src={shown[viewer].url}
              alt={shown[viewer].caption || property.name}
            />
            <figcaption>
              {shown[viewer].caption ||
                shown[viewer].room_label ||
                categoryLabels[shown[viewer].category]}
            </figcaption>
            <small>
              {viewer + 1} / {shown.length}
            </small>
          </figure>
          <button
            className="viewer-next"
            onClick={() => setViewer((viewer + 1) % shown.length)}
            aria-label="Next photo"
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}
