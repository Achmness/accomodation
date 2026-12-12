import { Link } from "react-router-dom";
import SuitabilityBadge from "../property/SuitabilityBadge.jsx";
import { formatPrice, initials } from "../../utils/app.js";
import { propertyDetailLink } from "../../utils/propertyNavigation.js";

const ICONS = {
  overview: (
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
  sliders: (
    <>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="15" cy="18" r="2" />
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
  id: (
    <>
      <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
      <circle cx="8.5" cy="11" r="2" />
      <path d="M5.5 16c.4-1.4 1.5-2.2 3-2.2s2.6.8 3 2.2M14 10h4M14 13h3" />
    </>
  ),
  home: (
    <>
      <path d="M4 10.5 12 4l8 6.5" />
      <path d="M6 9.5V20h12V9.5" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
};

export function NavIcon({ name }) {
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
      {ICONS[name]}
    </svg>
  );
}

export function Avatar({ user, large = false }) {
  return (
    <span className={`seeker-avatar${large ? " seeker-avatar--lg" : ""}`} aria-hidden="true">
      {user?.avatar ? <img src={user.avatar} alt="" /> : <span>{initials(user?.name)}</span>}
    </span>
  );
}

export function ViewHead({ eyebrow, title, subtitle, action = null }) {
  return (
    <header className="seeker-view-head">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

export function EmptyState({ title, body, cta = "Explore properties", to = "/properties" }) {
  return (
    <div className="seeker-empty">
      <span className="seeker-empty-icon" aria-hidden="true">
        ⌂
      </span>
      <h3>{title}</h3>
      <p>{body}</p>
      <Link className="btn btn-accent" to={to}>
        {cta}
      </Link>
    </div>
  );
}

export function locationOf(property) {
  return [property?.address, property?.city].filter(Boolean).join(", ") || "Location not listed";
}

export function FavoriteCard({ property, onRemove, onCompare, comparedCount = 0, backOrigin }) {
  return (
    <article className="seeker-fav-card">
      <Link className="seeker-fav-media" to={propertyDetailLink(property.id, backOrigin)}>
        {property.image ? (
          <img src={property.image} alt="" />
        ) : (
          <span className="seeker-media-fallback" aria-hidden="true">
            {property.type?.charAt(0) || "⌂"}
          </span>
        )}
        <span className="seeker-type-pill">{property.type}</span>
      </Link>
      <div className="seeker-fav-body">
        <strong>{property.name}</strong>
        <SuitabilityBadge suitability={property.suitability} />
        <small>{locationOf(property)}</small>
        <span className="seeker-rate">
          {formatPrice(property.price)} <small>/ month</small>
        </span>
        <div className="seeker-card-actions">
          <button type="button" className="btn btn-line btn-sm" onClick={() => onRemove(property.id)}>
            ♥ Remove
          </button>
          {(property.type === "House" || property.rooms > 0) && (
            <button type="button" className="btn btn-line btn-sm" onClick={() => onCompare(property)}>
              {comparedCount ? `Compare rooms (${comparedCount})` : "Compare rooms"}
            </button>
          )}
          <Link className="btn btn-accent btn-sm" to={propertyDetailLink(property.id, backOrigin)}>
            View property
          </Link>
        </div>
      </div>
    </article>
  );
}

export const ID_TYPE_OPTIONS = [
  ["philippine_passport", "Philippine passport"],
  ["drivers_license", "Driver's license"],
  ["umid", "UMID"],
  ["sss", "SSS ID"],
  ["philhealth", "PhilHealth ID"],
  ["prc", "PRC ID"],
  ["postal", "Postal ID"],
  ["voter", "Voter's ID"],
  ["national_id", "Philippine national ID (PhilSys)"],
  ["other", "Other government-issued ID"],
];

export const ACCOMMODATION_TYPE_OPTIONS = [
  "Boarding house",
  "Dormitory",
  "Apartment",
  "House",
];

export const BOOKING_FILTERS = [
  ["all", "All"],
  ["pending", "Pending"],
  ["awaiting_payment", "Awaiting payment"],
  ["confirmed", "Confirmed"],
  ["active", "Active"],
  ["expired", "Expired"],
  ["declined", "Declined"],
  ["completed", "Completed"],
];

export const PREFERENCE_WEIGHTS = [
  ["Budget", "32%", "Monthly rent against your From/Up to range, with partial credit when close."],
  ["Location & proximity", "24%", "Preferred barangay plus distance to your important destination."],
  ["Type & capacity", "24%", "Accommodation type and available slots for your occupants."],
  ["Amenities & rules", "20%", "Wanted amenities plus visitors, pets, and other rules & policy compatibility."],
];

export const emptyPassword = {
  current_password: "",
  new_password: "",
  confirm_password: "",
};

export const PH_PHONE_ERROR =
  "Enter a valid Philippine mobile number (09XXXXXXXXX, +639XXXXXXXXX, or 639XXXXXXXXX).";
export const PH_MOBILE_FORMATS = [/^09\d{9}$/, /^\+639\d{9}$/, /^639\d{9}$/];

export const EMPTY_PREFERENCE_FORM = {
  min_budget: "",
  max_budget: "",
  barangay: "",
  accommodation_type: "",
  number_of_occupants: 1,
  planned_stay_months: 1,
  destination_key: "",
  amenities: [],
  custom_tags: "",
  wants_visitors_allowed: false,
  has_pets: false,
  accepts_curfew: false,
};

export const preferenceFormFrom = (preferences) => ({
  ...EMPTY_PREFERENCE_FORM,
  ...(preferences || {}),
  min_budget: preferences?.min_budget ?? "",
  max_budget: preferences?.max_budget ?? "",
  amenities: [...(preferences?.amenities || [])],
  custom_tags: (preferences?.custom_tags || []).join(", "),
});

export const formatDay = (value) => {
  if (!value) return "—";
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00+08:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
};

export const formatDeadline = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
};

export const paymentWindowLabel = (value) => {
  const deadline = new Date(value || "");
  if (Number.isNaN(deadline.getTime())) return "";
  const remaining = deadline.getTime() - Date.now();
  if (remaining <= 0) return "Payment window expired";
  const totalMinutes = Math.ceil(remaining / 60000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days) return `${days}d ${hours}h remaining`;
  if (hours) return `${hours}h ${minutes}m remaining`;
  return `${minutes}m remaining`;
};
