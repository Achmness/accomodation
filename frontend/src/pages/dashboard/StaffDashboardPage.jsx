import "./StaffDashboardPage.css";
import DashboardContent from "./DashboardContent.jsx";
import DashboardLayout from "./DashboardLayout.jsx";
import { DASHBOARD_TABS } from "../../utils/dashboardNavigation.js";

export default function StaffDashboardPage({ tab, layoutProps, contentProps }) {
  return (
    <DashboardLayout
      {...layoutProps}
      tabs={DASHBOARD_TABS.staff}
      eyebrow="Property management"
      heading={tab === "Overview" ? "Operations board" : tab}
      subtitle={
        tab === "Overview"
          ? "A snapshot of the properties assigned to you."
          : ""
      }
    >
      <DashboardContent {...contentProps} />
    </DashboardLayout>
  );
}
