import StatusBadge from "../dashboard/StatusBadge.jsx";
import { dateOnly, money } from "./paymentUtils.js";

// Secondary tables: overdue balances and upcoming move-in payments.
export function OverdueBalances({ rows = [] }) {
  return (
    <section className="panel pay-panel">
      <div className="pay-panel-head">
        <div>
          <h2 className="h-sm">Overdue balances</h2>
          <p className="muted">
            Past-due unpaid schedules. When a move-in deadline passes unpaid, the booking expires
            and the reserved space is released automatically.
          </p>
        </div>
      </div>
      {rows.length ? (
        <div className="scroll">
          <table className="table pay-table">
            <thead>
              <tr>
                <th>Seeker</th>
                <th>Property / room</th>
                <th>Outstanding balance</th>
                <th>Due date</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.booking__seeker__name}</td>
                  <td>
                    {row.booking__accommodation__name}
                    <small className="pay-cell-note">{row.booking__room__label || "Property rental"}</small>
                  </td>
                  <td>{money(row.amount_due)}</td>
                  <td>{dateOnly(row.due_date)}</td>
                  <td><StatusBadge status="overdue" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">No overdue balances.</p>
      )}
    </section>
  );
}

export function UpcomingMoveIns({ rows = [] }) {
  return (
    <section className="panel pay-panel">
      <div className="pay-panel-head">
        <div>
          <h2 className="h-sm">Upcoming move-in payments</h2>
          <p className="muted">Due within the next 30 days.</p>
        </div>
      </div>
      {rows.length ? (
        <div className="scroll">
          <table className="table pay-table">
            <thead>
              <tr>
                <th>Seeker</th>
                <th>Property</th>
                <th>Amount due</th>
                <th>Due date</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.booking__seeker__name}</td>
                  <td>{row.booking__accommodation__name}</td>
                  <td>{money(row.amount_due)}</td>
                  <td>{dateOnly(row.due_date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">No move-in payments are due in the next 30 days.</p>
      )}
    </section>
  );
}
