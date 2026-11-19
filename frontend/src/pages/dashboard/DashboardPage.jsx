import "./DashboardPage.css";
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api } from "../../services/api.js";
import Notice from "../../components/common/Notice.jsx";
import LogoMark from "../../components/layout/LogoMark.jsx";
import PropertyEditor from "../../components/property/PropertyEditor.jsx";
import Overview from "../../components/dashboard/Overview.jsx";
import Requests from "../../components/dashboard/Requests.jsx";
import Users from "../../components/dashboard/Users.jsx";
import StaffAccess from "../../components/dashboard/StaffAccess.jsx";
import System from "../../components/dashboard/System.jsx";
import PaymentManagement from "../../components/dashboard/PaymentManagement.jsx";
import { formatPrice, staffRole, TYPES } from "../../utils/app.js";
import RentalPricingEditor from "../../components/property/RentalPricingEditor.jsx";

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
  useEffect(() => {
    load().catch((error) => {
      setFailed(true);
      setNotice(error.message);
    });
  }, [load]);
  const refresh = async () => {
    await load();
    if (user.role === "admin") setSystem(await api("/api/dashboard/system/"));
  };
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
  const propertyList = dashboard?.accommodations || [];
  const saveProperty = (form, id) =>
    run(
      () =>
        api(
          id
            ? `/api/dashboard/accommodations/${id}/`
            : "/api/dashboard/accommodations/",
          { method: "POST", body: form },
        ),
      id ? "Property updated." : "Property created.",
    );
  const changePropertyImage = async (propertyId, payload, method) => {
    setBusy(true);
    setFailed(false);
    try {
      await api(`/api/dashboard/accommodations/${propertyId}/photos/`, { method, body: payload });
      await refresh();
      setNotice(method === "DELETE" ? "Photo removed." : "Photo updated.");
    } catch (error) {
      setFailed(true);
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  };
  const changeRequest = (kind, id, status) =>
    run(() =>
      api("/api/dashboard/requests/", {
        method: "POST",
        body: { kind, id, status },
      }),
    );
  const updateRoom = (aid, room, action) =>
    run(() =>
      api(`/api/dashboard/accommodations/${aid}/rooms/`, {
        method: action === "delete" ? "DELETE" : "PATCH",
        body: { room_id: room.id, status: room.status },
      }),
    );
  const addRoom = (event, accommodation) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    run(
      () =>
        api(`/api/dashboard/accommodations/${accommodation.id}/rooms/`, {
          method: "POST",
          body: Object.fromEntries(values.entries()),
        }),
      "Room added.",
    );
    event.currentTarget.reset();
  };
  const renderProperties = () => (
    <div className="dashboard-content">
      <div className="top">
        <div>
          <span className="eyebrow">Your portfolio</span>
          <h2 className="h-sm">
            {user.role === "staff" ? "Assigned properties" : "Accommodations"}
          </h2>
        </div>
        {user.role !== "staff" && (
          <button className="btn btn-accent" onClick={() => setEditing("new")}>
            + Add property
          </button>
        )}
      </div>
      {editing === "new" && (
        <PropertyEditor
          types={TYPES}
          owners={users.filter((item) => item.role === "owner" && item.active)}
          isAdmin={user.role === "admin"}
          onSave={saveProperty}
          saving={busy}
          onCancel={() => setEditing(null)}
        />
      )}
      {propertyList.map((property) => (
        <article className="manage-card panel" key={property.id}>
          <div className="manage-card-heading">
            <div>
              <span className="eyebrow">
                {property.type} · {property.status}
              </span>
              <h2>{property.name}</h2>
              <p>
                {property.city} · {formatPrice(property.price)} / month
              </p>
            </div>
            <div className="manage-actions">
              {property.permissions?.details ||
              property.permissions?.location ? (
                <button
                  className="btn btn-line btn-sm"
                  onClick={() =>
                    setEditing(editing === property.id ? null : property.id)
                  }
                >
                  Edit details
                </button>
              ) : null}
              <Link
                className="btn btn-line btn-sm"
                to={`/properties/${property.id}`}
              >
                View ↗
              </Link>
              {property.permissions?.manage && (
                <button
                  className="btn btn-line btn-sm"
                  onClick={() =>
                    window.confirm(`Delete ${property.name}?`) &&
                    run(
                      () =>
                        api(`/api/dashboard/accommodations/${property.id}/`, {
                          method: "DELETE",
                        }),
                      "Property deleted.",
                    )
                  }
                >
                  Delete
                </button>
              )}
            </div>
          </div>
          {editing === property.id && (
            <PropertyEditor
              property={property}
              types={TYPES}
              isAdmin={user.role === "admin"}
              onSave={saveProperty}
              onPhotoUpdate={(payload, method) => changePropertyImage(property.id, payload, method)}
              saving={busy}
              onCancel={() => setEditing(null)}
            />
          )}
          <div className="room-management">
            {(property.permissions?.details || property.permissions?.manage) && <RentalPricingEditor property={property} />}
            <h3>Rooms ({property.rooms})</h3>
            <div className="room-row-list">
              {property.room_list.map((room) => (
                <div className="room-row" key={room.id}>
                  <span>
                    {room.label} · {formatPrice(room.price)}
                  </span>
                  <select
                    value={room.status}
                    onChange={(event) =>
                      updateRoom(
                        property.id,
                        { ...room, status: event.target.value },
                        "status",
                      )
                    }
                  >
                    <option value="available">Available</option>
                    <option value="occupied">Occupied</option>
                    <option value="maintenance">Maintenance</option>
                  </select>
                  {property.permissions?.manage && (
                    <button
                      className="btn btn-line btn-sm"
                      onClick={() =>
                        run(
                          () =>
                            api(
                              `/api/dashboard/accommodations/${property.id}/rooms/`,
                              { method: "DELETE", body: { room_id: room.id } },
                            ),
                          "Room deleted.",
                        )
                      }
                    >
                      Remove
                    </button>
                  )}
                  {property.permissions?.details && <form className="room-photo-upload" onSubmit={async (event) => { event.preventDefault(); const form = new FormData(event.currentTarget); form.set("room_id", room.id); try { await api(`/api/properties/${property.id}/images/`, { method: "POST", body: form }); setNotice(`Photos uploaded for ${room.label}.`); await refresh(); event.currentTarget.reset(); } catch (error) { setFailed(true); setNotice(error.message); } }}><input name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple required/><select name="category"><option value="room">Room</option><option value="bathroom">Bathroom</option><option value="facility">Facility</option></select><input name="caption" placeholder="Image caption"/><button className="btn btn-line btn-sm">Upload room photos</button></form>}
                </div>
              ))}
            </div>
            <form
              className="add-room-form"
              onSubmit={(event) => addRoom(event, property)}
            >
              <input name="label" placeholder="Room label" required />
              <input
                name="price"
                type="number"
                min="0"
                placeholder="Monthly price"
                defaultValue={property.price}
              />
              <button className="btn btn-sand">Add room</button>
            </form>
          </div>
          {property.permissions?.manage && (
            <StaffAccess
              property={property}
              staffEmail={staffEmail}
              setStaffEmail={setStaffEmail}
              run={run}
            />
          )}
        </article>
      ))}
    </div>
  );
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
        <nav>
          {[
            "Overview",
            ...(user.role === "admin" ? ["Users & accounts"] : []),
            user.role === "staff" ? "My property" : "Accommodations",
            "Location atlas",
            "Requests",
            "Payments",
            ...(user.role === "admin" ? ["System"] : []),
          ].map((item) => (
            <a
              href={`#${item.toLowerCase().replaceAll(" ", "-")}`}
              key={item}
              className={tab === item ? "on" : ""}
              onClick={(event) => {
                event.preventDefault();
                setTab(
                  item === "My property" || item === "Location atlas"
                    ? "Accommodations"
                    : item,
                );
                setNotice("");
              }}
            >
              {item}
              {item === "Requests" &&
                dashboard.pending_bookings + dashboard.new_inquiries > 0 && (
                  <em>
                    {dashboard.pending_bookings + dashboard.new_inquiries}
                  </em>
                )}
            </a>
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
            <span className="eyebrow">
              {user.role === "admin"
                ? "Admin dashboard"
                : user.role === "owner"
                  ? "Owner dashboard"
                  : "Property management"}
            </span>
            <h1 className="h-lg">
              {tab === "Overview"
                ? user.role === "owner"
                  ? `Welcome, ${user.name.split(" ")[0]}!`
                  : user.role === "admin"
                    ? "Control room"
                    : "Operations board"
                : tab}
            </h1>
          </div>
          <div className="actions">
            <button
              className="btn btn-line"
              onClick={() =>
                refresh().catch((error) => setNotice(error.message))
              }
            >
              Refresh
            </button>
            {tab !== "Accommodations" && (
              <button
                className="btn btn-dark"
                onClick={() => setTab("Accommodations")}
              >
                Manage listings
              </button>
            )}
          </div>
        </header>
        <Notice error={failed}>{notice}</Notice>
        {tab === "Overview" && (
          <Overview user={user} dashboard={dashboard} setTab={setTab} />
        )}
        {tab === "Accommodations" && renderProperties()}
        {tab === "Requests" && (
          <Requests dashboard={dashboard} onChange={changeRequest} />
        )}
        {tab === "Payments" && <PaymentManagement />}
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
