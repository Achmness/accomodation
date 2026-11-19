import "./Header.css";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { staffRole, TYPES } from "../../utils/app.js";
import LogoMark from "./LogoMark.jsx";

function Header({ user, onLogout }) {
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const isBrowse = pathname === "/properties";
  const isHome = pathname === "/";
  const updateFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  return (
    <header
      className={`site-header ${isBrowse ? "site-header--browse" : isHome ? "site-header--overlay" : ""}`}
    >
      <div className="container header-inner">
        <Link to="/" className="logo">
          <LogoMark />
          <span>
            Staybnb
            <br />
            Real Estate
          </span>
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
          {staffRole(user) && (
            <Link className="btn btn-sand" to="/dashboard">
              Dashboard
            </Link>
          )}
          {user?.role === "seeker" && <Link className="btn btn-sand" to="/payments">Payments</Link>}
          {user ? (
            <button className="btn btn-ghost" onClick={onLogout}>
              Log out
            </button>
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
