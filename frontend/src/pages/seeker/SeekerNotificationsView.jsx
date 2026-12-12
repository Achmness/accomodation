import { Link } from "react-router-dom";
import { EmptyState, ViewHead } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerNotificationsView({
  notifications,
  unreadCount,
  readIds,
  onMarkAll,
  onMarkOne,
}) {
  return (
    <section className="seeker-view">
      <ViewHead
        eyebrow="Updates"
        title="Notifications"
        subtitle="Booking updates and owner responses."
        action={
          unreadCount > 0 ? (
            <button type="button" className="btn btn-line btn-sm" onClick={onMarkAll}>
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
                    <button type="button" onClick={() => onMarkOne(item.id)}>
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
  );
}
