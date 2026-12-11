import "./SeekerDashboardPage.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../services/api.js";
import Notice from "../../components/common/Notice.jsx";
import FileUpload from "../../components/common/FileUpload.jsx";
import ErrorBoundary from "../../components/ErrorBoundary.jsx";
import LogoMark from "../../components/layout/LogoMark.jsx";
import StatusBadge from "../../components/dashboard/StatusBadge.jsx";
import SuitabilityBadge from "../../components/property/SuitabilityBadge.jsx";
import BookingReviewModal from "../../components/seeker/BookingReviewModal.jsx";
import GalleryModal from "../../components/property/GalleryModal.jsx";
import PaymentDashboardPage from "../PaymentDashboardPage.jsx";
import { firstName, formatPrice, initials } from "../../utils/app.js";
import {
  DOCUMENT_SIZE_ERROR,
  formatUploadSize,
  imageSizeErrorMessage,
  isImageWithinSizeLimit,
  MAX_IMAGE_SIZE_MB,
} from "../../utils/images.js";
import { SEEKER_TABS } from "../../utils/dashboardNavigation.js";
import { propertyDetailLink } from "../../utils/propertyNavigation.js";
import useComparison from "../../hooks/useComparison.js";
import {
  favoriteIds,
  markAllNotificationsRead,
  markNotificationRead,
  readNotificationIds,
  setFavorite,
} from "../../utils/stays.js";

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

const ID_TYPE_OPTIONS = [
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

const ACCOMMODATION_TYPE_OPTIONS = [
  "Boarding house",
  "Dormitory",
  "Apartment",
  "House",
];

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
      {ICONS[name]}
    </svg>
  );
}

function Avatar({ user, large = false }) {
  return (
    <span className={`seeker-avatar${large ? " seeker-avatar--lg" : ""}`} aria-hidden="true">
      {user?.avatar ? <img src={user.avatar} alt="" /> : <span>{initials(user?.name)}</span>}
    </span>
  );
}

