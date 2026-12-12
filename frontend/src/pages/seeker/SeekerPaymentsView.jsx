import ErrorBoundary from "./ErrorBoundary.jsx";
import PaymentDashboardPage from "../PaymentDashboardPage.jsx";
import { ViewHead } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerPaymentsView({ user }) {
  return (
    <section className="seeker-view seeker-view--payments">
      <ViewHead
        eyebrow="Payments"
        title="Rental payments"
        subtitle="Pay your full rent online or in cash by the payment deadline. A reservation expires the day after an unpaid deadline."
      />
      <ErrorBoundary>
        <PaymentDashboardPage user={user} embedded />
      </ErrorBoundary>
    </section>
  );
}
