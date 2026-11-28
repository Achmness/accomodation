import "./OwnerDashboardPage.css";
import DashboardContent from "./DashboardContent.jsx";
import DashboardLayout from "./DashboardLayout.jsx";

const TABS = ["Overview", "Accommodations", "Requests", "Payments"];

export default function OwnerDashboardPage({ user, tab, layoutProps, contentProps }) {
  const heading =
    tab === "Overview" ? `Welcome, ${user.name.split(" ")[0]}!` : tab;

  return (
    <DashboardLayout
      {...layoutProps}
      tabs={TABS}
      eyebrow="Owner dashboard"
      heading={heading}
      subtitle={
        tab === "Overview"
          ? "A snapshot of your properties, requests and rental payments."
          : ""
      }
    >
      <DashboardContent {...contentProps} />
    </DashboardLayout>
  );
}
