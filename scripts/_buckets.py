"""
Single source of truth for which CEX item codes the project pulls.

Both scripts/build_catalog.py and scripts/fetch_cex.py import this so the
catalog and the fetcher stay in lockstep.

If you want to add a new spending or income line item to the chart, add it
here, then re-run:
    python scripts/build_catalog.py --series cx.series
    python scripts/fetch_cex.py
"""

# Bucket -> list of CEX item codes that sum into it.
# All codes are validated against cx.series during build_catalog.
ITEM_BUCKETS = {
    # ---- Income components ----
    "Salary":               ["900000"],   # Wages and salaries
    "Self-employment":      ["900160"],
    "Social Security":      ["900030"],   # Social Security and railroad retirement income
    "Pensions":             ["900040"],   # Pensions and annuities
    "Dividends + Property": ["INDIVRNT"], # Interest, dividends, rental income, etc.
    "Other Income":         ["OTHRINC"],
    # ---- Tax components ----
    "Federal Taxes":        ["FEDTAXES"],
    "State + Local Taxes":  ["STATETAX"],
    # ---- Spending (granular line items; UI rolls up further) ----
    "Housing (shelter)":    ["SHELTER"],
    "Utilities":            ["UTILS"],    # Utilities, fuels, and public services
    "Vehicles":             ["VEHPURCH"], # Vehicle purchases (net outlay)
    "Gas + Insurance":      ["GASOIL", "500110"],   # Gasoline + Vehicle insurance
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
}


def all_item_codes() -> set[str]:
    """Flat set of every item code referenced by ITEM_BUCKETS."""
    return {c for codes in ITEM_BUCKETS.values() for c in codes}
