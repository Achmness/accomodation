// Origin-aware return paths for the property details page.
// Seeker dashboard tabs pass one of these keys via location.state and ?from=.
export const PROPERTY_BACK_ORIGINS = {
  bookings: {
    backTo: "/my-staybnb?tab=bookings",
    backLabel: "Back to bookings",
  },
  recent: {
    backTo: "/my-staybnb?tab=recent",
    backLabel: "Back to recently viewed",
  },
  favorites: {
    backTo: "/my-staybnb?tab=favorites",
    backLabel: "Back to favorites",
  },
};

export function propertyDetailLink(propertyId, origin) {
  const pathname = `/properties/${propertyId}`;
  const resolved = PROPERTY_BACK_ORIGINS[origin];
  if (!resolved) return pathname;
  return {
    pathname,
    search: `?from=${origin}`,
    state: resolved,
  };
}
