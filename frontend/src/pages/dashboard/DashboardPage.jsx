import "./DashboardPage.css";
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api } from "../../services/api.js";
import Notice from "../../components/common/Notice.jsx";
import LogoMark from "../../components/layout/LogoMark.jsx";
import LocationMap from "../../components/maps/LocationMap.jsx";
import Overview from "../../components/dashboard/Overview.jsx";
import Accommodations from "../../components/dashboard/Accommodations.jsx";
import Requests from "../../components/dashboard/Requests.jsx";
import PaymentManagement from "../../components/dashboard/PaymentManagement.jsx";
import Users from "../../components/dashboard/Users.jsx";
import System from "../../components/dashboard/System.jsx";
import { staffRole } from "../../utils/app.js";

const OWNER_TABS = ["Overview", "Accommodations", "Requests", "Payments"];

const NAV_ICONS = {
  Overview: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  Accommodations: (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5.5 9.5V21h13V9.5" />
      <path d="M9.5 21v-6h5v6" />
    </>
  ),
  Requests: (
    <>
      <path d="M4 5h16v10H9l-5 4z" />
      <path d="M8 9h8M8 12h5" />
    </>
  ),
  Payments: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2.5" />
      <path d="M3 10h18" />
      <path d="M7 15h4" />
    </>
  ),
  "Users & accounts": (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <path d="M16 6.5a3 3 0 0 1 0 6" />
      <path d="M17 14.5a5 5 0 0 1 3.5 5" />
    </>
  ),
  "Location atlas": (
    <>
      <path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  System: (
    <>
      <path d="M4 7h16M4 12h16M4 17h16" />
      <circle cx="9" cy="7" r="1.8" />
      <circle cx="15" cy="12" r="1.8" />
      <circle cx="8" cy="17" r="1.8" />
    </>
  ),
};

function NavIcon({ name }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {NAV_ICONS[name] || NAV_ICONS.Overview}
    </svg>
  );
}

