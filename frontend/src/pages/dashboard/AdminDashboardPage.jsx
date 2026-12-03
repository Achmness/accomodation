import "./AdminDashboardPage.css";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import LocationMap from "../../components/maps/LocationMap.jsx";
import Users from "../../components/dashboard/Users.jsx";
import System from "../../components/dashboard/System.jsx";
import DashboardContent from "./DashboardContent.jsx";
import DashboardLayout from "./DashboardLayout.jsx";
import { DASHBOARD_TABS } from "../../utils/dashboardNavigation.js";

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
  const currentUser = layoutProps.user;
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    setCreateOpen(false);
  }, [tab]);

  const headerActions =
    tab === "Users & accounts" ? (
      <button
        type="button"
        className="btn user-create-trigger"
        onClick={() => setCreateOpen(true)}
      >
        + Create account
      </button>
    ) : null;

  return (
    <DashboardLayout
      {...layoutProps}
      tabs={DASHBOARD_TABS.admin}
      eyebrow="Admin dashboard"
      heading={tab === "Overview" ? "Control room" : tab}
      subtitle={
        tab === "Overview"
          ? "A snapshot of your properties, requests and rental payments."
          : ""
      }
      actions={headerActions}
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
                <Link className="btn btn-line btn-sm" to={`/properties/${property.id}?from=admin`}>
                  Preview
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === "Users & accounts" && (
        <Users
          users={users}
          onChange={onChangeUser}
          currentUser={currentUser}
          createOpen={createOpen}
          onCloseCreate={() => setCreateOpen(false)}
        />
      )}

      {tab === "System" && <System system={system} onLoad={onLoadSystem} />}
    </DashboardLayout>
  );
}
