import "./Header.css";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { initials, staffRole, TYPES } from "../../utils/app.js";
import LogoMark from "./LogoMark.jsx";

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
  const menuRef = useRef(null);
  const isBrowse = pathname === "/properties";
  const isHome = pathname === "/";
  const isStaff = staffRole(user);
  const seekerPath = (tab) => `/my-staybnb?tab=${tab}`;
  const accountPath = (tab) => (isStaff ? "/dashboard" : seekerPath(tab));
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
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const signOut = () => {
    setMenuOpen(false);
    onLogout();
  };

  return (
    <header
      className={`site-header ${isBrowse ? "site-header--browse" : isHome ? "site-header--overlay" : ""}`}
    >
      <div className="container header-inner">
        <Link to="/" className="logo">
          <LogoMark />
          <span>Staybnb</span>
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
              value={params.get("sort") || "newest"}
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
                <a href="/#about">About</a>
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

                  <div className="profile-group">
                    <span className="profile-group-title">Account</span>
                    <Link role="menuitem" to={isStaff ? "/dashboard" : seekerPath("overview")}>
                      <MenuIcon name="dashboard" />
                      <span>Dashboard</span>
                    </Link>
                    <Link role="menuitem" to={accountPath("profile")}>
                      <MenuIcon name="user" />
                      <span>Personal info</span>
                    </Link>
                    <Link role="menuitem" to={accountPath("security")}>
                      <MenuIcon name="shield" />
                      <span>Account security</span>
                    </Link>
                  </div>

                  <div className="profile-group">
                    <span className="profile-group-title">Stays</span>
                    <Link role="menuitem" to={accountPath("favorites")}>
                      <MenuIcon name="heart" />
                      <span>Favorites</span>
                    </Link>
                    <Link role="menuitem" to={accountPath("recent")}>
                      <MenuIcon name="clock" />
                      <span>Recently viewed</span>
                    </Link>
                    <Link role="menuitem" to={accountPath("bookings")}>
                      <MenuIcon name="calendar" />
                      <span>Bookings</span>
                    </Link>
                    <Link role="menuitem" to={accountPath("payments")}>
                      <MenuIcon name="payments" />
                      <span>Rental Payments</span>
                    </Link>
                    <Link role="menuitem" to={accountPath("notifications")}>
                      <MenuIcon name="bell" />
                      <span>Notifications</span>
                    </Link>
                  </div>

                  <div className="profile-group">
                    <span className="profile-group-title">Support</span>
                    <a role="menuitem" href="/#contact">
                      <MenuIcon name="help" />
                      <span>Help and support</span>
                    </a>
                    {isStaff && (
                      <Link role="menuitem" to="/dashboard">
                        <MenuIcon name="home" />
                        <span>List your property</span>
                      </Link>
                    )}
                  </div>

                  <div className="profile-signout">
                    <button type="button" role="menuitem" onClick={signOut}>
                      <MenuIcon name="logout" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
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
          <form
            className="filters browse-filters"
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
                value={params.get("sort") || "newest"}
                onChange={(event) => updateFilter("sort", event.target.value)}
              >
                <option value="newest">Newest</option>
                <option value="price_low">Price: low to high</option>
                <option value="price_high">Price: high to low</option>
                <option value="name">Name</option>
              </select>
            </label>
            {(params.get("q") ||
              params.get("type") ||
              params.get("max_price")) && (
              <Link className="btn btn-line" to="/properties">
                Clear
              </Link>
            )}
          </form>
        </div>
      )}
    </header>
  );
}

export default Header;
