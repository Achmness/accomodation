import Overview from "./Overview.jsx";
import Accommodations from "./Accommodations.jsx";
import Requests from "./Requests.jsx";
import PaymentManagement from "./PaymentManagement.jsx";

export default function DashboardContent({
  tab,
  filter,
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
  onTabChange,
  onAddProperty,
  onSaveProperty,
  onDeleteProperty,
  onSubmitPropertyRequest,
  propertyRequests,
  onToggleFeatured,
  onModerateProperty,
  onPhotoUpdate,
  onUploadPhotos,
  onUpdateRoom,
  onAddRoom,
  onDeleteRoom,
  onChangeRequest,
  onReviewExtension,
  onConfirmCheckout,
  onRefresh,
  onConfirmCash,
}) {
  return (
    <>
      {tab === "Overview" && (
        <Overview
          user={user}
          dashboard={dashboard}
          payments={payments}
          users={users}
          ownerApplications={ownerApplications}
          filter={filter}
          setTab={onTabChange}
          onAddProperty={onAddProperty}
        />
      )}

      {tab === "Accommodations" && (
        <Accommodations
          user={user}
          dashboard={dashboard}
          busy={busy}
          owners={owners}
          addSignal={addSignal}
          staffEmail={staffEmail}
          setStaffEmail={setStaffEmail}
          run={run}
          onSaveProperty={onSaveProperty}
          onDeleteProperty={onDeleteProperty}
          onSubmitPropertyRequest={onSubmitPropertyRequest}
          propertyRequests={propertyRequests}
          onToggleFeatured={onToggleFeatured}
          onModerateProperty={onModerateProperty}
          onPhotoUpdate={onPhotoUpdate}
          onUploadPhotos={onUploadPhotos}
          onUpdateRoom={onUpdateRoom}
          onAddRoom={onAddRoom}
          onDeleteRoom={onDeleteRoom}
          onRefresh={onRefresh}
          filter={filter}
        />
      )}

      {tab === "Requests" && user?.role !== "admin" && (
        <Requests
          dashboard={dashboard}
          onChange={onChangeRequest}
          onReviewExtension={onReviewExtension}
          onConfirmCheckout={onConfirmCheckout}
          busy={busy}
          user={user}
        />
      )}

      {tab === "Payments" && user?.role !== "admin" && (
        <PaymentManagement
          data={payments}
          onRefresh={onRefresh}
          onConfirm={onConfirmCash}
          busy={busy}
          readOnly={user?.role === "admin"}
        />
      )}
    </>
  );
}