function DashboardPage({ user, onLogout }) {
  const [tab, setTab] = useState("Overview");
  const [dashboard, setDashboard] = useState(null);
  const [payments, setPayments] = useState(null);
  const [users, setUsers] = useState([]);
  const [system, setSystem] = useState(null);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [staffEmail, setStaffEmail] = useState({});
  const [addSignal, setAddSignal] = useState(0);

  const load = useCallback(async () => {
    const [dashboardData, paymentData] = await Promise.all([
      api("/api/dashboard/"),
      api("/api/dashboard/payments/"),
    ]);
    setDashboard(dashboardData);
    setPayments(paymentData);
    if (user.role === "admin") {
      const accountData = await api("/api/dashboard/users/");
      setUsers(accountData.users || []);
    }
  }, [user.role]);

  useEffect(() => {
    load().catch((error) => {
      setFailed(true);
      setNotice(error.message);
    });
  }, [load]);

  const refresh = useCallback(async () => {
    await load();
    if (user.role === "admin" && system) {
      setSystem(await api("/api/dashboard/system/"));
    }
  }, [load, system, user.role]);

  const run = async (action, message = "Changes saved.") => {
    setBusy(true);
    setFailed(false);
    try {
      await action();
      await refresh();
      setNotice(message);
      return true;
    } catch (error) {
      setFailed(true);
      setNotice(error.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!staffRole(user)) return <Navigate to="/login" replace />;
  if (!dashboard && !notice)
    return <main className="page-loading">Loading dashboard…</main>;
  if (!dashboard)
    return (
      <main className="container content-page">
        <Notice error>{notice || "Unable to load dashboard."}</Notice>
        <Link to="/">Return to the public site</Link>
      </main>
    );

  const properties = dashboard.accommodations || [];
  const owners = users.filter((item) => item.role === "owner" && item.active);
  const tabs =
    user.role === "admin"
      ? [
          "Overview",
          "Users & accounts",
          "Accommodations",
          "Location atlas",
          "Requests",
          "Payments",
          "System",
        ]
      : OWNER_TABS;

  const saveProperty = (form, id) =>
    run(
      () =>
        api(
          id
            ? `/api/dashboard/accommodations/${id}/`
            : "/api/dashboard/accommodations/",
          { method: id ? "PATCH" : "POST", body: form },
        ),
      id ? "Property updated." : "Property created.",
    );

  const deleteProperty = (id) =>
    run(
      () => api(`/api/dashboard/accommodations/${id}/`, { method: "DELETE" }),
      "Property deleted.",
    );

  const changePropertyImage = (propertyId, payload, method) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${propertyId}/photos/`, {
          method,
          body: payload,
        }),
      method === "DELETE" ? "Photo removed." : "Photo updated.",
    );

  const uploadPropertyPhotos = (propertyId, form) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${propertyId}/photos/`, {
          method: "POST",
          body: form,
        }),
      "Photos uploaded.",
    );

  const changeRequest = (kind, id, status) =>
    run(
      () =>
        api("/api/dashboard/requests/", {
          method: "POST",
          body: { kind, id, status },
        }),
      kind === "inquiry"
        ? "Inquiry marked answered."
        : status === "approved"
          ? "Booking approved and the space capacity was updated."
          : status === "declined"
            ? "Request rejected."
            : "Request cancelled.",
    );

  const updateRoom = (aid, roomId, updates) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${aid}/rooms/`, {
          method: "PATCH",
          body: { room_id: roomId, ...updates },
        }),
      "Room updated.",
    );

  const addRoom = (aid, values) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${aid}/rooms/`, {
          method: "POST",
          body: values,
        }),
      "Room added.",
    );

  const deleteRoom = (aid, roomId) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${aid}/rooms/`, {
          method: "DELETE",
          body: { room_id: roomId },
        }),
      "Room deleted.",
    );

  const confirmCash = (paymentId) =>
    run(
      () =>
        api(`/api/payments/${paymentId}/cash-confirm/`, {
          method: "POST",
          body: {},
        }),
      "Cash payment confirmed.",
    );

  const refreshData = () =>
    refresh().catch((error) => {
      setFailed(true);
      setNotice(error.message);
    });

  const heading =
    tab === "Overview"
      ? user.role === "owner"
        ? `Welcome, ${user.name.split(" ")[0]}!`
        : user.role === "admin"
          ? "Control room"
          : "Operations board"
      : tab;

  const eyebrow =
    user.role === "admin"
      ? "Admin dashboard"
      : user.role === "owner"
        ? "Owner dashboard"
        : "Property management";

  return (
    <div className={`dash role-${user.role}`}>
      <aside className="side">
        <Link to="/" className="logo">
          <LogoMark />
          <span>Staybnb</span>
        </Link>
        <span className="role-badge">
          {user.role === "admin"
            ? "Administrator"
            : user.role === "owner"
              ? "Property owner"
              : "Property management"}
        </span>
        <nav aria-label="Dashboard sections">
          {tabs.map((item) => (
            <button
              type="button"
              key={item}
              className={tab === item ? "on" : ""}
              aria-current={tab === item ? "page" : undefined}
              onClick={() => {
                setTab(item);
                setNotice("");
                setFailed(false);
              }}
            >
              <span className="side-nav-label">
                <NavIcon name={item} />
                {item}
              </span>
              {item === "Requests" && dashboard.pending_bookings > 0 && (
                <em>{dashboard.pending_bookings}</em>
              )}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className="who">
            {user.name}
            <small>{user.email}</small>
          </div>
          <button className="btn btn-line btn-sm" onClick={onLogout}>
            Log out
          </button>
          <Link to="/" className="text-link">
            ← Back to site
          </Link>
        </div>
      </aside>

      <main className="main">
        <header className="top">
          <div>
            <span className="eyebrow">{eyebrow}</span>
            <h1 className="h-lg">{heading}</h1>
            {tab === "Overview" && (
              <p className="dash-subtitle">
                {user.role === "staff"
                  ? "A snapshot of the properties assigned to you."
                  : "A snapshot of your properties, requests and rental payments."}
              </p>
            )}
          </div>
          <div className="actions">
            <button className="btn btn-line" onClick={refreshData} disabled={busy}>
              {busy ? "Refreshing…" : "Refresh"}
            </button>
            {tab !== "Accommodations" && (
              <button className="btn btn-dark" onClick={() => setTab("Accommodations")}>
                Manage listings
              </button>
            )}
          </div>
        </header>

        <Notice error={failed}>{notice}</Notice>

        {tab === "Overview" && (
          <Overview
            user={user}
            dashboard={dashboard}
            payments={payments}
            setTab={setTab}
            onAddProperty={() => {
              setTab("Accommodations");
              setAddSignal(Date.now());
            }}
          />
        )}

        {tab === "Accommodations" && (
          <Accommodations
            user={user}
            dashboard={dashboard}
            busy={busy}
            owners={owners}
            addSignal={addSignal}
            staffEmail={staffEmail}
            setStaffEmail={setStaffEmail}
            run={run}
            onSaveProperty={saveProperty}
            onDeleteProperty={deleteProperty}
            onPhotoUpdate={changePropertyImage}
            onUploadPhotos={uploadPropertyPhotos}
            onUpdateRoom={updateRoom}
            onAddRoom={addRoom}
            onDeleteRoom={deleteRoom}
          />
        )}

        {tab === "Requests" && (
          <Requests dashboard={dashboard} onChange={changeRequest} busy={busy} user={user} />
        )}

        {tab === "Payments" && (
          <PaymentManagement
            data={payments}
            onRefresh={refreshData}
            onConfirm={confirmCash}
            busy={busy}
          />
        )}

        {tab === "Location atlas" && user.role === "admin" && (
          <section className="panel atlas-panel">
            <div className="section-heading">
              <h2 className="h-sm">Location atlas</h2>
              <p className="muted">
                {properties.length} registered propert
                {properties.length === 1 ? "y" : "ies"} across the service area.
              </p>
            </div>
            <LocationMap
              points={properties}
              className="map-frame map-frame--tall"
            />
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

        {tab === "Users & accounts" && user.role === "admin" && (
          <Users
            users={users}
            onChange={async (payload, method) => {
              const result = await api("/api/dashboard/users/", {
                method,
                body: payload,
              });
              await refresh();
              return result;
            }}
          />
        )}

        {tab === "System" && user.role === "admin" && (
          <System
            system={system}
            onLoad={() => api("/api/dashboard/system/").then(setSystem)}
          />
        )}
      </main>
    </div>
  );
}

export default DashboardPage;
