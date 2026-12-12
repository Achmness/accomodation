import "./PaymentManagement.css";
import { useEffect, useMemo, useState } from "react";
import CashConfirmationModal from "../payments/CashConfirmationModal.jsx";
import PaymentDetailsModal from "../payments/PaymentDetailsModal.jsx";
import PaymentFilters from "../payments/PaymentFilters.jsx";
import { OverdueBalances, UpcomingMoveIns } from "../payments/PaymentScheduleTables.jsx";
import PaymentStatusTabs from "../payments/PaymentStatusTabs.jsx";
import PaymentSummaryCards from "../payments/PaymentSummaryCards.jsx";
import PaymentTable from "../payments/PaymentTable.jsx";
import {
  PAYMENT_TABS,
  manilaDate,
  money,
  transactionDate,
} from "../payments/paymentUtils.js";

// Shared payments workspace used by both owner and staff dashboards.
// The server scopes all rows, totals and property options to the user.
function PaymentManagement({ data, onRefresh, onConfirm, busy, readOnly = false }) {
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const [cashConfirmation, setCashConfirmation] = useState(null);
  const [cashAmountReceived, setCashAmountReceived] = useState("");
  const [cashPaymentDate, setCashPaymentDate] = useState(() => manilaDate(new Date()));
  const [cashError, setCashError] = useState("");

  useEffect(() => {
    if (!detail && !cashConfirmation) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setDetail(null);
        setCashConfirmation(null);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [detail, cashConfirmation]);

  useEffect(() => {
    setPage(1);
  }, [tab, query, propertyId, from, to, sort, data]);

  const payments = data?.payments || [];
  const totals = data?.totals;
  const counts = data?.counts || {};

  const cashOutstandingBalance = cashConfirmation
    ? Number(cashConfirmation.balance || 0)
    : 0;
  const cashAmountNumber = Number(cashAmountReceived);
  const cashAmountMatches =
    cashAmountReceived !== ""
    && Number.isFinite(cashAmountNumber)
    && cashAmountNumber === cashOutstandingBalance;
  const cashAmountError =
    cashConfirmation && !cashAmountMatches
      ? `Entered amount must match the exact outstanding balance of ${money(cashOutstandingBalance)}.`
      : "";
  const cashFormValid =
    Boolean(cashConfirmation)
    && cashAmountMatches
    && Boolean(cashPaymentDate);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = payments.filter((payment) => {
      if (tab === "paid" && payment.status !== "paid") return false;
      if (tab === "pending" && payment.status !== "pending") return false;
      if (tab === "failed" && payment.status !== "failed") return false;
      if (tab === "expired" && payment.status !== "expired") return false;
      if (tab === "refunded" && payment.status !== "refunded") return false;
      if (tab === "overdue" && (payment.due_status !== "overdue" || payment.status === "paid")) {
        return false;
      }
      if (propertyId && String(payment.property_id) !== String(propertyId)) return false;
      const date = transactionDate(payment);
      if (from && date < from) return false;
      if (to && date > to) return false;
      if (!needle) return true;
      return [payment.tenant, payment.tenant_email, payment.property, payment.room, payment.reference_number]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
    return rows.sort((a, b) => {
      const left = new Date(a.created_at).getTime();
      const right = new Date(b.created_at).getTime();
      return sort === "oldest" ? left - right : right - left;
    });
  }, [from, payments, propertyId, query, sort, tab, to]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const openCashConfirmation = (payment) => {
    setCashError("");
    setCashAmountReceived(payment.balance != null ? String(payment.balance) : "");
    setCashPaymentDate(manilaDate(new Date()));
    setDetail(null);
    setCashConfirmation(payment);
  };

  const submitCashConfirmation = async (event) => {
    event.preventDefault();
    if (!cashConfirmation) return;
    setCashError("");
    if (!cashAmountMatches) {
      setCashError(cashAmountError);
      return;
    }
    const result = await onConfirm(cashConfirmation.id, {
      amount_received: cashAmountReceived,
      payment_date: cashPaymentDate,
    });
    const ok = typeof result === "boolean" ? result : result?.ok;
    if (ok) {
      setCashConfirmation(null);
      setDetail(null);
    } else {
      const message =
        (typeof result === "object" && result?.error)
        || "Confirmation failed. Please try again.";
      setCashError(message);
    }
  };

  const clearFilters = () => {
    setTab("all");
    setQuery("");
    setPropertyId("");
    setFrom("");
    setTo("");
  };

  if (!data) {
    return (
      <div className="dashboard-content pay">
        <section className="panel">
          <p className="empty">Loading payment records…</p>
        </section>
      </div>
    );
  }

  return (
    <div className="dashboard-content pay">
      <PaymentSummaryCards totals={totals} counts={counts} />

      <section className="panel pay-panel">
        <div className="pay-panel-head">
          <div>
            <h2 className="h-sm">Payment transactions</h2>
            <p className="muted">
              Cash is settled by authorized confirmation; online payments require verified provider checks.
            </p>
          </div>
        </div>

        <PaymentStatusTabs
          tabs={PAYMENT_TABS}
          active={tab}
          counts={counts}
          onChange={setTab}
        />

        <PaymentFilters
          query={query}
          onQueryChange={setQuery}
          propertyId={propertyId}
          onPropertyChange={setPropertyId}
          properties={data.properties || []}
          from={from}
          onFromChange={setFrom}
          to={to}
          onToChange={setTo}
          sort={sort}
          onSortChange={setSort}
        />

        {visible.length ? (
          <PaymentTable
            rows={visible}
            filteredCount={filtered.length}
            page={safePage}
            totalPages={totalPages}
            busy={busy}
            readOnly={readOnly}
            onView={setDetail}
            onConfirmCash={openCashConfirmation}
            onPageChange={setPage}
          />
        ) : (
          <div className="pay-empty">
            <p className="empty">
              {payments.length
                ? "No payment transactions match these filters."
                : "No payment transactions yet. Approved bookings will create move-in payments here."}
            </p>
            {payments.length > 0 && (
              <button type="button" className="btn btn-line btn-sm" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
        )}
      </section>

      <OverdueBalances rows={data.overdue_schedules || []} />
      <UpcomingMoveIns rows={data.upcoming || []} />

      <PaymentDetailsModal
        detail={detail}
        busy={busy}
        readOnly={readOnly}
        onClose={() => setDetail(null)}
        onConfirmCash={openCashConfirmation}
      />

      <CashConfirmationModal
        payment={cashConfirmation}
        amountReceived={cashAmountReceived}
        onAmountChange={(value) => {
          setCashAmountReceived(value);
          if (cashError) setCashError("");
        }}
        paymentDate={cashPaymentDate}
        onPaymentDateChange={(value) => {
          setCashPaymentDate(value);
          if (cashError) setCashError("");
        }}
        amountError={cashAmountError}
        serverError={cashError}
        busy={busy}
        canSubmit={cashFormValid}
        onSubmit={submitCashConfirmation}
        onClose={() => setCashConfirmation(null)}
      />
    </div>
  );
}

export default PaymentManagement;
