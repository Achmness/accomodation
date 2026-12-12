import "./SeekerDashboardPage.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../services/api.js";
import Notice from "../../components/common/Notice.jsx";
import BookingReviewModal from "./BookingReviewModal.jsx";
import GalleryModal from "../../components/property/GalleryModal.jsx";
import SeekerSidebar from "./SeekerSidebar.jsx";
import SeekerOverviewView from "./SeekerOverviewView.jsx";
import SeekerProfileView from "./SeekerProfileView.jsx";
import SeekerVerificationView from "./SeekerVerificationView.jsx";
import SeekerOwnerView from "./SeekerOwnerView.jsx";
import SeekerSecurityView from "./SeekerSecurityView.jsx";
import SeekerPreferencesView from "./SeekerPreferencesView.jsx";
import SeekerFavoritesView from "./SeekerFavoritesView.jsx";
import SeekerBookingsView from "./SeekerBookingsView.jsx";
import SeekerPaymentsView from "./SeekerPaymentsView.jsx";
import SeekerNotificationsView from "./SeekerNotificationsView.jsx";
import SeekerExtensionModal from "./SeekerExtensionModal.jsx";
import {
  BOOKING_FILTERS,
  PH_MOBILE_FORMATS,
  PH_PHONE_ERROR,
  emptyPassword,
  preferenceFormFrom,
} from "../../components/seeker/SeekerShared.jsx";
import {
  DOCUMENT_SIZE_ERROR,
  isImageWithinSizeLimit,
  imageSizeErrorMessage,
} from "../../utils/images.js";
import { SEEKER_TABS } from "../../utils/dashboardNavigation.js";
import useComparison from "../../hooks/useComparison.js";
import {
  favoriteIds,
  markAllNotificationsRead,
  markNotificationRead,
  readNotificationIds,
  setFavorite,
} from "../../utils/stays.js";

