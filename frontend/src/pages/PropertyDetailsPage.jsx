import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../services/api.js";
import useLoad from "../hooks/useLoad.js";
import Notice from "../components/common/Notice.jsx";
import LocationMap from "../components/maps/LocationMap.jsx";
import PropertyPreviewCard from "../components/maps/PropertyPreviewCard.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import { formatPrice } from "../utils/app.js";
import { PROPERTY_BACK_ORIGINS } from "../utils/propertyNavigation.js";
import { roomTypeLabel, floorLabel, crTypeLabel, genderPolicyLabel, electricityBillingLabel, waterBillingLabel } from "../utils/rooms.js";
import "./PropertyDetailsPage.css";
import GalleryModal from "../components/property/GalleryModal.jsx";
import RoomComparisonModal from "../components/comparison/RoomComparisonModal.jsx";

const availableSlotsLabel = (value) => {
  const count = Number(value);
  if (!Number.isFinite(count) || count <= 0) return "";
  return `${count} ${count === 1 ? "slot" : "slots"} available`;
};

function DetailPage({ user }) {
  const { id: propertyId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const previewRoles = ["owner", "staff", "admin"];
  const requestedPreviewSource = new URLSearchParams(location.search).get("from");
  const previewRole = previewRoles.includes(user?.role)
    ? user.role
    : previewRoles.includes(requestedPreviewSource)
      ? requestedPreviewSource
      : null;
  const isPreviewMode = Boolean(previewRole);
  const locationOrigin =
    !isPreviewMode &&
    typeof location.state?.backTo === "string" &&
    /^\/(?!\/)/.test(location.state.backTo)
      ? {
          backTo: location.state.backTo,
          backLabel:
            typeof location.state.backLabel === "string" && location.state.backLabel.trim()
              ? location.state.backLabel.trim()
              : "Back to properties",
        }
      : null;
  const queryOrigin = !isPreviewMode ? PROPERTY_BACK_ORIGINS[requestedPreviewSource] : null;
  const seekerOrigin = locationOrigin || queryOrigin;
  const backTo = isPreviewMode
    ? "/dashboard?tab=Accommodations"
    : seekerOrigin?.backTo || "/properties";
  const backLabelText = previewRole === "admin"
    ? "Back to Admin Dashboard"
    : isPreviewMode
      ? "Back to Accommodations"
      : seekerOrigin?.backLabel || "Back to properties";
  const backLabel = `← ${backLabelText}`;
  const { data, error, loading } = useLoad(
    () => api(`/api/properties/${propertyId}/`),
    [propertyId],
  );
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [noticeScope, setNoticeScope] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [roomComparisonOpen, setRoomComparisonOpen] = useState(false);
  const [galleryTab, setGalleryTab] = useState("Photos");
  const [galleryPhotosOnly, setGalleryPhotosOnly] = useState(false);
  const [mapPreviewOpen, setMapPreviewOpen] = useState(true);
  const bookingRequestRef = useRef(null);
  const [rentalDuration, setRentalDuration] = useState(1);
  const [selectedRoom, setSelectedRoom] = useState("");
  const [guestCount, setGuestCount] = useState(1);
  const [activeSection, setActiveSection] = useState("rooms");
  const [showAllRooms, setShowAllRooms] = useState(false);
  const [photoFilter, setPhotoFilter] = useState("room");
  const [rentalDurationPrefilled, setRentalDurationPrefilled] = useState(false);
  const property = data?.property;
  const seekerPreferences = data?.seeker_preferences;
  const suitability = property?.suitability;
  useEffect(() => {
    if (rentalDurationPrefilled) return;
    const months = Number(seekerPreferences?.planned_stay_months);
    if (Number.isFinite(months) && months >= 1) {
      setRentalDuration(months);
      setRentalDurationPrefilled(true);
    }
  }, [seekerPreferences, rentalDurationPrefilled]);
  useEffect(() => {
  }, [property?.id]);
  useEffect(() => {
    setMapPreviewOpen(true);
  }, [property?.id]);
  const isWholeListing = property?.type === "House" || property?.type === "Apartment";
  const isPropertyAvailable = property?.status === "active" && property.available > 0;
  const ownerName = property?.owner_name?.trim() || "Property owner";
  const monthlyPricingRows = (property?.rental_pricing || []).filter((price) => price.period === "monthly");
  const monthlyPricing = monthlyPricingRows.find((price) => price.room_id == null) || monthlyPricingRows[0];
  const monthlyRate = property?.type === "Dormitory"
    ? Math.min(...(property?.room_list || []).filter((room) => Number(room.price) > 0).map((room) => Number(room.price)), Number.POSITIVE_INFINITY)
    : monthlyPricing?.price ?? property?.price;
  const activeRoom = selectedRoom ? Number(selectedRoom) : null;
  const selectedRoomData = property?.room_list?.find((room) => room.id === activeRoom);
  const monthlyUnitPrice = selectedRoomData?.price ?? property?.price;
  const estimatedTotal = monthlyUnitPrice == null
    ? null
    : Number(monthlyUnitPrice) * Number(rentalDuration) * (property?.type === "Dormitory" ? Number(guestCount) : 1);
  const roomRateUnit = property?.type === "Dormitory" ? "person / month" : "month";
  const headerRate = selectedRoomData?.price ?? monthlyRate;
  const availableRoomTotal = (property?.room_list || []).filter((room) => room.status === "available").length;
  const formatRoomLabel = (room) => {
    const label = String(room?.label || "").trim();
    if (!label) return `Room ${room?.id ?? ""}`.trim();
    return /^\d+$/.test(label) ? `Room ${label}` : label;
  };
  const roomOccupancyLabel = (room) => {
    const occupied = Number(room?.occupied_slots ?? 0);
    const capacity = Number(room?.max_occupants ?? 0);
    const slots = Number(room?.slots_remaining ?? room?.max_occupants ?? 0);
    return `${occupied} / ${capacity} occupants · ${slots} ${slots === 1 ? "slot" : "slots"} remaining`;
  };
  const roomPolicyMeta = (room) =>
    [floorLabel(room?.floor), crTypeLabel(room?.cr_type), genderPolicyLabel(room?.gender_policy)]
      .filter(Boolean);
  const roomUtilityMeta = (room) =>
    [electricityBillingLabel(room?.electricity_billing), waterBillingLabel(room?.water_billing)]
      .filter(Boolean);
  const roomStatusLabel = (room) => {
    if (room?.status === "maintenance") return "Under Maintenance";
    if (room?.status === "available") return "Available";
    return property?.type === "Dormitory" || property?.type === "Boarding house"
      ? "Fully Occupied"
      : "Reserved";
  };
  const galleryImages = useMemo(() => [...(property?.images || []).filter((image) => !image.room_id), ...(property?.room_list || []).flatMap((room) => (room.images || []).map((image) => ({ ...image, room_label: room.label })))], [property]);
  const orderedGalleryImages = useMemo(() => {
    if (!selectedRoomData?.id) return galleryImages;
    const roomId = selectedRoomData.id;
    const score = (photo) => (photo.room_id === roomId ? 2 : photo.category === "room" ? 1 : 0);
    return [...galleryImages].sort((first, second) => score(second) - score(first));
  }, [galleryImages, selectedRoomData?.id]);
  const visibleGalleryImages = useMemo(() => {
    if (!selectedRoomData || photoFilter === "all") return orderedGalleryImages;
    if (photoFilter === "shared") return orderedGalleryImages.filter((photo) => !photo.room_id);
    return orderedGalleryImages.filter((photo) => !photo.room_id || photo.room_id === selectedRoomData.id);
  }, [orderedGalleryImages, photoFilter, selectedRoomData?.id]);
  const updateSelectedRoom = (roomId) => {
    setSelectedRoom(roomId ? String(roomId) : "");
    setRentalDuration((current) => Math.max(Number(current) || 1, 1));
  };
  const requestRoom = (room) => {
    if (!property) return;
    const params = new URLSearchParams(location.search);
    if (property.type === "House") {
      if (property.available < 1) return;
      setSelectedRoom("");
      params.delete("room");
    } else {
      if (!room || room.status !== "available") return;
      updateSelectedRoom(String(room.id));
      params.set("room", String(room.id));
    }
    setShowAllRooms(false);
    setGalleryOpen(false);
    setNotice("");
    setFailed(false);
    setNoticeScope("");
    const search = params.toString();
    navigate({ pathname: location.pathname, search: search ? `?${search}` : "", state: location.state });
    window.requestAnimationFrame(() => window.scrollTo(0, 0));
  };
  const revealRoomSwitcher = () => {
    setShowAllRooms(true);
    window.requestAnimationFrame(() => {
      document.getElementById("rooms")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  const scrollToRoomDetails = () => {
    document.getElementById("rooms")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  useEffect(() => {
    if (!property) return;
    const roomParam = new URLSearchParams(location.search).get("room");
    if (!roomParam) {
      setSelectedRoom("");
      setShowAllRooms(false);
      return;
    }
    const room = property.room_list?.find((item) => String(item.id) === roomParam);
    if (room?.status === "available") {
      setSelectedRoom(String(room.id));
      setShowAllRooms(false);
      setFailed(false);
    } else {
      setSelectedRoom("");
      setFailed(true);
      setNoticeScope("");
      setNotice("That room is no longer available. Please choose another room.");
    }
  }, [property, location.search]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.search]);
  useEffect(() => {
    setPhotoFilter(selectedRoomData ? "room" : "all");
  }, [selectedRoomData?.id]);
  useEffect(() => {
    if (!property || !("IntersectionObserver" in window)) return undefined;
    const sections = ["rooms", "photos", "facilities", "rules", "about", "location"]
      .map((id) => document.getElementById(id))
      .filter(Boolean);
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
        <Link to={backTo}>{backLabel}</Link>
      </main>
    );
  if (!property) return <main className="container content-page"><Notice error>Property data was empty.</Notice><Link to={backTo}>{backLabel}</Link></main>;
  const submit = async (event, endpoint) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = Object.fromEntries(new FormData(formElement).entries());
    setSubmitting(true);
    setFailed(false);
    setNotice("");
    setNoticeScope(endpoint);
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
      const roomField = formElement.elements.namedItem("room_id");
      if (endpoint === "bookings" && roomField) roomField.value = selectedRoom;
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
  const mapRate = Number.isFinite(Number(monthlyRate)) && Number(monthlyRate) > 0
    ? monthlyRate
    : property.price;
  const mapPreviewCard = (
    <PropertyPreviewCard
      property={property}
      price={mapRate}
      available={isPropertyAvailable}
      onClose={() => setMapPreviewOpen(false)}
      ctaLabel={isPropertyAvailable ? "View available rooms" : "Unavailable"}
      onCta={isPropertyAvailable ? scrollToRoomDetails : undefined}
      ctaAriaLabel={
        isPropertyAvailable
          ? "View available room details"
          : "Unavailable"
      }
    />
  );
  return (
    <>
      <section className="detail">
        <div className="detail-container">
          {isPreviewMode && (
            <div className="detail-preview-banner" role="status">
              <span>Preview mode — viewing listing as a seeker</span>
              <Link to={backTo}>
                Return to {previewRole === "admin" ? "Admin Dashboard" : "Accommodations"}
              </Link>
            </div>
          )}
          <header className="detail-heading">
            <Link to={backTo} className="detail-back">
              {backLabel}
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
                  {headerRate == null || !Number.isFinite(Number(headerRate))
                    ? "Contact for rate"
                    : formatPrice(headerRate)}
                  {headerRate != null && Number.isFinite(Number(headerRate)) && (
                    <small>/ {roomRateUnit}</small>
                  )}
                </p>
                <span
                  className={`property-availability ${isPropertyAvailable ? "is-available" : "is-unavailable"}`}
                >
                  {selectedRoomData
                    ? `${formatRoomLabel(selectedRoomData)} · ${availableSlotsLabel(selectedRoomData.slots_remaining ?? selectedRoomData.max_occupants) || "Unavailable"}`
                    : isPropertyAvailable
                      ? "Available"
                      : "Unavailable"}
                </span>
                {!isPreviewMode && (
                  <a className="btn btn-accent btn-sm" href="#owner">
                    Contact owner
                  </a>
                )}
              </div>
            </div>
          </header>
          {!isPreviewMode && user?.role === "seeker" && (
            suitability ? (
              <section className="detail-match" aria-label="Your suitability match">
                <div className="detail-match-head">
                  <div>
                    <span className="eyebrow">Personal suitability</span>
                    <strong>{suitability.score}% match</strong>
                  </div>
                  <Link className="text-link" to="/properties?preferences=1">
                    Edit preferences
                  </Link>
                </div>
                <div className="detail-match-grid">
                  {suitability.breakdown.map((item) => (
                    <div className="detail-match-row" key={item.key}>
                      <div className="detail-match-label">
                        <span>{item.label}</span>
                        <strong>{item.score}%</strong>
                      </div>
                      <div className="detail-match-bar" aria-hidden="true">
                        <i style={{ width: `${item.score}%` }} />
                      </div>
                      <small>{item.detail}</small>
                    </div>
                  ))}
                </div>
                {suitability.preferences?.length > 0 && (
                  <div className="detail-pref-match">
                    <div className="detail-pref-match-head">
                      <span className="eyebrow">Preference match</span>
                      <span>
                        {suitability.matched_count} of {suitability.requested_count} matched
                      </span>
                    </div>
                    <ul className="detail-pref-chips">
                      {suitability.preferences.map((item) => {
                        const unconfirmed = !item.confirmed;
                        const state = unconfirmed
                          ? "needs-check"
                          : item.matched
                            ? "is-match"
                            : "is-miss";
                        return (
                          <li className={`detail-pref-chip ${state}`} key={item.key}>
                            <span className="detail-pref-chip-label">{item.label}</span>
                            <span className="detail-pref-chip-tag">
                              {unconfirmed
                                ? item.matched
                                  ? "Confirm with owner"
                                  : "Ask owner"
                                : item.matched
                                  ? "Matched"
                                  : "Not matched"}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    {suitability.preferences.some((item) => !item.confirmed) && (
                      <p className="detail-pref-note">
                        Unconfirmed needs are matched by keyword or missing from this
                        property&apos;s rules &amp; policy. Confirm them with the owner
                        before booking.
                      </p>
                    )}
                  </div>
                )}
              </section>
            ) : (
              <section className="detail-match detail-match--empty">
                <div>
                  <span className="eyebrow">Personal suitability</span>
                  <p>
                    Set your preferences to see how well this place fits your budget,
                    location, and needs.
                  </p>
                </div>
                <Link className="btn btn-accent btn-sm" to="/properties?preferences=1">
                  Set preferences
                </Link>
              </section>
            )
          )}
          <nav className="detail-tabs" aria-label="Property information">
            {[
              ["rooms", property.type === "House" ? "Property information" : "Room information"],
              ["photos", "Photos"],
              ["facilities", "Amenities"],
              ["rules", "Rules & policy"],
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
              <section className="detail-section" id="rooms">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">
                      {selectedRoomData && !showAllRooms
                        ? "Selected room"
                        : isWholeListing
                          ? "Property details"
                          : "Room details"}
                    </span>
                    <h2>
                      {selectedRoomData && !showAllRooms
                        ? formatRoomLabel(selectedRoomData)
                        : isWholeListing
                          ? `${property.type} listing`
                          : property.type === "Dormitory"
                            ? "Room information"
                            : "Room details"}
                    </h2>
                  </div>
                  <div className="detail-section-actions">
                    {property.type !== "House" && (
                      selectedRoomData && !showAllRooms ? (
                        <button
                          type="button"
                          className="btn btn-line btn-sm detail-switch-room"
                          onClick={() => setShowAllRooms(true)}
                        >
                          Switch room ({availableRoomTotal} available)
                        </button>
                      ) : (
                        <p>
                          {property.available} of {property.rooms}{" "}
                          {property.type === "Apartment" ? "units" : "rooms"} available
                        </p>
                      )
                    )}
                    {property.room_list.length >= 2 && (
                      <button
                        type="button"
                        className="btn btn-line btn-sm"
                        onClick={() => setRoomComparisonOpen(true)}
                      >
                        Compare rooms
                      </button>
                    )}
                  </div>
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
                ) : selectedRoomData && !showAllRooms ? (
                  <article className="room-offer room-offer--selected">
                    <div className="room-offer-icon" aria-hidden="true">
                      ⌂
                    </div>
                    <div className="room-offer-info">
                      <h3>{formatRoomLabel(selectedRoomData)}</h3>
                      <strong className="room-monthly-price">
                        {formatPrice(selectedRoomData.price)} / {roomRateUnit}
                      </strong>
                      <span className={`room-status ${selectedRoomData.status}`}>
                        {roomStatusLabel(selectedRoomData)}
                      </span>
                      <small>{roomOccupancyLabel(selectedRoomData)}</small>
                      {selectedRoomData.room_type && (
                        <small>{roomTypeLabel(selectedRoomData.room_type)}</small>
                      )}
                      {roomPolicyMeta(selectedRoomData).length > 0 && (
                        <small>{roomPolicyMeta(selectedRoomData).join(" · ")}</small>
                      )}
                      {roomUtilityMeta(selectedRoomData).length > 0 && (
                        <small>{roomUtilityMeta(selectedRoomData).join(" · ")}</small>
                      )}
                      {(selectedRoomData.inclusions || []).length > 0 && (
                        <div className="room-inclusion-chips">
                          {selectedRoomData.inclusions.map((item) => (
                            <span key={item}>{item}</span>
                          ))}
                        </div>
                      )}
                      {selectedRoomData.description ? (
                        <p>{selectedRoomData.description}</p>
                      ) : (
                        <p className="muted">No additional room details have been provided.</p>
                      )}
                      {property.type === "Apartment" && (
                        <small>
                          {Number(selectedRoomData.bedrooms) > 0 || Number(selectedRoomData.bathrooms) > 0
                            ? [
                                Number(selectedRoomData.bedrooms) > 0 && `${selectedRoomData.bedrooms} bedrooms`,
                                Number(selectedRoomData.bathrooms) > 0 && `${selectedRoomData.bathrooms} bathrooms`,
                              ]
                                .filter(Boolean)
                                .join(" · ")
                            : "Studio"}
                        </small>
                      )}
                    </div>
                    <div className="room-offer-actions">
                      <span className="room-selected-badge">Selected</span>
                    </div>
                  </article>
                ) : (
                  <div className="room-list">
                    {property.room_list.map((room) => (
                      <article
                        className={`room-offer${room.id === selectedRoomData?.id ? " is-selected" : ""}`}
                        key={room.id}
                      >
                        <div className="room-offer-icon" aria-hidden="true">
                          ⌂
                        </div>
                        <div className="room-offer-info">
                          <h3>{formatRoomLabel(room)}</h3>
                          <strong className="room-monthly-price">
                            {formatPrice(room.price)} / {roomRateUnit}
                          </strong>
                          <span className={`room-status ${room.status}`}>
                            {roomStatusLabel(room)}
                          </span>
                          <small>
                            {property.type === "Dormitory" || property.type === "Boarding house"
                              ? roomOccupancyLabel(room)
                              : `Capacity: ${room.max_occupants} occupants`}
                          </small>
                          {room.room_type && (
                            <small>{roomTypeLabel(room.room_type)}</small>
                          )}
                          {roomPolicyMeta(room).length > 0 && (
                            <small>{roomPolicyMeta(room).join(" · ")}</small>
                          )}
                          {roomUtilityMeta(room).length > 0 && (
                            <small>{roomUtilityMeta(room).join(" · ")}</small>
                          )}
                          {(room.inclusions || []).length > 0 && (
                            <div className="room-inclusion-chips">
                              {room.inclusions.map((item) => (
                                <span key={item}>{item}</span>
                              ))}
                            </div>
                          )}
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
                        <div className="room-offer-actions">
                          {isPreviewMode ? null : selectedRoomData && room.id === selectedRoomData.id ? (
                            <span className="room-selected-badge">Selected</span>
                          ) : (
                            <button
                              className="btn btn-accent btn-sm"
                              type="button"
                              disabled={room.status !== "available"}
                              onClick={() => requestRoom(room)}
                            >
                              {room.status !== "available"
                                ? "Unavailable"
                                : selectedRoomData
                                  ? "Select this room"
                                  : "Request this room"}
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                    {!property.room_list.length && (
                      <p className="empty room-empty">
                        No individual rooms have been listed yet. Contact the
                        property team for details.
                      </p>
                    )}
                  </div>
                )}
              </section>
              <section className="detail-section" id="photos">
                <div className="detail-section-heading detail-section-heading--gallery">
                  <div>
                    <span className="eyebrow">Gallery</span>
                    <h2>Photos</h2>
                  </div>
                  {orderedGalleryImages.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={() => {
                        setGalleryTab("Photos");
                        setGalleryPhotosOnly(true);
                        setGalleryOpen(true);
                      }}
                    >
                      View all {orderedGalleryImages.length} photos
                    </button>
                  )}
                </div>
                {selectedRoomData && (
                  <div className="detail-photo-filters" role="group" aria-label="Filter photos">
                    {[
                      ["room", "Selected room"],
                      ["shared", "Shared & facilities"],
                      ["all", "All photos"],
                    ].map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        className={photoFilter === value ? "is-active" : ""}
                        aria-pressed={photoFilter === value}
                        onClick={() => setPhotoFilter(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {visibleGalleryImages.length ? (
                  <div className="detail-gallery">
                    {visibleGalleryImages.slice(0, 5).map((photo) => {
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
                ) : orderedGalleryImages.length ? (
                  <p className="muted detail-empty">No photos match this filter yet.</p>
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
                    <h2>Amenities</h2>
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
                    Amenities have not been provided yet.
                  </p>
                )}
              </section>
              <section className="detail-section" id="rules">
                <div className="detail-section-heading">
                  <div>
                    <span className="eyebrow">Before requesting a booking</span>
                    <h2>Rules &amp; policy</h2>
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
                    Rules &amp; policy have not been provided yet. Please ask the owner
                    if you have questions.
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
                      points={[{ ...property, price: mapRate }]}
                      className="map-frame detail-map"
                      center={[Number(property.lat), Number(property.lng)]}
                      zoom={16}
                      zoomControlPosition="bottomright"
                      priceBadges
                      preview={{ ...property, card: mapPreviewCard }}
                      previewOpen={mapPreviewOpen}
                      onMarkerClick={() =>
                        setMapPreviewOpen((open) => !open)
                      }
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
                  {!isPreviewMode && (
                    <a className="btn btn-line btn-sm" href="#ask-question">
                      Contact owner
                    </a>
                  )}
                </div>
              </section>
            </div>
            <aside className="detail-sidebar" id="contact">
              {isPreviewMode ? (
                <div className="box detail-preview-note" role="note">
                  <span className="eyebrow">Read-only preview</span>
                  <p>Preview mode — booking and inquiry actions are only available to seeker accounts.</p>
                </div>
              ) : (
                <>
              {notice && !noticeScope && <Notice error={failed}>{notice}</Notice>}
              {user?.role === "seeker" ? (
                <form
                  className="box"
                  ref={bookingRequestRef}
                  onSubmit={(event) => submit(event, "bookings")}
                >
                  <span className="eyebrow">Interested?</span>
                  <h2>Request a booking</h2>
                  <div className="booking-selection-summary" aria-live="polite">
                    <div>
                      <span>{property.type === "House" ? "Booking space" : property.type === "Apartment" ? "Selected unit" : "Selected room"}</span>
                      <strong>{property.type === "House" ? "Entire house" : selectedRoomData ? formatRoomLabel(selectedRoomData) : "Select a room"}</strong>
                    </div>
                    <div>
                      <span>Monthly rate</span>
                      <strong>{monthlyUnitPrice == null ? "Contact owner" : `${formatPrice(monthlyUnitPrice)} / ${roomRateUnit}`}</strong>
                    </div>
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
                  {property.type !== "House" && (
                    <div className="field booking-room-field">
                      <span className="field-label">Room</span>
                      {selectedRoomData ? (
                        <div className="booking-room-locked">
                          <span className="booking-room-locked-copy">
                            <strong>{formatRoomLabel(selectedRoomData)}</strong>
                            <small>
                              {availableSlotsLabel(selectedRoomData.slots_remaining ?? selectedRoomData.max_occupants) || "Unavailable"}
                            </small>
                          </span>
                          <button type="button" className="booking-room-switch" onClick={revealRoomSwitcher}>
                            Switch
                          </button>
                        </div>
                      ) : (
                        <button type="button" className="booking-room-choose" onClick={revealRoomSwitcher}>
                          Choose a {property.type === "Apartment" ? "unit" : "room"}
                        </button>
                      )}
                      <input type="hidden" name="room_id" value={selectedRoom} />
                    </div>
                  )}
                  <div className="field">
                    <label htmlFor="note">Note (optional)</label>
                    <textarea id="note" name="note" rows="3" />
                  </div>
                  <div className="rental-estimate" aria-live="polite">
                    <span>Estimated total</span>
                    <strong>{estimatedTotal == null ? "Monthly rate unavailable" : formatPrice(estimatedTotal)}</strong>
                  </div>
                  <p className="booking-request-note">Your request will be sent to the property owner for review.</p>
                  {user.identity_verification_status !== "approved" && (
                    <Notice error>
                      Complete{" "}
                      <Link to="/my-minglarent?tab=verification">Identity Verification</Link>{" "}
                      before sending a booking request. Only Admins review your ID.
                    </Notice>
                  )}
                  {notice && noticeScope === "bookings" && <Notice error={failed}>{notice}</Notice>}
                  <button
                    className="btn btn-accent"
                    type="submit"
                    disabled={submitting || user.identity_verification_status !== "approved" || (property.type === "House" ? property.available < 1 : !selectedRoomData)}
                  >
                    {submitting ? "Sending…" : user.identity_verification_status !== "approved" ? "Verify identity to book" : property.type === "House" && property.available < 1 ? "House reserved" : "Send booking request"}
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
                {notice && noticeScope === "inquiries" && <Notice error={failed}>{notice}</Notice>}
                <button
                  className="btn btn-accent"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? "Sending…" : "Send message"}
                </button>
              </form>
                </>
              )}
            </aside>
          </div>
        </div>
      </section>
      {roomComparisonOpen && property.room_list.length >= 2 && (
        <RoomComparisonModal
          property={property}
          onClose={() => setRoomComparisonOpen(false)}
        />
      )}
      {galleryOpen && <GalleryModal property={property} user={user} startTab={galleryTab} photosOnly={galleryPhotosOnly} onClose={() => setGalleryOpen(false)} onRequestRoom={isPreviewMode ? undefined : requestRoom} />}
      <SiteFooter />
    </>
  );
}

export default DetailPage;
