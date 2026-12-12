import "./OwnerDashboardPage.css";
import DashboardContent from "../../components/dashboard/DashboardContent.jsx";
import DashboardLayout from "../../components/dashboard/DashboardLayout.jsx";
import { DASHBOARD_TABS } from "../../utils/dashboardNavigation.js";

export default function OwnerDashboardPage({ user, tab, layoutProps, contentProps }) {
  const heading =
    tab === "Overview" ? `Welcome, ${user.name.split(" ")[0]}!` : tab;

  return (
    <DashboardLayout
      {...layoutProps}
      tabs={DASHBOARD_TABS.owner}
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
