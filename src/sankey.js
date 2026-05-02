// Sankey chart built on d3-sankey. Loaded as globals from script tags.
// We expose a single render() that swaps the SVG contents for a new dataset.

import { INCOME_KEYS, TAX_KEYS, SPEND_KEYS, COLOR, fmtUSD } from "./config.js";

const NODE_WIDTH = 14;
const NODE_PAD = 12;

// Canonical node columns. d3-sankey assigns positions automatically based on
// the link graph, but we hint the column for each node so the layout stays
// stable as the user changes groups.
const COLUMN = {};
INCOME_KEYS.forEach(k => COLUMN[k] = 0);
COLUMN["Total Income"] = 1;
TAX_KEYS.forEach(k => COLUMN[k] = 2);
COLUMN["Spending"] = 2;
COLUMN["Saving"] = 2;
SPEND_KEYS.forEach(k => COLUMN[k] = 3);

export function renderSankey(container, dataRow) {
  // dataRow is { Salary: 62096, "Federal Taxes": 7819, "Housing (shelter)": ... }
  const incomeKeys = INCOME_KEYS.filter(k => dataRow[k] > 0);
  const taxKeys = TAX_KEYS.filter(k => dataRow[k] > 0);
  const spendKeys = SPEND_KEYS.filter(k => dataRow[k] > 0);

  const totalIncome = incomeKeys.reduce((s, k) => s + dataRow[k], 0);
  const totalTax = taxKeys.reduce((s, k) => s + dataRow[k], 0);
  const totalSpend = spendKeys.reduce((s, k) => s + dataRow[k], 0);
  const saving = Math.max(0, totalIncome - totalTax - totalSpend);

  // Build node + link arrays for d3-sankey
  const nodes = [];
  const nodeIndex = new Map();
  function addNode(name) {
    if (nodeIndex.has(name)) return nodeIndex.get(name);
    const i = nodes.length;
    nodeIndex.set(name, i);
    nodes.push({ name, column: COLUMN[name] ?? 0 });
    return i;
  }
  incomeKeys.forEach(addNode);
  addNode("Total Income");
  taxKeys.forEach(addNode);
  addNode("Spending");
  if (saving > 0) addNode("Saving");
  spendKeys.forEach(addNode);

  const links = [];
  incomeKeys.forEach(k => links.push({
    source: k,
    target: "Total Income",
    value: dataRow[k],
    colorKey: k,
  }));
  taxKeys.forEach(k => links.push({
    source: "Total Income",
    target: k,
    value: dataRow[k],
    colorKey: k,
  }));
  links.push({
    source: "Total Income",
    target: "Spending",
    value: totalSpend,
    colorKey: "Spending",
  });
  if (saving > 0) {
    links.push({
      source: "Total Income",
      target: "Saving",
      value: saving,
      colorKey: "Saving",
    });
  }
  spendKeys.forEach(k => links.push({
    source: "Spending",
    target: k,
    value: dataRow[k],
    colorKey: k,
  }));

  // Compute layout. We use a fixed logical width regardless of container so
  // the chart always has room to breathe; on narrow viewports the wrapper
  // scrolls horizontally (see styles.css).
  const containerEl = d3.select(container);
  const LEFT_PAD = 150;
  const RIGHT_PAD = 180;
  const width = 1000;            // logical SVG width — drives layout
  const height = Math.max(620, spendKeys.length * 32);

  containerEl.selectAll("*").remove();

  const svg = containerEl.append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("preserveAspectRatio", "xMidYMid meet");

  const sankey = d3.sankey()
    .nodeId(d => d.name)
    .nodeAlign(d3.sankeyJustify)
    .nodeWidth(NODE_WIDTH)
    .nodePadding(NODE_PAD)
    .extent([[LEFT_PAD, 12], [width - RIGHT_PAD, height - 12]]);

  // Manually pin column positions so layout doesn't shuffle with the data
  const graph = sankey({
    nodes: nodes.map(d => ({ ...d })),
    links: links.map(d => ({ ...d })),
  });

  // Override x positions using our column hints so the four-stage layout is preserved
  const colXs = [0, 1, 2, 3].map(c => {
    const slots = 4;
    const usable = width - LEFT_PAD - RIGHT_PAD;
    return LEFT_PAD + (usable / (slots - 1)) * c;
  });
  graph.nodes.forEach(n => {
    if (n.column != null) {
      const w = NODE_WIDTH;
      n.x0 = colXs[n.column];
      n.x1 = n.x0 + w;
    }
  });
  // Re-layout the links with the corrected x positions
  sankey.update(graph);

  // Links
  svg.append("g")
    .attr("class", "links")
    .selectAll("path")
    .data(graph.links)
    .join("path")
    .attr("class", "link")
    .attr("d", d3.sankeyLinkHorizontal())
    .attr("stroke", d => COLOR[d.colorKey] || "#888")
    .attr("stroke-width", d => Math.max(1, d.width))
    .append("title")
    .text(d => `${d.source.name} → ${d.target.name}\n${fmtUSD(d.value)}`);

  // Nodes
  const nodeG = svg.append("g")
    .attr("class", "nodes")
    .selectAll("g.node")
    .data(graph.nodes)
    .join("g")
    .attr("class", "node");

  nodeG.append("rect")
    .attr("x", d => d.x0)
    .attr("y", d => d.y0)
    .attr("width", d => d.x1 - d.x0)
    .attr("height", d => Math.max(1, d.y1 - d.y0))
    .attr("fill", d => COLOR[d.name] || "#888")
    .append("title")
    .text(d => `${d.name}: ${fmtUSD(nodeValue(d, dataRow, totalIncome, totalSpend, saving))}`);

  // Labels — left-side nodes get right-anchored labels, right-side get left-anchored
  nodeG.each(function(d) {
    const isLeft = d.column < 2;
    const value = nodeValue(d, dataRow, totalIncome, totalSpend, saving);
    const tx = isLeft ? d.x0 - 6 : d.x1 + 6;
    const anchor = isLeft ? "end" : "start";
    const ty = (d.y0 + d.y1) / 2;
    const nodeHeight = d.y1 - d.y0;
    const g = d3.select(this);
    g.append("text")
      .attr("x", tx).attr("y", ty - 1)
      .attr("dy", "0em")
      .attr("text-anchor", anchor)
      .text(d.name);
    // Only show $value if there's vertical room (avoids pile-up on small categories)
    if (nodeHeight >= 14) {
      g.append("text")
        .attr("class", "value")
        .attr("x", tx).attr("y", ty - 1)
        .attr("dy", "1.1em")
        .attr("text-anchor", anchor)
        .text(fmtUSD(value));
    }
  });

  return { totalIncome, totalSpend, saving };
}

function nodeValue(d, dataRow, totalIncome, totalSpend, saving) {
  if (d.name === "Total Income") return totalIncome;
  if (d.name === "Spending") return totalSpend;
  if (d.name === "Saving") return saving;
  return dataRow[d.name] || 0;
}
