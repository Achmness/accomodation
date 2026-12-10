export const SEEKER_TABS = [
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "profile", label: "Personal info", icon: "user" },
  { id: "verification", label: "Identity verification", icon: "id" },
  { id: "owner", label: "Become an owner", icon: "home" },
  { id: "security", label: "Account security", icon: "shield" },
  { id: "preferences", label: "Preferences", icon: "sliders" },
  { id: "favorites", label: "Favorites", icon: "heart" },
  { id: "recent", label: "Recently viewed", icon: "clock" },
  { id: "bookings", label: "Bookings", icon: "calendar" },
  { id: "payments", label: "Rental payments", icon: "payments" },
  { id: "notifications", label: "Notifications", icon: "bell" },
];

export const DASHBOARD_TABS = {
  admin: [
    "Overview",
    "Verifications",
    "Property Requests",
    "Users & Accounts",
    "Accommodations",
    "Location Atlas",
    "System",
  ],
  owner: ["Overview", "Accommodations", "Requests", "Payments"],
  staff: ["Overview", "Accommodations", "Requests", "Payments"],
};

export const dashboardTabUrl = (tab) => `/dashboard?${new URLSearchParams({ tab })}`;
