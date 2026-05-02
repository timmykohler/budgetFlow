"""
Validate that every item code referenced in scripts/_buckets.py is a real
published BLS series (per data/catalog.json) for our baseline group.

Run after editing _buckets.py to catch typos before fetching.

    python scripts/validate_buckets.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from _buckets import ITEM_BUCKETS  # noqa: E402

catalog_path = ROOT / "data" / "catalog.json"
if not catalog_path.exists():
    sys.exit("data/catalog.json missing. Run scripts/build_catalog.py first.")

cat = json.loads(catalog_path.read_text())
published = set(cat["published"])
items = cat["items"]

# Test every code against the All Consumer Units baseline
problems = []
for bucket, codes in ITEM_BUCKETS.items():
    for code in codes:
        key = f"{code}|LB01|01"
        label = items.get(code, "(no label found in cx.item)")
        if key not in published:
            problems.append((bucket, code, label))
        else:
            print(f"  OK   {code:10s}  [{bucket}]  {label}")

if problems:
    print()
    print(f"!! {len(problems)} bucket entries don't match a published series:")
    for bucket, code, label in problems:
        print(f"   {code:10s}  bucket={bucket}  label={label}")
    sys.exit(1)

print(f"\nAll {sum(len(c) for c in ITEM_BUCKETS.values())} item codes in "
      f"_buckets.py are valid published series.")
