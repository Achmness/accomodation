export const SEEKER_TABS = [
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "profile", label: "Personal info", icon: "user" },
  { id: "security", label: "Account security", icon: "shield" },
  { id: "favorites", label: "Favorites", icon: "heart" },
  { id: "recent", label: "Recently viewed", icon: "clock" },
  { id: "bookings", label: "Bookings", icon: "calendar" },
  { id: "payments", label: "Rental payments", icon: "payments" },
  { id: "notifications", label: "Notifications", icon: "bell" },
];

export const DASHBOARD_TABS = {
  admin: [
    "Overview",
    "Users & accounts",
    "Accommodations",
    "Location atlas",
    "Requests",
    "Payments",
    "System",
  ],
  owner: ["Overview", "Accommodations", "Requests", "Payments"],
  staff: ["Overview", "Accommodations", "Requests", "Payments"],
};

export const dashboardTabUrl = (tab) => `/dashboard?${new URLSearchParams({ tab })}`;
