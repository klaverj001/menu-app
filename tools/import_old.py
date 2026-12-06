"""One-off: turn the old meal-planner files (board + recipes + week-3 shopping) into engine input files.

    python tools/import_old.py <out-dir>
Writes plan.json (for `cli.ts import-plan`), delivery-<date>.json (for `cli.ts delivery`), status.json.
"""
import json, sys
from pathlib import Path

MP = Path(r"C:\Users\Jimmy\Documents\meal-planner")
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
board = json.loads((MP / "plans/2026-12/board.json").read_text(encoding="utf-8"))
recipes = json.loads((MP / "site/recipes.json").read_text(encoding="utf-8"))
catalog = json.loads((MP / "catalog.json").read_text(encoding="utf-8"))
prices = {v[0]: v[1] for k, v in catalog.items() if isinstance(v, list)}

def meal(m):
    r = {"title": m["t"], "recipe": m.get("img")}
    if m.get("time"): r["time"] = m["time"]
    if m.get("again"): r["again"] = True
    return r

days = []
for w in board["weeks"]:
    for d in w["days"]:
        days.append({"day": d["date"], "week_name": w["name"], "theme": w.get("theme"),
                     "breakfast": meal(d["breakfast"]), "lunch": meal(d["lunch"]), "dinner": meal(d["dinner"]), "away": False})
plan = {
    "period_label": "28 Nov – 18 Dec", "starts_on": days[0]["day"], "ends_on": days[-1]["day"], "status": "active",
    "notes": "Imported from the old menu board. Away 19–25 Dec.",
    "days": days,
    "recipes": {slug: {"title": r["title"], "time_label": r.get("time"), "serves": r.get("serves"),
                       "ingredients": r.get("ingredients", []), "steps": r.get("steps", [])} for slug, r in recipes.items()},
}
(out / "plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=1), encoding="utf-8")

for drop, date, frm, to, cutoff in [("sat", "2026-12-12", "2026-12-12", "2026-12-16", "2026-12-11T13:00:00+01:00"),
                                     ("wed", "2026-12-16", "2026-12-16", "2026-12-18", "2026-12-15T13:00:00+01:00")]:
    shop = json.loads((MP / f"plans/2026-12/week-3/{drop}/shopping.json").read_text(encoding="utf-8"))
    items = [{"item": s["item"], "count": s["count"], **({"price_cents": prices[s["product_id"]]} if s.get("product_id") in prices else {})} for s in shop]
    total = sum(i.get("price_cents", 0) * i["count"] for i in items)
    (out / f"delivery-{date}.json").write_text(json.dumps({
        "delivers_on": date, "covers_from": frm, "covers_to": to, "slot_hint": "late morning", "cutoff_at": cutoff,
        "status": "planned", "item_count": sum(i["count"] for i in items), "total_cents": total, "shopping": items,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(drop, len(items), "lines", total / 100)

(out / "status.json").write_text(json.dumps({
    "state": "review", "headline": "Diet mode on: more protein, fewer carbs",
    "detail": "From Sat 12 Dec meals get lighter (no bread sides, more veg and protein). The cart for the 12 Dec delivery is filled automatically; you get a notification with what to order. Days away? Use Notes.",
}, ensure_ascii=False), encoding="utf-8")
print(len(days), "days,", len(plan["recipes"]), "recipes")
