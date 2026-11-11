import { useCallback, useEffect, useState } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useParams,
  useNavigate,
  useSearchParams,
  useLocation,
} from "react-router-dom";
import { CircleMarker, MapContainer, Popup, TileLayer, useMapEvents } from "react-leaflet";
import { api, refreshCsrf } from "./api.js";

const TYPES = ["Boarding house", "Apartment", "House", "Dormitory"];
const formatPrice = (value) => `₱${Number(value || 0).toLocaleString()}`;
const staffRole = (user) => user && ["admin", "owner", "staff"].includes(user.role);

function useLoad(load, deps = []) {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const reload = useCallback(async () => {
    setState((old) => ({ ...old, loading: true, error: "" }));
    try {
      const data = await load();
      setState({ data, error: "", loading: false });
    } catch (error) {
      setState({ data: null, error: error.message, loading: false });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

function Notice({ children, error = false }) {
  if (!children) return null;
  return <div className={`notice ${error ? "notice-error" : ""}`} role="status">{children}</div>;
}

function LogoMark() {
  return <svg className="mark" viewBox="0 0 45 26" aria-hidden="true"><path d="M13 0a13 13 0 0 0 0 26z" /><path d="M16 0a13 13 0 0 1 0 26z" /><path d="M45 0a13 13 0 0 0 0 26z" /></svg>;
}

function Header({ user, onLogout }) {
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const isBrowse = pathname === "/properties";
  const isHome = pathname === "/";
  const updateFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next);
  };
  return (
    <header className={`site-header ${isBrowse ? "site-header--browse" : isHome ? "site-header--overlay" : ""}`}>
      <div className="container header-inner">
        <Link to="/" className="logo"><LogoMark /><span>Staybnb<br />Real Estate</span></Link>
        {isBrowse ? <form className="browse-header-search" action="/properties" role="search">
          <input type="search" name="q" defaultValue={params.get("q") || ""} placeholder="Search location or property" aria-label="Search location or property" />
          <input type="hidden" name="type" value={params.get("type") || ""} />
          <input type="hidden" name="max_price" value={params.get("max_price") || ""} />
          <input type="hidden" name="sort" value={params.get("sort") || "newest"} />
          <button className="btn btn-dark" type="submit">Search</button>
        </form> : <nav className="main-nav" aria-label="Main navigation"><ul>
            <li><Link to="/properties">Properties</Link></li>
            <li><a href="/#about">About</a></li>
            <li><a href="/#categories">Categories</a></li>
            <li><a href="/#map">Map</a></li>
            <li><a href="/#contact">Contact</a></li>
          </ul></nav>}
        <div className="header-actions">
          {staffRole(user) && <Link className="btn btn-sand" to="/dashboard">Dashboard</Link>}
          {user ? <button className="btn btn-ghost" onClick={onLogout}>Log out</button> : <>
            <Link className="btn btn-ghost" to="/login">Log in</Link>
            <Link className="btn btn-dark" to="/register">Sign up</Link>
          </>}
          <button className="nav-toggle" aria-label="Menu" onClick={() => document.querySelector(".main-nav")?.classList.toggle("open")}>☰</button>
        </div>
      </div>
      {isBrowse && <div className="browse-tools"><form className="filters browse-filters" onSubmit={(event) => event.preventDefault()}>
        <label><span>Property type</span><select value={params.get("type") || ""} onChange={(event) => updateFilter("type", event.target.value)}><option value="">All types</option>{TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
        <label><span>Maximum monthly price</span><input type="number" min="1" value={params.get("max_price") || ""} onChange={(event) => updateFilter("max_price", event.target.value)} placeholder="Any price" /></label>
        <label><span>Sort by</span><select value={params.get("sort") || "newest"} onChange={(event) => updateFilter("sort", event.target.value)}><option value="newest">Newest</option><option value="price_low">Price: low to high</option><option value="price_high">Price: high to low</option><option value="name">Name</option></select></label>
        {(params.get("q") || params.get("type") || params.get("max_price")) && <Link className="btn btn-line" to="/properties">Clear</Link>}
      </form></div>}
    </header>
  );
}

function SiteFooter() {
  return <footer className="site-footer"><div className="container footer-top">
    <div><h2>Property, considered differently.</h2><p>Staybnb helps you discover, compare and pin the places worth living in.</p></div>
    <div className="footer-cols"><div><h4>Navigate</h4><Link to="/properties">Properties</Link><a href="/#about">About</a><a href="/#map">Map</a></div>
      <div><h4>Accounts</h4><Link to="/login">Log in</Link><Link to="/register">Sign up</Link><Link to="/register">List a property</Link></div>
      <div><h4>Support</h4><a href="mailto:help@staybnb.example">Help center</a><a href="mailto:help@staybnb.example">Safety</a><a href="mailto:help@staybnb.example">Contact</a></div></div>
  </div><div className="footer-brand" aria-hidden="true"><LogoMark /><span>Staybnb<br />Real Estate</span></div>
  <div className="container footer-bottom"><span>© 2026 Staybnb</span><span>Privacy Policy · Terms &amp; Conditions</span></div></footer>;
}

function PropertyCard({ property }) {
  return (
    <Link className="card" to={`/properties/${property.id}`}>
      <div className={`card-img g${property.id % 4}`} style={property.image ? { backgroundImage: `url("${property.image}")` } : undefined}>
        {property.featured && <span className="tag">Featured</span>}
      </div>
      <div className="card-row"><h3>{property.name}</h3><span>{formatPrice(property.price)}</span></div>
      <p>{[property.address, property.city].filter(Boolean).join(", ")}</p>
    </Link>
  );
}

function LocationMap({ points, className = "", highlightedId = null }) {
  const markers = (points || []).filter((item) => item.lat != null && item.lng != null);
  return (
    <div className={`location-map ${className}`}>
      <MapContainer center={[10.3157, 123.8854]} zoom={11} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {markers.map((point) => (
          <CircleMarker
            key={point.id}
            center={[point.lat, point.lng]}
            radius={point.id === highlightedId ? 11 : 8}
            pathOptions={{
              className: `property-map-marker${point.id === highlightedId ? " is-highlighted" : ""}`,
              color: "#583714",
              fillColor: "#ffeb97",
              fillOpacity: 1,
            }}
          >
            <Popup><Link to={`/properties/${point.id}`}><strong>{point.name}</strong><br />{formatPrice(point.price)} / month</Link></Popup>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}

function MapClickPicker({ onPick }) {
  useMapEvents({
    click(event) {
      onPick(event.latlng.lat, event.latlng.lng);
    },
  });
  return null;
}

function LocationPicker({ lat, lng, onPick }) {
  const hasPin = lat !== "" && lng !== "" && lat != null && lng != null
    && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  const center = hasPin ? [Number(lat), Number(lng)] : [10.3157, 123.8854];
  return <div className="pin-picker"><MapContainer key={center.join(",")} center={center} zoom={hasPin ? 15 : 11} scrollWheelZoom>
    <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
    <MapClickPicker onPick={onPick} />
    {hasPin && <CircleMarker center={center} radius={9} pathOptions={{ color: "#583714", fillColor: "#ffeb97", fillOpacity: 1 }} />}
  </MapContainer><small>Click the map to place or move the property pin. You can also enter coordinates above.</small></div>;
}

function HomePage() {
  const { data, error, loading } = useLoad(() => api("/api/home/"), []);
  if (loading) return <main className="page-loading">Loading Staybnb…</main>;
  if (error) return <main className="container"><Notice error>{error}</Notice></main>;
  const { stats, featured, categories, markers } = data;
  return <>
    <section className="hero">
      <div className="hero-media" />
      <div className="container hero-copy"><h1>Discover a place to stay with more clarity</h1><p>Staybnb helps you understand what truly makes a place worth your attention, from its exact location on the map to its rooms, rent and neighbourhood.</p><Link className="btn btn-sand" to="/properties">Explore properties</Link></div>
    </section>
    <section className="about" id="about"><div className="container about-grid"><div className="halves" aria-hidden="true"><div className="half" /><div className="half" /></div><div><span className="eyebrow">About Staybnb</span><h2>Finding a place to live is rarely as simple as choosing between one address and another.</h2><div className="stat-grid">
      <div className="stat"><small>Active listings across the city</small><b>{stats.listings}</b></div><div className="stat stat--dark"><small>Rooms available to book right now</small><b>{stats.available}</b></div><div className="stat"><small>Rooms listed in total</small><b>{stats.rooms}</b></div><div className="stat"><small>Verified property owners</small><b>{stats.owners}</b></div>
    </div></div></div></section>
    <section className="projects" id="properties"><div className="container center"><span className="eyebrow">Featured properties</span><h2>Ready to find<br />your next place?</h2></div>
      <div className="container card-grid">{featured.map((property) => <PropertyCard key={property.id} property={property} />)}{!featured.length && <p className="empty">No listings yet. Owners can add one from their dashboard.</p>}</div>
      <div className="center"><Link className="btn btn-dark" to="/properties">See more properties</Link></div>
    </section>
    <section className="categories" id="categories"><div className="container"><div className="cat-head"><div><span className="eyebrow">Browse by category</span><h2>Browse our<br />property categories</h2></div><Link className="btn btn-dark" to="/properties">View all</Link></div>
      <div className="cat-grid">{TYPES.map((type, index) => <Link key={type} className={`cat cat--${index + 1}`} to={`/properties?type=${encodeURIComponent(type)}`}><span>{type}</span><small>{categories[type] || 0} listings</small></Link>)}</div>
    </div></section>
    <section className="showcase"><div className="container center"><h2>Not just a listing site,<br />we see the value in places</h2></div><div className="slices" aria-hidden="true"><div /><div /><div /><div /></div><p className="center caption">A curated selection that makes your search more meaningful.</p></section>
    <section className="insights" id="map"><div className="container insights-grid"><div><h2>See exactly where<br />every place is.</h2><ul className="insight-list">
      <li><h3>Pinned by owners</h3><p>Each location is placed on the map by the people who manage it.</p></li><li><h3>Check the neighbourhood</h3><p>Zoom in to see roads, schools and transport nearby.</p></li><li><h3>Navigate in one tap</h3><p>Open any listing and get directions from where you are.</p></li>
    </ul></div><LocationMap points={markers} className="map-frame map-frame--folium" /></div></section>
    <section className="values" id="values"><div className="container values-grid"><div className="values-intro"><span className="eyebrow">Our values</span><p>Staybnb takes a different approach. We simplify the search by focusing on what is relevant, so you can decide with confidence.</p></div>
      <div className="values-title"><h2>Your next move,<br />guided by a stronger strategy</h2></div>
      <article className="vcard"><i className="shape" /><h3>Verified, not crowded</h3><p>A smaller, considered selection beats an endless catalogue. Every listing is checked by its owner.</p></article>
      <article className="vcard"><i className="shape shape--2" /><h3>Located, not guessed</h3><p>Exact map pins mean no surprises about how far the place is from where you need to be.</p></article>
      <article className="vcard"><i className="shape shape--3" /><h3>Transparent, not hidden</h3><p>Live room availability and clear monthly prices, updated by the property team.</p></article>
      <article className="vcard"><i className="shape shape--4" /><h3>Managed, not abandoned</h3><p>Property managers answer inquiries and handle requests, so you are never left waiting.</p></article><div className="vpattern" aria-hidden="true" />
    </div></section>
    <section className="cta" id="contact"><div className="cta-media" /><div className="cta-panel"><h2>Staybnb helps you search with more focus and move with more confidence.</h2><p>Looking for a room, or have a property to list? Create an account and we'll take it from there.</p><div className="cta-actions"><Link className="btn btn-sand" to="/register">Speak with an advisor</Link><a className="btn btn-ghost" href="mailto:help@staybnb.example">help@staybnb.example</a></div></div></section>
    <SiteFooter />
  </>;
}

function BrowsePage() {
  const [params, setParams] = useSearchParams();
  const [hoveredPropertyId, setHoveredPropertyId] = useState(null);
  const query = params.toString();
  const { data, error, loading } = useLoad(() => api(`/api/properties/${query ? `?${query}` : ""}`), [query]);
  if (error) return <main className="browse"><div className="browse-container"><Notice error>{error}</Notice><Link to="/">Return home</Link></div><SiteFooter /></main>;
  return <>
  <section className="browse"><div className="browse-container">
    {error && <Notice error>{error}</Notice>}
    {loading ? <p className="empty browse-empty">Finding properties…</p> : <div className="browse-results">
      <div className="browse-list" aria-label="Property results">{data.results.map((property) => <article className="property-result" key={property.id} onMouseEnter={() => setHoveredPropertyId(property.id)} onMouseLeave={() => setHoveredPropertyId(null)}>
        <Link className={`property-result-image card-img g${property.id % 4}`} to={`/properties/${property.id}`} style={property.image ? { backgroundImage: `url("${property.image}")` } : undefined} aria-label={`View ${property.name}`}>{property.featured && <span className="tag">Featured</span>}</Link>
        <div className="property-result-content"><div className="property-result-title"><div><span className="property-type">{property.type}</span><h2><Link to={`/properties/${property.id}`}>{property.name}</Link></h2></div><p className="property-price">{formatPrice(property.price)}<small>/ month</small></p></div>
          <p className="property-location">{[property.address, property.city].filter(Boolean).join(", ")}</p><p className="property-description">{property.description || "Contact the property team for more details."}</p>
          <p className="property-availability"><strong>{property.available}</strong> of {property.rooms} rooms available</p><Link className="btn btn-line btn-sm" to={`/properties/${property.id}`}>View property</Link>
        </div></article>)}
        {!data.results.length && <p className="empty browse-empty">No properties match those filters. Try changing your search.</p>}</div>
      <aside className="browse-map-panel" aria-label="Map of properties"><LocationMap points={data.results} className="browse-map" highlightedId={hoveredPropertyId} /></aside>
    </div>}
  </div></section><SiteFooter /></>;
}

function DetailPage({ user }) {
  const { id: propertyId } = useParams();
  const { data, error, loading } = useLoad(() => api(`/api/properties/${propertyId}/`), [propertyId]);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  if (loading) return <main className="page-loading">Loading property…</main>;
  if (error) return <main className="container content-page"><Notice error>{error}</Notice><Link to="/properties">Back to properties</Link></main>;
  const property = data.property;
  const submit = async (event, endpoint) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = Object.fromEntries(new FormData(formElement).entries());
    setSubmitting(true);
    setFailed(false);
    setNotice("");
    try {
      const result = await api(`/api/properties/${property.id}/${endpoint}/`, { method: "POST", body: form });
      setNotice(endpoint === "bookings" ? `Booking request #${result.id} sent. You'll hear back once it's reviewed.` : "Message sent. The property team will get back to you.");
      formElement.reset();
    } catch (submitError) {
      setFailed(true);
      setNotice(submitError.status === 401 ? "Please log in with a seeker account to request a booking." : submitError.message);
    } finally {
      setSubmitting(false);
    }
  };
  const facilities = property.facilities.split("\n").map((item) => item.trim()).filter(Boolean);
  const rules = property.rules.split("\n").map((item) => item.trim()).filter(Boolean);
  return <><section className="detail"><div className="detail-container">
    <header className="detail-heading"><Link to="/properties" className="detail-back">← Back to properties</Link><div className="detail-heading-row"><div><span className="property-type">{property.type}{property.status !== "active" ? " · Inactive" : ""}</span><h1>{property.name}</h1><p className="property-location">{[property.address, property.city].filter(Boolean).join(", ")}</p></div><p className="detail-heading-price">{formatPrice(property.price)}<small>per month</small></p></div></header>
    <nav className="detail-tabs" aria-label="Property information">{[["location", "Location"], ["photos", "Photos"], ["prices", "Prices"], ["facilities", "Facilities"], ["rules", "Rules"], ["rooms", "Room information"], ["owner", "Owner"]].map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}</nav>
    <div className="detail-layout"><div className="detail-main">
      <section className="detail-section" id="location"><div className="detail-section-heading"><div><span className="eyebrow">Find your way</span><h2>Property location</h2></div><p>{[property.address, property.city].filter(Boolean).join(", ")}</p></div>
        {property.lat != null && property.lng != null ? <><LocationMap points={[property]} className="map-frame detail-map" /><a className="btn btn-line btn-sm" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${property.lat}&mlon=${property.lng}#map=16/${property.lat}/${property.lng}`}>OpenStreetMap directions</a></> : <p className="empty detail-info-card">The owner hasn't pinned this location yet.</p>}
      </section>
      <section className="detail-section" id="photos"><div className="detail-section-heading"><div><span className="eyebrow">Gallery</span><h2>Photos</h2></div></div><div className={`detail-photo card-img g${property.id % 4}`} style={property.image ? { backgroundImage: `url("${property.image}")` } : undefined} role="img" aria-label={`Photo of ${property.name}`}>{!property.image && <span>Property photo not available</span>}</div></section>
      <section className="detail-section" id="prices"><div className="detail-section-heading"><div><span className="eyebrow">Monthly rent</span><h2>Prices</h2></div></div><p className="detail-price-large">{formatPrice(property.price)}<small> per month at this property</small></p><p className="muted">Individual room prices and availability are listed in the room information section.</p></section>
      <section className="detail-section" id="facilities"><div className="detail-section-heading"><div><span className="eyebrow">Available at this property</span><h2>Facilities</h2></div></div>{facilities.length ? <ul className="detail-list">{facilities.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="muted">Facilities have not been provided yet.</p>}<p className="detail-description">{property.description || "No additional property description has been provided."}</p><dl className="detail-facts"><div><dt>Property type</dt><dd>{property.type}</dd></div><div><dt>Address</dt><dd>{[property.address, property.city].filter(Boolean).join(", ")}</dd></div></dl></section>
      <section className="detail-section" id="rules"><div className="detail-section-heading"><div><span className="eyebrow">Before requesting a booking</span><h2>House rules</h2></div></div>{rules.length ? <ul className="detail-list detail-list--rules">{rules.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="muted">House rules have not been provided yet. Please ask the owner if you have questions.</p>}</section>
      <section className="detail-section" id="rooms"><div className="detail-section-heading"><div><span className="eyebrow">Room details</span><h2>Room information</h2></div><p>{property.available} of {property.rooms} rooms available</p></div><div className="room-list">{property.room_list.map((room) => <article className="room-offer" key={room.id}><div className="room-offer-icon" aria-hidden="true">⌂</div><div className="room-offer-info"><h3>{room.label}</h3><span className={`room-status ${room.status}`}>{room.status}</span></div><p className="room-offer-price">{formatPrice(room.price)}<small>/ month</small></p>{room.status === "available" && <a className="btn btn-dark btn-sm" href="#contact">Request this room</a>}</article>)}{!property.room_list.length && <p className="empty room-empty">No individual rooms have been listed yet. Contact the property team for details.</p>}</div></section>
      <section className="detail-section" id="owner"><div className="detail-section-heading"><div><span className="eyebrow">Property contact</span><h2>Owner details</h2></div></div><div className="owner-card"><div className="owner-avatar" aria-hidden="true">{property.owner_name?.[0]?.toUpperCase()}</div><div><h3>{property.owner_name}</h3><p className="muted">Property owner</p></div><a className="btn btn-line btn-sm" href="#contact">Contact owner</a></div><p className="owner-privacy-note">Send a question through the contact form and the owner can respond to your inquiry.</p></section>
    </div><aside className="detail-sidebar" id="contact"><Notice error={failed}>{notice}</Notice>
      {user?.role === "seeker" ? <form className="box" onSubmit={(event) => submit(event, "bookings")}><span className="eyebrow">Interested?</span><h2>Request a booking</h2><p className="detail-sidebar-price">From {formatPrice(property.price)}<small> per month</small></p><div className="field"><label htmlFor="move_in">Move-in date</label><input id="move_in" name="move_in" type="date" min={new Date().toISOString().slice(0, 10)} required /></div><div className="field"><label htmlFor="room_id">Room</label><select id="room_id" name="room_id"><option value="">Any available room</option>{property.room_list.filter((room) => room.status === "available").map((room) => <option key={room.id} value={room.id}>{room.label} · {formatPrice(room.price)}/month</option>)}</select></div><div className="field"><label htmlFor="note">Note (optional)</label><textarea id="note" name="note" rows="3" /></div><button className="btn btn-dark" type="submit" disabled={submitting}>{submitting ? "Sending…" : "Send booking request"}</button></form> : <div className="box"><span className="eyebrow">Interested?</span><h2>Request a booking</h2><p>{user ? "Booking requests are available to seeker accounts." : "Log in or create a seeker account to send a booking request."}</p>{!user && <div className="cta-actions"><Link className="btn btn-dark" to={`/login?next=${encodeURIComponent(`/properties/${property.id}`)}`}>Log in</Link><Link className="btn btn-line" to={`/register?next=${encodeURIComponent(`/properties/${property.id}`)}`}>Create account</Link></div>}</div>}
      <form className="box" onSubmit={(event) => submit(event, "inquiries")}><h2>Ask a question</h2><div className="field"><label htmlFor="iname">Name</label><input id="iname" name="name" defaultValue={user?.name || ""} required /></div><div className="field"><label htmlFor="iemail">Email</label><input id="iemail" name="email" type="email" defaultValue={user?.email || ""} required /></div><div className="field"><label htmlFor="imsg">Message</label><textarea id="imsg" name="message" rows="3" required /></div><button className="btn btn-line" type="submit" disabled={submitting}>{submitting ? "Sending…" : "Send message"}</button></form>
    </aside></div></div></section><SiteFooter /></>;
}

function AuthPage({ mode, onAuthenticated }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const result = await api(`/api/auth/${mode}/`, { method: "POST", body: values });
      await refreshCsrf();
      onAuthenticated(result.user);
      const next = searchParams.get("next");
      const returnPath = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
      navigate(staffRole(result.user) ? "/dashboard" : returnPath);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };
  return <main className="auth-page"><aside className="auth-side"><Link to="/" className="logo"><LogoMark /><span>Staybnb</span></Link><div><h2>{mode === "login" ? "Welcome back." : "Travel more. Or list and manage."}</h2><p>{mode === "login" ? "Log in to manage properties, rooms and requests, or to book your next stay." : "One account to find a place, or to put your property on the map."}</p></div></aside>
    <section className="auth-main"><div className="auth-card"><Notice error>{error}</Notice><h1>{mode === "login" ? "Log in" : "Create your account"}</h1><p className="sub">{mode === "login" ? "Admins, owners, property managers and seekers all sign in here." : "It takes less than a minute."}</p>
      <form className="auth-form" onSubmit={submit}>{mode === "register" && <fieldset className="choice"><legend>I am a</legend><label><input type="radio" name="role" value="seeker" defaultChecked /> Seeker<small>Looking for a place</small></label><label><input type="radio" name="role" value="owner" /> Property owner<small>I want to list</small></label></fieldset>}
        {mode === "register" && <div className="field"><label htmlFor="name">Full name</label><input id="name" name="name" autoComplete="name" required maxLength="80" /></div>}
        <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" required /></div>
        <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength="8" required /></div>
        {mode === "register" && <div className="field"><label htmlFor="confirm">Confirm password</label><input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength="8" required /></div>}
        <button className="btn btn-dark" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}</button>
      </form><p className="switch">{mode === "login" ? <>New here? <Link to="/register">Create an account</Link></> : <>Already registered? <Link to="/login">Log in</Link></>}</p>
    </div></section></main>;
}

const emptyProperty = { name: "", type: TYPES[0], description: "", facilities: "", rules: "", address: "", city: "", price: "", lat: "", lng: "", status: "active", featured: false };

function PropertyEditor({ property, types, owners, isAdmin, onSave, onCancel, saving }) {
  const [values, setValues] = useState(property ? { ...property } : { ...emptyProperty });
  const [image, setImage] = useState(null);
  const canEditDetails = !property || property.permissions?.details;
  const canEditLocation = !property || property.permissions?.location;
  const canManage = !property || property.permissions?.manage;
  const set = (key, value) => setValues((old) => ({ ...old, [key]: value }));
  const submit = (event) => {
    event.preventDefault();
    const form = new FormData();
    Object.entries(values).forEach(([key, value]) => {
      if (["id", "owner_name", "rooms", "available", "occupied", "maintenance", "room_list", "permissions", "image"].includes(key) || (key === "owner_id" && property)) return;
      form.append(key, value ?? "");
    });
    if (image) form.append("image", image);
    onSave(form, property?.id);
  };
  return <form className="editor-form" onSubmit={submit}><div className="section-heading"><h2>{property ? "Edit property" : "Add a property"}</h2>{onCancel && <button type="button" className="text-link" onClick={onCancel}>Close</button>}</div>
    <div className="form-grid">
      {isAdmin && !property && <label>Property owner<select required value={values.owner_id || ""} onChange={(event) => set("owner_id", event.target.value)}><option value="">Select an owner</option>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</select></label>}
      {canEditDetails && <>
        <label>Property name<input required value={values.name || ""} onChange={(event) => set("name", event.target.value)} /></label>
        <label>Type<select value={values.type || TYPES[0]} onChange={(event) => set("type", event.target.value)}>{(types || TYPES).map((type) => <option key={type}>{type}</option>)}</select></label>
        <label>Monthly rent<input type="number" min="0" value={values.price ?? ""} onChange={(event) => set("price", event.target.value)} /></label>
        <label>Address<input value={values.address || ""} onChange={(event) => set("address", event.target.value)} /></label>
        <label>City<input value={values.city || ""} onChange={(event) => set("city", event.target.value)} /></label>
        <label className="wide-field">Description<textarea rows="3" value={values.description || ""} onChange={(event) => set("description", event.target.value)} /></label>
        <label>Facilities (one per line)<textarea rows="3" value={values.facilities || ""} onChange={(event) => set("facilities", event.target.value)} /></label>
        <label>House rules (one per line)<textarea rows="3" value={values.rules || ""} onChange={(event) => set("rules", event.target.value)} /></label>
        <label>Photo<input type="file" accept=".jpg,.jpeg,.png,.webp" onChange={(event) => setImage(event.target.files[0] || null)} /></label>
      </>}
      {canEditLocation && <><label>Latitude<input type="number" step="any" min="-90" max="90" value={values.lat ?? ""} onChange={(event) => set("lat", event.target.value)} /></label><label>Longitude<input type="number" step="any" min="-180" max="180" value={values.lng ?? ""} onChange={(event) => set("lng", event.target.value)} /></label></>}
      {canEditLocation && <div className="wide-field"><span className="field-label">Location pin</span><LocationPicker lat={values.lat} lng={values.lng} onPick={(lat, lng) => { set("lat", lat.toFixed(6)); set("lng", lng.toFixed(6)); }} /></div>}
      {canManage && <label>Status<select value={values.status || "active"} onChange={(event) => set("status", event.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>}
      {isAdmin && <label className="checkbox-field"><input type="checkbox" checked={Boolean(values.featured)} onChange={(event) => set("featured", event.target.checked)} /> Feature this property</label>}
    </div>
    <button className="btn btn-dark" disabled={saving}>{saving ? "Saving…" : "Save property"}</button></form>;
}

function DashboardPage({ user, onLogout }) {
  const [tab, setTab] = useState("Overview");
  const [dashboard, setDashboard] = useState(null);
  const [users, setUsers] = useState([]);
  const [system, setSystem] = useState(null);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [staffEmail, setStaffEmail] = useState({});
  const load = useCallback(async () => {
    const data = await api("/api/dashboard/");
    setDashboard(data);
    if (user.role === "admin") {
      const accountData = await api("/api/dashboard/users/");
      setUsers(accountData.users);
    }
  }, [user.role]);
  useEffect(() => { load().catch((error) => { setFailed(true); setNotice(error.message); }); }, [load]);
  const refresh = async () => { await load(); if (user.role === "admin") setSystem(await api("/api/dashboard/system/")); };
  const run = async (action, message = "Changes saved.") => {
    setBusy(true);
    setFailed(false);
    try {
      await action();
      await refresh();
      setNotice(message);
      setEditing(null);
    } catch (error) {
      setFailed(true);
      setNotice(error.message);
    } finally { setBusy(false); }
  };
  if (!staffRole(user)) return <Navigate to="/login" replace />;
  if (!dashboard && !notice) return <main className="page-loading">Loading dashboard…</main>;
  if (!dashboard) return <main className="container content-page"><Notice error>{notice || "Unable to load dashboard."}</Notice><Link to="/">Return to the public site</Link></main>;
  const propertyList = dashboard?.accommodations || [];
  const saveProperty = (form, id) => run(
    () => api(id ? `/api/dashboard/accommodations/${id}/` : "/api/dashboard/accommodations/", { method: "POST", body: form }),
    id ? "Property updated." : "Property created.",
  );
  const changeRequest = (kind, id, status) => run(() => api("/api/dashboard/requests/", { method: "POST", body: { kind, id, status } }));
  const updateRoom = (aid, room, action) => run(() => api(`/api/dashboard/accommodations/${aid}/rooms/`, { method: action === "delete" ? "DELETE" : "PATCH", body: { room_id: room.id, status: room.status } }));
  const addRoom = (event, accommodation) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    run(() => api(`/api/dashboard/accommodations/${accommodation.id}/rooms/`, { method: "POST", body: Object.fromEntries(values.entries()) }), "Room added.");
    event.currentTarget.reset();
  };
  const renderProperties = () => <div className="dashboard-content"><div className="top"><div><span className="eyebrow">Your portfolio</span><h2 className="h-sm">{user.role === "staff" ? "Assigned properties" : "Accommodations"}</h2></div>{user.role !== "staff" && <button className="btn btn-dark" onClick={() => setEditing("new")}>+ Add property</button>}</div>
    {editing === "new" && <PropertyEditor types={TYPES} owners={users.filter((item) => item.role === "owner" && item.active)} isAdmin={user.role === "admin"} onSave={saveProperty} saving={busy} onCancel={() => setEditing(null)} />}
    {propertyList.map((property) => <article className="manage-card panel" key={property.id}><div className="manage-card-heading"><div><span className="eyebrow">{property.type} · {property.status}</span><h2>{property.name}</h2><p>{property.city} · {formatPrice(property.price)} / month</p></div><div className="manage-actions">{property.permissions?.details || property.permissions?.location ? <button className="btn btn-line btn-sm" onClick={() => setEditing(editing === property.id ? null : property.id)}>Edit details</button> : null}<Link className="btn btn-line btn-sm" to={`/properties/${property.id}`}>View ↗</Link>{property.permissions?.manage && <button className="btn btn-line btn-sm" onClick={() => window.confirm(`Delete ${property.name}?`) && run(() => api(`/api/dashboard/accommodations/${property.id}/`, { method: "DELETE" }), "Property deleted.")}>Delete</button>}</div></div>
      {editing === property.id && <PropertyEditor property={property} types={TYPES} isAdmin={user.role === "admin"} onSave={saveProperty} saving={busy} onCancel={() => setEditing(null)} />}
      <div className="room-management"><h3>Rooms ({property.rooms})</h3><div className="room-row-list">{property.room_list.map((room) => <div className="room-row" key={room.id}><span>{room.label} · {formatPrice(room.price)}</span><select value={room.status} onChange={(event) => updateRoom(property.id, { ...room, status: event.target.value }, "status")}><option value="available">Available</option><option value="occupied">Occupied</option><option value="maintenance">Maintenance</option></select>{property.permissions?.manage && <button className="btn btn-line btn-sm" onClick={() => run(() => api(`/api/dashboard/accommodations/${property.id}/rooms/`, { method: "DELETE", body: { room_id: room.id } }), "Room deleted.")}>Remove</button>}</div>)}</div><form className="add-room-form" onSubmit={(event) => addRoom(event, property)}><input name="label" placeholder="Room label" required /><input name="price" type="number" min="0" placeholder="Monthly price" defaultValue={property.price} /><button className="btn btn-sand">Add room</button></form></div>
      {property.permissions?.manage && <StaffAccess property={property} staffEmail={staffEmail} setStaffEmail={setStaffEmail} run={run} />}
    </article>)}
  </div>;
  return <div className={`dash role-${user.role}`}><aside className="side"><Link to="/" className="logo"><LogoMark /><span>Staybnb</span></Link>
    <span className="role-badge">{user.role === "admin" ? "Administrator" : user.role === "owner" ? "Property owner" : "Property management"}</span>
    <nav>{["Overview", ...(user.role === "admin" ? ["Users & accounts"] : []), user.role === "staff" ? "My property" : "Accommodations", "Location atlas", "Requests", ...(user.role === "admin" ? ["System"] : [])].map((item) => <a href={`#${item.toLowerCase().replaceAll(" ", "-")}`} key={item} className={tab === item ? "on" : ""} onClick={(event) => { event.preventDefault(); setTab(item === "My property" || item === "Location atlas" ? "Accommodations" : item); setNotice(""); }}>{item}{item === "Requests" && (dashboard.pending_bookings + dashboard.new_inquiries > 0) && <em>{dashboard.pending_bookings + dashboard.new_inquiries}</em>}</a>)}</nav>
    <div className="side-foot"><div className="who">{user.name}<small>{user.email}</small></div><button className="btn btn-line btn-sm" onClick={onLogout}>Log out</button><Link to="/" className="text-link">← Back to site</Link></div>
  </aside><main className="main"><header className="top"><div><span className="eyebrow">{user.role === "admin" ? "Admin dashboard" : user.role === "owner" ? "Owner dashboard" : "Property management"}</span><h1 className="h-lg">{tab === "Overview" ? (user.role === "owner" ? `Welcome, ${user.name.split(" ")[0]}!` : user.role === "admin" ? "Control room" : "Operations board") : tab}</h1></div>
    <div className="actions"><button className="btn btn-line" onClick={() => refresh().catch((error) => setNotice(error.message))}>Refresh</button>{tab !== "Accommodations" && <button className="btn btn-dark" onClick={() => setTab("Accommodations")}>Manage listings</button>}</div>
  </header><Notice error={failed}>{notice}</Notice>
    {tab === "Overview" && <Overview user={user} dashboard={dashboard} setTab={setTab} />}
    {tab === "Accommodations" && renderProperties()}
    {tab === "Requests" && <Requests dashboard={dashboard} onChange={changeRequest} />}
    {tab === "Users & accounts" && user.role === "admin" && <Users users={users} onChange={async (payload, method) => { const result = await api("/api/dashboard/users/", { method, body: payload }); await refresh(); return result; }} />}
    {tab === "System" && user.role === "admin" && <System system={system} onLoad={() => api("/api/dashboard/system/").then(setSystem)} />}
  </main></div>;
}

function Overview({ user, dashboard, setTab }) {
  return <div className="dashboard-content"><div className="tiles">{(user.role === "admin" ? [["Accommodation seekers", dashboard.roles?.seeker || 0], ["Property owners", dashboard.roles?.owner || 0], ["Property staff", dashboard.roles?.staff || 0], ["Administrators", dashboard.roles?.admin || 0]] : [["My accommodations", dashboard.accommodations.length], ["Rooms available", dashboard.accommodations.reduce((sum, property) => sum + property.available, 0)], ["Booking requests", dashboard.pending_bookings], ["Inquiries", dashboard.new_inquiries]]).map(([label, count], index) => <div className={`tile ${index === 2 ? "hi" : ""}`} key={label}><small>{label}</small><b>{count}</b></div>)}</div>
    {user.role === "admin" && <div className="cols"><section className="panel"><h2 className="h-sm">System information</h2><div className="tiles tiles--flat"><div className="tile"><small>Total accommodations</small><b>{dashboard.accommodations.length}</b></div><div className="tile"><small>Active listings</small><b>{dashboard.accommodations.filter((item) => item.status === "active").length}</b></div></div><p className="muted">{dashboard.accommodations.filter((item) => item.status === "active").length}% of accommodations are live on the site</p><p className="mt"><button className="btn btn-dark" onClick={() => setTab("System")}>System management</button> <button className="btn btn-line" onClick={() => setTab("Accommodations")}>All accommodations</button></p></section><section className="panel"><h2 className="h-sm">Every location</h2><LocationMap points={dashboard.accommodations} className="map-frame map-frame--sm" /></section></div>}
    {user.role !== "admin" && <><p className="mt"><button className="btn btn-dark" onClick={() => setTab("Requests")}>View requests</button></p><h2 className="h-sm">{user.role === "owner" ? "My accommodations" : "Assigned accommodations"}</h2><div className="acc-grid">{dashboard.accommodations.map((property) => <article className="panel acc" key={property.id}><div className="acc-top"><div><h3>{property.name}</h3><p className="muted">{property.type} · {property.city}</p></div><span className={`chip ${property.status === "inactive" ? "chip--off" : ""}`}>{property.status}</span></div><p><strong>{property.rooms}</strong> rooms · <strong>{property.available}</strong> available</p><div className="seg"><span className="a" style={{ flex: property.available }} /><span className="o" style={{ flex: property.occupied }} /><span className="m" style={{ flex: property.maintenance }} /></div><p className={`pin ${property.lat != null ? "ok" : "no"}`}>{property.lat != null ? "Location pinned" : "No map pin yet"}</p><div className="actions"><button className="btn btn-dark btn-sm" onClick={() => setTab("Accommodations")}>Rooms</button><button className="btn btn-line btn-sm" onClick={() => setTab("Accommodations")}>Edit &amp; pin</button></div></article>)}</div><section className="panel"><h2 className="h-sm">Your locations</h2><LocationMap points={dashboard.accommodations} className="map-frame map-frame--sm" /></section></>}
    {user.role === "admin" && <section className="panel"><h2 className="h-sm">Newest accounts</h2><table className="table"><thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead><tbody>{dashboard.recent_users.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.email}</td><td><span className="chip">{item.role}</span></td></tr>)}</tbody></table></section>}
    {dashboard.booking_requests.length > 0 && <section className="panel"><div className="top"><h2 className="h-sm">Recent booking requests</h2><button className="btn btn-line btn-sm" onClick={() => setTab("Requests")}>View all →</button></div>{dashboard.booking_requests.slice(0, 4).map((booking) => <div className="request-row" key={booking.id}><div><strong>{booking.seeker}</strong><small>{booking.accommodation} · {booking.move_in}</small></div><span className={`chip`}>{booking.status}</span></div>)}</section>}</div>;
}

function Requests({ dashboard, onChange }) {
  return <div className="dashboard-content"><section className="panel"><h2 className="h-sm">Booking requests</h2>{dashboard.booking_requests.map((item) => <div className="request-row expanded" key={`b-${item.id}`}><div><strong>{item.seeker} · {item.accommodation}</strong><small>{item.email} · Move-in {item.move_in}{item.room ? ` · ${item.room}` : ""}</small>{item.note && <p>{item.note}</p>}</div><div className="request-actions"><span className="chip">{item.status}</span>{item.status === "pending" && <><button className="btn btn-sand btn-sm" onClick={() => onChange("booking", item.id, "approved")}>Approve</button><button className="btn btn-line btn-sm" onClick={() => onChange("booking", item.id, "declined")}>Decline</button></>}</div></div>)}{!dashboard.booking_requests.length && <p className="empty">No booking requests yet.</p>}</section><section className="panel"><h2 className="h-sm">Inquiries</h2>{dashboard.inquiries.map((item) => <div className="request-row expanded" key={`i-${item.id}`}><div><strong>{item.name} · {item.accommodation}</strong><small>{item.email}</small><p>{item.message}</p></div><div className="request-actions"><span className="chip">{item.status}</span>{item.status === "new" && <button className="btn btn-sand btn-sm" onClick={() => onChange("inquiry", item.id)}>Mark answered</button>}</div></div>)}{!dashboard.inquiries.length && <p className="empty">No inquiries yet.</p>}</section></div>;
}

function Users({ users, onChange }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const change = async (payload, method) => {
    setError(false);
    setMessage("");
    try {
      await onChange(payload, method);
      setMessage("Changes saved.");
      return true;
    } catch (requestError) {
      setMessage(requestError.message);
      setError(true);
      return false;
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const values = Object.fromEntries(new FormData(formElement).entries());
    if (await change(values, "POST")) formElement.reset();
  };
  return <div className="dashboard-content"><span className="eyebrow">Administration</span><h2 className="h-sm">Users &amp; accounts</h2><form className="panel user-create-form" onSubmit={submit}><h2 className="h-sm">Create account</h2><div className="form-grid"><label>Name<input name="name" required /></label><label>Email<input name="email" type="email" required /></label><label>Password<input name="password" type="password" minLength="8" required /></label><label>Role<select name="role">{["admin", "owner", "staff", "seeker"].map((role) => <option key={role}>{role}</option>)}</select></label></div><button className="btn btn-dark">Create account</button><Notice error={error}>{message}</Notice></form><section className="panel"><h2 className="h-sm">All accounts</h2>{users.map((item) => <div className="user-row" key={item.id}><div><strong>{item.name}</strong><small>{item.email}</small></div><select value={item.role} onChange={(event) => change({ id: item.id, role: event.target.value }, "PATCH")}><option>admin</option><option>owner</option><option>staff</option><option>seeker</option></select><button className={`btn btn-sm ${item.active ? "btn-line" : "btn-sand"}`} onClick={() => change({ id: item.id, active: !item.active }, "PATCH")}>{item.active ? "Deactivate" : "Activate"}</button><span className="chip">{item.active ? "active" : "inactive"}</span></div>)}</section></div>;
}

function StaffAccess({ property, staffEmail, setStaffEmail, run }) {
  const [staff, setStaff] = useState([]);
  const [message, setMessage] = useState("");
  const load = () => api(`/api/dashboard/accommodations/${property.id}/staff/`).then((data) => setStaff(data.staff));
  useEffect(() => { load().catch((error) => setMessage(error.message)); }, [property.id]);
  return <section className="staff-access"><h3>Staff access</h3><form className="add-room-form" onSubmit={(event) => { event.preventDefault(); run(async () => { await api(`/api/dashboard/accommodations/${property.id}/staff/`, { method: "POST", body: { email: staffEmail[property.id] } }); await load(); }, "Staff access added."); }}><input type="email" required placeholder="Staff account email" value={staffEmail[property.id] || ""} onChange={(event) => setStaffEmail((old) => ({ ...old, [property.id]: event.target.value }))} /><button className="btn btn-sand">Add staff</button></form>{message && <small>{message}</small>}{staff.map((item) => <div className="staff-row" key={item.id}><span>{item.name} · {item.email}</span><label><input type="checkbox" checked={item.can_edit_details} onChange={(event) => run(async () => { await api(`/api/dashboard/accommodations/${property.id}/staff/`, { method: "PATCH", body: { staff_id: item.id, can_edit_details: event.target.checked, can_edit_location: item.can_edit_location } }); await load(); })} /> Details</label><label><input type="checkbox" checked={item.can_edit_location} onChange={(event) => run(async () => { await api(`/api/dashboard/accommodations/${property.id}/staff/`, { method: "PATCH", body: { staff_id: item.id, can_edit_details: item.can_edit_details, can_edit_location: event.target.checked } }); await load(); })} /> Location</label><button className="btn btn-line btn-sm" onClick={() => run(async () => { await api(`/api/dashboard/accommodations/${property.id}/staff/`, { method: "DELETE", body: { staff_id: item.id } }); await load(); })}>Remove</button></div>)}</section>;
}

function System({ system, onLoad }) {
  const [error, setError] = useState("");
  useEffect(() => { onLoad().catch((requestError) => setError(requestError.message)); }, []);
  return <div className="dashboard-content"><span className="eyebrow">Administration</span><h1>System</h1><Notice error>{error}</Notice>{system ? <><div className="dashboard-stats">{Object.entries(system.counts).map(([key, value]) => <div key={key}><small>{key.replace("_", " ")}</small><strong>{value}</strong></div>)}</div><div className="table-card"><h2>Database</h2><p>{system.database}</p></div></> : !error && <p>Loading system information…</p>}</div>;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    refreshCsrf().then(() => api("/api/auth/me/")).then((data) => setUser(data.user)).catch(() => setUser(null)).finally(() => setAuthLoaded(true));
  }, []);
  const logout = async () => {
    try { await api("/api/auth/logout/", { method: "POST", body: {} }); await refreshCsrf(); setUser(null); navigate("/"); }
    catch (error) { window.alert(error.message); }
  };
  const standalone = pathname === "/login" || pathname === "/register" || pathname.startsWith("/dashboard");
  return <>{!standalone && <Header user={user} onLogout={logout} />}<Routes>
    <Route path="/" element={<HomePage />} />
    <Route path="/properties" element={<BrowsePage />} />
    <Route path="/properties/:id" element={<DetailPage user={user} />} />
    <Route path="/login" element={authLoaded ? <AuthPage mode="login" onAuthenticated={setUser} /> : <main className="page-loading">Loading…</main>} />
    <Route path="/register" element={authLoaded ? <AuthPage mode="register" onAuthenticated={setUser} /> : <main className="page-loading">Loading…</main>} />
    <Route path="/dashboard" element={authLoaded ? (staffRole(user) ? <DashboardPage user={user} onLogout={logout} /> : <Navigate to="/login" replace />) : <main className="page-loading">Loading…</main>} />
    <Route path="*" element={<main className="container content-page"><h1>Page not found</h1><Link to="/">Return home</Link></main>} />
  </Routes></>;
}
