export const SEEKER_TABS = [
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "profile", label: "Personal info", icon: "user" },
  { id: "verification", label: "Identity verification", icon: "id" },
  { id: "security", label: "Account security", icon: "shield" },
  { id: "favorites", label: "Favorites", icon: "heart" },
  { id: "bookings", label: "Bookings", icon: "calendar" },
  { id: "payments", label: "Rental payments", icon: "payments" },
  { id: "notifications", label: "Notifications", icon: "bell" },
  { id: "owner", label: "Become an owner", icon: "home" }
];

export const DASHBOARD_TABS = {
  admin: [
    "Overview",
    "Verifications",
    "Users & Accounts",
    "Accommodations",
    "Location Atlas",
    "System",
  ],
  owner: ["Overview", "Accommodations", "Requests", "Payments"],
  staff: ["Overview", "Accommodations", "Requests", "Payments"],
};

export const dashboardTabUrl = (tab) => `/dashboard?${new URLSearchParams({ tab })}`;

// Staff always get Overview and Accommodations. Booking Requests and Payments
// only appear when the staff member holds the matching permission on at least
// one assigned property.
export const dashboardTabsForUser = (user) => {
  if (user?.role === "staff") {
    const tabs = ["Overview", "Accommodations"];
    if (user.staff_permissions?.requests) tabs.push("Requests");
    if (user.staff_permissions?.payments) tabs.push("Payments");
    return tabs;
  }
  return DASHBOARD_TABS[user?.role] || [];
};

// Staff land on their assigned accommodations after login regardless of
// whether any optional permission is enabled.
export const defaultDashboardTab = (user) =>
  user?.role === "staff" ? "Accommodations" : "Overview";
