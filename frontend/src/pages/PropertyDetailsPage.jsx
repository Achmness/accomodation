import { Link, useParams } from "react-router-dom";
import { useState } from "react";
import { api } from "../services/api.js";
import Notice from "../components/common/Notice.jsx";
import LocationMap from "../components/maps/LocationMap.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import { formatPrice } from "../utils/app.js";

function DetailPage({ user }) {
  const { id: propertyId } = useParams();
  const { data, error, loading } = useLoad(
    () => api(`/api/properties/${propertyId}/`),
    [propertyId],
  );
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  if (loading) return <main className="page-loading">Loading property…</main>;
  if (error)
    return (
      <main className="container content-page">
        <Notice error>{error}</Notice>
        <Link to="/properties">Back to properties</Link>
      </main>
    );
  const property = data.property;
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
          ? `Booking request #${result.id} sent. You'll hear back once it's reviewed.`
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
                <div
                  className={`detail-photo card-img g${property.id % 4}`}
                  style={
                    property.image
                      ? { backgroundImage: `url("${property.image}")` }
                      : undefined
                  }
                  role="img"
                  aria-label={`Photo of ${property.name}`}
                >
                  {!property.image && <span>Property photo not available</span>}
                </div>
              </section>
              <section className="detail-section" id="prices">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">Monthly rent</span>
                    <h2>Prices</h2>
                  </div>
                </div>
                <p className="detail-price-large">
                  {formatPrice(property.price)}
                  <small> per month at this property</small>
                </p>
                <p className="muted">
                  Individual room prices and availability are listed in the room
                  information section.
                </p>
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
                        <a className="btn btn-dark btn-sm" href="#contact">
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
                    <select id="room_id" name="room_id">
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
                    className="btn btn-dark"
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
                        className="btn btn-dark"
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
                  className="btn btn-line"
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
      <SiteFooter />
    </>
  );
}

export default DetailPage;
