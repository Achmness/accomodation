import { Link, useParams } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { api } from "../services/api.js";
import useLoad from "../hooks/useLoad.js";
import Notice from "../components/common/Notice.jsx";
import LocationMap from "../components/maps/LocationMap.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import { formatPrice } from "../utils/app.js";
import "./PropertyDetailsPage.css";
import GalleryModal from "../components/property/GalleryModal.jsx";

function DetailPage({ user }) {
  const { id: propertyId } = useParams();
  const { data, error, loading } = useLoad(
    () => api(`/api/properties/${propertyId}/`),
    [propertyId],
  );
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryTab, setGalleryTab] = useState("Photos");
  const [galleryPhotosOnly, setGalleryPhotosOnly] = useState(false);
  const [rentalPeriod, setRentalPeriod] = useState("monthly");
  const [rentalDuration, setRentalDuration] = useState(1);
  const [selectedRoom, setSelectedRoom] = useState("");
  const property = data?.property;
  const activeRoom = selectedRoom ? Number(selectedRoom) : null;
  const availablePrices = (property?.rental_pricing || []).filter((p) => p.room_id === activeRoom);
  const selectedPricing = availablePrices.find((p) => p.period === rentalPeriod);
  const estimatedTotal = selectedPricing ? Number(selectedPricing.price) * Number(rentalDuration) : null;
  const galleryImages = useMemo(() => [...(property?.images || []).filter((image) => !image.room_id), ...(property?.room_list || []).flatMap((room) => (room.images || []).map((image) => ({ ...image, room_label: room.label })))], [property]);
  useEffect(() => {
    if (availablePrices.length && !availablePrices.some((price) => price.period === rentalPeriod)) setRentalPeriod(availablePrices[0].period);
  }, [activeRoom, property?.rental_pricing, rentalPeriod]);
  if (loading) return <main className="page-loading">Loading property…</main>;
  if (error)
    return (
      <main className="container content-page">
        <Notice error>{error}</Notice>
        <Link to="/properties">Back to properties</Link>
      </main>
    );
  if (!property) return <main className="container content-page"><Notice error>Property data was empty.</Notice><Link to="/properties">Back to properties</Link></main>;
  const submit = async (event, endpoint) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = Object.fromEntries(new FormData(formElement).entries());
    setSubmitting(true);
    setFailed(false);
    setNotice("");
    try {
      const result = await api(`/api/properties/${property.id}/${endpoint}/`, {
        method: "POST",
        body: form,
      });
      setNotice(
        endpoint === "bookings"
          ? `Booking request #${result.id} sent for ₱${Number(result.rental_total_amount).toLocaleString()} PHP. You'll hear back once it's reviewed.`
          : "Message sent. The property team will get back to you.",
      );
      formElement.reset();
    } catch (submitError) {
      setFailed(true);
      setNotice(
        submitError.status === 401
          ? "Please log in with a seeker account to request a booking."
          : submitError.message,
      );
    } finally {
      setSubmitting(false);
    }
  };
  const facilities = property.facilities
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
  const rules = property.rules
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
  return (
    <>
      <section className="detail">
        <div className="detail-container">
          <header className="detail-heading">
            <Link to="/properties" className="detail-back">
              ← Back to properties
            </Link>
            <div className="detail-heading-row">
              <div>
                <span className="property-type">
                  {property.type}
                  {property.status !== "active" ? " · Inactive" : ""}
                </span>
                <h1>{property.name}</h1>
                <p className="property-location">
                  {[property.address, property.city].filter(Boolean).join(", ")}
                </p>
              </div>
              <p className="detail-heading-price">
                {formatPrice(property.price)}
                <small>per month</small>
              </p>
            </div>
          </header>
          <nav className="detail-tabs" aria-label="Property information">
            {[
              ["location", "Location"],
              ["photos", "Photos"],
              ["prices", "Prices"],
              ["facilities", "Facilities"],
              ["rules", "Rules"],
              ["rooms", "Room information"],
              ["owner", "Owner"],
            ].map(([id, label]) => (
              <a key={id} href={`#${id}`}>
                {label}
              </a>
            ))}
          </nav>
          <div className="detail-layout">
            <div className="detail-main">
              <section className="detail-section" id="location">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">Find your way</span>
                    <h2>Property location</h2>
                  </div>
                  <p>
                    {[property.address, property.city]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                </div>
                {property.lat != null && property.lng != null ? (
                  <>
                    <LocationMap
                      points={[property]}
                      className="map-frame detail-map"
                    />
                    <a
                      className="btn btn-line btn-sm"
                      target="_blank"
                      rel="noreferrer"
                      href={`https://www.openstreetmap.org/?mlat=${property.lat}&mlon=${property.lng}#map=16/${property.lat}/${property.lng}`}
                    >
                      OpenStreetMap directions
                    </a>
                  </>
                ) : (
                  <p className="empty detail-info-card">
                    The owner hasn't pinned this location yet.
                  </p>
                )}
              </section>
              <section className="detail-section" id="photos">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">Gallery</span>
                    <h2>Photos</h2>
                  </div>
                </div>
                {galleryImages.length ? (
                  <div className="detail-gallery">
                    {galleryImages.slice(0, 5).map((photo) => (
                      <button type="button" className="detail-gallery-item" key={photo.id} onClick={() => { setGalleryTab("Photos"); setGalleryPhotosOnly(true); setGalleryOpen(true); }}>
                        <img className="property-photo-media" src={photo.url} alt={photo.caption || `${property.name} ${photo.category} photo`} />
                        <span>{photo.caption || photo.category.replaceAll("_", " ")}</span>
                      </button>
                    ))}
                    <button type="button" className="btn btn-dark" onClick={() => { setGalleryTab("Photos"); setGalleryPhotosOnly(true); setGalleryOpen(true); }}>View all {galleryImages.length} photos</button>
                  </div>
                ) : (
                  <div className={`detail-photo card-img g${property.id % 4}`}>
                    {property.image ? (
                      <img className="property-photo-media" src={property.image} alt={`Photo of ${property.name}`} />
                    ) : <span>Property photo not available</span>}
                  </div>
                )}
              </section>
              <section className="detail-section" id="prices">
                <div className="detail-section-heading">
                  <div>
                <span className="eyebrow">Rental rates</span>
                    <h2>Prices</h2>
                  </div>
                </div>
                <p className="detail-price-large">
                  {formatPrice(property.price)}
                  <small> per month starting rate</small>
                </p>
                <div className="rental-rate-list">{(property.rental_pricing || []).map((price) => <button key={price.id} type="button" onClick={() => { setSelectedRoom(price.room_id || ""); setRentalPeriod(price.period); setGalleryTab("Prices"); setGalleryPhotosOnly(false); setGalleryOpen(true); }}>{price.room_id ? property.room_list.find((r) => r.id === price.room_id)?.label : "Property"} · {price.period} · ₱{Number(price.price).toLocaleString()} · minimum {price.minimum_duration}</button>)}</div>
                <p className="muted">The owner sets available rental periods and minimum durations.</p>
              </section>
              <section className="detail-section" id="facilities">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">Available at this property</span>
                    <h2>Facilities</h2>
                  </div>
                </div>
                {facilities.length ? (
                  <ul className="detail-list">
                    {facilities.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">
                    Facilities have not been provided yet.
                  </p>
                )}
                <p className="detail-description">
                  {property.description ||
                    "No additional property description has been provided."}
                </p>
                <dl className="detail-facts">
                  <div>
                    <dt>Property type</dt>
                    <dd>{property.type}</dd>
                  </div>
                  <div>
                    <dt>Address</dt>
                    <dd>
                      {[property.address, property.city]
                        .filter(Boolean)
                        .join(", ")}
                    </dd>
                  </div>
                </dl>
              </section>
              <section className="detail-section" id="rules">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">Before requesting a booking</span>
                    <h2>House rules</h2>
                  </div>
                </div>
                {rules.length ? (
                  <ul className="detail-list detail-list--rules">
                    {rules.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">
                    House rules have not been provided yet. Please ask the owner
                    if you have questions.
                  </p>
                )}
              </section>
              <section className="detail-section" id="rooms">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">Room details</span>
                    <h2>Room information</h2>
                  </div>
                  <p>
                    {property.available} of {property.rooms} rooms available
                  </p>
                </div>
                <div className="room-list">
                  {property.room_list.map((room) => (
                    <article className="room-offer" key={room.id}>
                      <div className="room-offer-icon" aria-hidden="true">
                        ⌂
                      </div>
                      <div className="room-offer-info">
                        <h3>{room.label}</h3>
                        <span className={`room-status ${room.status}`}>
                          {room.status}
                        </span>
                      </div>
                      <p className="room-offer-price">
                      {formatPrice(room.price)}
                        <small>/ month</small>
                      </p>
                      {room.status === "available" && (
                        <a className="btn btn-dark btn-sm" href="#contact" onClick={() => setSelectedRoom(String(room.id))}>
                          Request this room
                        </a>
                      )}
                    </article>
                  ))}
                  {!property.room_list.length && (
                    <p className="empty room-empty">
                      No individual rooms have been listed yet. Contact the
                      property team for details.
                    </p>
                  )}
                </div>
              </section>
              <section className="detail-section" id="owner">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">Property contact</span>
                    <h2>Owner details</h2>
                  </div>
                </div>
                <div className="owner-card">
                  <div className="owner-avatar" aria-hidden="true">
                    {property.owner_name?.[0]?.toUpperCase()}
                  </div>
                  <div>
                    <h3>{property.owner_name}</h3>
                    <p className="muted">Property owner</p>
                  </div>
                  <a className="btn btn-line btn-sm" href="#contact">
                    Contact owner
                  </a>
                </div>
                <p className="owner-privacy-note">
                  Send a question through the contact form and the owner can
                  respond to your inquiry.
                </p>
              </section>
            </div>
            <aside className="detail-sidebar" id="contact">
              <Notice error={failed}>{notice}</Notice>
              {user?.role === "seeker" ? (
                <form
                  className="box"
                  onSubmit={(event) => submit(event, "bookings")}
                >
                  <span className="eyebrow">Interested?</span>
                  <h2>Request a booking</h2>
                  <p className="detail-sidebar-price">
                    From {formatPrice(property.price)}
                    <small> per month</small>
                  </p>
                  <div className="field"><label htmlFor="rental_period">Rental period</label><select id="rental_period" name="rental_period" value={rentalPeriod} onChange={(e) => setRentalPeriod(e.target.value)}>{[...new Set(availablePrices.map((p) => p.period))].map((period) => <option key={period} value={period}>{period[0].toUpperCase()+period.slice(1)}</option>)}</select></div>
                  <div className="field"><label htmlFor="rental_duration">Duration ({rentalPeriod})</label><input id="rental_duration" name="rental_duration" type="number" min={selectedPricing?.minimum_duration || 1} max="24" value={rentalDuration} onChange={(e) => setRentalDuration(e.target.value)} required /></div>
                  <div className="field"><label htmlFor="guest_count">Guests</label><input id="guest_count" name="guest_count" type="number" min="1" max="30" defaultValue="1" required /></div>
                  <p className="rental-estimate">Estimated total: <strong>{estimatedTotal == null ? "Select an available rental rate" : `₱${estimatedTotal.toLocaleString()}`}</strong></p>
                  <div className="field">
                    <label htmlFor="move_in">Move-in date</label>
                    <input
                      id="move_in"
                      name="move_in"
                      type="date"
                      min={new Date().toISOString().slice(0, 10)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="room_id">Room</label>
                    <select id="room_id" name="room_id" value={selectedRoom} onChange={(e) => setSelectedRoom(e.target.value)}>
                      <option value="">Any available room</option>
                      {property.room_list
                        .filter((room) => room.status === "available")
                        .map((room) => (
                          <option key={room.id} value={room.id}>
                            {room.label} · {formatPrice(room.price)}/month
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="note">Note (optional)</label>
                    <textarea id="note" name="note" rows="3" />
                  </div>
                  <button
                    className="btn btn-accent"
                    type="submit"
                    disabled={submitting}
                  >
                    {submitting ? "Sending…" : "Send booking request"}
                  </button>
                </form>
              ) : (
                <div className="box">
                  <span className="eyebrow">Interested?</span>
                  <h2>Request a booking</h2>
                  <p>
                    {user
                      ? "Booking requests are available to seeker accounts."
                      : "Log in or create a seeker account to send a booking request."}
                  </p>
                  {!user && (
                    <div className="cta-actions">
                      <Link
                        className="btn btn-accent"
                        to={`/login?next=${encodeURIComponent(`/properties/${property.id}`)}`}
                      >
                        Log in
                      </Link>
                      <Link
                        className="btn btn-line"
                        to={`/register?next=${encodeURIComponent(`/properties/${property.id}`)}`}
                      >
                        Create account
                      </Link>
                    </div>
                  )}
                </div>
              )}
              <form
                className="box"
                onSubmit={(event) => submit(event, "inquiries")}
              >
                <h2>Ask a question</h2>
                <div className="field">
                  <label htmlFor="iname">Name</label>
                  <input
                    id="iname"
                    name="name"
                    defaultValue={user?.name || ""}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="iemail">Email</label>
                  <input
                    id="iemail"
                    name="email"
                    type="email"
                    defaultValue={user?.email || ""}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="imsg">Message</label>
                  <textarea id="imsg" name="message" rows="3" required />
                </div>
                <button
                  className="btn btn-accent"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? "Sending…" : "Send message"}
                </button>
              </form>
            </aside>
          </div>
        </div>
      </section>
      {galleryOpen && <GalleryModal property={property} user={user} startTab={galleryTab} photosOnly={galleryPhotosOnly} onClose={() => setGalleryOpen(false)} />}
      <SiteFooter />
    </>
  );
}

export default DetailPage;
