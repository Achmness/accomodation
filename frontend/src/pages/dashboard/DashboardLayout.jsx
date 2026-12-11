import "./DashboardLayout.css";
import { Link } from "react-router-dom";
import Notice from "../../components/common/Notice.jsx";
import LogoMark from "../../components/layout/LogoMark.jsx";
import { initials } from "../../utils/app.js";

const NAV_ICONS = {
  Overview: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  Verifications: (
    <>
      <path d="M12 3 5 6v5.5c0 4.2 2.9 7.6 7 9.5 4.1-1.9 7-5.3 7-9.5V6z" />
      <path d="m9 12 2 2 4-4" />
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
      <path d="M3 10h18M7 15h4" />
    </>
  ),
  "Users & Accounts": (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <path d="M16 6.5a3 3 0 0 1 0 6M17 14.5a5 5 0 0 1 3.5 5" />
    </>
  ),
  "Location Atlas": (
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

export default function DashboardLayout({
  user,
  onLogout,
  tabs,
  tab,
  onTabChange,
  pendingBookings,
  pendingOwnerApplications = 0,
  pendingPropertyApprovals = 0,
  eyebrow,
  heading,
  subtitle,
  actions,
  notice,
  failed,
  busy,
  onRefresh,
  children,
}) {
  const roleLabel =
    user.role === "admin"
      ? "Administrator"
      : user.role === "owner"
        ? "Property owner"
        : user.role === "staff"
          ? "Property Management"
          : "Seeker"

  return (
    <div className={`dash role-${user.role}`}>
      <aside className="side">
        <Link to="/" className="logo">
          <LogoMark />
          <span>MinglaRent</span>
        </Link>
        <span className="role-badge">{roleLabel}</span>
        <nav aria-label="Dashboard sections">
          {tabs.map((item) => (
            <button
              type="button"
              key={item}
              className={tab === item ? "on" : ""}
              aria-current={tab === item ? "page" : undefined}
              onClick={() => onTabChange(item)}
            >
              <span className="side-nav-label">
                <NavIcon name={item} />
                {item}
              </span>
              {item === "Requests" && pendingBookings > 0 && <em>{pendingBookings}</em>}
              {item === "Users & Accounts" && pendingOwnerApplications > 0 && (
                <em>{pendingOwnerApplications}</em>
              )}
              {item === "Accommodations" && pendingPropertyApprovals > 0 && (
                <em>{pendingPropertyApprovals}</em>
              )}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className="who dashboard-who">
            <span className="dashboard-avatar" aria-hidden="true">
              {user.avatar ? <img src={user.avatar} alt="" /> : initials(user.name)}
            </span>
            <span className="dashboard-who-copy">
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </span>
          </div>
          <button type="button" className="btn btn-line btn-sm" onClick={onLogout}>
            Log out
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="top">
          <div>
            <span className="eyebrow">{eyebrow}</span>
            <h1 className="h-lg">{heading}</h1>
            {subtitle && <p className="dash-subtitle">{subtitle}</p>}
          </div>
          {actions ? <div className="actions">{actions}</div> : null}
        </header>

        <Notice error={failed}>{notice}</Notice>
        {children}
      </main>
    </div>
  );
}
