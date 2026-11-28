import "./AdminDashboardPage.css";
import { Link } from "react-router-dom";
import LocationMap from "../../components/maps/LocationMap.jsx";
import Users from "../../components/dashboard/Users.jsx";
import System from "../../components/dashboard/System.jsx";
import DashboardContent from "./DashboardContent.jsx";
import DashboardLayout from "./DashboardLayout.jsx";

const TABS = [
  "Overview",
  "Users & accounts",
  "Accommodations",
  "Location atlas",
  "Requests",
  "Payments",
  "System",
];

export default function AdminDashboardPage({
  tab,
  dashboard,
  users,
  system,
  layoutProps,
  contentProps,
  onChangeUser,
  onLoadSystem,
}) {
  const properties = dashboard.accommodations || [];

  return (
    <DashboardLayout
      {...layoutProps}
      tabs={TABS}
      eyebrow="Admin dashboard"
      heading={tab === "Overview" ? "Control room" : tab}
      subtitle={
        tab === "Overview"
          ? "A snapshot of your properties, requests and rental payments."
          : ""
      }
    >
      <DashboardContent {...contentProps} />

      {tab === "Location atlas" && (
        <section className="panel atlas-panel">
          <div className="section-heading">
            <h2 className="h-sm">Location atlas</h2>
            <p className="muted">
              {properties.length} registered propert
              {properties.length === 1 ? "y" : "ies"} across the service area.
            </p>
          </div>
          <LocationMap points={properties} className="map-frame map-frame--tall" />
          <ul className="atlas-list">
            {properties.map((property) => (
              <li className="atlas-row" key={property.id}>
                <span>
                  <strong>{property.name}</strong>
                  <small>
                    {property.city} · {property.owner_name}
                  </small>
                </span>
                <Link className="btn btn-line btn-sm" to={`/properties/${property.id}`}>
                  View
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === "Users & accounts" && (
        <Users users={users} onChange={onChangeUser} />
      )}

      {tab === "System" && <System system={system} onLoad={onLoadSystem} />}
    </DashboardLayout>
  );
}
