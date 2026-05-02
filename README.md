# Budget Flow

An interactive Sankey of US household income, taxes, and spending built on the Bureau of Labor Statistics [Consumer Expenditure Survey](https://www.bls.gov/cex/). Visitors can pick an age × income group and compare their own monthly budget against the national average for that group.

Live data ships bundled with the site as a JSON snapshot. A separate Python script regenerates it from the BLS API.

## Quickstart — deploy to GitHub Pages

1. Create a new repo, push these files to `main`.
2. In the repo's **Settings → Pages**, set the source to `Deploy from a branch`, branch `main`, folder `/ (root)`.
3. Wait for the green checkmark, then visit `https://<your-username>.github.io/<repo-name>/`.

That's it. The bundled `data/cex.json` is committed, so the page works on first load.

## Refreshing the data

CEX data updates annually (typically September of the following year). The fetch process is two steps because the BLS publishes a separate "catalog" of valid series IDs that we use to validate our requests.

```bash
# 1. Get a free BLS API key: https://data.bls.gov/registrationEngine/
# 2. Install requests
pip install requests

# 3. (Once per year, or whenever you change buckets) rebuild the catalog
#    Download the BLS series catalog; it's ~30MB, not committed:
curl -O https://download.bls.gov/pub/time.series/cx/cx.series
python scripts/build_catalog.py --series cx.series

# 4. (Optional) Sanity-check that every code in _buckets.py exists in the catalog
python scripts/validate_buckets.py

# 5. Pull data
export BLS_API_KEY=your_key_here
export BLS_CEX_YEAR=2024   # optional; defaults to latest year in catalog
python scripts/fetch_cex.py

# 6. Commit
git add data/cex.json data/catalog.json
git commit -m "Refresh CEX data to 2024"
git push
```

The catalog gives the fetch script three concrete benefits:
- Pre-validates every series ID before we POST it (no wasted API calls on invalid IDs)
- Distinguishes "BLS suppressed this estimate" (legitimate) from "I built a fake ID" (bug)
- Locks in the official BLS labels for every bucket so the rollup is auditable

## Local development

```bash
# Just serve the directory — no build step
python -m http.server 8000
# then open http://localhost:8000
```

You can't open `index.html` directly via `file://` because the page fetches `data/cex.json` and browsers block `fetch()` on `file://` URLs.

## Optional: live in-browser fetch

By default the page reads the bundled snapshot. If you want it to attempt a live fetch from the BLS API on page load (useful while developing):

```bash
cp data/api-key.example.json data/api-key.json
# edit data/api-key.json, paste your key
```

`api-key.json` is gitignored. With it present, the page tries the live API and caches the result in `localStorage` for 24 hours; without it, it loads `data/cex.json`. **Don't commit a real key** — even though BLS keys aren't sensitive in the way an AWS key is, exposing it lets anyone burn through your daily request quota.

## Project structure

```
.
├── index.html              Page shell + script tags
├── src/                    Frontend (vanilla JS modules + CSS)
│   ├── main.js             Entry point — wires up controls
│   ├── config.js           Display categories, demographics, palette, rollup
│   ├── sankey.js           D3-sankey renderer
│   ├── compare.js          Budget comparison panel
│   ├── data-loader.js      Bundled-vs-live data loading + caching
│   └── styles.css
├── data/
│   ├── cex.json            Bundled snapshot (committed) — granular line items
│   ├── catalog.json        Slim BLS catalog (committed) — valid series IDs + labels
│   ├── catalog-source/     Raw BLS mapping files (committed; cx.series excluded)
│   ├── api-key.example.json
│   └── api-key.json        Your local key (gitignored)
├── scripts/
│   ├── _buckets.py         Single source of truth for which BLS items we pull
│   ├── build_catalog.py    Parses BLS source files into data/catalog.json
│   ├── validate_buckets.py Sanity-checks _buckets.py against the catalog
│   └── fetch_cex.py        Catalog-aware fetcher → data/cex.json
└── vendor/                 D3 + d3-sankey vendored locally (no CDN dependency)
```

## Customizing the spending categories

The chart shows 9 spending buckets rolled up from the ~18 raw BLS line items. The rollup happens at render time in `src/config.js`:

```javascript
export const SPEND_BUCKETS = [
  { name: "Housing & Utilities", items: ["Housing (shelter)", "Utilities", "Household"] },
  { name: "Transportation",      items: ["Vehicles", "Gas + Insurance", "Other Transportation"] },
  ...
];
```

The bundled `data/cex.json` keeps the raw BLS items, so you can change groupings any time without re-fetching. Color per bucket is set in the `COLOR` map in the same file.

## How the BLS series IDs are constructed

Every Consumer Expenditure series follows the schema:

```
CXU + <item-code> + <demo-block> + <char> + M
```

Examples:
- `CXUTOTALEXPLB0101M` — total mean expenditure, all consumer units
- `CXUFOODHOMELB0403M` — mean food-at-home spending, age 25–34 households
- `CXUSHELTERLB0202M`  — mean shelter spending, lowest-quintile households

Where:
- `M` = mean (the only process code we use)
- `LB` = the demographic dimension (a fixed code; the *type* of breakdown is encoded in the next two digits)
- `0101` = "All consumer units" baseline
- `04xx` = age of reference person (`02`=Under 25, `03`=25-34, `04`=35-44, `05`=45-54, `06`=55-64, `07`=65+)
- `02xx` = income quintile (`02`=Lowest 20%, `03`=Second, `04`=Third, `05`=Fourth, `06`=Highest)

The full item code list lives at <https://download.bls.gov/pub/time.series/cx/cx.item>.

## Limitations

- **No age × income cross-tabs.** The public API exposes marginal series only. The chart shows "25-34 with All Incomes" or "All Ages with Highest 20%"; it does not show "25-34 with Highest 20%" specifically. To do that you'd need to download the [CEX microdata](https://www.bls.gov/cex/pumd.htm) and aggregate yourself — out of scope for a static site.
- **BLS suppresses thinly sampled cells.** Any estimate with relative standard error ≥25% is withheld. The Python script logs these; the UI silently treats missing values as 0 (which is harmless for income/spending categories that genuinely don't apply, but is technically incorrect for suppressed cells).
- **Saving is computed as a residual.** It's well known in the CEX literature that reported expenditures + taxes can exceed reported income for many groups, which would imply negative saving. The chart clamps this to zero. Treat saving as directional, not precise.
- **Income components don't always reconcile.** "Total Income" in the BLS tables is computed before any of the components flow through, and individual income series can be suppressed; small mismatches between the income-side stack and the tax+spend+save total are normal.

## License

Code: MIT. Data: US public domain (BLS).
