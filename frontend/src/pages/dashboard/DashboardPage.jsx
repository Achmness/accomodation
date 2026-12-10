import "./DashboardPage.css";
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { api } from "../../services/api.js";
import Notice from "../../components/common/Notice.jsx";
import AdminDashboardPage from "./AdminDashboardPage.jsx";
import OwnerDashboardPage from "./OwnerDashboardPage.jsx";
import StaffDashboardPage from "./StaffDashboardPage.jsx";
import { staffRole } from "../../utils/app.js";
import { DASHBOARD_TABS } from "../../utils/dashboardNavigation.js";

function DashboardPage({ user, onLogout }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const availableTabs = DASHBOARD_TABS[user.role] || [];
  const requestedTab = searchParams.get("tab") || "Overview";
  const dashboardFilter = searchParams.get("filter") || "";
  const tab = availableTabs.includes(requestedTab) ? requestedTab : "Overview";
  const [dashboard, setDashboard] = useState(null);
  const [payments, setPayments] = useState(null);
  const [users, setUsers] = useState([]);
  const [system, setSystem] = useState(null);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [staffEmail, setStaffEmail] = useState({});
  const [addSignal, setAddSignal] = useState(0);

  const load = useCallback(async () => {
    const [dashboardData, roleData] = await Promise.all([
      api("/api/dashboard/"),
      user.role === "admin"
        ? api("/api/dashboard/users/")
        : api("/api/dashboard/payments/"),
    ]);
    setDashboard(dashboardData);
    if (user.role === "admin") {
      setUsers(roleData.users || []);
      setPayments(null);
    } else {
      setPayments(roleData);
    }
  }, [user.role]);

  useEffect(() => {
    load().catch((error) => {
      setFailed(true);
      setNotice(error.message);
    });
  }, [load]);

  const refresh = useCallback(async () => {
    await load();
    if (user.role === "admin" && system) {
      setSystem(await api("/api/dashboard/system/"));
    }
  }, [load, system, user.role]);

  const run = async (action, message = "Changes saved.", onError) => {
    setBusy(true);
    setFailed(false);
    try {
      await action();
      await refresh();
      setNotice(message);
      return true;
    } catch (error) {
      setFailed(true);
      setNotice(error.message);
      if (onError) onError(error.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const changeTab = (nextTab, filter = "") => {
    if (!availableTabs.includes(nextTab)) return;
    const nextParams = { tab: nextTab };
    if (filter) nextParams.filter = filter;
    setSearchParams(nextParams);
    setNotice("");
    setFailed(false);
  };

  if (!staffRole(user)) return <Navigate to="/login" replace />;
  if (!dashboard && !notice) {
    return <main className="page-loading">Loading dashboard…</main>;
  }
  if (!dashboard) {
    return (
      <main className="container content-page">
        <Notice error>{notice || "Unable to load dashboard."}</Notice>
        <Link to="/">Return to the public site</Link>
      </main>
    );
  }

  const owners = users.filter((item) => item.role === "owner" && item.active);
  const pendingOwnerApplications = users.filter(
    (item) => item.role === "owner" && item.owner_application_status === "pending",
  ).length;
  const pendingPropertyApprovals = (dashboard.accommodations || []).filter(
    (item) => item.approval_status === "pending",
  ).length;

  const saveProperty = (form, id) =>
    run(
      () =>
        api(
          id
            ? `/api/dashboard/accommodations/${id}/`
            : "/api/dashboard/accommodations/",
          { method: id ? "PATCH" : "POST", body: form },
        ),
      id ? "Property updated." : "Property created.",
    );

  const deleteProperty = (id, onError) =>
    run(
      () => api(`/api/dashboard/accommodations/${id}/`, { method: "DELETE" }),
      "Property deleted.",
      onError,
    );

  const toggleFeatured = (propertyId, featured) =>
    run(
      () => api(`/api/dashboard/accommodations/${propertyId}/featured/`, {
        method: "POST",
        body: { featured },
      }),
      featured ? "Property featured." : "Property removed from featured.",
    );

  const moderateProperty = (propertyId, approvalStatus, rejectionReason = "") => {
    const isUnpublish = approvalStatus === "unpublish";
    return run(
      () =>
        api(`/api/dashboard/accommodations/${propertyId}/moderation/`, {
          method: "PATCH",
          body: isUnpublish
            ? { action: "unpublish" }
            : {
                approval_status: approvalStatus,
                rejection_reason: rejectionReason,
              },
        }),
      isUnpublish
        ? "Listing unpublished."
        : approvalStatus === "approved"
          ? "Listing approved."
          : "Listing rejected.",
    );
  };

  const changePropertyImage = (propertyId, payload, method) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${propertyId}/photos/`, {
          method,
          body: payload,
        }),
      method === "DELETE" ? "Photo removed." : "Photo updated.",
    );

  const uploadPropertyPhotos = (propertyId, form) =>
    run(
      () =>
        api(`/api/properties/${propertyId}/images/`, {
          method: "POST",
          body: form,
        }),
      "Photos uploaded.",
    );

  const changeRequest = (kind, id, status) =>
    run(
      () =>
        api("/api/dashboard/requests/", {
          method: "POST",
          body: { kind, id, status },
        }),
      kind === "inquiry"
        ? "Inquiry marked answered."
        : status === "awaiting_payment" || status === "approved"
          ? "Booking approved. The seeker is notified and can now pay; capacity is reserved."
          : status === "declined"
            ? "Request declined. The seeker was notified."
            : status === "completed"
              ? "Checkout confirmed and the space was released."
              : status === "terminated"
                ? "Booking terminated and the space was released."
                : "Booking cancelled.",
    );

  const reviewExtension = (extensionId, status) =>
    run(
      () =>
        api("/api/dashboard/extensions/", {
          method: "POST",
          body: { id: extensionId, status },
        }),
      status === "approved"
        ? "Extension approved. The rental end was updated and a payment was created."
        : "Extension declined. The rental end is unchanged.",
    );

  const confirmCheckout = (bookingId) =>
    run(
      () =>
        api(`/api/dashboard/bookings/${bookingId}/checkout/`, {
          method: "POST",
          body: {},
        }),
      "Checkout confirmed and the space was released.",
    );

  const updateRoom = (aid, roomId, updates) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${aid}/rooms/`, {
          method: "PATCH",
          body: { room_id: roomId, ...updates },
        }),
      "Room updated.",
    );

  const addRoom = (aid, values) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${aid}/rooms/`, {
          method: "POST",
          body: values,
        }),
      "Room added.",
    );

  const deleteRoom = (aid, roomId) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${aid}/rooms/`, {
          method: "DELETE",
          body: { room_id: roomId },
        }),
      "Room deleted.",
    );

  const confirmCash = async (paymentId, settlement) => {
    setBusy(true);
    setFailed(false);
    try {
      await api(`/api/payments/${paymentId}/cash-confirm/`, {
        method: "POST",
        body: settlement,
      });
      await refresh();
      setNotice("Cash payment confirmed.");
      return { ok: true, error: "" };
    } catch (error) {
      setFailed(true);
      setNotice(error.message);
      return { ok: false, error: error.message };
    } finally {
      setBusy(false);
    }
  };

  const refreshData = () =>
    refresh().catch((error) => {
      setFailed(true);
      setNotice(error.message);
    });

  const changeUser = async (payload, method) => {
    const result = await api("/api/dashboard/users/", { method, body: payload });
    await refresh();
    return result;
  };

  const loadSystem = () => api("/api/dashboard/system/").then(setSystem);

  const addProperty = () => {
    if (user.role !== "owner") return;
    changeTab("Accommodations");
    setAddSignal(Date.now());
  };

  const layoutProps = {
    user,
    onLogout,
    tab,
    filter: dashboardFilter,
    onTabChange: changeTab,
    pendingBookings: dashboard.pending_bookings,
    pendingOwnerApplications,
    pendingPropertyApprovals,
    notice,
    failed,
    busy,
    onRefresh: refreshData,
  };

  const contentProps = {
    tab,
    filter: dashboardFilter,
    user,
    dashboard,
    payments,
    users,
    owners,
    busy,
    addSignal,
    staffEmail,
    setStaffEmail,
    run,
    onTabChange: changeTab,
    onAddProperty: addProperty,
    onSaveProperty: saveProperty,
    onDeleteProperty: deleteProperty,
    onToggleFeatured: toggleFeatured,
    onModerateProperty: moderateProperty,
    onPhotoUpdate: changePropertyImage,
    onUploadPhotos: uploadPropertyPhotos,
    onUpdateRoom: updateRoom,
    onAddRoom: addRoom,
    onDeleteRoom: deleteRoom,
    onChangeRequest: changeRequest,
    onReviewExtension: reviewExtension,
    onConfirmCheckout: confirmCheckout,
    onRefresh: refreshData,
    onConfirmCash: confirmCash,
  };

  if (user.role === "admin") {
    return (
      <AdminDashboardPage
        tab={tab}
        dashboard={dashboard}
        users={users}
        system={system}
        layoutProps={layoutProps}
        contentProps={contentProps}
        onChangeUser={changeUser}
        onLoadSystem={loadSystem}
      />
    );
  }

  if (user.role === "owner") {
    return (
      <OwnerDashboardPage
        user={user}
        tab={tab}
        layoutProps={layoutProps}
        contentProps={contentProps}
      />
    );
  }

  return (
    <StaffDashboardPage
      tab={tab}
      layoutProps={layoutProps}
      contentProps={contentProps}
    />
  );
}

export default DashboardPage;
