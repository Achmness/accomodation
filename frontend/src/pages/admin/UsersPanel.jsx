import "./UsersPanel.css";
import { useEffect, useMemo, useState } from "react";
import Notice from "../../components/common/Notice.jsx";
import StatusBadge from "../../components/dashboard/StatusBadge.jsx";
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
const ACCOUNT_STATUSES = [
  ["active", "Activate"],
  ["suspended", "Suspend"],
  ["deactivated", "Deactivate"],
];
const OWNER_APPLICATION_STATUSES = [
  ["pending", "Pending"],
  ["rejected", "Rejected"],
];

const SELF_PROTECTION_TITLE =
  "You cannot change your own role or account status";

const accountStatus = (item) =>
  item.account_status || (item.active ? "active" : "deactivated");

const displayStatus = (item) =>
  accountStatus(item);

const applicationStatus = (item) =>
  item.owner_application?.status || item.owner_application_status || "not_applied";

const memberSince = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
};

function Users({ users, onChange, onReviewOwnerApplication, currentUser, createOpen = false, onCloseCreate, filter = "" }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createErrors, setCreateErrors] = useState({});
  const [createEmail, setCreateEmail] = useState("");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sort, setSort] = useState("newest");
  const [detail, setDetail] = useState(null);

  useEffect(() => {
    if (filter === "pending-owner") {
      setRoleFilter("");
      setStatusFilter("pending");
    } else {
      setRoleFilter("");
      setStatusFilter("");
    }
  }, [filter]);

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

  useEffect(() => {
    if (!detail) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setDetail(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [detail]);

  const filteredUsers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = users.filter((item) => {
      if (roleFilter && item.role !== roleFilter) return false;
      if (statusFilter) {
        const matchesAccount = displayStatus(item) === statusFilter;
        const matchesApplication = applicationStatus(item) === statusFilter;
        if (!matchesAccount && !matchesApplication) return false;
      }
      if (!needle) return true;
      return `${item.name || ""} ${item.email || ""}`.toLowerCase().includes(needle);
    });
    return rows.sort((left, right) => {
      const a = new Date(left.created_at || 0).getTime();
      const b = new Date(right.created_at || 0).getTime();
      return sort === "oldest" ? a - b : b - a;
    });
  }, [query, roleFilter, sort, statusFilter, users]);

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

  const changeAccountStatus = async (item, nextStatus) => {
    const currentStatus = accountStatus(item);
    if (currentStatus === nextStatus) return;
    const action = ACCOUNT_STATUSES.find(([value]) => value === nextStatus)?.[1];
    if (!window.confirm(`${action} ${item.name}'s account?`)) return;
    let statusReason = "";
    if (nextStatus !== "active") {
      const enteredReason = window.prompt(
        "Optional reason or note for the account holder:",
        item.status_reason || "",
      );
      if (enteredReason === null) return;
      statusReason = enteredReason;
    }
    const saved = await change(
      { id: item.id, account_status: nextStatus, status_reason: statusReason },
      "PATCH",
    );
    if (saved) {
      setDetail((current) =>
        current?.id === item.id
          ? {
              ...current,
              account_status: nextStatus,
              active: nextStatus === "active",
              status_reason: statusReason,
            }
          : current,
      );
    }
  };

  const reviewOwnerApplication = async (item, action) => {
    let rejectionReason = "";
    if (action === "reject") {
      rejectionReason = window.prompt(
        "Enter the reason this owner application is being rejected:",
        item.owner_rejection_reason || "",
      ) || "";
      if (!rejectionReason.trim()) {
        setMessage("A rejection reason is required.");
        setError(true);
        return;
      }
    } else if (!window.confirm(`Approve ${item.name}'s owner application?`)) {
      return;
    }
    const applicationId = item.owner_application?.id;
    const saved = onReviewOwnerApplication && applicationId
      ? await onReviewOwnerApplication(applicationId, action, rejectionReason)
      : await change(
          {
            id: item.id,
            owner_application_action: action,
            rejection_reason: rejectionReason,
          },
          "PATCH",
        );
    if (saved) {
      setDetail((current) =>
        current?.id === item.id
          ? {
              ...current,
              owner_application_status: action === "approve" ? "approved" : "rejected",
              owner_rejection_reason: rejectionReason,
              owner_application: current.owner_application
                ? {
                    ...current.owner_application,
                    status: action === "approve" ? "approved" : "rejected",
                    rejection_reason: rejectionReason,
                  }
                : current.owner_application,
            }
          : current,
      );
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
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter accounts by status"
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="deactivated">Deactivated</option>
              {OWNER_APPLICATION_STATUSES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label} owner applications
                </option>
              ))}
            </select>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value)}
              aria-label="Sort accounts by member since date"
            >
              <option value="newest">Newest members</option>
              <option value="oldest">Oldest members</option>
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
                <span>Member since</span>
                <span>Status</span>
                <span>Application</span>
                <span>Action</span>
              </div>
              {filteredUsers.map((item) => {
                const isSelf = currentUser?.id === item.id;
                const selfTitle = isSelf ? SELF_PROTECTION_TITLE : undefined;
                return (
                  <div className="user-grid user-table-row" key={item.id}>
                    <div className="user-account">
                      <span className="user-account-name">
                        <button
                          type="button"
                          className="user-account-link"
                          title={item.name}
                          onClick={() => setDetail(item)}
                        >
                          <strong>{item.name}</strong>
                        </button>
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
                          <option
                            key={value}
                            value={value}
                            disabled={value === "owner" && ["pending", "rejected"].includes(applicationStatus(item))}
                          >
                            {label}
                          </option>
                        ))}
                      </select>
                    </span>
                    <span className="user-since">{memberSince(item.created_at)}</span>
                    <StatusBadge status={displayStatus(item)} />
                    <StatusBadge
                      status={applicationStatus(item)}
                      label={applicationStatus(item) === "not_applied" ? "—" : undefined}
                    />
                    <span className="user-control-wrap" title={selfTitle}>
                      <button
                        type="button"
                        className="btn btn-sm user-action-btn btn-line"
                        disabled={isSelf}
                        title={selfTitle}
                        onClick={() => setDetail(item)}
                      >
                        Manage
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

      {detail && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-detail-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetail(null);
          }}
        >
          <article className="dash-modal-card user-detail-modal">
            <header className="dash-modal-head">
              <div>
                <span className="eyebrow">Account details</span>
                <h2 id="user-detail-title">{detail.name}</h2>
                <p className="muted">{detail.email}</p>
              </div>
              <button
                type="button"
                className="dash-modal-close"
                onClick={() => setDetail(null)}
                aria-label="Close account details"
              >
                <span aria-hidden="true">×</span>
              </button>
            </header>
            <div className="dash-modal-body">
              <dl className="user-detail-grid">
                <div>
                  <dt>Role</dt>
                  <dd>
                    {ROLE_OPTIONS.find(([value]) => value === detail.role)?.[1] ||
                      detail.role}
                  </dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <StatusBadge status={displayStatus(detail)} />
                  </dd>
                </div>
                {(detail.role === "owner" || detail.owner_application) && (
                  <div>
                    <dt>Owner application</dt>
                    <dd>
                      <StatusBadge status={detail.owner_application?.status || detail.owner_application_status || "approved"} />
                    </dd>
                  </div>
                )}
                {detail.owner_application && (
                  <>
                    <div><dt>Legal name</dt><dd>{detail.owner_application.full_name}</dd></div>
                    <div><dt>Contact number</dt><dd>{detail.owner_application.contact_number}</dd></div>
                    <div><dt>Property</dt><dd>{detail.owner_application.property_name}</dd></div>
                    <div><dt>Property type</dt><dd>{detail.owner_application.property_type || "—"}</dd></div>
                    <div><dt>Property address</dt><dd>{detail.owner_application.property_address}</dd></div>
                    <div><dt>Proof type</dt><dd>{detail.owner_application.proof_type_label}</dd></div>
                    <div className="user-detail-documents">
                      <dt>Documents</dt>
                      <dd>
                        {detail.owner_application.id_document_available && (
                          <a href={`/api/dashboard/owner-applications/${detail.owner_application.id}/documents/id/`} target="_blank" rel="noreferrer">View ID</a>
                        )}
                        {detail.owner_application.id_document_back_available && (
                          <a href={`/api/dashboard/owner-applications/${detail.owner_application.id}/documents/id-back/`} target="_blank" rel="noreferrer">View ID back</a>
                        )}
                        {detail.owner_application.proof_document_available && (
                          <a href={`/api/dashboard/owner-applications/${detail.owner_application.id}/documents/proof/`} target="_blank" rel="noreferrer">View proof</a>
                        )}
                      </dd>
                    </div>
                  </>
                )}
                {detail.owner_rejection_reason && (
                  <div>
                    <dt>Rejection reason</dt>
                    <dd>{detail.owner_rejection_reason}</dd>
                  </div>
                )}
                {detail.status_reason && (
                  <div>
                    <dt>Status note</dt>
                    <dd>{detail.status_reason}</dd>
                  </div>
                )}
                <div>
                  <dt>Member since</dt>
                  <dd>{memberSince(detail.created_at)}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>
                    <a href={`mailto:${detail.email}`}>{detail.email}</a>
                  </dd>
                </div>
              </dl>
              <div className="user-status-actions" aria-label="Account status actions">
                {detail.email_verified && !detail.can_login && (
                  <button
                    type="button"
                    className="btn btn-sm btn-accent"
                    disabled={currentUser?.id === detail.id}
                    title="Allow this verified account to log in"
                    onClick={async () => {
                      const saved = await change(
                        { id: detail.id, account_status: "active" },
                        "PATCH",
                      );
                      if (saved) {
                        setDetail((current) =>
                          current
                            ? {
                                ...current,
                                account_status: "active",
                                active: true,
                                can_login: true,
                                status: "active",
                              }
                            : current,
                        );
                      }
                    }}
                  >
                    Activate login
                  </button>
                )}
                {displayStatus(detail) === "pending" && detail.owner_application && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm btn-accent"
                      onClick={() => reviewOwnerApplication(detail, "approve")}
                    >
                      Approve application
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-line"
                      onClick={() => reviewOwnerApplication(detail, "reject")}
                    >
                      Reject application
                    </button>
                  </>
                )}
                {ACCOUNT_STATUSES.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`btn btn-sm ${
                      value === "active" ? "btn-accent" : "btn-line"
                    }`}
                    disabled={
                      currentUser?.id === detail.id ||
                      accountStatus(detail) === value
                    }
                    title={
                      currentUser?.id === detail.id
                        ? SELF_PROTECTION_TITLE
                        : undefined
                    }
                    onClick={() => changeAccountStatus(detail, value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="dash-modal-actions">
                <button
                  type="button"
                  className="dash-modal-close"
                  onClick={() => setDetail(null)}
                  aria-label="Close"
                  title="Close"
                >
                  ×
                </button>
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}

export default Users;
