import "./Overview.css";
import LocationMap from "../maps/LocationMap.jsx";

function Overview({ user, dashboard, setTab }) {
  return (
    <div className="dashboard-content">
      <div className="tiles">
        {(user.role === "admin"
          ? [
              ["Accommodation seekers", dashboard.roles?.seeker || 0],
              ["Property owners", dashboard.roles?.owner || 0],
              ["Property staff", dashboard.roles?.staff || 0],
              ["Administrators", dashboard.roles?.admin || 0],
            ]
          : [
              ["My accommodations", dashboard.accommodations.length],
              [
                "Rooms available",
                dashboard.accommodations.reduce(
                  (sum, property) => sum + property.available,
                  0,
                ),
              ],
              ["Booking requests", dashboard.pending_bookings],
              ["Inquiries", dashboard.new_inquiries],
            ]
        ).map(([label, count], index) => (
          <div className={`tile ${index === 2 ? "hi" : ""}`} key={label}>
            <small>{label}</small>
            <b>{count}</b>
          </div>
        ))}
      </div>
      {user.role === "admin" && (
        <div className="cols">
          <section className="panel">
            <h2 className="h-sm">System information</h2>
            <div className="tiles tiles--flat">
              <div className="tile">
                <small>Total accommodations</small>
                <b>{dashboard.accommodations.length}</b>
              </div>
              <div className="tile">
                <small>Active listings</small>
                <b>
                  {
                    dashboard.accommodations.filter(
                      (item) => item.status === "active",
                    ).length
                  }
                </b>
              </div>
            </div>
            <p className="muted">
              {
                dashboard.accommodations.filter(
                  (item) => item.status === "active",
                ).length
              }
              % of accommodations are live on the site
            </p>
            <p className="mt">
              <button className="btn btn-dark" onClick={() => setTab("System")}>
                System management
              </button>{" "}
              <button
                className="btn btn-line"
                onClick={() => setTab("Accommodations")}
              >
                All accommodations
              </button>
            </p>
          </section>
          <section className="panel">
            <h2 className="h-sm">Every location</h2>
            <LocationMap
              points={dashboard.accommodations}
              className="map-frame map-frame--sm"
            />
          </section>
        </div>
      )}
      {user.role !== "admin" && (
        <>
          <p className="mt">
            <button className="btn btn-dark" onClick={() => setTab("Requests")}>
              View requests
            </button>
          </p>
          <h2 className="h-sm">
            {user.role === "owner"
              ? "My accommodations"
              : "Assigned accommodations"}
          </h2>
          <div className="acc-grid">
            {dashboard.accommodations.map((property) => (
              <article className="panel acc" key={property.id}>
                <div className="acc-top">
                  <div>
                    <h3>{property.name}</h3>
                    <p className="muted">
                      {property.type} · {property.city}
                    </p>
                  </div>
                  <span
                    className={`chip ${property.status === "inactive" ? "chip--off" : ""}`}
                  >
                    {property.status}
                  </span>
                </div>
                <p>
                  <strong>{property.rooms}</strong> rooms ·{" "}
                  <strong>{property.available}</strong> available
                </p>
                <div className="seg">
                  <span className="a" style={{ flex: property.available }} />
                  <span className="o" style={{ flex: property.occupied }} />
                  <span className="m" style={{ flex: property.maintenance }} />
                </div>
                <p className={`pin ${property.lat != null ? "ok" : "no"}`}>
                  {property.lat != null ? "Location pinned" : "No map pin yet"}
                </p>
                <div className="actions">
                  <button
                    className="btn btn-dark btn-sm"
                    onClick={() => setTab("Accommodations")}
                  >
                    Rooms
                  </button>
                  <button
                    className="btn btn-line btn-sm"
                    onClick={() => setTab("Accommodations")}
                  >
                    Edit &amp; pin
                  </button>
                </div>
              </article>
            ))}
          </div>
          <section className="panel">
            <h2 className="h-sm">Your locations</h2>
            <LocationMap
              points={dashboard.accommodations}
              className="map-frame map-frame--sm"
            />
          </section>
        </>
      )}
      {user.role === "admin" && (
        <section className="panel">
          <h2 className="h-sm">Newest accounts</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {dashboard.recent_users.map((item) => (
                <tr key={item.id}>
                  <td>{item.name}</td>
                  <td>{item.email}</td>
                  <td>
                    <span className="chip">{item.role}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {dashboard.booking_requests.length > 0 && (
        <section className="panel">
          <div className="top">
            <h2 className="h-sm">Recent booking requests</h2>
            <button
              className="btn btn-line btn-sm"
              onClick={() => setTab("Requests")}
            >
              View all →
            </button>
          </div>
          {dashboard.booking_requests.slice(0, 4).map((booking) => (
            <div className="request-row" key={booking.id}>
              <div>
                <strong>{booking.seeker}</strong>
                <small>
                  {booking.accommodation} · {booking.move_in}
                </small>
              </div>
              <span className={`chip`}>{booking.status}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

export default Overview;
