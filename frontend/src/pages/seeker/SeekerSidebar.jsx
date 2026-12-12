import { Link } from "react-router-dom";
import LogoMark from "../../components/layout/LogoMark.jsx";
import { Avatar, NavIcon } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerSidebar({
  currentUser,
  tab,
  dashboardPath,
  favoriteProperties,
  unreadCount,
  onLogout,
  tabs,
}) {
  return (
    <aside className="seeker-side">
      <div className="seeker-brand">
        <Link to="/" className="logo">
          <LogoMark />
          <span>MinglaRent</span>
        </Link>
      </div>

      <nav className="seeker-nav" aria-label="Seeker dashboard sections">
        {tabs.map((item) => (
          <Link
            key={item.id}
            to={`${dashboardPath}?tab=${item.id}`}
            className={`${tab === item.id ? "on " : ""}${item.id === "owner" ? "seeker-nav-owner" : ""}`.trim()}
            aria-current={tab === item.id ? "page" : undefined}
          >
            <NavIcon name={item.icon} />
            <span>{item.label}</span>
            {item.id === "favorites" && favoriteProperties.length > 0 && (
              <em>{favoriteProperties.length}</em>
            )}
            {item.id === "notifications" && unreadCount > 0 && <em>{unreadCount}</em>}
          </Link>
        ))}
      </nav>

      <div className="seeker-side-foot">
        <div className="seeker-who">
          <Avatar user={currentUser} />
          <div>
            <strong>{currentUser.name}</strong>
            <small>{currentUser.email}</small>
          </div>
        </div>
        <button type="button" className="btn btn-line btn-sm" onClick={onLogout}>
          Log out
        </button>
      </div>
    </aside>
  );
}