function SeekerDashboardPage({ user, onLogout, onUserUpdate }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { units: comparedUnits } = useComparison();
  const rawRequestedTab = searchParams.get("tab");
  const normalizedRequestedTab = String(rawRequestedTab || "overview").trim().toLowerCase();
  const tab = SEEKER_TABS.some((item) => item.id === normalizedRequestedTab)
    ? normalizedRequestedTab
    : "overview";
  useEffect(() => {
    if (normalizedRequestedTab === "preferences") navigate("/properties", { replace: true });
  }, [navigate, normalizedRequestedTab]);
  useEffect(() => {
    if (!rawRequestedTab || normalizedRequestedTab === "preferences") return;
    if (SEEKER_TABS.some((item) => item.id === normalizedRequestedTab) && rawRequestedTab === tab) {
      return;
    }
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", tab);
    setSearchParams(nextParams, { replace: true });
  }, [normalizedRequestedTab, rawRequestedTab, searchParams, setSearchParams, tab]);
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
    const validTab = SEEKER_TABS.find(
      (item) => item.id === String(nextTab).trim().toLowerCase(),
    )?.id;
    if (!validTab) return;
    setError("");
    setNotice("");
    setSearchParams({ tab: validTab });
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
  const dashboardPath = location.pathname === "/seeker/dashboard" ? "/seeker/dashboard" : "/my-minglarent";
  const previewUser = {
    ...currentUser,
    avatar: removeAvatar ? null : avatarPreview || currentUser.avatar,
  };
  const avatarAction = (
    <Link className="btn btn-line btn-sm" to={`${dashboardPath}?tab=profile`}>
      Edit my info
    </Link>
  );

  return (
    <div className="seeker-dash">
      <SeekerSidebar
        currentUser={currentUser}
        tab={tab}
        dashboardPath={dashboardPath}
        favoriteProperties={favoriteProperties}
        unreadCount={unreadCount}
        onLogout={onLogout}
        tabs={SEEKER_TABS}
      />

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
          <SeekerOverviewView
            currentUser={currentUser}
            favoriteProperties={favoriteProperties}
            avatarAction={avatarAction}
            onRemoveFavorite={removeFavorite}
          />
        )}

        {tab === "profile" && (
          <SeekerProfileView
            currentUser={currentUser}
            previewUser={previewUser}
            profile={profile}
            setProfile={setProfile}
            phoneError={phoneError}
            setPhoneError={setPhoneError}
            emailChangeEmail={emailChangeEmail}
            setEmailChangeEmail={setEmailChangeEmail}
            emailChangeBusy={emailChangeBusy}
            emailChangeMessage={emailChangeMessage}
            emailChangeError={emailChangeError}
            onRequestEmailChange={requestEmailChange}
            avatarFile={avatarFile}
            avatarPreview={avatarPreview}
            avatarError={avatarError}
            onPickAvatar={pickAvatar}
            onClearAvatar={clearAvatar}
            removeAvatar={removeAvatar}
            fileInputRef={fileInputRef}
            profileNotice={profileNotice}
            onSaveProfile={saveProfile}
            busy={busy}
          />
        )}

        {tab === "verification" && (
          <SeekerVerificationView
            data={data}
            identityType={identityType}
            setIdentityType={setIdentityType}
            identityFiles={identityFiles}
            setIdentityFiles={setIdentityFiles}
            identityConsent={identityConsent}
            setIdentityConsent={setIdentityConsent}
            identityError={identityError}
            setIdentityError={setIdentityError}
            identityBusy={identityBusy}
            identityFormRef={identityFormRef}
            onSubmitIdentity={submitIdentity}
          />
        )}

        {tab === "owner" && (
          <SeekerOwnerView
            data={data}
            ownerForm={ownerForm}
            setOwnerForm={setOwnerForm}
            preferenceOptions={preferenceOptions}
            ownerProofFile={ownerProofFile}
            setOwnerProofFile={setOwnerProofFile}
            ownerIdType={ownerIdType}
            setOwnerIdType={setOwnerIdType}
            ownerIdFile={ownerIdFile}
            setOwnerIdFile={setOwnerIdFile}
            ownerIdBackFile={ownerIdBackFile}
            setOwnerIdBackFile={setOwnerIdBackFile}
            ownerError={ownerError}
            setOwnerError={setOwnerError}
            ownerBusy={ownerBusy}
            ownerFormRef={ownerFormRef}
            onSubmitOwnerApplication={submitOwnerApplication}
          />
        )}

        {tab === "security" && (
          <SeekerSecurityView
            currentUser={currentUser}
            passwords={passwords}
            setPasswords={setPasswords}
            onChangePassword={changePassword}
            busy={busy}
          />
        )}

        {tab === "preferences" && (
          <SeekerPreferencesView
            preferenceForm={preferenceForm}
            updatePreference={updatePreference}
            togglePreferenceList={togglePreferenceList}
            preferenceOptions={preferenceOptions}
            preferenceError={preferenceError}
            preferenceNotice={preferenceNotice}
            preferenceBusy={preferenceBusy}
            onSavePreferences={savePreferences}
            onResetPreferences={resetPreferences}
            savedPreferences={savedPreferences}
          />
        )}

        {tab === "favorites" && (
          <SeekerFavoritesView
            favoriteProperties={favoriteProperties}
            onRemoveFavorite={removeFavorite}
            onCompareProperty={openComparePicker}
            comparedUnits={comparedUnits}
          />
        )}

        {tab === "bookings" && (
          <SeekerBookingsView
            bookingRows={bookingRows}
            filteredBookings={filteredBookings}
            bookingFilter={bookingFilter}
            setBookingFilter={setBookingFilter}
            bookingCounts={bookingCounts}
            bookingToday={bookingToday}
            onPayNow={() => setTab("payments")}
            onRequestExtension={openExtension}
            onReviewBooking={setReviewBooking}
          />
        )}

        {tab === "payments" && <SeekerPaymentsView user={user} />}

        {tab === "notifications" && (
          <SeekerNotificationsView
            notifications={notifications}
            unreadCount={unreadCount}
            readIds={readIds}
            onMarkAll={markAll}
            onMarkOne={markOne}
          />
        )}
      </main>
      <SeekerExtensionModal
        booking={extensionBooking}
        onClose={() => setExtensionBooking(null)}
        error={extensionError}
        months={extensionMonths}
        setMonths={setExtensionMonths}
        note={extensionNote}
        setNote={setExtensionNote}
        busy={extensionBusy}
        onSubmit={submitExtension}
      />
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
