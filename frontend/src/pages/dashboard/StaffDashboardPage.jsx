import "./StaffDashboardPage.css";
import DashboardContent from "./DashboardContent.jsx";
import DashboardLayout from "./DashboardLayout.jsx";

const TABS = ["Overview", "Accommodations", "Requests", "Payments"];

export default function StaffDashboardPage({ tab, layoutProps, contentProps }) {
  return (
    <DashboardLayout
      {...layoutProps}
      tabs={TABS}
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
