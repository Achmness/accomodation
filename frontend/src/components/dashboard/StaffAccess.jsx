import "./StaffAccess.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../services/api.js";

const PERMISSION_ITEMS = [
  {
    key: "can_manage_requests",
    label: "Booking requests",
    description: "View, approve, or decline booking requests",
  },
  {
    key: "can_confirm_cash_payments",
    label: "Cash payments",
    description: "View payments and confirm cash received",
  },
];

const DEFAULT_NEW_PERMISSIONS = {
  can_manage_requests: false,
  can_confirm_cash_payments: false,
};

function StaffAccess({ property, staffEmail, setStaffEmail }) {
  const [staff, setStaff] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [newPerms, setNewPerms] = useState(DEFAULT_NEW_PERMISSIONS);
  const [adding, setAdding] = useState(false);
  const [formStatus, setFormStatus] = useState(null);
  const [busyRowId, setBusyRowId] = useState(null);
  const [savedRowId, setSavedRowId] = useState(null);
  const [rowErrors, setRowErrors] = useState({});
  const savedTimerRef = useRef(null);

  const load = useCallback(
    () =>
      api(`/api/dashboard/accommodations/${property.id}/staff/`).then((data) => {
        setStaff(data.staff || []);
        setLoaded(true);
        setLoadError("");
      }),
    [property.id],
  );

  useEffect(() => {
    setLoaded(false);
    setLoadError("");
    setFormStatus(null);
    setNewPerms(DEFAULT_NEW_PERMISSIONS);
    setBusyRowId(null);
    setSavedRowId(null);
    setRowErrors({});
    load().catch((error) => {
      setLoaded(true);
      setLoadError(error.message || "Could not load staff assignments.");
    });
  }, [load]);

  useEffect(
    () => () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    },
    [],
  );

  const markRowSaved = (staffId) => {
    setSavedRowId(staffId);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => {
      setSavedRowId((current) => (current === staffId ? null : current));
    }, 2400);
  };

  const addStaff = async (event) => {
    event.preventDefault();
    const email = String(staffEmail[property.id] || "").trim();
    if (!email) {
      setFormStatus({ error: true, message: "Enter a MinglaRent staff account email address." });
      return;
    }
    setAdding(true);
    setFormStatus(null);
    try {
      await api(`/api/dashboard/accommodations/${property.id}/staff/`, {
        method: "POST",
        body: { email, ...newPerms },
      });
      setStaffEmail((old) => ({ ...old, [property.id]: "" }));
      setNewPerms(DEFAULT_NEW_PERMISSIONS);
      await load();
      setFormStatus({ error: false, message: `Added ${email} to ${property.name}.` });
    } catch (error) {
      setFormStatus({
        error: true,
        message: error.message || "Could not assign that staff account.",
      });
    } finally {
      setAdding(false);
    }
  };

  const updatePermission = async (item, key, checked) => {
    const payload = {
      staff_id: item.id,
      can_manage_requests: item.can_manage_requests,
      can_confirm_cash_payments: item.can_confirm_cash_payments,
      [key]: checked,
    };
    setBusyRowId(item.id);
    setRowErrors((old) => ({ ...old, [item.id]: "" }));
    try {
      await api(`/api/dashboard/accommodations/${property.id}/staff/`, {
        method: "PATCH",
        body: payload,
      });
      await load();
      markRowSaved(item.id);
    } catch (error) {
      setRowErrors((old) => ({
        ...old,
        [item.id]: error.message || "Could not save permission changes.",
      }));
    } finally {
      setBusyRowId(null);
    }
  };

  const removeStaff = async (item) => {
    const displayName = item.name ? `${item.name} (${item.email})` : item.email;
    if (!window.confirm(`Remove ${displayName} from ${property.name}?`)) return;
    setBusyRowId(item.id);
    setRowErrors((old) => ({ ...old, [item.id]: "" }));
    try {
      await api(`/api/dashboard/accommodations/${property.id}/staff/`, {
        method: "DELETE",
        body: { staff_id: item.id },
      });
      await load();
      setFormStatus({ error: false, message: `Removed ${item.name || item.email}.` });
    } catch (error) {
      setRowErrors((old) => ({
        ...old,
        [item.id]: error.message || "Could not remove this staff member.",
      }));
    } finally {
      setBusyRowId(null);
    }
  };

  return (
    <section className="staff-access">
      <div className="staff-access-head">
        <h3>Staff access</h3>
        <p className="staff-subtitle">
          Assign existing MinglaRent staff accounts to help manage this property. Assigned
          staff can always view this property; only booking requests and cash payments are
          configurable.
        </p>
      </div>

      <dl className="staff-perm-guide" aria-label="Staff access summary">
        <div className="staff-perm-item">
          <dt>Assigned accommodations</dt>
          <dd>View only · Automatic</dd>
        </div>
        {PERMISSION_ITEMS.map((perm) => (
          <div className="staff-perm-item" key={perm.key}>
            <dt>{perm.label}</dt>
            <dd>{perm.description}</dd>
          </div>
        ))}
      </dl>

      <form className="staff-add-card" onSubmit={addStaff}>
        <div className="staff-add-head">
          <strong>Add staff</strong>
          <small>The email must belong to an existing active MinglaRent staff account.</small>
        </div>

        <div className="staff-add-row">
          <input
            type="email"
            required
            aria-label="Staff account email"
            placeholder="staff@example.com"
            value={staffEmail[property.id] || ""}
            disabled={adding}
            onChange={(event) => {
              if (formStatus) setFormStatus(null);
              setStaffEmail((old) => ({
                ...old,
                [property.id]: event.target.value,
              }));
            }}
          />
          <button className="btn btn-sand" disabled={adding}>
            {adding ? "Adding…" : "Add staff"}
          </button>
        </div>

        <div className="staff-add-perms" role="group" aria-label="Initial permissions for new staff">
          <span className="staff-add-perms-label">Initial permissions</span>
          <div className="staff-check-group">
            {PERMISSION_ITEMS.map((perm) => (
              <label className="staff-check" key={perm.key} title={perm.description}>
                <input
                  type="checkbox"
                  checked={Boolean(newPerms[perm.key])}
                  disabled={adding}
                  onChange={(event) =>
                    setNewPerms((old) => ({ ...old, [perm.key]: event.target.checked }))
                  }
                />
                <span>{perm.label}</span>
              </label>
            ))}
          </div>
        </div>

        {formStatus && (
          <p
            className={`staff-feedback ${formStatus.error ? "is-error" : "is-success"}`}
            role={formStatus.error ? "alert" : "status"}
          >
            {formStatus.message}
          </p>
        )}
      </form>

      {loadError ? (
        <p className="staff-feedback is-error" role="alert">
          {loadError}
        </p>
      ) : !loaded ? (
        <p className="muted staff-loading">Loading assigned staff…</p>
      ) : staff.length ? (
        <div className="staff-list">
          {staff.map((item) => (
            <article className="staff-card" key={item.id}>
              <div className="staff-card-info">
                <strong>{item.name || "Staff member"}</strong>
                <small>{item.email}</small>
                <small className="staff-card-auto">Assigned accommodations · View only</small>
              </div>
              <div className="staff-card-controls">
                <div className="staff-check-group" role="group" aria-label={`Permissions for ${item.name || item.email}`}>
                  {PERMISSION_ITEMS.map((perm) => (
                    <label className="staff-check" key={perm.key} title={perm.description}>
                      <input
                        type="checkbox"
                        checked={Boolean(item[perm.key])}
                        disabled={busyRowId === item.id}
                        onChange={(event) =>
                          updatePermission(item, perm.key, event.target.checked)
                        }
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
                <div className="staff-card-actions">
                  {savedRowId === item.id && (
                    <span className="staff-saved-tag" role="status">
                      Saved
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm staff-remove-btn"
                    disabled={busyRowId === item.id}
                    onClick={() => removeStaff(item)}
                  >
                    Remove
                  </button>
                </div>
              </div>
              {rowErrors[item.id] && (
                <p className="staff-card-error" role="alert">
                  {rowErrors[item.id]}
                </p>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p className="empty">No staff accounts assigned to this property yet.</p>
      )}
    </section>
  );
}

export default StaffAccess;
