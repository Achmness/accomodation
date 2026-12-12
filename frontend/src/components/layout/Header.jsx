import "./Header.css";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { initials, TYPES } from "../../utils/app.js";
import { api } from "../../services/api.js";
import {
  DASHBOARD_TABS,
  dashboardTabsForUser,
  dashboardTabUrl,
  SEEKER_TABS,
} from "../../utils/dashboardNavigation.js";
import LogoMark from "./LogoMark.jsx";
import {
  markAllNotificationsRead,
  markNotificationRead,
  readNotificationIds,
} from "../../utils/stays.js";

const ICONS = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 5 6v5.5c0 4.2 2.9 7.6 7 9.5 4.1-1.9 7-5.3 7-9.5V6z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  id: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="8" cy="11" r="2" />
      <path d="M12.5 10h5M12.5 14h4" />
    </>
  ),
  heart: <path d="M20.4 5.6a5 5 0 0 0-7.1 0L12 6.9l-1.3-1.3a5 5 0 1 0-7.1 7.1L12 21l8.4-8.3a5 5 0 0 0 0-7.1z" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
    </>
  ),
  payments: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="M3 10h18M7 15h3" />
    </>
  ),
  requests: (
    <>
      <path d="M4 5h16v11H9l-5 4z" />
      <path d="M8 9h8M8 12h5" />
    </>
  ),
  map: (
    <>
      <path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h16M4 12h16M4 17h16" />
      <circle cx="9" cy="7" r="1.8" />
      <circle cx="15" cy="12" r="1.8" />
      <circle cx="8" cy="17" r="1.8" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h16M4 12h16M4 17h16" />
      <circle cx="9" cy="7" r="1.8" />
      <circle cx="15" cy="12" r="1.8" />
      <circle cx="8" cy="17" r="1.8" />
    </>
  ),
  bell: (
    <>
      <path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-2 6h16s-2-1-2-6" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.7 9a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.1 1-1.1 1.8" />
      <path d="M12 17h.01" />
    </>
  ),
  home: (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5.5 9.5V21h13V9.5" />
    </>
  ),
  logout: (
    <>
      <path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14" />
      <path d="M10 8l-4 4 4 4M6 12h9" />
    </>
  ),
  chevron: <path d="m6 9 6 6 6-6" />,
};

