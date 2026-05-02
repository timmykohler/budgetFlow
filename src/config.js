// Category and demographic configuration. Single source of truth for the UI
// and the Python fetch script (the script reads the same JSON shape).

export const INCOME_KEYS = [
  "Salary",
  "Social Security",
  "Dividends + Property",
  "Other Income",
];

export const TAX_KEYS = [
  "Federal Taxes",
  "State + Local Taxes",
];

// Spending categories shown in the chart and compare panel. Each entry
// is a *display bucket* that rolls up one or more raw BLS line items.
// Keeping the rollup here (not in fetch_cex.py) means data/cex.json stays
// granular and you can tweak groupings without re-fetching.
export const SPEND_BUCKETS = [
  { name: "Housing & Utilities",  items: ["Housing (shelter)", "Utilities", "Household"] },
  { name: "Transportation",       items: ["Vehicles", "Gas + Insurance", "Other Transportation"] },
  { name: "Food",                 items: ["Food at Home", "Eating Out", "Alcohol"] },
  { name: "Healthcare",           items: ["Health Insurance", "Other Medical"] },
  { name: "Personal & Apparel",   items: ["Clothing", "Phone"] },
  { name: "Education",            items: ["Education"] },
  { name: "Entertainment",        items: ["Entertainment"] },
  { name: "Gifts & Charity",      items: ["Gifts + Charity"] },
  { name: "Insurance & Pensions", items: ["Insurance + Pensions", "Misc"] },
];

// Convenience: ordered list of bucket names
export const SPEND_KEYS = SPEND_BUCKETS.map(b => b.name);

// Roll up a raw data row (with granular line items) into one with
// aggregated spending buckets. Income and tax line items pass through
// unchanged.
export function rollupRow(rawRow) {
  const out = {};
  for (const k of INCOME_KEYS) out[k] = rawRow[k] || 0;
  for (const k of TAX_KEYS)    out[k] = rawRow[k] || 0;
  for (const bucket of SPEND_BUCKETS) {
    out[bucket.name] = bucket.items.reduce((s, k) => s + (rawRow[k] || 0), 0);
  }
  return out;
}

// Demographic dropdowns. Each entry maps the user-facing label to a key in the
// data file. The fetcher script populates these keys.
export const AGE_GROUPS = [
  "All Ages",
  "Under 25",
  "25-34",
  "35-44",
  "45-54",
  "55-64",
  "65 and older",
];

export const INCOME_GROUPS = [
  "All Incomes",
  "Lowest 20%",
  "Second 20%",
  "Third 20%",
  "Fourth 20%",
  "Highest 20%",
];

// Group key used in the JSON. We fetch each (age × income) cross-tab where
// available. The "All x All" cell is the unconditional national average.
export function groupKey(age, income) {
  return `${age} | ${income}`;
}

// Color per category. Stable across age/income changes so the eye learns the
// palette. Income flows use a purple ramp; spending buckets use a varied set
// chosen so adjacent flows in the chart contrast.
export const COLOR = {
  // Income
  "Salary":               "#7F77DD",
  "Social Security":      "#AFA9EC",
  "Dividends + Property": "#7569C7",
  "Other Income":         "#5F5790",
  // Tax
  "Federal Taxes":        "#5F5E5A",
  "State + Local Taxes":  "#888780",
  // Income → middle column
  "Total Income":         "#534AB7",
  "Spending":             "#EF9F27",
  "Saving":               "#97C459",
  // Spending buckets — distinct hues, similar saturation
  "Housing & Utilities":  "#7F77DD",   // purple — biggest bucket, anchors the color story
  "Transportation":       "#D85A30",   // burnt orange
  "Food":                 "#5DCAA5",   // teal-green
  "Healthcare":           "#E24B4A",   // red
  "Personal & Apparel":   "#F4C0D1",   // soft pink
  "Education":            "#85B7EB",   // sky blue
  "Entertainment":        "#B58CDC",   // lavender
  "Gifts & Charity":      "#F0997B",   // coral
  "Insurance & Pensions": "#888780",   // warm gray
};

export function fmtUSD(n) {
  return "$" + Math.round(n).toLocaleString();
}