function ViewHead({ eyebrow, title, subtitle, action = null }) {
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

function EmptyState({ title, body, cta = "Explore properties", to = "/properties" }) {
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

function locationOf(property) {
  return [property?.address, property?.city].filter(Boolean).join(", ") || "Location not listed";
}

function PropertyMiniCard({ property, backOrigin }) {
  return (
    <Link className="seeker-mini-card" to={propertyDetailLink(property.id, backOrigin)}>
      <div className="seeker-mini-media">
        {property.image ? (
          <img src={property.image} alt="" />
        ) : (
          <span className="seeker-media-fallback" aria-hidden="true">
            {property.type?.charAt(0) || "⌂"}
          </span>
        )}
        <span className="seeker-type-pill">{property.type}</span>
      </div>
      <div className="seeker-mini-body">
        <strong>{property.name}</strong>
        <SuitabilityBadge suitability={property.suitability} />
        <small>{locationOf(property)}</small>
        <span className="seeker-rate">
          {formatPrice(property.price)} <small>/ month</small>
        </span>
      </div>
    </Link>
  );
}

function FavoriteCard({ property, onRemove, onCompare, comparedCount = 0, backOrigin }) {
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

const emptyPassword = {
  current_password: "",
  new_password: "",
  confirm_password: "",
};

const PH_PHONE_ERROR = "Enter a valid Philippine mobile number (09XXXXXXXXX, +639XXXXXXXXX, or 639XXXXXXXXX).";
const PH_MOBILE_FORMATS = [/^09\d{9}$/, /^\+639\d{9}$/, /^639\d{9}$/];

const EMPTY_PREFERENCE_FORM = {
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

const preferenceFormFrom = (preferences) => ({
  ...EMPTY_PREFERENCE_FORM,
  ...(preferences || {}),
  min_budget: preferences?.min_budget ?? "",
  max_budget: preferences?.max_budget ?? "",
  amenities: [...(preferences?.amenities || [])],
  custom_tags: (preferences?.custom_tags || []).join(", "),
});

const formatDay = (value) => {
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

const formatDeadline = (value) => {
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

const paymentWindowLabel = (value) => {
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

const BOOKING_FILTERS = [
  ["all", "All"],
  ["pending", "Pending"],
  ["awaiting_payment", "Awaiting payment"],
  ["confirmed", "Confirmed"],
  ["active", "Active"],
  ["expired", "Expired"],
  ["declined", "Declined"],
  ["completed", "Completed"],
];

const PREFERENCE_WEIGHTS = [
  ["Budget", "32%", "Monthly rent against your From/Up to range, with partial credit when close."],
  ["Location & proximity", "24%", "Preferred barangay plus distance to your important destination."],
  ["Type & capacity", "24%", "Accommodation type and available slots for your occupants."],
  ["Amenities & rules", "20%", "Wanted amenities plus visitors, pets, and other rules & policy compatibility."],
];

function SeekerDashboardPage({ user, onLogout, onUserUpdate }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { units: comparedUnits } = useComparison();
  const requestedTab = searchParams.get("tab") || "overview";
  const tab = SEEKER_TABS.some((item) => item.id === requestedTab) ? requestedTab : "overview";
  useEffect(() => {
    if (requestedTab === "preferences") navigate("/properties", { replace: true });
  }, [navigate, requestedTab]);
  useEffect(() => {
    const interval = window.setInterval(() => setPaymentClock(Date.now()), 60000);
    return () => window.clearInterval(interval);
  }, []);
  const [data, setData] = useState(null);
  const [properties, setProperties] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [readIds, setReadIds] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState({ name: "", email: "", phone: "" });
  const [phoneError, setPhoneError] = useState("");
  const [emailChangeEmail, setEmailChangeEmail] = useState("");
  const [emailChangeBusy, setEmailChangeBusy] = useState(false);
  const [emailChangeMessage, setEmailChangeMessage] = useState("");
  const [emailChangeError, setEmailChangeError] = useState("");
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [avatarError, setAvatarError] = useState("");
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [passwords, setPasswords] = useState(emptyPassword);
  const [reviewBooking, setReviewBooking] = useState(null);
  const [compareProperty, setCompareProperty] = useState(null);
  const [bookingFilter, setBookingFilter] = useState("all");
  const [extensionBooking, setExtensionBooking] = useState(null);
  const [extensionMonths, setExtensionMonths] = useState(1);
  const [extensionNote, setExtensionNote] = useState("");
  const [extensionBusy, setExtensionBusy] = useState(false);
  const [extensionError, setExtensionError] = useState("");
  const [, setPaymentClock] = useState(Date.now());
  const [preferenceForm, setPreferenceForm] = useState(() => preferenceFormFrom(null));
  const [preferenceOptions, setPreferenceOptions] = useState({
    barangays: [],
    types: [],
    landmarks: [],
    amenities: [],
  });
  const [savedPreferences, setSavedPreferences] = useState(null);
  const [preferenceBusy, setPreferenceBusy] = useState(false);
  const [preferenceError, setPreferenceError] = useState("");
  const [preferenceNotice, setPreferenceNotice] = useState("");
  const [identityType, setIdentityType] = useState("national_id");
  const [identityFiles, setIdentityFiles] = useState({ front: null, back: null });
  const [identityConsent, setIdentityConsent] = useState(false);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState("");
  const [ownerForm, setOwnerForm] = useState({
    full_name: "",
    contact_number: "",
    property_name: "",
    property_address: "",
    barangay: "",
    city: "Minglanilla",
    property_type: "Boarding house",
    proof_type: "ownership",
    note: "",
  });
  const [ownerProofFile, setOwnerProofFile] = useState(null);
  const [ownerIdType, setOwnerIdType] = useState("national_id");
  const [ownerIdFile, setOwnerIdFile] = useState(null);
  const [ownerIdBackFile, setOwnerIdBackFile] = useState(null);
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [ownerError, setOwnerError] = useState("");
  const fileInputRef = useRef(null);
  const ownerFormRef = useRef(null);
  const identityFormRef = useRef(null);

  const load = useCallback(async () => {
    const [dashboard, listing] = await Promise.all([
      api("/api/seeker/"),
      api("/api/properties/"),
    ]);
    setData(dashboard);
    setProperties(listing.results || []);
    setProfile({
      name: dashboard.user.name || "",
      email: dashboard.user.email || "",
      phone: dashboard.user.phone || "",
    });
  }, []);

  useEffect(() => {
    load().catch((loadError) => setError(loadError.message));
  }, [load]);

  useEffect(() => {
    if (!data) return;
    setSavedPreferences(data.preferences || null);
    setPreferenceForm(preferenceFormFrom(data.preferences));
    if (data.preference_options) {
      setPreferenceOptions(data.preference_options);
    }
  }, [data]);

  useEffect(() => () => {
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
  }, [avatarPreview]);

  useEffect(() => {
    if (tab !== "profile") {
      setProfileNotice("");
      return undefined;
    }
    if (!profileNotice) return undefined;

    const timeoutId = window.setTimeout(() => setProfileNotice(""), 5000);
    return () => window.clearTimeout(timeoutId);
  }, [profileNotice, tab]);

  const syncLocalState = useCallback(() => {
    setFavorites(favoriteIds(user?.id || "guest"));
    setReadIds(readNotificationIds());
  }, [user?.id]);

  useEffect(() => {
    syncLocalState();
  }, [tab, syncLocalState]);

  useEffect(() => {
    window.addEventListener("focus", syncLocalState);
    window.addEventListener("storage", syncLocalState);
    return () => {
      window.removeEventListener("focus", syncLocalState);
      window.removeEventListener("storage", syncLocalState);
    };
  }, [syncLocalState]);

  const propertyById = useMemo(
    () => new Map(properties.map((property) => [property.id, property])),
    [properties],
  );
  const favoriteProperties = favorites
    .map((id) => propertyById.get(id))
    .filter(Boolean);
  const notifications = data?.notifications || [];
  const unreadCount = notifications.filter((item) => !readIds.includes(item.id)).length;
  const bookingRows = data?.bookings || [];
  const bookingToday = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const bookingMatches = (booking, filter) => {
    if (filter === "all") return true;
    if (filter === "confirmed") return ["confirmed", "approved"].includes(booking.status);
    return booking.status === filter;
  };
  const bookingCounts = BOOKING_FILTERS.reduce((counts, [key]) => {
    counts[key] = bookingRows.filter((booking) => bookingMatches(booking, key)).length;
    return counts;
  }, {});
  const filteredBookings = bookingRows.filter((booking) =>
    bookingMatches(booking, bookingFilter),
  );

  const setTab = (nextTab) => {
    setError("");
    setNotice("");
    setSearchParams({ tab: nextTab });
  };

  const openExtension = (booking) => {
    setExtensionBooking(booking);
    setExtensionMonths(1);
    setExtensionNote("");
    setExtensionError("");
  };

  const submitExtension = async (event) => {
    event.preventDefault();
    if (!extensionBooking) return;
    const months = Number(extensionMonths);
    if (!Number.isInteger(months) || months < 1) {
      setExtensionError("Choose a whole number of months (1 or more).");
      return;
    }
    setExtensionBusy(true);
    setExtensionError("");
    try {
      await api(`/api/bookings/${extensionBooking.id}/extensions/`, {
        method: "POST",
        body: { months, note: extensionNote.trim() },
      });
      await load();
      setExtensionBooking(null);
      setNotice("Extension requested. The property team will review it.");
    } catch (requestError) {
      setExtensionError(requestError.message);
    } finally {
      setExtensionBusy(false);
    }
  };

  const removeFavorite = (id) => {
    setFavorite(id, false, user?.id || "guest");
    setFavorites(favoriteIds(user?.id || "guest"));
  };

  const submitIdentity = async (event) => {
    event.preventDefault();
    setIdentityError("");
    if (!identityFiles.front || !identityFiles.back) {
      setIdentityError("Upload both the front and back of your government-issued ID.");
      return;
    }
    if (!isImageWithinSizeLimit(identityFiles.front) || !isImageWithinSizeLimit(identityFiles.back)) {
      setIdentityError(DOCUMENT_SIZE_ERROR);
      return;
    }
    if (!identityConsent) {
      setIdentityError("Please confirm that you consent to identity verification.");
      return;
    }
    setIdentityBusy(true);
    try {
      const form = new FormData();
      form.append("id_type", identityType);
      form.append("consent", "1");
      form.append("document_front", identityFiles.front);
      form.append("document_back", identityFiles.back);
      await api("/api/seeker/identity-verification/", {
        method: "POST",
        body: form,
      });
      setIdentityFiles({ front: null, back: null });
      setIdentityConsent(false);
      identityFormRef.current?.reset();
      await load();
      setNotice("Identity verification submitted. An Admin will review it.");
    } catch (requestError) {
      setIdentityError(requestError.message);
    } finally {
      setIdentityBusy(false);
    }
  };

  const submitOwnerApplication = async (event) => {
    event.preventDefault();
    setOwnerError("");
    if (!ownerProofFile) {
      setOwnerError("Upload proof of ownership or authorization to rent or manage.");
      return;
    }
    if (!isImageWithinSizeLimit(ownerProofFile)) {
      setOwnerError(DOCUMENT_SIZE_ERROR);
      return;
    }
    const identityApproved = data?.identity_verification?.status === "approved";
    if (!identityApproved && (!ownerIdFile || !ownerIdBackFile)) {
      setOwnerError(
        "Upload both the front and back of a government-issued ID, or complete Identity Verification first.",
      );
      return;
    }
    if (
      !identityApproved &&
      (!isImageWithinSizeLimit(ownerIdFile) || !isImageWithinSizeLimit(ownerIdBackFile))
    ) {
      setOwnerError(DOCUMENT_SIZE_ERROR);
      return;
    }
    setOwnerBusy(true);
    try {
      const form = new FormData();
      Object.entries(ownerForm).forEach(([key, value]) => {
        if (value !== "" && value !== null) form.append(key, value);
      });
      form.append("proof_document", ownerProofFile);
      if (!identityApproved && ownerIdFile) {
        form.append("id_type", ownerIdType);
        form.append("id_document_front", ownerIdFile);
        form.append("id_document_back", ownerIdBackFile);
      }
      await api("/api/seeker/owner-application/", {
        method: "POST",
        body: form,
      });
      setOwnerProofFile(null);
      setOwnerIdFile(null);
      setOwnerIdBackFile(null);
      ownerFormRef.current?.reset();
      setOwnerForm({
        full_name: "",
        contact_number: "",
        property_name: "",
        property_address: "",
        barangay: "",
        city: "Minglanilla",
        property_type: "Boarding house",
        proof_type: "ownership",
        note: "",
      });
      await load();
      setNotice("Owner application submitted. An Admin will review it.");
    } catch (requestError) {
      setOwnerError(requestError.message);
      if (requestError.status === 409) {
        await load().catch(() => {});
        setNotice("Your owner application is already pending review.");
      }
    } finally {
      setOwnerBusy(false);
    }
  };

  const openComparePicker = async (property) => {
    setError("");
    try {
      const detail = await api(`/api/properties/${property.id}/`);
      setCompareProperty(detail.property);
    } catch (compareError) {
      setError(compareError.message);
    }
  };

  const updatePreference = (field, value) => {
    setPreferenceForm((current) => ({ ...current, [field]: value }));
  };

  const togglePreferenceList = (field, key) => {
    setPreferenceForm((current) => {
      const list = current[field] || [];
      return {
        ...current,
        [field]: list.includes(key)
          ? list.filter((item) => item !== key)
          : [...list, key],
      };
    });
  };

  const savePreferences = async (event) => {
    event.preventDefault();
    setPreferenceBusy(true);
    setPreferenceError("");
    setPreferenceNotice("");
    try {
      const result = await api("/api/seeker/preferences/", {
        method: "PATCH",
        body: {
          ...preferenceForm,
          min_budget:
            preferenceForm.min_budget === "" ? null : Number(preferenceForm.min_budget),
          max_budget:
            preferenceForm.max_budget === "" ? null : Number(preferenceForm.max_budget),
          number_of_occupants: Number(preferenceForm.number_of_occupants) || 1,
          planned_stay_months: Number(preferenceForm.planned_stay_months) || 1,
        },
      });
      setSavedPreferences(result.preferences);
      setPreferenceForm(preferenceFormFrom(result.preferences));
      setPreferenceNotice("Preferences saved. Your suitability scores are now active.");
      setNotice("Preferences saved.");
      await load();
    } catch (saveError) {
      setPreferenceError(saveError.message);
    } finally {
      setPreferenceBusy(false);
    }
  };

  const resetPreferences = async () => {
    if (
      !window.confirm(
        "Reset your saved preferences? This hides your suitability scores until you save again.",
      )
    ) {
      return;
    }
    setPreferenceBusy(true);
    setPreferenceError("");
    setPreferenceNotice("");
    try {
      await api("/api/seeker/preferences/", { method: "DELETE" });
      setSavedPreferences(null);
      setPreferenceForm(preferenceFormFrom(null));
      setPreferenceNotice("Preferences reset. Save again to reactivate match scores.");
      setNotice("Preferences reset.");
      await load();
    } catch (resetError) {
      setPreferenceError(resetError.message);
    } finally {
      setPreferenceBusy(false);
    }
  };

  const markOne = (id) => {
    markNotificationRead(id);
    setReadIds(readNotificationIds());
  };

  const markAll = () => {
    markAllNotificationsRead(notifications.map((item) => item.id));
    setReadIds(readNotificationIds());
  };

  const pickAvatar = (event) => {
    const file = event.target.files?.[0] || null;
    if (file && !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
      setAvatarError("Choose a PNG, JPG, WEBP, or GIF image.");
      event.target.value = "";
      return;
    }
    if (file && !isImageWithinSizeLimit(file)) {
      setAvatarError(imageSizeErrorMessage([file]));
      event.target.value = "";
      return;
    }
    setAvatarError("");
    setError("");
    setAvatarFile(file);
    setRemoveAvatar(false);
    setAvatarPreview(file ? URL.createObjectURL(file) : "");
  };

  const clearAvatar = () => {
    setAvatarError("");
    setAvatarFile(null);
    setAvatarPreview("");
    setRemoveAvatar(true);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    const savedPhone = data?.user?.phone || "";
    const changedPhone = profile.phone !== savedPhone;
    const phoneIsValid = !changedPhone
      || (!profile.phone && !savedPhone)
      || PH_MOBILE_FORMATS.some((pattern) => pattern.test(profile.phone));
    if (!phoneIsValid) {
      setPhoneError(PH_PHONE_ERROR);
      return;
    }
    setPhoneError("");
    if (avatarFile && !isImageWithinSizeLimit(avatarFile)) {
      setAvatarError(imageSizeErrorMessage([avatarFile]));
      return;
    }
    setAvatarError("");
    setBusy(true);
    setError("");
    setNotice("");
    setProfileNotice("");
    try {
      let result;
      if (avatarFile) {
        const form = new FormData();
        form.append("name", profile.name);
        form.append("email", profile.email);
        form.append("phone", profile.phone);
        form.append("avatar", avatarFile);
        // Django's legacy request_data helper reads multipart fields through
        // request.POST, which Django populates for POST (not multipart PATCH).
        result = await api("/api/auth/profile/", { method: "POST", body: form });
      } else {
        result = await api("/api/auth/profile/", {
          method: "PATCH",
          body: { ...profile, remove_avatar: removeAvatar ? "1" : "" },
        });
      }
      setData((current) => (current ? { ...current, user: result.user } : current));
      setProfile({ name: result.user.name, email: result.user.email, phone: result.user.phone || "" });
      setAvatarFile(null);
      setAvatarPreview("");
      setRemoveAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onUserUpdate?.(result.user);
      setProfileNotice("Your profile has been updated.");
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  };

  const resendVerification = async () => {
    setVerificationBusy(true);
    try {
      const result = await api("/api/auth/email-verification/resend/", { method: "POST", body: {} });
      setNotice(result.message);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setVerificationBusy(false);
    }
  };

  const requestEmailChange = async () => {
    setEmailChangeBusy(true);
    setEmailChangeError("");
    setEmailChangeMessage("");
    try {
      const result = await api("/api/auth/email-change/request/", {
        method: "POST",
        body: { email: emailChangeEmail },
      });
      setEmailChangeMessage(result.message);
      setEmailChangeEmail("");
    } catch (requestError) {
      setEmailChangeError(requestError.message);
    } finally {
      setEmailChangeBusy(false);
    }
  };

  const changePassword = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (passwords.new_password !== passwords.confirm_password) {
      setError("The new password and confirmation do not match.");
      return;
    }
    setBusy(true);
    try {
      await api("/api/auth/password/", { method: "POST", body: passwords });
      setPasswords(emptyPassword);
      setNotice("Your password has been updated.");
    } catch (passwordError) {
      setError(passwordError.message);
    } finally {
      setBusy(false);
    }
  };

  const saveReview = (review) => {
    if (!review) {
      setError("The review could not be saved.");
      return;
    }
    const bookingId = reviewBooking?.id;
    setError("");
    setData((current) =>
      current
        ? {
            ...current,
            bookings: current.bookings.map((item) =>
              item.id === bookingId ? { ...item, review, can_review: true } : item,
            ),
          }
        : current,
    );
    setReviewBooking(null);
    setNotice("Your review has been saved.");
  };

  if (!user || user.role !== "seeker") {
    return <Navigate to={user ? "/dashboard" : "/login"} replace />;
  }
  if (!data) {
    return (
      <main className="page-loading">{error || "Loading your MinglaRent dashboard…"}</main>
    );
  }

  const currentUser = data.user;
  const previewUser = {
    ...currentUser,
    avatar: removeAvatar ? null : avatarPreview || currentUser.avatar,
  };
  const avatarAction = (
    <Link className="btn btn-line btn-sm" to="/my-minglarent?tab=profile">
      Edit my info
    </Link>
  );

  return (
    <div className="seeker-dash">
      <aside className="seeker-side">
        <div className="seeker-brand">
          <Link to="/" className="logo">
            <LogoMark />
          <span>MinglaRent</span>
          </Link>
        </div>

        <nav className="seeker-nav" aria-label="Seeker dashboard sections">
          {SEEKER_TABS.map((item) => (
            <Link
              key={item.id}
              to={`/my-minglarent?tab=${item.id}`}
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

      <main className="seeker-main">
        <Notice error={Boolean(error)}>{error || notice}</Notice>
        {!currentUser.email_verified && (
          <Notice>
            Verify your email address to submit bookings or owner applications. {" "}
            <button type="button" className="text-link" onClick={resendVerification} disabled={verificationBusy}>
              {verificationBusy ? "Sending…" : "Resend verification email"}
            </button>
          </Notice>
        )}

        {tab === "overview" && (
          <section className="seeker-view">
            <header className="seeker-hero">
              <div className="seeker-hero-id">
                <Avatar user={currentUser} large />
                <div>
                  <span className="eyebrow">My MinglaRent</span>
                  <h1>Hi there, {firstName(currentUser.name)}!</h1>
                  <p>Let’s help you find a stay you’ll love.</p>
                </div>
              </div>
              {avatarAction}
            </header>

            <section className="seeker-section">
              <div className="seeker-section-head">
                <div>
                  <h2>My favorites</h2>
                  <p>
                    {favoriteProperties.length}{" "}
                    {favoriteProperties.length === 1 ? "saved stay" : "saved stays"}
                  </p>
                </div>
                {favoriteProperties.length > 0 && (
                  <Link className="text-link" to="/my-minglarent?tab=favorites">
                    See all favorites
                  </Link>
                )}
              </div>
              {favoriteProperties.length ? (
                <div className="seeker-fav-grid seeker-fav-grid--preview">
                  {favoriteProperties.slice(0, 3).map((property) => (
                    <FavoriteCard key={property.id} property={property} onRemove={removeFavorite} />
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="Your next stay (0 stays)"
                  body="Tap the heart on a property to keep it close."
                />
              )}
            </section>
          </section>
        )}

        {tab === "profile" && (
          <section className="seeker-view">
            <ViewHead
              eyebrow="Account"
              title="Personal info"
              subtitle="Update the details linked to your MinglaRent account."
            />
            <Notice>{profileNotice}</Notice>
            <form className="seeker-form" onSubmit={saveProfile}>
              <div className="seeker-profile-preview">
                <Avatar user={previewUser} large />
                <div>
                  <strong>Profile photo</strong>
                  <small>PNG, JPG, WEBP, or GIF. Up to {MAX_IMAGE_SIZE_MB} MB.</small>
                  {avatarError && (
                    <small className="seeker-field-error" role="alert">
                      {avatarError}
                    </small>
                  )}
                  <div className="seeker-avatar-actions">
                    <FileUpload
                      id="profile-photo-upload"
                      inputRef={fileInputRef}
                      label={(currentUser.avatar || avatarPreview) && !removeAvatar ? "Change photo" : "Upload photo"}
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={pickAvatar}
                      statusText={avatarFile ? avatarFile.name : (currentUser.avatar && !removeAvatar ? "Current photo" : "No photo selected")}
                    />
                    {(currentUser.avatar || avatarPreview) && !removeAvatar && (
                      <button type="button" className="seeker-remove-photo" onClick={clearAvatar}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <label className="field">
                <span>Full name</span>
                <input
                  value={profile.name}
                  onChange={(event) => setProfile({ ...profile, name: event.target.value })}
                  autoComplete="name"
                  maxLength="80"
                  required
                />
              </label>
              <label className="field">
                <span>Email</span>
                <input
                  type="email"
                  value={profile.email}
                  readOnly
                  autoComplete="email"
                  aria-describedby="seeker-current-email-help"
                />
                <small className="seeker-field-help" id="seeker-current-email-help">
                  This is your sign-in email. It only changes after verification.
                </small>
              </label>
              <div className="seeker-email-change">
                <label className="field" htmlFor="seeker-new-email">
                  <span>Change email address</span>
                  <input
                    id="seeker-new-email"
                    type="email"
                    value={emailChangeEmail}
                    onChange={(event) => setEmailChangeEmail(event.target.value)}
                    autoComplete="email"
                    placeholder="you@example.com"
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-line btn-sm"
                  onClick={requestEmailChange}
                  disabled={emailChangeBusy || !emailChangeEmail.trim()}
                >
                  {emailChangeBusy ? "Sending…" : "Send verification link"}
                </button>
                {emailChangeError && <small className="seeker-field-error" role="alert">{emailChangeError}</small>}
                {emailChangeMessage && <small className="seeker-field-success" role="status">{emailChangeMessage}</small>}
              </div>
              <label className="field">
                <span>Phone number</span>
                <input
                  type="tel"
                  value={profile.phone}
                  onChange={(event) => {
                    setProfile({ ...profile, phone: event.target.value });
                    setPhoneError("");
                  }}
                  autoComplete="tel"
                  inputMode="tel"
                  maxLength="13"
                  placeholder="09XXXXXXXXX or +639XXXXXXXXX"
                  aria-invalid={Boolean(phoneError)}
                  aria-describedby={phoneError ? "seeker-phone-error" : "seeker-phone-help"}
                />
                {phoneError ? (
                  <small className="seeker-field-error" id="seeker-phone-error" role="alert">
                    {phoneError}
                  </small>
                ) : (
                  <small className="seeker-field-help" id="seeker-phone-help">
                    Philippine mobile number only. It will be saved in +639 format.
                  </small>
                )}
              </label>
              <div className="seeker-form-actions">
                <button className="btn btn-accent" disabled={busy}>
                  {busy ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>
          </section>
        )}

        {tab === "verification" && (
          <section className="seeker-view">
            <ViewHead
              eyebrow="Trust & safety"
              title="Identity verification"
                      subtitle="Verify your identity once to unlock booking requests. Only MinglaRent Admins can review your document."
            />
            {(() => {
              const identity = data.identity_verification || {};
              const latest = identity.latest;
              const status = identity.status || "not_submitted";
              const canSubmit = identity.can_submit !== false && status !== "pending" && status !== "approved";
              return (
                <>
                  <div className={`seeker-status-card is-${status}`}>
                    <div>
                      <span className="eyebrow">Current status</span>
                      <h2>
                        {status === "approved"
                          ? "Verified"
                          : status === "pending"
                            ? "Pending Admin review"
                            : status === "rejected"
                              ? "Needs another submission"
                              : "Not submitted yet"}
                      </h2>
                      <p>
                        {status === "approved"
                          ? "Your identity is verified. You can submit booking requests."
                          : status === "pending"
                            ? "Your document is waiting for an Admin decision. You will be notified once it is reviewed."
                            : status === "rejected"
                              ? "Your previous submission was rejected. Review the reason below and submit a corrected document."
                              : "Submit a government-issued ID before requesting a booking."}
                      </p>
                      {status === "approved" && latest && (
                        <p className="seeker-status-meta">
                          Verified ID: <strong>{latest.id_type_label || "Government-issued ID"}</strong>
                          {latest.reviewed_at && <> · Verified {formatDay(latest.reviewed_at)}</>}
                        </p>
                      )}
                      {identity.rejection_reason && (
                        <p className="seeker-status-reason" role="alert">
                          <strong>Admin reason:</strong> {identity.rejection_reason}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="seeker-panel">
                    <h2>Privacy notice and consent</h2>
                    <p className="muted">
                      Your ID is stored privately, accessible only to authorized Admins, and retained according to MinglaRent’s privacy policy.
                    </p>
                    <details className="seeker-privacy-details">
                      <summary>View storage and retention details</summary>
                      <p className="muted">Documents are never publicly served, every Admin view is access-logged, and records are purged after the applicable rejection or account-closure retention period.</p>
                    </details>
                  </div>

                  {canSubmit && (
                <form ref={identityFormRef} className="seeker-form seeker-panel" onSubmit={submitIdentity}>
                      <div className="seeker-form-section-heading">
                        <span className="eyebrow">Step 1</span>
                        <h2>{status === "rejected" ? "Resubmit your ID" : "Submit your ID"}</h2>
                      </div>
                      <label className="field">
                        <span>Government-issued ID type</span>
                        <select
                          value={identityType}
                          onChange={(event) => setIdentityType(event.target.value)}
                          required
                        >
                          {ID_TYPE_OPTIONS.map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="field">
                        <span>ID document (front and back)</span>
                        <div className="identity-document-uploads">
                          {[["front", "Front of ID"], ["back", "Back of ID"]].map(([side, label]) => (
                            <FileUpload
                              key={side}
                              id={`identity-document-${side}`}
                              label={`Upload ${side}`}
                              accept="image/png,image/jpeg,image/webp,application/pdf"
                              onChange={(event) => {
                                const file = event.target.files?.[0] || null;
                                if (file && !isImageWithinSizeLimit(file)) {
                                  setIdentityFiles((current) => ({ ...current, [side]: null }));
                                  event.target.value = "";
                                  setIdentityError(DOCUMENT_SIZE_ERROR);
                                  return;
                                }
                                setIdentityFiles((current) => ({ ...current, [side]: file }));
                                setIdentityError("");
                              }}
                              statusText={identityFiles[side] ? `${identityFiles[side].name} (${formatUploadSize(identityFiles[side])})` : "No file chosen"}
                              helper={`${label} · JPG, PNG, WEBP, or PDF · up to ${MAX_IMAGE_SIZE_MB} MB.`}
                              required
                            />
                          ))}
                        </div>
                      </div>
                      <label className="seeker-consent">
                        <input
                          type="checkbox"
                          checked={identityConsent}
                          onChange={(event) => setIdentityConsent(event.target.checked)}
                        />
                        <span>
                          I consent to MinglaRent collecting and reviewing my government-issued ID
                          for identity verification.
                        </span>
                      </label>
                      {identityError && <Notice error>{identityError}</Notice>}
                      <div className="seeker-form-actions">
                        <button className="btn btn-accent" disabled={identityBusy}>
                          {identityBusy ? "Submitting…" : "Submit for verification"}
                        </button>
                      </div>
                    </form>
                  )}

                  {latest && (
                    <div className="seeker-panel">
                      <h2>Submission history</h2>
                      <ul className="seeker-history">
                        {(identity.history || []).map((row) => (
                          <li key={row.id}>
                            <div>
                              <strong>{row.id_type_label || "Government-issued ID"}</strong>
                              <small>
                                Submitted {formatDay(row.submitted_at)}
                                {row.reviewed_by ? ` · Reviewed by ${row.reviewed_by}` : ""}
                              </small>
                              {row.rejection_reason && (
                                <small className="seeker-field-error">{row.rejection_reason}</small>
                              )}
                            </div>
                            <StatusBadge
                              status={row.status}
                              label={row.status === "approved" ? "Verified" : undefined}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              );
            })()}
          </section>
        )}

        {tab === "owner" && (
          <section className="seeker-view">
            <ViewHead
              eyebrow="Grow with MinglaRent"
              title="Become a Property Owner"
              subtitle="Apply to list your property. Once approved, this same account becomes your Owner Dashboard — your email, password, profile, bookings, and payments stay intact."
            />
            {(() => {
              const application = data.owner_application || {};
              const status = application.status || "not_applied";
              const latest = application.latest;
              const canSubmit = status !== "pending" && status !== "approved";
              return (
                <>
                  <div className={`seeker-status-card is-${status}`}>
                    <div>
                      <span className="eyebrow">Application status</span>
                      <h2>
                        {status === "pending"
                          ? "Pending Admin review"
                          : status === "rejected"
                            ? "Not approved yet"
                            : status === "approved"
                              ? "Approved"
                              : "Not applied yet"}
                      </h2>
                      <p>
                        {status === "pending"
                          ? "An Admin is reviewing your application. You will be notified once a decision is made."
                          : status === "rejected"
                            ? "Your application was rejected. Review the reason below, fix the details, and reapply."
                            : status === "approved"
                              ? "Your account is already an Owner account."
                              : "Submit your details, proof of ownership or authorization, and an ID."}
                      </p>
                      {application.rejection_reason && (
                        <p className="seeker-status-reason" role="alert">
                          <strong>Admin reason:</strong> {application.rejection_reason}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="seeker-panel">
                    <h2>Identity check</h2>
                    <p className="muted">
                      {application.identity_verified
                        ? "Your verified ID from Identity Verification will be reused for this application."
                        : "Upload a government-issued ID with this application, or complete Identity Verification first."}
                    </p>
                  </div>

                  {canSubmit && (
                    <form ref={ownerFormRef} className="seeker-form seeker-panel" onSubmit={submitOwnerApplication}>
                      <div className="seeker-form-section-heading">
                        <span className="eyebrow">Application details</span>
                        <h2>{status === "rejected" ? "Reapply as an owner" : "Owner application"}</h2>
                      </div>
                      <h3 className="seeker-form-section-title">1. Applicant information</h3>
                      <div className="seeker-form-grid">
                        <label className="field">
                          <span>Full legal name</span>
                          <input
                            value={ownerForm.full_name}
                            onChange={(event) =>
                              setOwnerForm({ ...ownerForm, full_name: event.target.value })
                            }
                            maxLength="80"
                            required
                          />
                        </label>
                        <label className="field">
                          <span>Contact number</span>
                          <input
                            value={ownerForm.contact_number}
                            onChange={(event) =>
                              setOwnerForm({ ...ownerForm, contact_number: event.target.value })
                            }
                            maxLength="32"
                            required
                          />
                        </label>
                        <label className="field">
                          <span>Property name</span>
                          <input
                            value={ownerForm.property_name}
                            onChange={(event) =>
                              setOwnerForm({ ...ownerForm, property_name: event.target.value })
                            }
                            maxLength="120"
                            required
                          />
                        </label>
                        <label className="field">
                          <span>Property type</span>
                          <select
                            value={ownerForm.property_type}
                            onChange={(event) =>
                              setOwnerForm({ ...ownerForm, property_type: event.target.value })
                            }
                          >
                            {ACCOMMODATION_TYPE_OPTIONS.map((type) => (
                              <option key={type} value={type}>
                                {type}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <h3 className="seeker-form-section-title">2. Property information</h3>
                      <label className="field">
                        <span>Property address</span>
                        <input
                          value={ownerForm.property_address}
                          onChange={(event) =>
                            setOwnerForm({ ...ownerForm, property_address: event.target.value })
                          }
                          maxLength="240"
                          required
                        />
                      </label>
                      <div className="seeker-form-grid owner-location-grid">
                        <label className="field">
                          <span>Barangay</span>
                          <select
                            value={ownerForm.barangay}
                            onChange={(event) =>
                              setOwnerForm({ ...ownerForm, barangay: event.target.value })
                            }
                            required
                          >
                            <option value="" disabled>Select barangay...</option>
                            {preferenceOptions.barangays.map((barangay) => (
                              <option key={barangay} value={barangay}>{barangay}</option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          <span>City</span>
                          <input value="Minglanilla" readOnly aria-describedby="owner-city-help" />
                          <small id="owner-city-help" className="owner-city-help">
                            MinglaRent currently serves Minglanilla, Cebu only.
                          </small>
                        </label>
                      </div>
                      <h3 className="seeker-form-section-title">3. Proof of ownership or authorization</h3>
                      <label className="field">
                        <span>Proof type</span>
                        <select
                          value={ownerForm.proof_type}
                          onChange={(event) =>
                            setOwnerForm({ ...ownerForm, proof_type: event.target.value })
                          }
                        >
                          <option value="ownership">Proof of property ownership</option>
                          <option value="authorization">Authorization to rent or manage</option>
                        </select>
                      </label>
                      <label className="field">
                        <span>Upload proof</span>
                        <FileUpload
                          id="owner-proof-upload"
                          label="Upload proof"
                          accept="image/png,image/jpeg,image/webp,application/pdf"
                          onChange={(event) => {
                            const file = event.target.files?.[0] || null;
                            if (file && !isImageWithinSizeLimit(file)) {
                              setOwnerProofFile(null);
                              event.target.value = "";
                              setOwnerError(DOCUMENT_SIZE_ERROR);
                              return;
                            }
                            setOwnerProofFile(file);
                            setOwnerError("");
                          }}
                          statusText={ownerProofFile ? `${ownerProofFile.name} (${formatUploadSize(ownerProofFile)})` : "No file chosen"}
                          helper={`JPG, PNG, WEBP, or PDF · up to ${MAX_IMAGE_SIZE_MB} MB.`}
                          required
                        />
                      </label>
                      {!application.identity_verified && (
                        <>
                          <h3 className="seeker-form-section-title">4. Identity verification</h3>
                          <label className="field">
                            <span>Government-issued ID type</span>
                            <select
                              value={ownerIdType}
                              onChange={(event) => setOwnerIdType(event.target.value)}
                            >
                              {ID_TYPE_OPTIONS.map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="field">
                            <span>Government-issued ID front</span>
                            <FileUpload
                              id="owner-id-upload"
                              label="Upload front"
                              accept="image/png,image/jpeg,image/webp,application/pdf"
                              onChange={(event) => {
                                const file = event.target.files?.[0] || null;
                                if (file && !isImageWithinSizeLimit(file)) {
                                  setOwnerIdFile(null);
                                  event.target.value = "";
                                  setOwnerError(DOCUMENT_SIZE_ERROR);
                                  return;
                                }
                                setOwnerIdFile(file);
                                setOwnerError("");
                              }}
                              statusText={ownerIdFile ? `${ownerIdFile.name} (${formatUploadSize(ownerIdFile)})` : "No file chosen"}
                              helper={`JPG, PNG, WEBP, or PDF · up to ${MAX_IMAGE_SIZE_MB} MB.`}
                              required
                            />
                          </label>
                          <label className="field">
                            <span>Government-issued ID back</span>
                            <FileUpload
                              id="owner-id-back-upload"
                              label="Upload back"
                              accept="image/png,image/jpeg,image/webp,application/pdf"
                              onChange={(event) => {
                                const file = event.target.files?.[0] || null;
                                if (file && !isImageWithinSizeLimit(file)) {
                                  setOwnerIdBackFile(null);
                                  event.target.value = "";
                                  setOwnerError(DOCUMENT_SIZE_ERROR);
                                  return;
                                }
                                setOwnerIdBackFile(file);
                                setOwnerError("");
                              }}
                              statusText={ownerIdBackFile ? `${ownerIdBackFile.name} (${formatUploadSize(ownerIdBackFile)})` : "No file chosen"}
                              helper={`JPG, PNG, WEBP, or PDF · up to ${MAX_IMAGE_SIZE_MB} MB.`}
                              required
                            />
                          </label>
                        </>
                      )}
                      <label className="field">
                        <span>Note to the review team (optional)</span>
                        <textarea
                          rows={3}
                          maxLength="1000"
                          value={ownerForm.note}
                          onChange={(event) =>
                            setOwnerForm({ ...ownerForm, note: event.target.value })
                          }
                        />
                      </label>
                      {ownerError && <Notice error>{ownerError}</Notice>}
                      <div className="seeker-form-actions">
                        <button className="btn btn-accent" disabled={ownerBusy}>
                          {ownerBusy ? "Submitting…" : "Submit application"}
                        </button>
                      </div>
                    </form>
                  )}

                  {latest && (
                    <div className="seeker-panel">
                      <h2>Application history</h2>
                      <ul className="seeker-history">
                        {(application.history || []).map((row) => (
                          <li key={row.id}>
                            <div>
                              <strong>{row.property_name}</strong>
                              <small>
                                {row.proof_type_label || "Proof"} · Submitted {formatDay(row.submitted_at)}
                                {row.reviewed_by ? ` · Reviewed by ${row.reviewed_by}` : ""}
                              </small>
                              {row.rejection_reason && (
                                <small className="seeker-field-error">{row.rejection_reason}</small>
                              )}
                            </div>
                            <StatusBadge status={row.status} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              );
            })()}
          </section>
        )}

        {tab === "security" && (
          <section className="seeker-view">
            <ViewHead
              eyebrow="Account"
              title="Account security"
              subtitle="Keep your MinglaRent account protected."
            />
            <div className="seeker-security-grid">
              <form className="seeker-form" onSubmit={changePassword}>
                <h2>Change password</h2>
                <label className="field">
                  <span>Current password</span>
                  <input
                    type="password"
                    value={passwords.current_password}
                    onChange={(event) =>
                      setPasswords({ ...passwords, current_password: event.target.value })
                    }
                    autoComplete="current-password"
                    required
                  />
                </label>
                <label className="field">
                  <span>New password</span>
                  <input
                    type="password"
                    value={passwords.new_password}
                    onChange={(event) =>
                      setPasswords({ ...passwords, new_password: event.target.value })
                    }
                    autoComplete="new-password"
                    minLength="8"
                    required
                  />
                </label>
                <label className="field">
                  <span>Confirm new password</span>
                  <input
                    type="password"
                    value={passwords.confirm_password}
                    onChange={(event) =>
                      setPasswords({ ...passwords, confirm_password: event.target.value })
                    }
                    autoComplete="new-password"
                    minLength="8"
                    required
                  />
                </label>
                <div className="seeker-form-actions">
                  <button className="btn btn-accent" disabled={busy}>
                    {busy ? "Updating…" : "Update password"}
                  </button>
                </div>
              </form>

              <aside className="seeker-security-status">
                <h2>Security status</h2>
                <ul>
                  <li className="is-good">
                    <span aria-hidden="true">✓</span> Password-protected account
                  </li>
                  <li className={currentUser.phone ? "is-good" : "is-warn"}>
                    <span aria-hidden="true">{currentUser.phone ? "✓" : "!"}</span>
                    {currentUser.phone ? "Phone number on file" : "Add a phone number"}
                  </li>
                  <li className={currentUser.avatar ? "is-good" : ""}>
                    <span aria-hidden="true">{currentUser.avatar ? "✓" : "•"}</span>
                    {currentUser.avatar ? "Profile photo added" : "Add a profile photo"}
                  </li>
                </ul>
                <p>MinglaRent will never ask for your password by email or chat.</p>
              </aside>
            </div>
          </section>
        )}

        {tab === "preferences" && (
          <section className="seeker-view seeker-prefs-view">
            <ViewHead
              eyebrow="Stays"
              title="Preferences"
              subtitle="Tell us what you are looking for and we will score every listing from 0–100% match."
            />
            <div className="seeker-prefs-layout">
              <form className="seeker-form seeker-prefs-form" onSubmit={savePreferences}>
                <fieldset className="seeker-prefs-group">
                  <legend>Budget &amp; stay</legend>
                  <div className="seeker-prefs-grid">
                    <label className="field">
                      <span>Monthly budget — From (₱)</span>
                      <input
                        type="number"
                        min="0"
                        step="500"
                        placeholder="e.g. 2500"
                        value={preferenceForm.min_budget}
                        onChange={(event) => updatePreference("min_budget", event.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Monthly budget — Up to (₱)</span>
                      <input
                        type="number"
                        min="0"
                        step="500"
                        placeholder="e.g. 6000"
                        value={preferenceForm.max_budget}
                        onChange={(event) => updatePreference("max_budget", event.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Number of occupants</span>
                      <input
                        type="number"
                        min="1"
                        max="20"
                        value={preferenceForm.number_of_occupants}
                        onChange={(event) =>
                          updatePreference("number_of_occupants", event.target.value)
                        }
                      />
                      <small className="seeker-field-help">
                        Matched against available room slots.
                      </small>
                    </label>
                    <label className="field">
                      <span>Planned stay (months)</span>
                      <input
                        type="number"
                        min="1"
                        max="24"
                        value={preferenceForm.planned_stay_months}
                        onChange={(event) =>
                          updatePreference("planned_stay_months", event.target.value)
                        }
                      />
                      <small className="seeker-field-help">
                        Pre-fills the rental duration on booking cards.
                      </small>
                    </label>
                  </div>
                </fieldset>

                <fieldset className="seeker-prefs-group">
                  <legend>Location &amp; type</legend>
                  <div className="seeker-prefs-grid">
                    <label className="field">
                      <span>Preferred barangay</span>
                      <select
                        value={preferenceForm.barangay}
                        onChange={(event) => updatePreference("barangay", event.target.value)}
                      >
                        <option value="">Any barangay</option>
                        {preferenceOptions.barangays.map((barangay) => (
                          <option key={barangay} value={barangay}>
                            {barangay}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Accommodation / room type</span>
                      <select
                        value={preferenceForm.accommodation_type}
                        onChange={(event) =>
                          updatePreference("accommodation_type", event.target.value)
                        }
                      >
                        <option value="">Any type</option>
                        {preferenceOptions.types.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field seeker-prefs-span2">
                      <span>Important destination</span>
                      <select
                        value={preferenceForm.destination_key}
                        onChange={(event) =>
                          updatePreference("destination_key", event.target.value)
                        }
                      >
                        <option value="">No destination preference</option>
                        {preferenceForm.destination_key === "custom" && (
                          <option value="custom">
                            {preferenceForm.destination_label || "Custom pin"}
                          </option>
                        )}
                        {preferenceOptions.landmarks.map((landmark) => (
                          <option key={landmark.key} value={landmark.key}>
                            {landmark.label}
                          </option>
                        ))}
                      </select>
                      <small className="seeker-field-help">
                        We measure straight-line distance from each property&apos;s saved pin.
                      </small>
                    </label>
                  </div>
                </fieldset>

                <fieldset className="seeker-prefs-group">
                  <legend>Wanted amenities</legend>
                  <div className="seeker-prefs-choices seeker-prefs-choices--amenities">
                    {preferenceOptions.amenities.map((amenity) => {
                      const checked = preferenceForm.amenities.includes(amenity.key);
                      return (
                        <label
                          key={amenity.key}
                          className={`seeker-prefs-choice${checked ? " is-on" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePreferenceList("amenities", amenity.key)}
                          />
                          <span>{amenity.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <fieldset className="seeker-prefs-group">
                  <legend>House rules</legend>
                  <div className="seeker-prefs-choices">
                    <label
                      className={`seeker-prefs-choice${
                        preferenceForm.wants_visitors_allowed ? " is-on" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={preferenceForm.wants_visitors_allowed}
                        onChange={(event) =>
                          updatePreference("wants_visitors_allowed", event.target.checked)
                        }
                      />
                      <span>Need visitors allowed</span>
                    </label>
                    <label
                      className={`seeker-prefs-choice${
                        preferenceForm.has_pets ? " is-on" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={preferenceForm.has_pets}
                        onChange={(event) =>
                          updatePreference("has_pets", event.target.checked)
                        }
                      />
                      <span>Have a pet / pets allowed</span>
                    </label>
                    <label
                      className={`seeker-prefs-choice${
                        preferenceForm.accepts_curfew ? " is-on" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={preferenceForm.accepts_curfew}
                        onChange={(event) =>
                          updatePreference("accepts_curfew", event.target.checked)
                        }
                      />
                      <span>Accept a curfew</span>
                    </label>
                  </div>
                </fieldset>

                <fieldset className="seeker-prefs-group">
                  <legend>Other specific needs (optional)</legend>
                  <label className="field">
                    <span>Custom keywords</span>
                    <input
                      value={preferenceForm.custom_tags}
                      onChange={(event) =>
                        updatePreference("custom_tags", event.target.value)
                      }
                      placeholder="e.g. Female only, Sub-meter, Near highway"
                    />
                    <small className="seeker-field-help">
                      Comma-separated. We keyword-match these against each
                      listing&apos;s tags, description, rules, and rooms.
                    </small>
                  </label>
                </fieldset>

                {preferenceError && <Notice error>{preferenceError}</Notice>}
                {preferenceNotice && <Notice>{preferenceNotice}</Notice>}

                <div className="seeker-form-actions seeker-prefs-actions">
                  <button
                    type="button"
                    className="btn btn-line"
                    onClick={resetPreferences}
                    disabled={preferenceBusy}
                  >
                    Reset
                  </button>
                  <button className="btn btn-accent" type="submit" disabled={preferenceBusy}>
                    {preferenceBusy ? "Saving…" : "Save preferences"}
                  </button>
                </div>
              </form>

              <aside className="seeker-prefs-aside">
                <span className="eyebrow">How matching works</span>
                <h2>Your personal suitability score</h2>
                <ul>
                  {PREFERENCE_WEIGHTS.map(([label, weight, detail]) => (
                    <li key={label}>
                      <span>
                        <strong>{label}</strong>
                        <em>{weight}</em>
                      </span>
                      <small>{detail}</small>
                    </li>
                  ))}
                </ul>
                <p>
                  {savedPreferences
                    ? "Your saved preferences are active on property cards and listing pages."
                    : "Save your preferences to activate match badges across MinglaRent."}
                </p>
              </aside>
            </div>
          </section>
        )}

        {tab === "favorites" && (
          <section className="seeker-view">
            <ViewHead
              eyebrow="Stays"
              title="Favorites"
              subtitle={`${favoriteProperties.length} saved ${
                favoriteProperties.length === 1 ? "property" : "properties"
              }.`}
            />
            {favoriteProperties.length ? (
              <div className="seeker-fav-grid">
                {favoriteProperties.map((property) => (
                  <FavoriteCard
                    key={property.id}
                    property={property}
                    onRemove={removeFavorite}
                    onCompare={openComparePicker}
                    backOrigin="favorites"
                    comparedCount={
                      comparedUnits.filter(
                        (unit) => unit.propertyId === property.id,
                      ).length
                    }
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                title="Your next stay (0 stays)"
                body="Save the places you love and they will be waiting here."
              />
            )}
          </section>
        )}

        {tab === "bookings" && (
          <section className="seeker-view">
            <ViewHead
              eyebrow="Stays"
              title="Bookings"
              subtitle="Your booking requests, active rentals, and reviews."
            />
            <nav className="seeker-booking-filters" aria-label="Filter bookings by status">
              {BOOKING_FILTERS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`seeker-booking-filter${bookingFilter === key ? " is-active" : ""}`}
                  aria-pressed={bookingFilter === key}
                  onClick={() => setBookingFilter(key)}
                >
                  {label}
                  <em>{bookingCounts[key] || 0}</em>
                </button>
              ))}
            </nav>
            {filteredBookings.length ? (
              <div className="seeker-table-wrap">
                <table className="seeker-table">
                  <thead>
                    <tr>
                      <th>Property</th>
                      <th>Space</th>
                      <th>Monthly rate</th>
                      <th>Move-in</th>
                      <th>Rental end</th>
                      <th>Payment</th>
                      <th>Status</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBookings.map((booking) => {
                      const paymentRelevant = [
                        "awaiting_payment",
                        "confirmed",
                        "active",
                        "expired",
                        "approved",
                      ].includes(booking.status);
                      const extension = booking.extension;
                      const extensionDue = extension && extension.status === "approved";
                      const extensionOverdue =
                        extensionDue && extension.previous_rental_end < bookingToday;
                      return (
                        <tr key={booking.id}>
                          <td>
                            <strong>{booking.property}</strong>
                            <small>{locationOf(booking)}</small>
                          </td>
                          <td>{booking.space}</td>
                          <td>{formatPrice(booking.monthly_rate)}</td>
                          <td>{formatDay(booking.move_in)}</td>
                          <td>{formatDay(booking.rental_end)}</td>
                          <td>
                            {extensionDue ? (
                              <>
                                <StatusBadge status={extensionOverdue ? "overdue" : "due"} />
                                <small>
                                  Extension deadline {formatDay(extension.previous_rental_end)}
                                </small>
                              </>
                            ) : paymentRelevant ? (
                              <>
                                <StatusBadge
                                  status={
                                    booking.status === "expired"
                                      ? "expired_unpaid"
                                      : booking.payment_state
                                  }
                                />
                                <small>
                                  {booking.status === "expired"
                                      ? `Deadline passed ${formatDeadline(booking.payment_deadline)}`
                                    : booking.payment_state === "paid"
                                      ? "Fully paid"
                                        : (
                                          <>
                                            Deadline {formatDeadline(booking.payment_deadline)}
                                            <span className="payment-window-remaining">
                                              {paymentWindowLabel(booking.payment_deadline)}
                                            </span>
                                          </>
                                        )}
                                </small>
                              </>
                            ) : (
                              <small>Not required yet</small>
                            )}
                          </td>
                          <td>
                            <StatusBadge status={booking.status} />
                            {booking.awaiting_checkout && (
                              <small>Awaiting checkout</small>
                            )}
                            {extension && extension.status === "pending" && (
                              <small>Extension pending</small>
                            )}
                            {extension && extension.status === "approved" && (
                              <small>
                                {extensionOverdue ? "Extension overdue" : "Extension payment due"}
                              </small>
                            )}
                            {extension && extension.status === "paid" && (
                              <small>Extension paid</small>
                            )}
                            {extension && extension.status === "declined" && (
                              <small>Extension declined</small>
                            )}
                          </td>
                          <td>
                            <div className="seeker-row-actions">
                              <Link
                                className="btn btn-line btn-sm"
                                to={propertyDetailLink(booking.property_id, "bookings")}
                              >
                                View property
                              </Link>
                              {booking.can_pay && (
                                <button
                                  type="button"
                                  className="btn btn-dark btn-sm"
                                  onClick={() => setTab("payments")}
                                >
                                  Pay now
                                </button>
                              )}
                              {booking.can_request_extension && (
                                <button
                                  type="button"
                                  className="btn btn-line btn-sm"
                                  onClick={() => openExtension(booking)}
                                >
                                  Request extension
                                </button>
                              )}
                              {booking.review ? (
                                <span className="seeker-review-badge">
                                  <span className="seeker-review-stars" aria-hidden="true">
                                    {"★".repeat(Math.round(booking.review.overall_rating || 0))}
                                    {"☆".repeat(5 - Math.round(booking.review.overall_rating || 0))}
                                  </span>
                                  <strong>{Number(booking.review.overall_rating || 0).toFixed(1)}</strong>
                                  <button
                                    type="button"
                                    className="seeker-review-edit"
                                    onClick={() => setReviewBooking(booking)}
                                  >
                                    Edit
                                  </button>
                                </span>
                              ) : booking.can_review ? (
                                <button
                                  type="button"
                                  className="btn btn-accent btn-sm seeker-rate-btn"
                                  onClick={() => setReviewBooking(booking)}
                                >
                                  ★ Rate stay
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title={bookingRows.length ? "No bookings match this filter" : "No bookings yet"}
                body={
                  bookingRows.length
                    ? "Choose another status to see your other bookings."
                    : "When you request a booking, its status will appear here."
                }
              />
            )}
          </section>
        )}

        {tab === "payments" && (
          <section className="seeker-view seeker-view--payments">
            <ViewHead
              eyebrow="Payments"
              title="Rental payments"
              subtitle="Pay your full rent online or in cash by the payment deadline. A reservation expires the day after an unpaid deadline."
            />
            <ErrorBoundary>
              <PaymentDashboardPage user={user} embedded />
            </ErrorBoundary>
          </section>
        )}

        {tab === "notifications" && (
          <section className="seeker-view">
            <ViewHead
              eyebrow="Updates"
              title="Notifications"
              subtitle="Booking updates and owner responses."
              action={
                unreadCount > 0 ? (
                  <button type="button" className="btn btn-line btn-sm" onClick={markAll}>
                    Mark all as read
                  </button>
                ) : null
              }
            />
            {notifications.length ? (
              <ul className="seeker-notifications">
                {notifications.map((item) => {
                  const unread = !readIds.includes(item.id);
                  return (
                    <li key={item.id} className={unread ? "is-unread" : ""}>
                      <span className="seeker-notif-dot" aria-hidden="true" />
                      <div className="seeker-notif-body">
                        <strong>{item.title}</strong>
                        <p>{item.message}</p>
                        <small>
                          {new Date(item.created_at).toLocaleDateString()} ·{" "}
                          {item.kind === "booking" ? "Booking update" : "Owner response"}
                        </small>
                      </div>
                      <div className="seeker-notif-actions">
                        {item.property_id && (
                          <Link to={`/properties/${item.property_id}`}>View property</Link>
                        )}
                        {unread && (
                          <button type="button" onClick={() => markOne(item.id)}>
                            Mark read
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState
                title="You're all caught up"
                body="Booking updates and owner responses will appear here."
                cta="Explore properties"
              />
            )}
          </section>
        )}
      </main>
      {extensionBooking && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="seeker-extension-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setExtensionBooking(null);
          }}
        >
          <article className="dash-modal-card">
            <header className="dash-modal-head">
              <div>
                <span className="eyebrow">Rental extension</span>
                <h2 id="seeker-extension-title">{extensionBooking.property}</h2>
                <p className="muted">
                  Current rental ends {formatDay(extensionBooking.rental_end)}
                </p>
              </div>
              <button
                type="button"
                className="dash-modal-close"
                onClick={() => setExtensionBooking(null)}
                aria-label="Close extension request"
              >
                ×
              </button>
            </header>
            <form className="dash-modal-body" onSubmit={submitExtension}>
              {extensionError && (
                <p className="payment-feedback payment-feedback--error" role="alert">
                  {extensionError}
                </p>
              )}
              <p className="payment-method-available">
                Extension is subject to the property team's approval. Once approved, pay the
                extension rent before the new period begins to keep your space.
              </p>
              <label className="field">
                <span>Additional months</span>
                <input
                  type="number"
                  min="1"
                  max="24"
                  step="1"
                  value={extensionMonths}
                  onChange={(event) => setExtensionMonths(event.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Note to the property team (optional)</span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={extensionNote}
                  onChange={(event) => setExtensionNote(event.target.value)}
                />
              </label>
              <div className="dash-modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setExtensionBooking(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-dark btn-sm" disabled={extensionBusy}>
                  {extensionBusy ? "Requesting…" : "Request extension"}
                </button>
              </div>
            </form>
          </article>
        </div>
      )}
      {reviewBooking && (
        <BookingReviewModal
          booking={reviewBooking}
          onClose={() => setReviewBooking(null)}
          onSaved={saveReview}
        />
      )}
      {compareProperty && (
        <GalleryModal
          key={`compare-${compareProperty.id}`}
          property={compareProperty}
          user={user}
          startTab="Prices"
          onClose={() => setCompareProperty(null)}
        />
      )}
    </div>
  );
}

export default SeekerDashboardPage;