function MenuIcon({ name }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

function Avatar({ user, large = false }) {
  return (
    <span className={`profile-avatar${large ? " profile-avatar--lg" : ""}`} aria-hidden="true">
      {user.avatar ? <img src={user.avatar} alt="" /> : <span>{initials(user.name)}</span>}
    </span>
  );
}

function Header({ user, onLogout }) {
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [readIds, setReadIds] = useState(() => readNotificationIds());
  const [hasSavedPreferences, setHasSavedPreferences] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const menuRef = useRef(null);
  const notificationsRef = useRef(null);
  const isBrowse = pathname === "/properties";
  const isHome = pathname === "/";
  const isSeeker = user?.role === "seeker";
  const canBestMatch = isSeeker && hasSavedPreferences;
  const defaultSort = canBestMatch ? "best_match" : "newest";
  const sortParam = params.get("sort") || "";
  const sortValue =
    sortParam === "best_match" && !canBestMatch
      ? "newest"
      : sortParam || defaultSort;
  const preferencesOpen = params.get("preferences") === "1";
  const mobileFilterCount = [
    params.get("type"),
    params.get("max_price"),
    sortParam && sortParam !== defaultSort ? sortParam : "",
    preferencesOpen ? "preferences" : "",
  ].filter(Boolean).length;
  const togglePreferences = () => {
    const next = new URLSearchParams(params);
    if (preferencesOpen) next.delete("preferences");
    else next.set("preferences", "1");
    setParams(next, { replace: true });
  };
  const dashboardTabIcons = {
    Overview: "dashboard",
    "Users & Accounts": "user",
    Accommodations: "home",
    "Location Atlas": "map",
    Requests: "requests",
    Payments: "payments",
    System: "settings",
  };
  const dashboardTitles = {
    admin: "Admin dashboard",
    owner: "Owner dashboard",
    staff: "Property management",
  };
  const availableDashboardTabs = dashboardTabsForUser(user);
  const dashboardTabLabels = availableDashboardTabs.length
    ? availableDashboardTabs
    : DASHBOARD_TABS[user?.role] || [];
  const dashboardItems = dashboardTabLabels.map((label) => ({
    label,
    icon: dashboardTabIcons[label],
    to: dashboardTabUrl(label),
  }));
  const seekerItems = SEEKER_TABS.map((item) => ({
    label: item.label,
    icon: item.icon === "overview" ? "dashboard" : item.icon,
    to: `/my-minglarent?tab=${item.id}`,
  }));
  const seekerMenuItems = seekerItems.filter((item) => item.id !== "notifications");
  const menuGroups = isSeeker
    ? [
        { title: "Account", items: seekerMenuItems.slice(0, 4) },
        { title: "Stays", items: seekerMenuItems.slice(4, 7) }
      ]
    : dashboardItems.length
      ? [{ title: dashboardTitles[user.role], items: dashboardItems }]
      : [];
  const updateFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (event) => {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false);
      if (!notificationsRef.current?.contains(event.target)) setNotificationsOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        setNotificationsOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, notificationsOpen]);

  useEffect(() => {
    if (!isSeeker) {
      setNotifications([]);
      return undefined;
    }
    let active = true;
    api("/api/seeker/")
      .then((data) => active && setNotifications(data.notifications || []))
      .catch(() => active && setNotifications([]));
    return () => { active = false; };
  }, [isSeeker, user?.id]);

  useEffect(() => {
    const sync = () => setReadIds(readNotificationIds());
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isBrowse || !isSeeker) {
      setHasSavedPreferences(false);
      return undefined;
    }
    let active = true;
    api("/api/seeker/preferences/")
      .then((data) => {
        if (active) setHasSavedPreferences(Boolean(data?.preferences));
      })
      .catch(() => {
        if (active) setHasSavedPreferences(false);
      });
    return () => {
      active = false;
    };
  }, [isBrowse, isSeeker, user?.id]);

  const signOut = () => {
    setMenuOpen(false);
    onLogout();
  };

  const unreadNotifications = notifications.filter((item) => !readIds.includes(String(item.id)));
  const markRead = (id) => setReadIds(markNotificationRead(id));
  const markAllRead = () => setReadIds(markAllNotificationsRead(notifications.map((item) => item.id)));

  return (
    <header
      className={`site-header ${isBrowse ? "site-header--browse" : isHome ? "site-header--overlay" : ""}`}
    >
      <div className="container header-inner">
        <Link to="/" className="logo">
          <LogoMark />
          <span>MinglaRent</span>
        </Link>
        {isBrowse ? (
          <form
            className="browse-header-search"
            action="/properties"
            role="search"
          >
            <input
              type="search"
              name="q"
              defaultValue={params.get("q") || ""}
              placeholder="Search location or property"
              aria-label="Search location or property"
            />
            <input type="hidden" name="type" value={params.get("type") || ""} />
            <input
              type="hidden"
              name="max_price"
              value={params.get("max_price") || ""}
            />
            <input
              type="hidden"
              name="sort"
              value={sortValue}
            />
            <button className="btn btn-accent" type="submit">
              Search
            </button>
          </form>
        ) : (
          <nav className="main-nav" aria-label="Main navigation">
            <ul>
              <li>
                <Link to="/properties">Properties</Link>
              </li>
              <li>
                <a href="/#categories">Categories</a>
              </li>
              <li>
                <a href="/#map">Map</a>
              </li>
              <li>
                <a href="/#contact">Contact</a>
              </li>
            </ul>
          </nav>
        )}
        <div className="header-actions">
          {user ? (
            <>
              {isSeeker && (
                <div className="header-notifications" ref={notificationsRef}>
                  <button
                    type="button"
                    className={`notification-trigger${notificationsOpen ? " is-open" : ""}`}
                    aria-label={`Notifications${unreadNotifications.length ? `, ${unreadNotifications.length} unread` : ""}`}
                    aria-expanded={notificationsOpen}
                    onClick={() => {
                      setNotificationsOpen((open) => !open);
                      setMenuOpen(false);
                    }}
                  >
                    <MenuIcon name="bell" />
                    {unreadNotifications.length > 0 && <span className="notification-count">{unreadNotifications.length}</span>}
                  </button>
                  {notificationsOpen && (
                    <div className="notification-dropdown" role="dialog" aria-label="Recent notifications">
                      <div className="notification-dropdown-head"><strong>Notifications</strong><button type="button" onClick={markAllRead} disabled={!unreadNotifications.length}>Mark all read</button></div>
                      {notifications.length ? (
                        <ul>
                          {notifications.slice(0, 5).map((item) => (
                            <li key={item.id} className={!readIds.includes(String(item.id)) ? "is-unread" : ""}>
                              <button type="button" onClick={() => markRead(item.id)}><strong>{item.title}</strong><span>{item.message}</span></button>
                            </li>
                          ))}
                        </ul>
                      ) : <p className="notification-empty">You&apos;re all caught up.</p>}
                      <Link to="/my-minglarent?tab=notifications" onClick={() => setNotificationsOpen(false)}>View all notifications</Link>
                    </div>
                  )}
                </div>
              )}
            <div className="profile-menu" ref={menuRef}>
              <button
                type="button"
                className={`profile-trigger${menuOpen ? " is-open" : ""}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={`Open account menu for ${user.name}`}
                onClick={() => setMenuOpen((value) => !value)}
              >
                <Avatar user={user} />
                <span className="profile-chevron" aria-hidden="true">
                  <MenuIcon name="chevron" />
                </span>
              </button>
              {menuOpen && (
                <div className="profile-dropdown" role="menu" aria-label="Account menu">
                  <div className="profile-summary">
                    <Avatar user={user} large />
                    <div>
                      <strong>{user.name}</strong>
                      <small>{user.email}</small>
                    </div>
                  </div>

                  {menuGroups.map((group) => (
                    <div className="profile-group" key={group.title}>
                      <span className="profile-group-title">{group.title}</span>
                      {group.items.map((item) => (
                        item.href ? (
                          <a role="menuitem" href={item.href} key={item.label}>
                            <MenuIcon name={item.icon} />
                            <span>{item.label}</span>
                          </a>
                        ) : (
                          <Link role="menuitem" to={item.to} key={item.label}>
                            <MenuIcon name={item.icon} />
                            <span>{item.label}</span>
                          </Link>
                        )
                      ))}
                    </div>
                  ))}

                  <div className="profile-signout">
                    <button type="button" role="menuitem" onClick={signOut}>
                      <MenuIcon name="logout" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
            </>
          ) : (
            <>
              <Link className="btn btn-ghost" to="/login">
                Log in
              </Link>
              <Link className="btn btn-accent" to="/register">
                Sign up
              </Link>
            </>
          )}
          <button
            className="nav-toggle"
            aria-label="Menu"
            onClick={() =>
              document.querySelector(".main-nav")?.classList.toggle("open")
            }
          >
            ☰
          </button>
        </div>
      </div>
      {isBrowse && (
        <div className="browse-tools">
          <button
            type="button"
            className="browse-mobile-filter-toggle"
            aria-expanded={mobileFiltersOpen}
            aria-controls="browse-filter-panel"
            onClick={() => setMobileFiltersOpen((open) => !open)}
          >
            <span>Filters</span>
            {mobileFilterCount > 0 && <strong>{mobileFilterCount}</strong>}
            <span aria-hidden="true">{mobileFiltersOpen ? "−" : "+"}</span>
          </button>
          <form
            id="browse-filter-panel"
            className={`filters browse-filters${isSeeker ? " has-preferences" : ""}${mobileFiltersOpen ? " is-mobile-open" : ""}`}
            onSubmit={(event) => event.preventDefault()}
          >
            <label>
              <span>Property type</span>
              <select
                value={params.get("type") || ""}
                onChange={(event) => updateFilter("type", event.target.value)}
              >
                <option value="">All types</option>
                {TYPES.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Maximum monthly price</span>
              <input
                type="number"
                min="1"
                value={params.get("max_price") || ""}
                onChange={(event) =>
                  updateFilter("max_price", event.target.value)
                }
                placeholder="Any price"
              />
            </label>
            <label>
              <span>Sort by</span>
              <select
                value={sortValue}
                onChange={(event) => updateFilter("sort", event.target.value)}
              >
                <option value="best_match">Best match</option>
                <option value="newest">Newest</option>
                <option value="price_low">Price: low to high</option>
                <option value="price_high">Price: high to low</option>
                <option value="name">Name</option>
              </select>
            </label>
            {isSeeker && (
              <div className="browse-preferences-field">
                <span className="browse-preferences-label">
                  Preferences
                  {(params.get("q") ||
                    params.get("type") ||
                    params.get("max_price")) && (
                    <Link className="browse-clear-link" to="/properties">
                      Clear
                    </Link>
                  )}
                </span>
                <button
                  type="button"
                  className={`browse-preferences-trigger${preferencesOpen ? " is-open" : ""}`}
                  aria-expanded={preferencesOpen}
                  aria-haspopup="dialog"
                  aria-controls="preferences-modal"
                  onClick={togglePreferences}
                >
                  <span className="browse-preferences-trigger-label">
                    My Preferences
                  </span>
                  <span
                    className={`browse-preferences-count${hasSavedPreferences ? " is-saved" : ""}`}
                  >
                    {hasSavedPreferences ? "Saved" : "+"}
                  </span>
                  <span className="browse-preferences-chevron" aria-hidden="true">
                    {preferencesOpen ? "▴" : "▾"}
                  </span>
                </button>
              </div>
            )}
            {!isSeeker &&
              (params.get("q") ||
                params.get("type") ||
                params.get("max_price")) && (
                <div className="browse-clear-field">
                  <Link className="browse-clear-link" to="/properties">
                    Clear filters
                  </Link>
                </div>
              )}
          </form>
        </div>
      )}
    </header>
  );
}

export default Header;
