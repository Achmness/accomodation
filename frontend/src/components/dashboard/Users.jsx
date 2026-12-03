import "./Users.css";
import { useEffect, useMemo, useState } from "react";
import Notice from "../common/Notice.jsx";
import {
  EMAIL_FORMAT_ERROR,
  emailValidationError,
  GMAIL_DOMAIN_ERROR,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
} from "../../utils/validation.js";

const ROLE_OPTIONS = [
  ["admin", "Admin"],
  ["owner", "Owner"],
  ["seeker", "Seeker"],
  ["staff", "Staff"],
];

const SELF_PROTECTION_TITLE =
  "You cannot change your own role or deactivate your own account";

function Users({ users, onChange, currentUser, createOpen = false, onCloseCreate }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createErrors, setCreateErrors] = useState({});
  const [createEmail, setCreateEmail] = useState("");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");

  useEffect(() => {
    if (!createOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKey = (event) => {
      if (event.key === "Escape") onCloseCreate?.();
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [createOpen, onCloseCreate]);

  useEffect(() => {
    if (createOpen) return;
    setCreateErrors({});
    setCreateEmail("");
    setCreateError("");
  }, [createOpen]);

  const filteredUsers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return users.filter((item) => {
      if (roleFilter && item.role !== roleFilter) return false;
      if (!needle) return true;
      return `${item.name || ""} ${item.email || ""}`.toLowerCase().includes(needle);
    });
  }, [query, roleFilter, users]);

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

  const closeCreate = () => {
    setCreateError("");
    setCreateErrors({});
    setCreateEmail("");
    onCloseCreate?.();
  };

  const submit = async (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const values = Object.fromEntries(new FormData(formElement).entries());
    const name = String(values.name || "").trim();
    const email = normalizeEmail(values.email);
    const password = String(values.password || "");
    const nextErrors = {};

    const emailIssue = emailValidationError(email);
    if (emailIssue) {
      nextErrors.email = emailIssue;
    } else if (users.some((item) => normalizeEmail(item.email) === email)) {
      nextErrors.email = "That email is already registered.";
    }
    if (!name) {
      nextErrors.name = "Enter a name.";
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      nextErrors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    }

    setCreateErrors(nextErrors);
    setCreateError("");
    setError(false);
    setMessage("");

    if (Object.keys(nextErrors).length > 0) return;

    try {
      await onChange({ ...values, name, email, password }, "POST");
      formElement.reset();
      setCreateEmail("");
      setCreateErrors({});
      setMessage("Account created successfully.");
      onCloseCreate?.();
    } catch (requestError) {
      const requestMessage =
        requestError.message || "Could not create the account.";
      if (/already (registered|exists)/i.test(requestMessage)) {
        setCreateErrors({ email: "That email is already registered." });
      } else if (/gmail|email domain/i.test(requestMessage)) {
        setCreateErrors({ email: GMAIL_DOMAIN_ERROR });
      } else if (/valid email/i.test(requestMessage)) {
        setCreateErrors({ email: EMAIL_FORMAT_ERROR });
      } else {
        setCreateError(requestMessage);
      }
    }
  };

  return (
    <div className="dashboard-content">
      <section className="panel users-panel">
        <div className="users-panel-head">
          <h2 className="h-sm">All accounts</h2>
          <div className="users-toolbar">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by name or email..."
              aria-label="Search accounts"
            />
            <select
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value)}
              aria-label="Filter accounts by role"
            >
              <option value="">All roles</option>
              {ROLE_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <Notice error={error}>{message}</Notice>

        {filteredUsers.length ? (
          <div className="users-table-scroll">
            <div className="users-table">
              <div className="user-grid user-table-head" aria-hidden="true">
                <span>Account</span>
                <span>Role</span>
                <span>Status</span>
                <span>Action</span>
              </div>
              {filteredUsers.map((item) => {
                const isSelf = currentUser?.id === item.id;
                const selfTitle = isSelf ? SELF_PROTECTION_TITLE : undefined;
                return (
                  <div className="user-grid user-table-row" key={item.id}>
                    <div className="user-account">
                      <span className="user-account-name">
                        <strong title={item.name}>{item.name}</strong>
                        {isSelf && <span className="user-you">You</span>}
                      </span>
                      <small title={item.email}>{item.email}</small>
                    </div>
                    <span className="user-control-wrap" title={selfTitle}>
                      <select
                        className="user-role-select"
                        value={item.role}
                        disabled={isSelf}
                        title={selfTitle}
                        aria-label={`Role for ${item.name}`}
                        onChange={(event) =>
                          change({ id: item.id, role: event.target.value }, "PATCH")
                        }
                      >
                        {ROLE_OPTIONS.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </span>
                    <span
                      className={`user-status ${item.active ? "is-active" : "is-inactive"}`}
                    >
                      {item.active ? "Active" : "Inactive"}
                    </span>
                    <span className="user-control-wrap" title={selfTitle}>
                      <button
                        type="button"
                        className={`btn btn-sm user-action-btn ${
                          item.active ? "btn-line" : "btn-sand"
                        }`}
                        disabled={isSelf}
                        title={selfTitle}
                        onClick={() =>
                          change({ id: item.id, active: !item.active }, "PATCH")
                        }
                      >
                        {item.active ? "Deactivate" : "Activate"}
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="empty">No accounts match your search and role filter.</p>
        )}
      </section>

      {createOpen && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-create-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeCreate();
          }}
        >
          <article className="dash-modal-card user-create-modal">
            <header className="dash-modal-head">
              <div>
                <span className="eyebrow">Administration</span>
                <h2 id="user-create-title">Create account</h2>
                <p className="muted">Add an admin, owner, staff or seeker account.</p>
              </div>
              <button
                type="button"
                className="dash-modal-close"
                onClick={closeCreate}
                aria-label="Close create account"
              >
                <span aria-hidden="true">×</span>
              </button>
            </header>
            <form
              className="dash-modal-body user-create-form"
              onSubmit={submit}
              noValidate
            >
              <div className="form-grid">
                <label>
                  Name
                  <input
                    name="name"
                    required
                    aria-invalid={Boolean(createErrors.name)}
                    aria-describedby={
                      createErrors.name ? "create-name-error" : undefined
                    }
                  />
                  {createErrors.name && (
                    <span
                      className="field-error"
                      id="create-name-error"
                      role="alert"
                    >
                      {createErrors.name}
                    </span>
                  )}
                </label>
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={createEmail}
                    onChange={(event) => {
                      setCreateEmail(event.target.value);
                      if (createErrors.email) {
                        setCreateErrors((current) => ({
                          ...current,
                          email: "",
                        }));
                      }
                    }}
                    required
                    aria-invalid={Boolean(createErrors.email)}
                    aria-describedby={
                      createErrors.email ? "create-email-error" : undefined
                    }
                  />
                  {createErrors.email && (
                    <span
                      className="field-error"
                      id="create-email-error"
                      role="alert"
                    >
                      {createErrors.email}
                    </span>
                  )}
                </label>
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    minLength={MIN_PASSWORD_LENGTH}
                    required
                    aria-invalid={Boolean(createErrors.password)}
                    aria-describedby={
                      createErrors.password ? "create-password-error" : undefined
                    }
                  />
                  {createErrors.password && (
                    <span
                      className="field-error"
                      id="create-password-error"
                      role="alert"
                    >
                      {createErrors.password}
                    </span>
                  )}
                </label>
                <label>
                  Role
                  <select name="role">
                    {ROLE_OPTIONS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {createError && <Notice error>{createError}</Notice>}
              <div className="dash-modal-actions">
                <button type="button" className="btn btn-line" onClick={closeCreate}>
                  Cancel
                </button>
                <button className="btn user-create-submit">Create account</button>
              </div>
            </form>
          </article>
        </div>
      )}
    </div>
  );
}

export default Users;
