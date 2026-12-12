import { useCallback, useEffect, useState } from "react";
import { api } from "../services/api.js";

/**
 * Loads and owns the dashboard's server state and shared request lifecycle.
 *
 * Keeping fetching, refresh, notices, and busy/error state here lets the
 * route-level DashboardPage stay focused on tab selection and composition.
 */
export default function useDashboardData({ user, onUserUpdate }) {
  const canViewPayments =
    user.role !== "staff" || Boolean(user.staff_permissions?.payments);

  const [dashboard, setDashboard] = useState(null);
  const [payments, setPayments] = useState(null);
  const [users, setUsers] = useState([]);
  const [verifications, setVerifications] = useState([]);
  const [ownerApplications, setOwnerApplications] = useState([]);
  const [propertyRequests, setPropertyRequests] = useState({
    removals: [],
    reactivations: [],
  });
  const [system, setSystem] = useState(null);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [staffEmail, setStaffEmail] = useState({});
  const [addSignal, setAddSignal] = useState(0);

  const load = useCallback(async () => {
    if (user.role === "admin") {
      const [
        dashboardData,
        usersData,
        verificationData,
        applicationData,
        requestData,
      ] = await Promise.all([
        api("/api/dashboard/"),
        api("/api/dashboard/users/"),
        api("/api/dashboard/verifications/"),
        api("/api/dashboard/owner-applications/"),
        api("/api/dashboard/property-requests/"),
      ]);
      setDashboard(dashboardData);
      onUserUpdate?.(dashboardData.user);
      setUsers(usersData.users || []);
      setVerifications(verificationData.verifications || []);
      setOwnerApplications(applicationData.applications || []);
      setPropertyRequests({
        removals: requestData.removals || [],
        reactivations: requestData.reactivations || [],
      });
      setPayments(null);
      return;
    }
    const dashboardData = await api("/api/dashboard/");
    setDashboard(dashboardData);
    onUserUpdate?.(dashboardData.user);
    // Staff without the cash-payments permission must not call the payments
    // endpoint; doing so would (correctly) return 403 and break the dashboard.
    if (canViewPayments) {
      setPayments(await api("/api/dashboard/payments/"));
    } else {
      setPayments(null);
    }
    setPropertyRequests({
      removals: dashboardData.property_removal_requests || [],
      reactivations: dashboardData.property_reactivation_requests || [],
    });
  }, [onUserUpdate, user.role, canViewPayments]);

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
      if (onError) onError(error.message, error.data);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const refreshData = () =>
    refresh().catch((error) => {
      setFailed(true);
      setNotice(error.message);
    });

  return {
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
    setBusy,
    setFailed,
    setNotice,
    setSystem,
    setAddSignal,
    load,
    refresh,
    refreshData,
    run,
  };
}
