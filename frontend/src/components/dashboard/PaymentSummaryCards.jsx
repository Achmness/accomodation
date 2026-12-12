import { money } from "./paymentUtils.js";

function SummaryCard({ label, value, hint, tone = "neutral" }) {
  return (
    <article className={`pay-summary tone-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </article>
  );
}

// The four summary cards; values come from the server's scoped totals.
export default function PaymentSummaryCards({ totals, counts }) {
  return (
    <div className="pay-summary-grid">
      <SummaryCard
        label="Total collected"
        value={money(totals?.collected)}
        hint={`${counts.paid || 0} paid transaction${counts.paid === 1 ? "" : "s"}`}
        tone="success"
      />
      <SummaryCard
        label="Pending payments"
        value={money(totals?.pending_amount)}
        hint={`${totals?.pending_count || 0} awaiting processing`}
        tone="warning"
      />
      <SummaryCard
        label="Overdue payments"
        value={money(totals?.overdue_amount)}
        hint={`${totals?.overdue || 0} payment${totals?.overdue === 1 ? "" : "s"} past due`}
        tone="danger"
      />
      <SummaryCard
        label="Monthly revenue"
        value={money(totals?.monthly_revenue)}
        hint="Verified payments this month"
        tone="accent"
      />
    </div>
  );
}
