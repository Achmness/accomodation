import "./DashboardPage.css";
import { useEffect } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import Notice from "../../components/common/Notice.jsx";
import AdminDashboardPage from "../admin/AdminDashboardPage.jsx";
import OwnerDashboardPage from "../owner/OwnerDashboardPage.jsx";
import StaffDashboardPage from "../staff/StaffDashboardPage.jsx";
import { staffRole } from "../../utils/app.js";
import {
  dashboardTabsForUser,
  defaultDashboardTab,
} from "../../utils/dashboardNavigation.js";
import useDashboardData from "../../hooks/useDashboardData.js";
import useDashboardActions from "../../hooks/useDashboardActions.js";

function DashboardPage({ user, onLogout, onUserUpdate }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const availableTabs = dashboardTabsForUser(user);
  const fallbackTab = defaultDashboardTab(user);
  const rawRequestedTab = searchParams.get("tab");
  const requestedTab = rawRequestedTab || fallbackTab;
  const normalizedRequestedTab = String(requestedTab).trim().toLowerCase();
  const dashboardFilter = searchParams.get("filter") || "";
  const tab =
    availableTabs.find(
      (item) => item.toLowerCase() === normalizedRequestedTab,
    ) || fallbackTab;

  const dashboardData = useDashboardData({ user, onUserUpdate });
  const {
    dashboard,
    payments,
    users,
    verifications,
    ownerApplications,
    propertyRequests,
    system,
    notice,
    failed,
    busy,
    staffEmail,
    addSignal,
    setStaffEmail,
    setNotice,
    setFailed,
    refreshData,
    run,
  } = dashboardData;

  useEffect(() => {
    if (rawRequestedTab && normalizedRequestedTab === tab.toLowerCase()) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", tab);
    if (
      rawRequestedTab &&
      !availableTabs.some(
        (item) => item.toLowerCase() === String(rawRequestedTab).trim().toLowerCase(),
      )
    ) {
      nextParams.delete("filter");
    }
    setSearchParams(nextParams, { replace: true });
  }, [availableTabs, normalizedRequestedTab, rawRequestedTab, searchParams, setSearchParams, tab]);

  const changeTab = (nextTab, filter = "") => {
    const canonicalTab = availableTabs.find(
      (item) => item.toLowerCase() === String(nextTab).trim().toLowerCase(),
    );
    if (!canonicalTab) return;
    const nextParams = { tab: canonicalTab };
    if (filter) nextParams.filter = filter;
    setSearchParams(nextParams);
    setNotice("");
    setFailed(false);
  };

  const actions = useDashboardActions({
    user,
    dashboardData,
    changeTab,
  });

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
  const reviewCounts = dashboard.review_counts || {};
  const pendingOwnerApplications =
    reviewCounts.pending_owner_applications ??
    users.filter(
      (item) =>
        item.role === "owner" && item.owner_application_status === "pending",
    ).length;
  const pendingPropertyApprovals =
    reviewCounts.pending_property_approvals ??
    (dashboard.accommodations || []).filter(
      (item) => item.approval_status === "pending",
    ).length;
  const pendingVerifications =
    reviewCounts.pending_seeker_verifications ??
    verifications.filter((item) => item.status === "pending").length;
  const pendingPropertyRequests =
    (reviewCounts.pending_removal_requests || 0) +
    (reviewCounts.pending_reactivation_requests || 0);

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
    ownerApplications,
    owners,
    busy,
    addSignal,
    staffEmail,
    setStaffEmail,
    run,
    onTabChange: changeTab,
    onAddProperty: actions.addProperty,
    onSaveProperty: actions.saveProperty,
    onDeleteProperty: actions.deleteProperty,
    onSubmitPropertyRequest: actions.submitPropertyRequest,
    propertyRequests,
    onToggleFeatured: actions.toggleFeatured,
    onModerateProperty: actions.moderateProperty,
    onPhotoUpdate: actions.changePropertyImage,
    onUploadPhotos: actions.uploadPropertyPhotos,
    onUpdateRoom: actions.updateRoom,
    onAddRoom: actions.addRoom,
    onDeleteRoom: actions.deleteRoom,
    onChangeRequest: actions.changeRequest,
    onReviewExtension: actions.reviewExtension,
    onConfirmCheckout: actions.confirmCheckout,
    onReviewIdentity: actions.reviewIdentity,
    onReviewOwnerApplication: actions.reviewOwnerApplication,
    onReviewPropertyRequest: actions.reviewPropertyRequest,
    onRefresh: refreshData,
    onConfirmCash: actions.confirmCash,
  };

  if (user.role === "admin") {
    return (
      <AdminDashboardPage
        tab={tab}
        dashboard={dashboard}
        users={users}
        verifications={verifications}
        ownerApplications={ownerApplications}
        propertyRequests={propertyRequests}
        system={system}
        layoutProps={layoutProps}
        contentProps={contentProps}
        onChangeUser={actions.changeUser}
        onLoadSystem={actions.loadSystem}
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
