// Optional client-side live fetch from the BLS API.
//
// Behavior:
// - If `data/api-key.json` exists (gitignored) AND contains a key, attempt
//   a live fetch and cache it in localStorage with a 24h TTL.
// - Otherwise, fall back to the bundled `data/cex.json`.
// - On any error during live fetch, also fall back.
//
// This means a casual visitor sees the bundled snapshot. A developer who
// wants live data can drop their key in `data/api-key.json` locally without
// committing it. The schema produced here matches scripts/fetch_cex.py.

import {
  AGE_GROUPS, INCOME_GROUPS,
} from "./config.js";

const API_URL = "https://api.bls.gov/publicAPI/v2/timeseries/data/";
const CACHE_KEY = "budgetflow.cex.cache.v1";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const YEAR_DEFAULT = "2023";

// Mirrors of the Python script's group definitions.
// CRITICAL: income quintiles use LB01 (chars 02-06), NOT LB02.
// LB02 is dollar-amount brackets. See scripts/fetch_cex.py for details.
const AGE_CHARS = {
  "All Ages":      ["LB01", "01"],
  "Under 25":      ["LB04", "02"],
  "25-34":         ["LB04", "03"],
  "35-44":         ["LB04", "04"],
  "45-54":         ["LB04", "05"],
  "55-64":         ["LB04", "06"],
  "65 and older":  ["LB04", "07"],
};
const INCOME_CHARS = {
  "All Incomes": ["LB01", "01"],
  "Lowest 20%":  ["LB01", "02"],
  "Second 20%":  ["LB01", "03"],
  "Third 20%":   ["LB01", "04"],
  "Fourth 20%":  ["LB01", "05"],
  "Highest 20%": ["LB01", "06"],
};

const ITEM_BUCKETS = {
  "Salary":               ["900000"],
  "Self-employment":      ["900160"],
  "Social Security":      ["900030"],
  "Pensions":             ["900040"],
  "Dividends + Property": ["INDIVRNT"],
  "Other Income":         ["OTHRINC"],
  "Federal Taxes":        ["FEDTAXES"],
  "State + Local Taxes":  ["STATETAX"],
  "Housing (shelter)":    ["SHELTER"],
  "Utilities":            ["UTILS"],
  "Vehicles":             ["VEHPURCH"],
  "Gas + Insurance":      ["GASOIL", "500110"],
  "Other Transportation": ["PUBTRANS", "VEHOTHXP"],
  "Food at Home":         ["FOODHOME"],
  "Eating Out":           ["FOODAWAY"],
  "Alcohol":              ["ALCBEVG"],
  "Health Insurance":     ["HLTHINSR"],
  "Other Medical":        ["MEDSERVS", "DRUGS", "MEDSUPPL"],
  "Household":            ["HHFURNSH", "HHOPER", "HKPGSUPP"],
  "Phone":                ["PHONE"],
  "Clothing":             ["APPAREL"],
  "Education":            ["EDUCATN"],
  "Entertainment":        ["ENTRTAIN"],
  "Misc":                 ["MISC", "PERSCARE", "TOBACCO", "READING"],
  "Gifts + Charity":      ["CASHCONT"],
  "Insurance + Pensions": ["INSPENSN"],
};

export async function loadData() {
  // Try cached live result first
  const cached = readCache();
  if (cached) return { ...cached, source: "cache" };

  // Try live fetch if a key is configured
  try {
    const cfg = await tryFetch("data/api-key.json");
    if (cfg && cfg.key) {
      const live = await fetchLive(cfg.key, cfg.year || YEAR_DEFAULT);
      writeCache(live);
      return { ...live, source: "live" };
    }
  } catch (e) {
    console.info("Live fetch unavailable, using bundled snapshot:", e.message);
  }

  // Fallback: bundled JSON
  const bundled = await tryFetch("data/cex.json");
  if (!bundled) throw new Error("No data available (bundled file missing).");
  return { ...bundled, source: "bundled" };
}

async function tryFetch(path) {
  try {
    const r = await fetch(path, { cache: "no-cache" });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed.cachedAt || Date.now() - parsed.cachedAt > CACHE_TTL_MS) return null;
    return parsed.data;
  } catch { return null; }
}

function writeCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ cachedAt: Date.now(), data }));
  } catch { /* quota — ignore */ }
}

async function fetchLive(apiKey, year) {
  const groups = [];
  groups.push(["All Ages | All Incomes", ...AGE_CHARS["All Ages"]]);
  for (const age of AGE_GROUPS) {
    if (age === "All Ages") continue;
    groups.push([`${age} | All Incomes`, ...AGE_CHARS[age]]);
  }
  for (const inc of INCOME_GROUPS) {
    if (inc === "All Incomes") continue;
    groups.push([`All Ages | ${inc}`, ...INCOME_CHARS[inc]]);
  }

  // Build series IDs
  const seriesToMeta = new Map();
  const allSids = [];
  for (const [label, block, char] of groups) {
    for (const [bucket, codes] of Object.entries(ITEM_BUCKETS)) {
      for (const code of codes) {
        const sid = `CXU${code}${block}${char}M`;
        seriesToMeta.set(sid, [label, bucket]);
        allSids.push(sid);
      }
    }
  }

  const raw = new Map();
  for (let i = 0; i < allSids.length; i += 50) {
    const batch = allSids.slice(i, i + 50);
    const resp = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        seriesid: batch,
        startyear: year, endyear: year,
        registrationkey: apiKey,
      }),
    });
    if (!resp.ok) throw new Error(`BLS API ${resp.status}`);
    const j = await resp.json();
    if (j.status !== "REQUEST_SUCCEEDED") throw new Error(j.message?.join("; ") || "API error");
    for (const s of j.Results.series) {
      const data = s.data?.[0];
      const v = data && data.value !== "" && data.value !== "-" ? parseFloat(data.value) : null;
      raw.set(s.seriesID, isNaN(v) ? null : v);
    }
  }

  const out = { year, fetched_at: new Date().toISOString(), groups: {}, missing: [] };
  for (const [label] of groups) out.groups[label] = {};
  for (const [sid, val] of raw.entries()) {
    if (val == null) continue;
    const [label, bucket] = seriesToMeta.get(sid);
    out.groups[label][bucket] = Math.round((out.groups[label][bucket] || 0) + val);
  }
  for (const [label] of groups) {
    for (const bucket of Object.keys(ITEM_BUCKETS)) {
      if (!(bucket in out.groups[label])) out.missing.push([label, bucket]);
    }
  }
  return out;
}
