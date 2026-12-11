// Standardized Minglanilla location, amenity and house-rule options.
// Kept aligned with backend/core/preferences.py (AMENITY_OPTIONS and rules).

export const MINGLANILLA_BARANGAYS = [
  "Cadulawan",
  "Calajo-an",
  "Camp 7",
  "Camp 8",
  "Cuanos",
  "Guindaruhan",
  "Linao",
  "Manduang",
  "Pakigne",
  "Poblacion Ward I",
  "Poblacion Ward II",
  "Poblacion Ward III",
  "Poblacion Ward IV",
  "Tubod",
  "Tulay",
  "Tunghaan",
  "Tungkil",
  "Tungkop",
  "Vito",
];

export const AMENITY_OPTIONS = [
  { key: "wifi", label: "Wi-Fi", keywords: ["wi-fi", "wifi", "wireless internet", "internet"] },
  { key: "aircon", label: "Aircon", keywords: ["aircon", "air-con", "air conditioning", "air-conditioning", "a/c"] },
  { key: "private_cr", label: "Private CR", keywords: ["private cr", "private bath", "private toilet", "own cr", "own comfort room", "en-suite", "ensuite"] },
  { key: "kitchen", label: "Kitchen access", keywords: ["kitchen", "cooking area", "cook"] },
  { key: "laundry", label: "Laundry area", keywords: ["laundry", "washing machine", "washer"] },
  { key: "parking", label: "Parking", keywords: ["parking", "garage", "car park"] },
  { key: "electric_fan", label: "Electric fan", keywords: ["electric fan", "wall fan", "ceiling fan"] },
  { key: "study_area", label: "Study area", keywords: ["study area", "study desk", "study table", "workspace"] },
  { key: "cctv_gated", label: "CCTV / gated entry", keywords: ["cctv", "gated", "security camera", "gate"] },
  { key: "water_tank", label: "Backup water tank", keywords: ["water tank", "water storage", "backup water"] },
  { key: "generator", label: "Backup generator", keywords: ["generator", "backup power"] },
  { key: "submeter", label: "Sub-meter", keywords: ["sub-meter", "submeter", "sub meter", "own meter"] },
];

export const RULE_OPTIONS = [
  {
    key: "visitors_allowed",
    label: "Visitors allowed",
    keywords: ["visitors allowed", "visitor allowed", "visitors are allowed", "no visitor restriction"],
  },
  {
    key: "pets_allowed",
    label: "Pets allowed",
    keywords: ["pets allowed", "pet allowed", "pets are allowed", "pet friendly", "no pet restriction"],
  },
  {
    key: "has_curfew",
    label: "Has curfew",
    keywords: ["has curfew", "curfew at", "curfew from", "curfew starts", "with curfew", "curfew:"],
  },
  {
    key: "cooking_allowed",
    label: "Cooking allowed",
    keywords: ["cooking allowed", "cook allowed", "can cook"],
  },
  {
    key: "laundry_allowed",
    label: "Laundry allowed",
    keywords: ["laundry allowed", "can do laundry", "laundry permitted"],
  },
  {
    key: "no_smoking",
    label: "No smoking",
    keywords: ["no smoking", "non-smoking", "smoke-free", "smoke free"],
  },
  {
    key: "female_only",
    label: "Female-only",
    keywords: ["female-only", "female only", "females only", "girls only", "ladies only"],
  },
  {
    key: "male_only",
    label: "Male-only",
    keywords: ["male-only", "male only", "males only", "boys only", "gentlemen only"],
  },
];

const normalize = (value) => String(value || "").toLowerCase();

export const textMatchesOption = (text, option) => {
  const haystack = normalize(text);
  return Boolean(haystack) && option.keywords.some((keyword) => haystack.includes(keyword));
};

export const labelsFromText = (text, options) =>
  options.filter((option) => textMatchesOption(text, option)).map((option) => option.label);

export const toggleOptionText = (text, options, option) => {
  const labels = labelsFromText(text, options);
  const next = labels.includes(option.label)
    ? labels.filter((label) => label !== option.label)
    : [...labels, option.label];
  return next.join("\n");
};
