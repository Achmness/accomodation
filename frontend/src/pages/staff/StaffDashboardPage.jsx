import "./StaffDashboardPage.css";
import DashboardContent from "../../components/dashboard/DashboardContent.jsx";
import DashboardLayout from "../../components/dashboard/DashboardLayout.jsx";
import { dashboardTabsForUser } from "../../utils/dashboardNavigation.js";

export default function StaffDashboardPage({ tab, layoutProps, contentProps }) {
  return (
    <DashboardLayout
      {...layoutProps}
      tabs={dashboardTabsForUser(layoutProps.user)}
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
