import { api } from "../services/api.js";

/**
 * Groups the dashboard's write operations behind a single hook.
 *
 * The data hook owns state and the shared `run`/`refresh` lifecycle; this hook
 * only describes what each user action does. Keeping them separate lets the
 * route-level DashboardPage stay a thin composition layer while every panel
 * keeps calling the same action names it always has.
 */
export default function useDashboardActions({
  user,
  dashboardData,
  changeTab,
}) {
  const {
    run,
    refresh,
    setBusy,
    setFailed,
    setNotice,
    setSystem,
    setAddSignal,
  } = dashboardData;

  const saveProperty = (form, id, onError) =>
    run(
      () =>
        api(
          id
            ? `/api/dashboard/accommodations/${id}/`
            : "/api/dashboard/accommodations/",
          { method: id ? "PATCH" : "POST", body: form },
        ),
      id ? "Property updated." : "Property created.",
      onError,
    );

  const deleteProperty = (id, onError) =>
    run(
      () => api(`/api/dashboard/accommodations/${id}/`, { method: "DELETE" }),
      "Property deleted.",
      onError,
    );

  const reviewIdentity = (id, action, rejectionReason = "") =>
    run(
      () =>
        api("/api/dashboard/verifications/", {
          method: "POST",
          body: { id, action, rejection_reason: rejectionReason },
        }),
      action === "approve"
        ? "Identity verified. The seeker can now request bookings."
        : "Identity verification rejected. The seeker was notified.",
    );

  const reviewOwnerApplication = (id, action, rejectionReason = "") =>
    run(
      () =>
        api("/api/dashboard/owner-applications/", {
          method: "POST",
          body: { id, action, rejection_reason: rejectionReason },
        }),
      action === "approve"
        ? "Owner application approved. The account is now an Owner."
        : "Owner application rejected. The applicant was notified.",
    );

  const reviewPropertyRequest = (kind, id, action, rejectionReason = "") =>
    run(
      () =>
        api("/api/dashboard/property-requests/", {
          method: "POST",
          body: { kind, id, action, rejection_reason: rejectionReason },
        }),
      action === "approve"
        ? kind === "removal"
          ? "Removal approved. The property is now temporarily unlisted."
          : "Reactivation approved. The property is listed again."
        : "Request rejected. The owner was notified.",
    );

  const submitPropertyRequest = async (kind, accommodationId, payload) => {
    setBusy(true);
    setFailed(false);
    try {
      await api("/api/dashboard/property-requests/", {
        method: "POST",
        body: { kind, accommodation_id: accommodationId, ...payload },
      });
      await refresh();
      setNotice(
        kind === "removal"
          ? "Removal request submitted for Admin review."
          : "Reactivation request submitted for Admin review.",
      );
      return { ok: true, error: "" };
    } catch (error) {
      setFailed(true);
      setNotice(error.message);
      return { ok: false, error: error.message };
    } finally {
      setBusy(false);
    }
  };

  const toggleFeatured = (propertyId, featured) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${propertyId}/featured/`, {
          method: "POST",
          body: { featured },
        }),
      featured ? "Property featured." : "Property removed from featured.",
    );

  const moderateProperty = (
    propertyId,
    approvalStatus,
    rejectionReason = "",
  ) => {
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

  const updateRoom = (aid, roomId, updates, onError) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${aid}/rooms/`, {
          method: "PATCH",
          body: { room_id: roomId, ...updates },
        }),
      "Room updated.",
      onError,
    );

  const addRoom = (aid, values, onError) =>
    run(
      () =>
        api(`/api/dashboard/accommodations/${aid}/rooms/`, {
          method: "POST",
          body: values,
        }),
      "Room added.",
      onError,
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

  return {
    saveProperty,
    deleteProperty,
    reviewIdentity,
    reviewOwnerApplication,
    reviewPropertyRequest,
    submitPropertyRequest,
    toggleFeatured,
    moderateProperty,
    changePropertyImage,
    uploadPropertyPhotos,
    changeRequest,
    reviewExtension,
    confirmCheckout,
    updateRoom,
    addRoom,
    deleteRoom,
    confirmCash,
    changeUser,
    loadSystem,
    addProperty,
  };
}
