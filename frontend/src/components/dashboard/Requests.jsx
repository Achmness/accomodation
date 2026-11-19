import "./Requests.css";

function Requests({ dashboard, onChange }) {
  return (
    <div className="dashboard-content">
      <section className="panel">
        <h2 className="h-sm">Booking requests</h2>
        {dashboard.booking_requests.map((item) => (
          <div className="request-row expanded" key={`b-${item.id}`}>
            <div>
              <strong>
                {item.seeker} · {item.accommodation}
              </strong>
              <small>
                {item.email} · Move-in {item.move_in}
                {item.room ? ` · ${item.room}` : ""}
                {item.rental_period && ` · ${item.rental_duration} ${item.rental_period} period(s) · ends ${item.rental_end}`}
              </small>
              {item.note && <p>{item.note}</p>}
                {item.monthly_rent_snapshot != null && (
                  <small>Rent at request: ₱{Number(item.rental_total_amount ?? item.monthly_rent_snapshot).toLocaleString()} PHP total</small>
                )}
            </div>
            <div className="request-actions">
              <span className="chip">{item.status}</span>
              {item.status === "pending" && (
                <>
                  <button
                    className="btn btn-sand btn-sm"
                    onClick={() => onChange("booking", item.id, "approved")}
                  >
                    Approve
                  </button>
                  <button
                    className="btn btn-line btn-sm"
                    onClick={() => onChange("booking", item.id, "declined")}
                  >
                    Decline
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
        {!dashboard.booking_requests.length && (
          <p className="empty">No booking requests yet.</p>
        )}
      </section>
      <section className="panel">
        <h2 className="h-sm">Inquiries</h2>
        {dashboard.inquiries.map((item) => (
          <div className="request-row expanded" key={`i-${item.id}`}>
            <div>
              <strong>
                {item.name} · {item.accommodation}
              </strong>
              <small>{item.email}</small>
              <p>{item.message}</p>
            </div>
            <div className="request-actions">
              <span className="chip">{item.status}</span>
              {item.status === "new" && (
                <button
                  className="btn btn-sand btn-sm"
                  onClick={() => onChange("inquiry", item.id)}
                >
                  Mark answered
                </button>
              )}
            </div>
          </div>
        ))}
        {!dashboard.inquiries.length && (
          <p className="empty">No inquiries yet.</p>
        )}
      </section>
    </div>
  );
}

export default Requests;
