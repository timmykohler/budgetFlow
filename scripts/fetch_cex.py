"""
Fetch BLS Consumer Expenditure Survey data and write data/cex.json.

This script is *catalog-aware*: every series ID is validated against
data/catalog.json (built from BLS source files by scripts/build_catalog.py)
before we POST it to the API. This means:
  - We never request a series that doesn't exist
  - Missing values in the output are unambiguously real BLS suppressions
    (RSE >= 25%), not constructed ID errors

Setup
-----
    pip install requests
    export BLS_API_KEY=your_key_here
    python scripts/fetch_cex.py

Optional environment variables:
    BLS_CEX_YEAR    Year to fetch (default: latest year in catalog)

Output: data/cex.json with shape:
    {
      "year": "2024",
      "fetched_at": "2025-...",
      "groups": {
        "All Ages | All Incomes": { "Salary": 62096, ... },
        "25-34 | All Incomes":    { ... },
        "All Ages | Lowest 20%":  { ... },
        ...
      },
      "missing": [...]   # legitimately suppressed cells
    }
"""
from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = ROOT / "data" / "catalog.json"
OUT_PATH = ROOT / "data" / "cex.json"
API_URL = "https://api.bls.gov/publicAPI/v2/timeseries/data/"

API_KEY = os.environ.get("BLS_API_KEY", "").strip()
if not API_KEY:
    sys.exit("Set BLS_API_KEY before running. See README.")

if not CATALOG_PATH.exists():
    sys.exit(f"{CATALOG_PATH} missing. Run scripts/build_catalog.py first.")

CATALOG = json.loads(CATALOG_PATH.read_text())
YEAR = os.environ.get("BLS_CEX_YEAR") or str(CATALOG.get("latest_year") or 2024)
PUBLISHED = set(CATALOG["published"])  # entries are "item|block|char" strings

# Project bucket configuration. Lives next to this script.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _buckets import ITEM_BUCKETS  # noqa: E402

# --------------------------------------------------------------------------- #
# Demographic groups we expose in the UI.
#
# CRITICAL: income quintiles live in demographic block LB01 (chars 02-06),
# NOT LB02. LB02 is for dollar-amount brackets (less than $5K, $5K-$10K, etc.).
# The mistake is easy to make because LB01 also contains 'All Consumer Units'
# (char 01) which doubles as the baseline. Validated against cx.characteristics.
# --------------------------------------------------------------------------- #

GROUPS = [
    # (label,                       demo_block, char)
    ("All Ages | All Incomes",      "LB01",     "01"),
    # Age × All Incomes  (LB04 = Age of reference person)
    ("Under 25 | All Incomes",      "LB04",     "02"),
    ("25-34 | All Incomes",         "LB04",     "03"),
    ("35-44 | All Incomes",         "LB04",     "04"),
    ("45-54 | All Incomes",         "LB04",     "05"),
    ("55-64 | All Incomes",         "LB04",     "06"),
    ("65 and older | All Incomes",  "LB04",     "07"),
    # All Ages × Income quintile  (LB01, chars 02-06)
    ("All Ages | Lowest 20%",       "LB01",     "02"),
    ("All Ages | Second 20%",       "LB01",     "03"),
    ("All Ages | Third 20%",        "LB01",     "04"),
    ("All Ages | Fourth 20%",       "LB01",     "05"),
    ("All Ages | Highest 20%",      "LB01",     "06"),
]


def build_series_id(item: str, block: str, char: str) -> str:
    return f"CXU{item}{block}{char}M"


def fetch_batch(series_ids: list[str], year: str) -> dict:
    payload = {
        "seriesid": series_ids,
        "startyear": year,
        "endyear": year,
        "registrationkey": API_KEY,
    }
    r = requests.post(
        API_URL,
        headers={"Content-Type": "application/json"},
        data=json.dumps(payload),
        timeout=60,
    )
    r.raise_for_status()
    return r.json()


def main():
    print(f"Fetching CEX data for year {YEAR}")
    print(f"  catalog: {CATALOG_PATH.name} ({len(PUBLISHED):,} valid series)")

    # Build series IDs only for combinations BLS actually publishes
    series_to_meta: dict[str, tuple[str, str]] = {}  # sid -> (group_label, bucket)
    skipped_invalid: list[tuple[str, str, str]] = []

    for group_label, block, char in GROUPS:
        for bucket, items in ITEM_BUCKETS.items():
            for code in items:
                key = f"{code}|{block}|{char}"
                if key not in PUBLISHED:
                    skipped_invalid.append((group_label, bucket, code))
                    continue
                sid = build_series_id(code, block, char)
                series_to_meta[sid] = (group_label, bucket)

    if skipped_invalid:
        print(f"  Skipped {len(skipped_invalid)} (item, group) combinations "
              f"that BLS doesn't publish")

    print(f"  Will request {len(series_to_meta)} series in "
          f"{(len(series_to_meta) + 49) // 50} batches")

    raw: dict[str, float | None] = {}
    sids = list(series_to_meta)
    for i in range(0, len(sids), 50):
        batch = sids[i : i + 50]
        n_batches = (len(sids) + 49) // 50
        print(f"  batch {i//50 + 1}/{n_batches} ({len(batch)} series)...")
        try:
            resp = fetch_batch(batch, YEAR)
        except requests.HTTPError as e:
            print(f"    HTTP error: {e}. Sleeping 3s and retrying once...")
            time.sleep(3)
            resp = fetch_batch(batch, YEAR)

        if resp.get("status") != "REQUEST_SUCCEEDED":
            print(f"    !! {resp.get('status')}: {resp.get('message')}")
            continue
        for s in resp["Results"]["series"]:
            sid = s["seriesID"]
            data = s.get("data", [])
            if data and data[0].get("value") not in (None, "", "-"):
                try:
                    raw[sid] = float(data[0]["value"])
                except ValueError:
                    raw[sid] = None
            else:
                raw[sid] = None
        time.sleep(0.4)

    out_groups: dict[str, dict[str, float]] = {g[0]: {} for g in GROUPS}
    for sid, val in raw.items():
        group_label, bucket = series_to_meta[sid]
        if val is None:
            continue
        out_groups[group_label][bucket] = round(
            out_groups[group_label].get(bucket, 0) + val
        )

    # Suppressed: published series that came back null
    suppressed = [
        list(series_to_meta[sid]) for sid, val in raw.items() if val is None
    ]

    out = {
        "year": YEAR,
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "groups": out_groups,
        "missing": suppressed,
    }
    OUT_PATH.write_text(json.dumps(out, indent=2))
    print(f"\nWrote {OUT_PATH} ({OUT_PATH.stat().st_size:,} bytes)")
    print(f"  Year: {YEAR}")
    print(f"  Groups: {len(out_groups)}")
    print(f"  Real BLS suppressions: {len(suppressed)}")

    baseline = out_groups.get("All Ages | All Incomes", {})
    if baseline:
        print(f"\nSanity check (All Ages | All Incomes, {YEAR}):")
        for k in ["Salary", "Federal Taxes", "Housing (shelter)",
                  "Food at Home", "Eating Out"]:
            print(f"  {k:25s} ${baseline.get(k, 0):>10,}")


if __name__ == "__main__":
    main()
