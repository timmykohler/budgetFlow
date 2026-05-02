// Budget compare panel. Builds inputs, runs comparison, renders diverging bars.

import { SPEND_KEYS, fmtUSD } from "./config.js";

export function buildCompareUI(grid) {
  grid.innerHTML = "";
  const inputs = {};
  for (const k of SPEND_KEYS) {
    const wrap = document.createElement("div");
    const label = document.createElement("label");
    label.textContent = k;
    label.htmlFor = `cmp-${slug(k)}`;
    const input = document.createElement("input");
    input.type = "number";
    input.id = `cmp-${slug(k)}`;
    input.min = "0";
    input.step = "1";
    input.placeholder = "$/mo";
    inputs[k] = input;
    wrap.append(label, input);
    grid.append(wrap);
  }
  return inputs;
}

export function resetInputs(inputs, output) {
  Object.values(inputs).forEach(i => { i.value = ""; });
  output.innerHTML = "";
}

export function runCompare(inputs, dataRow, group, output) {
  const rows = [];
  for (const k of SPEND_KEYS) {
    const monthly = parseFloat(inputs[k].value);
    if (!isNaN(monthly) && monthly >= 0 && (dataRow[k] != null)) {
      const userAnnual = monthly * 12;
      const avg = dataRow[k] || 0;
      rows.push({ key: k, userAnnual, avg, diff: userAnnual - avg });
    }
  }

  if (rows.length === 0) {
    output.innerHTML = `<p class="muted small">Enter at least one monthly amount.</p>`;
    return;
  }

  rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  const userTotal = rows.reduce((s, r) => s + r.userAnnual, 0);
  const avgTotal  = rows.reduce((s, r) => s + r.avg, 0);
  const totalDiff = userTotal - avgTotal;
  const maxAbs = Math.max(1, ...rows.map(r => Math.abs(r.diff)));

  const totalDeltaClass = totalDiff >= 0 ? "negative" : "positive";
  const totalDeltaSign = totalDiff >= 0 ? "+" : "−";

  const cards = `
    <div class="summary-cards">
      <div class="summary-card">
        <div class="label">Your spending (entered categories only)</div>
        <div class="value">${fmtUSD(userTotal)}/yr</div>
      </div>
      <div class="summary-card">
        <div class="label">Average for ${escapeHtml(group)}</div>
        <div class="value">${fmtUSD(avgTotal)}/yr</div>
      </div>
      <div class="summary-card">
        <div class="label">Difference</div>
        <div class="value">${totalDeltaSign}${fmtUSD(Math.abs(totalDiff))}</div>
        <div class="delta ${totalDeltaClass}">${totalDiff >= 0 ? "Above" : "Below"} the average</div>
      </div>
    </div>`;

  const bars = rows.map(r => {
    const pct = (Math.abs(r.diff) / maxAbs) * 50;  // each side is 50% wide
    const dir = r.diff >= 0 ? "over" : "under";
    return `
      <div class="diff-row">
        <div class="diff-label">${escapeHtml(r.key)}</div>
        <div class="diff-bar">
          <div class="fill ${dir}" style="width: ${pct}%;"></div>
          <div class="center"></div>
        </div>
        <div class="diff-amount ${dir}">${fmtUSD(Math.abs(r.diff))} ${dir}</div>
      </div>`;
  }).join("");

  output.innerHTML = cards + `<div class="diff-bars">${bars}</div>`;
}

function slug(s) { return s.replace(/[^a-z0-9]+/gi, "-").toLowerCase().replace(/^-|-$/g, ""); }
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
