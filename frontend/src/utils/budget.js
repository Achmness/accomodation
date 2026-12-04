const BUDGET_KEY = "staybnb-comparison-budget";
const ESTIMATES_KEY = "staybnb-comparison-estimates";

export const BUDGET_FIELDS = [
  { key: "rent", label: "Monthly rent", official: true },
  { key: "electricity", label: "Electricity" },
  { key: "water", label: "Water" },
  { key: "internet", label: "Internet" },
  { key: "transport", label: "Transportation" },
  { key: "other", label: "Other expenses" },
];

export const EMPTY_ESTIMATE = Object.freeze(
  Object.fromEntries(BUDGET_FIELDS.map((field) => [field.key, ""])),
);

export function amountValue(value) {
  if (value == null || value === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export function normalizeAmountInput(value) {
  if (value == null || value === "") return "";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "";
  return String(Math.max(0, amount));
}

function readStorage(key, fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "null");
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    if (value == null || value === "") {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Private browsing or storage limits should not break the page.
  }
}

export function readBudget() {
  const stored = readStorage(BUDGET_KEY, "");
  if (stored === "" || stored == null) return "";
  return normalizeAmountInput(stored);
}

export function writeBudget(value) {
  writeStorage(BUDGET_KEY, normalizeAmountInput(value));
}

function normalizeEstimate(value) {
  const estimate = {};
  for (const field of BUDGET_FIELDS) {
    estimate[field.key] = normalizeAmountInput(value?.[field.key]);
  }
  return estimate;
}

export function readEstimates() {
  const stored = readStorage(ESTIMATES_KEY, {});
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  const estimates = {};
  for (const [key, value] of Object.entries(stored)) {
    if (!key || !value || typeof value !== "object") continue;
    estimates[key] = normalizeEstimate(value);
  }
  return estimates;
}

export function writeEstimates(estimates) {
  writeStorage(ESTIMATES_KEY, estimates);
}

export function removeEstimate(key) {
  const estimates = readEstimates();
  if (!(key in estimates)) return estimates;
  delete estimates[key];
  writeEstimates(estimates);
  return estimates;
}

export function removeEstimates(keys) {
  const estimates = readEstimates();
  let changed = false;
  for (const key of keys) {
    if (!(key in estimates)) continue;
    delete estimates[key];
    changed = true;
  }
  if (changed) writeEstimates(estimates);
  return estimates;
}

export function clearEstimates() {
  writeEstimates({});
}

export function summarizeEstimate(estimate) {
  const values = {};
  let total = 0;
  let missing = 0;
  let additionalTotal = 0;
  let additionalMissing = 0;
  for (const field of BUDGET_FIELDS) {
    const amount = amountValue(estimate?.[field.key]);
    values[field.key] = amount;
    if (amount == null) {
      missing += 1;
      if (field.key !== "rent") additionalMissing += 1;
    } else {
      total += amount;
      if (field.key !== "rent") additionalTotal += amount;
    }
  }
  return {
    values,
    total,
    missing,
    complete: missing === 0,
    additionalTotal,
    additionalMissing,
    additionalComplete: additionalMissing === 0,
  };
}

export function summarizeBudget(budgetInput, estimate) {
  const summary = summarizeEstimate(estimate);
  const budget = amountValue(budgetInput);
  const hasBudget = budget != null && budget > 0;
  const remaining = hasBudget ? budget - summary.total : null;
  const usage = hasBudget && summary.complete
    ? (summary.total / budget) * 100
    : null;
  const state = !hasBudget
    ? "no-budget"
    : !summary.complete
      ? "partial"
      : remaining < 0
        ? "over"
        : "within";
  return { ...summary, budget, hasBudget, remaining, usage, state };
}
