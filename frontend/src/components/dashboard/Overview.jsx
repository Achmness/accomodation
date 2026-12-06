import "./Overview.css";
import { Link } from "react-router-dom";
import LocationMap from "../maps/LocationMap.jsx";
import StatusBadge from "./StatusBadge.jsx";

const money = (value) => `₱${Number(value || 0).toLocaleString()}`;
const dateOnly = (value) => (value ? String(value).slice(0, 10) : "—");
const countLabel = (value, singular, plural = `${singular}s`) =>
  `${value} ${value === 1 ? singular : plural}`;

function SummaryCard({ label, value, hint, tone = "neutral" }) {
  return (
    <article className={`ov-summary tone-${tone}`}>
      <span className="ov-summary-label">{label}</span>
      <strong className="ov-summary-value">{value}</strong>
      {hint && <small>{hint}</small>}
    </article>
  );
}

function AvailabilityBar({ available, occupied, maintenance, total }) {
  if (!total) {
    return <p className="empty">No rooms have been added yet.</p>;
  }
  return (
    <div className="ov-availability-bar" aria-hidden="true">
      {available > 0 && <span className="is-available" style={{ flex: available }} />}
      {occupied > 0 && <span className="is-occupied" style={{ flex: occupied }} />}
      {maintenance > 0 && <span className="is-maintenance" style={{ flex: maintenance }} />}
    </div>
  );
}

