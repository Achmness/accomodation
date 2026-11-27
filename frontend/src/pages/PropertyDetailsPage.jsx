import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../services/api.js";
import useLoad from "../hooks/useLoad.js";
import Notice from "../components/common/Notice.jsx";
import LocationMap from "../components/maps/LocationMap.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import { formatPrice } from "../utils/app.js";
import { recordRecentlyViewed } from "../utils/stays.js";
import "./PropertyDetailsPage.css";
import GalleryModal from "../components/property/GalleryModal.jsx";

function DetailPage({ user }) {
  const { id: propertyId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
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
  const [focusBookingRoom, setFocusBookingRoom] = useState(false);
  const bookingRequestRef = useRef(null);
  const [rentalDuration, setRentalDuration] = useState(1);
  const [selectedRoom, setSelectedRoom] = useState("");
  const [guestCount, setGuestCount] = useState(1);
  const [activeSection, setActiveSection] = useState("rooms");
  const property = data?.property;
  useEffect(() => {
    if (property?.id) recordRecentlyViewed(property.id);
  }, [property?.id]);
  const isWholeListing = property?.type === "House" || property?.type === "Apartment";
  const isPropertyAvailable = property?.status === "active" && property.available > 0;
  const ownerName = property?.owner_name?.trim() || "Property owner";
  const monthlyPricingRows = (property?.rental_pricing || []).filter((price) => price.period === "monthly");
  const monthlyPricing = monthlyPricingRows.find((price) => price.room_id == null) || monthlyPricingRows[0];
  const monthlyRate = property?.type === "Dormitory"
    ? Math.min(...(property?.room_list || []).filter((room) => Number(room.price) > 0).map((room) => Number(room.price)), Number.POSITIVE_INFINITY)
    : monthlyPricing?.price ?? property?.price;
  const minimumMonthlyDuration = 1;
  const activeRoom = selectedRoom ? Number(selectedRoom) : null;
  const selectedRoomData = property?.room_list?.find((room) => room.id === activeRoom);
  const monthlyUnitPrice = selectedRoomData?.price ?? property?.price;
  const estimatedTotal = monthlyUnitPrice == null
    ? null
    : Number(monthlyUnitPrice) * Number(rentalDuration) * (property?.type === "Dormitory" ? Number(guestCount) : 1);
  const galleryImages = useMemo(() => [...(property?.images || []).filter((image) => !image.room_id), ...(property?.room_list || []).flatMap((room) => (room.images || []).map((image) => ({ ...image, room_label: room.label })))], [property]);
  const requestRoom = (room) => {
    if (property?.type === "House") {
      if (property.available < 1) return;
      setSelectedRoom("");
    } else {
      if (!room || room.status !== "available") return;
      updateSelectedRoom(String(room.id));
    }
    setFocusBookingRoom(true);
    setGalleryOpen(false);
  };
  const updateSelectedRoom = (roomId) => {
    const roomIdNumber = roomId ? Number(roomId) : null;
    const minimumDuration = 1;
    setSelectedRoom(roomId ? String(roomId) : "");
    setRentalDuration((current) => Math.max(Number(current) || 1, minimumDuration));
  };
  useEffect(() => {
    const requestedRoomId = location.state?.requestRoomId;
    if (location.state?.requestHouse && property?.type === "House") {
      requestRoom(null);
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
      return;
    }
    if (!property || requestedRoomId == null) return;
    const room = property.room_list?.find((item) => item.id === Number(requestedRoomId));
    if (room?.status === "available") {
      requestRoom(room);
    } else {
      setFailed(true);
      setNotice("That room is no longer available. Please choose another room.");
    }
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [property, location.pathname, location.search, location.state, navigate]);
  useEffect(() => {
    if (!focusBookingRoom || galleryOpen || !selectedRoom) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const bookingForm = bookingRequestRef.current;
      if (bookingForm) {
        bookingForm.scrollIntoView({ behavior: "smooth", block: "center" });
        bookingForm.querySelector("#room_id")?.focus({ preventScroll: true });
      }
      setFocusBookingRoom(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusBookingRoom, galleryOpen, selectedRoom]);
  useEffect(() => {
    if (!property || !("IntersectionObserver" in window)) return undefined;
    const sections = document.querySelectorAll(".detail-main > section[id]");
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((first, second) => first.boundingClientRect.top - second.boundingClientRect.top);
        if (visible[0]) setActiveSection(visible[0].target.id);
      },
      { rootMargin: "-100px 0px -65% 0px", threshold: 0 },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [property?.id]);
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
                </span>
                <h1>{property.name}</h1>
                <p className="property-location">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 21s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12Z" />
                    <circle cx="12" cy="9" r="2.25" />
                  </svg>
                  <span>{[property.address, property.city].filter(Boolean).join(", ")}</span>
                </p>
              </div>
              <div className="detail-heading-actions">
                <p className="detail-heading-price">
                  {monthlyRate == null || !Number.isFinite(Number(monthlyRate))
                    ? "Contact for rate"
                    : formatPrice(monthlyRate)}
                  {monthlyRate != null && Number.isFinite(Number(monthlyRate)) && (
                    <small>
                      / {property.type === "Dormitory" ? "person / month" : "month"}
                    </small>
                  )}
                </p>
                <span
                  className={`property-availability ${isPropertyAvailable ? "is-available" : "is-unavailable"}`}
                >
                  {isPropertyAvailable ? "Available" : "Unavailable"}
                </span>
                <a className="btn btn-accent btn-sm" href="#owner">
                  Contact owner
                </a>
              </div>
            </div>
          </header>
          <nav className="detail-tabs" aria-label="Property information">
            {[
              ["rooms", isWholeListing ? "Property information" : "Room information"],
              ["photos", "Photos"],
              ["facilities", "Facilities"],
              ["rules", "Rules"],
              ["about", "About"],
              ["location", "Location"],
            ].map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                className={activeSection === id ? "is-active" : ""}
                aria-current={activeSection === id ? "location" : undefined}
                onClick={() => setActiveSection(id)}
              >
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
                <div className="detail-section-heading detail-section-heading--gallery">
                  <div>
                    <span className="eyebrow">Gallery</span>
                    <h2>Photos</h2>
                  </div>
                  {galleryImages.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={() => {
                        setGalleryTab("Photos");
                        setGalleryPhotosOnly(true);
                        setGalleryOpen(true);
                      }}
                    >
                      View all {galleryImages.length} photos
                    </button>
                  )}
                </div>
                {galleryImages.length ? (
                  <div className="detail-gallery">
                    {galleryImages.slice(0, 5).map((photo) => {
                      const openGallery = () => {
                        setGalleryTab("Photos");
                        setGalleryPhotosOnly(true);
                        setGalleryOpen(true);
                      };
                      return (
                        <button
                          type="button"
                          className="detail-gallery-item"
                          key={photo.id}
                          onClick={openGallery}
                        >
                          <img
                            className="property-photo-media"
                            src={photo.url}
                            alt={photo.caption || `${property.name} ${photo.category} photo`}
                          />
                          <span>
                            {photo.caption || photo.category.replaceAll("_", " ")}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className={`detail-photo card-img g${property.id % 4}`}>
                    {property.image ? (
                      <img className="property-photo-media" src={property.image} alt={`Photo of ${property.name}`} />
                    ) : <span>Property photo not available</span>}
                  </div>
                )}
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
                  <p className="muted detail-empty">
                    Facilities have not been provided yet.
                  </p>
                )}
              </section>
              <section className="detail-section" id="about">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">Get to know the listing</span>
                    <h2>About this property</h2>
                  </div>
                </div>
                <p className={property.description ? "detail-description" : "muted detail-empty"}>
                  {property.description || "No additional property description has been provided."}
                </p>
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
                  <p className="muted detail-empty">
                    House rules have not been provided yet. Please ask the owner
                    if you have questions.
                  </p>
                )}
              </section>
              <section className="detail-section" id="rooms">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">
                      {isWholeListing ? "Property details" : "Room details"}
                    </span>
                    <h2>
                      {isWholeListing
                        ? `${property.type} listing`
                        : property.type === "Dormitory"
                          ? "Room information"
                          : "Room details"}
                    </h2>
                  </div>
                  {!isWholeListing && (
                    <p>
                      {property.available} of {property.rooms} rooms available
                    </p>
                  )}
                </div>
                {property.type === "House" ? (
                  <dl className="detail-facts">
                    {Number(property.bedrooms) > 0 && (
                      <div>
                        <dt>Bedrooms</dt>
                        <dd>{property.bedrooms}</dd>
                      </div>
                    )}
                    {Number(property.bathrooms) > 0 && (
                      <div>
                        <dt>Bathrooms</dt>
                        <dd>{property.bathrooms}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Maximum occupants</dt>
                      <dd>{property.max_occupants || "—"}</dd>
                    </div>
                    <div>
                      <dt>Availability</dt>
                      <dd>
                        <span className={`room-status ${property.available ? "available" : "occupied"}`}>
                          {property.available ? "Available" : "Reserved"}
                        </span>
                      </dd>
                    </div>
                  </dl>
                ) : <div className="room-list">
                  {property.room_list.map((room) => (
                    <article className="room-offer" key={room.id}>
                      <div className="room-offer-icon" aria-hidden="true">
                        ⌂
                      </div>
                      <div className="room-offer-info">
                        <h3>{room.label}</h3>
                        {property.type !== "House" && (
                          <strong className="room-monthly-price">
                            {formatPrice(room.price)}
                            {property.type === "Dormitory" ? " / person / month" : " / month"}
                          </strong>
                        )}
                        <span className={`room-status ${room.status}`}>
                          {room.status === "maintenance"
                            ? "Under Maintenance"
                            : room.status === "available"
                              ? "Available"
                              : property.type === "Dormitory" || property.type === "Boarding house"
                                ? "Fully Occupied"
                                : "Reserved"}
                        </span>
                        <small>
                          {property.type === "Dormitory" || property.type === "Boarding house"
                            ? `${room.occupied_slots} / ${room.max_occupants} occupants · ${room.slots_remaining} slot(s) remaining`
                            : `Capacity: ${room.max_occupants} occupants`}
                        </small>
                        {room.description && <p>{room.description}</p>}
                        {property.type === "Apartment" && (
                          <small>
                            {Number(room.bedrooms) > 0 || Number(room.bathrooms) > 0
                              ? [
                                  Number(room.bedrooms) > 0 && `${room.bedrooms} bedrooms`,
                                  Number(room.bathrooms) > 0 && `${room.bathrooms} bathrooms`,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")
                              : "Studio"}
                          </small>
                        )}
                      </div>
                      <button className="btn btn-accent btn-sm" type="button" disabled={room.status !== "available"} onClick={() => requestRoom(room)}>
                        Request this room
                      </button>
                    </article>
                  ))}
                  {!property.room_list.length && (
                    <p className="empty room-empty">
                      No individual rooms have been listed yet. Contact the
                      property team for details.
                    </p>
                  )}
                </div>}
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
                    {ownerName[0].toUpperCase()}
                  </div>
                  <div>
                    <h3>{ownerName}</h3>
                    <p className="muted">Property owner</p>
                  </div>
                  <a className="btn btn-line btn-sm" href="#ask-question">
                    Contact owner
                  </a>
                </div>
              </section>
            </div>
            <aside className="detail-sidebar" id="contact">
              <Notice error={failed}>{notice}</Notice>
              {user?.role === "seeker" ? (
                <form
                  className="box"
                  ref={bookingRequestRef}
                  onSubmit={(event) => submit(event, "bookings")}
                >
                  <span className="eyebrow">Interested?</span>
                  <h2>Request a booking</h2>
                  <div className="booking-selection-summary" aria-live="polite">
                    <div><span>{property.type === "House" ? "Booking space" : property.type === "Apartment" ? "Selected unit" : "Selected room"}</span><strong>{property.type === "House" ? "Entire house" : selectedRoomData?.label || "Select a room"}</strong></div>
                    <div><span>Monthly rate</span><strong>{monthlyUnitPrice == null ? "Contact owner" : `${formatPrice(monthlyUnitPrice)} / month`}</strong></div>
                  </div>
                  <input type="hidden" name="rental_period" value="monthly" />
                  <div className="booking-fields">
                    <div className="field"><label htmlFor="rental_duration">Rental duration (months)</label><input id="rental_duration" name="rental_duration" type="number" min="1" max="24" value={rentalDuration} onChange={(e) => setRentalDuration(e.target.value)} required /></div>
                    <div className="field"><label htmlFor="guest_count">{property.type === "Dormitory" ? "Slots / occupants" : "Occupants"}</label><input id="guest_count" name="guest_count" type="number" min="1" max={selectedRoomData?.max_occupants || (property.type === "House" ? property.max_occupants : 30)} value={guestCount} onChange={(event) => setGuestCount(event.target.value)} required /></div>
                  </div>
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
                  {property.type !== "House" && <div className="field">
                    <label htmlFor="room_id">Room</label>
                    <select id="room_id" name="room_id" value={selectedRoom} onChange={(e) => updateSelectedRoom(e.target.value)} required>
                      <option value="">Select a {property.type === "Apartment" ? "unit" : "room"}</option>
                      {property.room_list
                        .filter((room) => room.status === "available")
                        .map((room) => (
                          <option key={room.id} value={room.id}>
                            {room.label} · {room.slots_remaining ?? room.max_occupants} slot(s) available
                          </option>
                        ))}
                    </select>
                  </div>}
                  <div className="field">
                    <label htmlFor="note">Note (optional)</label>
                    <textarea id="note" name="note" rows="3" />
                  </div>
                  <div className="rental-estimate" aria-live="polite">
                    <span>Estimated total</span>
                    <strong>{estimatedTotal == null ? "Monthly rate unavailable" : formatPrice(estimatedTotal)}</strong>
                  </div>
                  <p className="booking-request-note">Your request will be sent to the property owner for review.</p>
                  <button
                    className="btn btn-accent"
                    type="submit"
                    disabled={submitting || (property.type === "House" && property.available < 1)}
                  >
                    {submitting ? "Sending…" : property.type === "House" && property.available < 1 ? "House reserved" : "Send booking request"}
                  </button>
                </form>
              ) : (
                <div className="box" ref={bookingRequestRef}>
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
                id="ask-question"
                onSubmit={(event) => submit(event, "inquiries")}
              >
                <span className="eyebrow">Contact the owner</span>
                <h2>Ask a question</h2>
                <p className="inquiry-description">Send a message to the property owner. This is separate from a booking request.</p>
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
      {galleryOpen && <GalleryModal property={property} user={user} startTab={galleryTab} photosOnly={galleryPhotosOnly} onClose={() => setGalleryOpen(false)} onRequestRoom={requestRoom} />}
      <SiteFooter />
    </>
  );
}

export default DetailPage;
