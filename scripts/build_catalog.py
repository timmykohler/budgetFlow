"""
Build a slim, project-friendly catalog from BLS time-series mapping files.

Inputs  (from https://download.bls.gov/pub/time.series/cx/):
    data/catalog-source/cx.characteristics    demographic codes (small, committed)
    data/catalog-source/cx.item               item codes & labels (small, committed)
    data/catalog-source/cx.process            process codes (tiny, committed)
    cx.series                                 the master series catalog (~30MB)
                                              Path passed via --series argument or
                                              CX_SERIES env var. Not committed.

Output:
    data/catalog.json — slim, ~few hundred KB. Contains only:
      - demographics: { LB04: { label: "Age...", chars: { "02": "Under 25", ...}}}
      - items:        { SHELTER: "Shelter", FOODHOME: "Food at home", ... }
      - published:    set of (item_code, demo_block, char) tuples that BLS
                      actually publishes (compact representation)

This catalog lets fetch_cex.py:
  1. Validate every constructed series ID before requesting it
  2. Distinguish "I built a fake ID" from "BLS suppressed this estimate"
  3. Emit a manifest with official labels for every bucket

Usage:
    # Download cx.series once (it's ~30MB, big to commit)
    curl -O https://download.bls.gov/pub/time.series/cx/cx.series

    python scripts/build_catalog.py --series cx.series
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC  = ROOT / "data" / "catalog-source"
OUT  = ROOT / "data" / "catalog.json"


def load_tsv(path: Path) -> list[dict]:
    """Read a BLS-style tab-delimited file. Strips the trailing \\r and
    spaces from values."""
    rows = []
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f, delimiter="\t")
        for row in reader:
            rows.append({k.strip(): (v.strip() if v else "") for k, v in row.items()})
    return rows


def parse_demographics(chars_path: Path) -> dict:
    """Build {block_code: {label, chars: {char_code: label}}} from cx.characteristics.

    The demographic block label (e.g. 'Age of reference person') isn't in this
    file directly — only the per-characteristic labels ('Reference person under
    age 25'). We synthesize the block label from its '01' = 'All Consumer Units'
    row's neighbors.
    """
    rows = load_tsv(chars_path)

    # Group rows by demographic block
    blocks: dict[str, dict] = {}
    for r in rows:
        block = r["demographics_code"]
        char  = r["characteristics_code"]
        text  = r["characteristics_text"]
        blocks.setdefault(block, {"label": "", "chars": {}})
        blocks[block]["chars"][char] = text

    # Derive a human-readable block label from the contents.
    # Heuristic: take the longest common prefix-y theme from non-"All" entries,
    # but in practice we know what each block is — hardcode the canonical names
    # so the UI is predictable.
    BLOCK_LABELS = {
        "LB01": "Income quintile",
        "LB02": "Income bracket (dollar amount)",
        "LB04": "Age of reference person",
        "LB05": "Household size",
        "LB06": "Composition of consumer unit",
        "LB07": "Number of earners",
        "LB09": "Race of reference person",
        "LB10": "Hispanic/Latino origin",
        "LB11": "Region of residence",
        "LB12": "Type of work",
        "LB13": "Education (1)",
        "LB14": "Education (2)",
        "LB15": "Income decile",
        "LB16": "Generation (birth cohort)",
        "LB17": "Housing tenure",
        "LB18": "Type of area (urban/rural, v1)",
        "LB19": "Type of area (urban/rural, v2)",
        "LB20": "Urban vs. outside urban",
        "LB21": "Age, simple split",
    }
    for block, data in blocks.items():
        data["label"] = BLOCK_LABELS.get(block, block)

    return blocks


def parse_items(item_path: Path) -> dict:
    """Return {item_code: item_label} from cx.item."""
    items: dict[str, str] = {}
    with item_path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f, delimiter="\t")
        for row in reader:
            code = row["item_code"].strip()
            text = row["item_text"].strip()
            # Multiple rows can share an item_code (one per parent subcategory);
            # keep the first.
            items.setdefault(code, text)
    return items


def parse_published_series(series_path: Path, item_filter: set[str] | None = None) -> dict:
    """Read cx.series streaming and produce a compact lookup of valid series.

    If item_filter is given, only series whose item_code is in that set are kept.
    This keeps the catalog small enough to commit (~few hundred KB instead of
    multi-MB).

    Returns:
        {(item_code, demo_block, char_code): end_year}
    """
    pub: dict[tuple, str] = {}
    with series_path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f, delimiter="\t")
        for row in reader:
            if row["process_code"].strip() != "M":
                continue
            item = row["item_code"].strip()
            if item_filter and item not in item_filter:
                continue
            key = (
                item,
                row["demographics_code"].strip(),
                row["characteristics_code"].strip(),
            )
            pub[key] = row["end_year"].strip()
    return pub


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                  formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--series", default=os.environ.get("CX_SERIES"),
                    help="Path to cx.series (downloaded from BLS). "
                         "Defaults to $CX_SERIES env var.")
    args = ap.parse_args()

    if not (SRC / "cx.characteristics").exists():
        sys.exit(f"Missing {SRC}/cx.characteristics — run from repo root, "
                 "and make sure the catalog-source/ directory is checked in.")

    print("Parsing demographics...")
    demographics = parse_demographics(SRC / "cx.characteristics")
    print(f"  {len(demographics)} blocks, "
          f"{sum(len(b['chars']) for b in demographics.values())} characteristics")

    print("Parsing items...")
    items = parse_items(SRC / "cx.item")
    print(f"  {len(items)} item codes")

    if args.series:
        spath = Path(args.series)
        if not spath.exists():
            sys.exit(f"--series path does not exist: {spath}")

        # Pull our project's item codes so we only keep series we actually use.
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from _buckets import all_item_codes
        keep = all_item_codes()
        print(f"Filtering published series to {len(keep)} project items...")

        print(f"Parsing {spath} (this takes a few seconds, file is ~30MB)...")
        published = parse_published_series(spath, item_filter=keep)
        print(f"  {len(published)} valid series matched")

        # Compact representation: list of "item|block|char" strings
        pub_keys = sorted(f"{k[0]}|{k[1]}|{k[2]}" for k in published.keys())
        latest_year = max((int(y) for y in published.values() if y.isdigit()),
                          default=None)
    else:
        print("No --series provided; building catalog WITHOUT series validation.")
        print("  (fetch_cex.py will work but won't pre-filter invalid IDs.)")
        pub_keys = []
        latest_year = None

    catalog = {
        "demographics": demographics,
        "items": items,
        "published": pub_keys,
        "latest_year": latest_year,
    }
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(catalog, indent=None, separators=(",", ":")))
    sz = OUT.stat().st_size
    print(f"\nWrote {OUT} ({sz:,} bytes; "
          f"{sz/1024:.1f} KB)")
    if latest_year:
        print(f"  Most recent year published: {latest_year}")


if __name__ == "__main__":
    main()