function Overview({ user, dashboard, payments, setTab, onAddProperty }) {
  const properties = dashboard.accommodations || [];
  const requests = dashboard.booking_requests || [];
  const transactions = payments?.payments || [];
  const totalRooms = properties.reduce((sum, property) => sum + (property.rooms || 0), 0);
  const availableRooms = properties.reduce((sum, property) => sum + (property.available || 0), 0);
  const occupiedRooms = properties.reduce((sum, property) => sum + (property.occupied || 0), 0);
  const maintenanceRooms = properties.reduce((sum, property) => sum + (property.maintenance || 0), 0);
  const monthlyRevenue = payments?.totals?.monthly_revenue;
  const isAdmin = user.role === "admin";

  return (
    <div className="dashboard-content ov">
      <div className="ov-summary-grid">
        <SummaryCard
          label="Total accommodations"
          value={properties.length}
          hint={isAdmin ? "Across all owners" : "In your portfolio"}
          tone="accent"
        />
        <SummaryCard label="Total rooms" value={totalRooms} hint="All registered rooms" />
        <SummaryCard
          label="Available rooms"
          value={availableRooms}
          hint="Ready for a new tenant"
          tone="success"
        />
        <SummaryCard
          label="Occupied rooms"
          value={occupiedRooms}
          hint="Currently rented"
          tone="brown"
        />
        <SummaryCard
          label="Pending requests"
          value={dashboard.pending_bookings || 0}
          hint="Awaiting your decision"
          tone="warning"
        />
        <SummaryCard
          label="Monthly revenue"
          value={monthlyRevenue == null ? "—" : money(monthlyRevenue)}
          hint="Collected this month"
          tone="accent"
        />
      </div>

      {isAdmin && (
        <section className="panel ov-accounts">
          <div className="ov-panel-head">
            <div>
              <h2 className="h-sm">Accounts at a glance</h2>
              <p className="muted">Registered accounts by role.</p>
            </div>
            <button className="btn btn-line btn-sm" onClick={() => setTab("Users & Accounts")}>
              Manage accounts
            </button>
          </div>
          <div className="ov-role-counts">
            {[
              ["Seekers", dashboard.roles?.seeker || 0],
              ["Owners", dashboard.roles?.owner || 0],
              ["Staff", dashboard.roles?.staff || 0],
              ["Administrators", dashboard.roles?.admin || 0],
            ].map(([label, value]) => (
              <div key={label}>
                <strong>{value}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="ov-cols">
        <section className="panel ov-panel">
          <div className="ov-panel-head">
            <div>
              <h2 className="h-sm">Recent booking requests</h2>
              <p className="muted">Newest applications from seekers.</p>
            </div>
            <button className="btn btn-line btn-sm" onClick={() => setTab("Requests")}>
              View all →
            </button>
          </div>
          {requests.length ? (
            <div className="ov-list">
              {requests.slice(0, 5).map((booking) => (
                <button
                  type="button"
                  className="ov-row"
                  key={booking.id}
                  onClick={() => setTab("Requests")}
                >
                  <span className="ov-row-main">
                    <strong>{booking.seeker}</strong>
                    <small>
                      {booking.accommodation} · {booking.room_type}
                    </small>
                  </span>
                  <span className="ov-row-meta">
                    <small>Move-in {dateOnly(booking.move_in)}</small>
                    <small>Requested {dateOnly(booking.created_at)}</small>
                  </span>
                  <StatusBadge status={booking.status} />
                </button>
              ))}
            </div>
          ) : (
            <div className="ov-empty">
              <p className="empty">No booking requests yet.</p>
              <button className="btn btn-line btn-sm" onClick={() => setTab("Requests")}>
                Open requests
              </button>
            </div>
          )}
        </section>

        <section className="panel ov-panel">
          <div className="ov-panel-head">
            <div>
              <h2 className="h-sm">Recent payment transactions</h2>
              <p className="muted">Verified records from your properties.</p>
            </div>
            <button className="btn btn-line btn-sm" onClick={() => setTab("Payments")}>
              View all →
            </button>
          </div>
          {transactions.length ? (
            <div className="ov-list">
              {transactions.slice(0, 5).map((payment) => (
                <button
                  type="button"
                  className="ov-row"
                  key={payment.id}
                  onClick={() => setTab("Payments")}
                >
                  <span className="ov-row-main">
                    <strong>{payment.tenant}</strong>
                    <small>
                      {payment.property}
                      {payment.room ? ` · ${payment.room}` : ""}
                    </small>
                  </span>
                  <span className="ov-row-meta">
                    <strong>{money(payment.amount)}</strong>
                    <small>{dateOnly(payment.paid_at || payment.created_at)}</small>
                  </span>
                  <StatusBadge status={payment.status} />
                </button>
              ))}
            </div>
          ) : (
            <div className="ov-empty">
              <p className="empty">No payment transactions yet.</p>
              <button className="btn btn-line btn-sm" onClick={() => setTab("Payments")}>
                Open payments
              </button>
            </div>
          )}
        </section>
      </div>

      <div className="ov-cols">
        <section className="panel ov-panel">
          <div className="ov-panel-head">
            <div>
              <h2 className="h-sm">Room availability</h2>
              <p className="muted">
                {countLabel(totalRooms, "room")} across {countLabel(properties.length, "property", "properties")}.
              </p>
            </div>
            <button className="btn btn-line btn-sm" onClick={() => setTab("Accommodations")}>
              Manage rooms
            </button>
          </div>
          <AvailabilityBar
            available={availableRooms}
            occupied={occupiedRooms}
            maintenance={maintenanceRooms}
            total={totalRooms}
          />
          <div className="ov-legend">
            <span className="is-available">
              <i /> Available <strong>{availableRooms}</strong>
            </span>
            <span className="is-occupied">
              <i /> Occupied <strong>{occupiedRooms}</strong>
            </span>
            <span className="is-maintenance">
              <i /> Maintenance <strong>{maintenanceRooms}</strong>
            </span>
          </div>
          {properties.length > 0 && (
            <div className="ov-property-list">
              {properties.slice(0, 5).map((property) => (
                <div className="ov-property-row" key={property.id}>
                  <span>
                    <strong>{property.name}</strong>
                    <small>
                      {property.available} of {property.rooms} available
                    </small>
                  </span>
                  <AvailabilityBar
                    available={property.available}
                    occupied={property.occupied}
                    maintenance={property.maintenance}
                    total={property.rooms}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel ov-panel">
          <div className="ov-panel-head">
            <div>
              <h2 className="h-sm">Quick actions</h2>
              <p className="muted">Jump straight into the work that matters.</p>
            </div>
          </div>
          <div className="ov-actions">
            {user.role === "owner" && onAddProperty && (
              <button type="button" className="ov-action" onClick={onAddProperty}>
                <span>
                  <strong>Add accommodation</strong>
                  <small>Register a new property</small>
                </span>
                <span aria-hidden="true">+</span>
              </button>
            )}
            <button type="button" className="ov-action" onClick={() => setTab("Accommodations")}>
              <span>
                <strong>{user.role === "admin" ? "Review listings" : "Manage rooms"}</strong>
                <small>
                  {user.role === "admin"
                    ? "Approve, reject and feature accommodations"
                    : "Prices, availability and photos"}
                </small>
              </span>
              <span aria-hidden="true">→</span>
            </button>
            <button type="button" className="ov-action" onClick={() => setTab("Requests")}>
              <span>
                <strong>View requests</strong>
                <small>Review pending applications</small>
              </span>
              <span aria-hidden="true">→</span>
            </button>
            <button type="button" className="ov-action" onClick={() => setTab("Payments")}>
              <span>
                <strong>View payments</strong>
                <small>Monitor collections and dues</small>
              </span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
          {properties.length === 0 && (
            <div className="ov-empty">
              <p className="empty">No accommodations registered yet.</p>
              {user.role === "owner" && onAddProperty && (
                <button className="btn btn-accent btn-sm" onClick={onAddProperty}>
                  Add your first accommodation
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {isAdmin && (
        <>
          <div className="ov-cols">
            <section className="panel ov-panel">
              <h2 className="h-sm">Every location</h2>
              <LocationMap
                points={properties}
                className="map-frame map-frame--sm"
              />
            </section>
            <section className="panel ov-panel">
              <h2 className="h-sm">Newest accounts</h2>
              <div className="scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(dashboard.recent_users || []).map((item) => (
                      <tr key={item.id}>
                        <td>{item.name}</td>
                        <td>{item.email}</td>
                        <td>
                          <StatusBadge status={item.role} label={item.role} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
          <section className="panel ov-panel">
            <div className="ov-panel-head">
              <div>
                <h2 className="h-sm">System management</h2>
                <p className="muted">Accounts, listings and database health.</p>
              </div>
              <div className="actions">
                <button className="btn btn-dark btn-sm" onClick={() => setTab("System")}>
                  System
                </button>
                <Link className="btn btn-line btn-sm" to="/properties">
                  Public listings ↗
                </Link>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default Overview;
