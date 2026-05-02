// Entry point. Loads data, wires up controls, renders the chart.

import { AGE_GROUPS, INCOME_GROUPS, groupKey, fmtUSD, rollupRow } from "./config.js";
import { renderSankey } from "./sankey.js";
import { buildCompareUI, resetInputs, runCompare } from "./compare.js";
import { loadData } from "./data-loader.js";

const els = {
  age: document.getElementById("ageGroup"),
  income: document.getElementById("incomeGroup"),
  totals: document.getElementById("totals"),
  sankey: document.getElementById("sankey"),
  toggleCompare: document.getElementById("toggleCompare"),
  comparePanel: document.getElementById("comparePanel"),
  inputGrid: document.getElementById("inputGrid"),
  runCompare: document.getElementById("runCompare"),
  resetCompare: document.getElementById("resetCompare"),
  compareOutput: document.getElementById("compareOutput"),
  dataYear: document.getElementById("dataYear"),
};

let DATA = null;
let inputs = null;

(async function init() {
  // Populate dropdowns up front so the UI feels alive while data loads
  fillSelect(els.age, AGE_GROUPS);
  fillSelect(els.income, INCOME_GROUPS);

  inputs = buildCompareUI(els.inputGrid);

  els.age.addEventListener("change", refresh);
  els.income.addEventListener("change", refresh);
  els.toggleCompare.addEventListener("click", () => {
    const open = !els.comparePanel.hidden;
    els.comparePanel.hidden = open;
    els.toggleCompare.setAttribute("aria-expanded", String(!open));
    els.toggleCompare.textContent = open ? "Open" : "Close";
  });
  els.runCompare.addEventListener("click", () => {
    const row = currentRow();
    if (!row) return;
    runCompare(inputs, row, currentGroupLabel(), els.compareOutput);
  });
  els.resetCompare.addEventListener("click", () => resetInputs(inputs, els.compareOutput));

  try {
    DATA = await loadData();
    if (DATA.year && els.dataYear) els.dataYear.textContent = DATA.year;
    const srcLabel = { live: "live API", cache: "cached (live)", bundled: "bundled" }[DATA.source] || "";
    if (srcLabel && els.dataYear) {
      els.dataYear.title = `Data source: ${srcLabel}`;
    }
  } catch (err) {
    console.error("Failed to load data:", err);
    els.sankey.innerHTML = `<p class="footnote">Couldn't load data. ` +
      `If you're running locally, serve the directory with a static server ` +
      `(e.g. <code>python -m http.server</code>) — opening the HTML file ` +
      `directly with <code>file://</code> blocks fetch.</p>`;
    return;
  }

  refresh();
})();

function fillSelect(sel, options) {
  sel.innerHTML = "";
  for (const o of options) {
    const opt = document.createElement("option");
    opt.value = o; opt.textContent = o;
    sel.append(opt);
  }
}

function currentRow() {
  if (!DATA) return null;
  const key = groupKey(els.age.value, els.income.value);
  const raw = (DATA.groups && DATA.groups[key]) || (DATA.groups && DATA.groups[groupKey("All Ages", "All Incomes")]) || null;
  return raw ? rollupRow(raw) : null;
}

function currentGroupLabel() {
  return `${els.age.value} • ${els.income.value}`;
}

function refresh() {
  const row = currentRow();
  if (!row) return;
  try {
    const { totalIncome, totalSpend, saving } = renderSankey(els.sankey, row);
    els.totals.innerHTML =
      `<strong>${fmtUSD(totalIncome)}</strong> income · ` +
      `<strong>${fmtUSD(totalSpend)}</strong> spent · ` +
      `<strong>${fmtUSD(saving)}</strong> ${saving >= 0 ? "saved" : "deficit"}`;
  } catch (err) {
    console.error("renderSankey threw:", err);
    els.sankey.innerHTML = `<p class="footnote">Render failed: ${err.message}</p>`;
  }
}
