// Shared room setup options shown in the dashboard and on public room cards.
export const ROOM_TYPE_OPTIONS = [
  ["single", "Single room"],
  ["shared", "Shared room"],
  ["bunk", "Bunk bedspace"],
  ["studio", "Studio"],
];

export const FLOOR_OPTIONS = [
  ["", "Not specified"],
  ["ground", "Ground floor"],
  ["2nd", "2nd floor"],
  ["3rd", "3rd floor"],
  ["4th_plus", "4th floor+"],
];

export const CR_TYPE_OPTIONS = [
  ["", "Not specified"],
  ["private", "Private CR"],
  ["shared", "Shared CR"],
  ["common_outside", "Common / Outside CR"],
];

export const GENDER_POLICY_OPTIONS = [
  ["", "Any / Co-ed"],
  ["female", "Female only"],
  ["male", "Male only"],
];

export const ELECTRICITY_BILLING_OPTIONS = [
  ["", "Select electricity billing..."],
  ["sub_metered", "Sub-metered"],
  ["included", "Included in rent"],
  ["shared_split", "Shared / split bill"],
];

export const WATER_BILLING_OPTIONS = [
  ["", "Select water billing..."],
  ["included", "Included in rent"],
  ["sub_metered", "Sub-metered"],
  ["shared_split", "Shared / split bill"],
];

export const ROOM_INCLUSION_OPTIONS = [
  "Wi-Fi",
  "Bedframe",
  "Mattress",
  "Cabinet / Wardrobe",
  "Study desk & chair",
  "Electric fan",
  "Aircon",
  "Sub-metered electricity",
];

const optionLabel = (options, value) =>
  options.find(([key]) => key === value)?.[1] || "";

export const roomTypeLabel = (value) => optionLabel(ROOM_TYPE_OPTIONS, value);
export const floorLabel = (value) => optionLabel(FLOOR_OPTIONS, value);
export const crTypeLabel = (value) => optionLabel(CR_TYPE_OPTIONS, value);
export const genderPolicyLabel = (value) =>
  optionLabel(GENDER_POLICY_OPTIONS, value);
export const electricityBillingLabel = (value) =>
  optionLabel(ELECTRICITY_BILLING_OPTIONS, value);
export const waterBillingLabel = (value) =>
  optionLabel(WATER_BILLING_OPTIONS, value);
