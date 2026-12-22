"""Run Birla's store forecast on the frozen Sokin Home orders."""
from datetime import date, timedelta
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root))
from backend.store_forecast import forecast

preview = root / "frontend/preview-login"
shop = json.loads((preview / "sokin.json").read_text())["/api/birla/overview"]
orders = shop["buyouts"]["orders"]
today = date.fromisoformat(shop["today"])
day = date.fromisoformat(min(o["ordered"] for o in orders))
history = []
while day < today:
    sales = [o for o in orders if o["ordered"] == day.isoformat() and o["status"] != "cancelled"]
    history.append(dict(day=day.isoformat(), units=sum(o["qty"] for o in sales),
                        amount=sum(o["qty"] * o["price"] for o in sales)))
    day += timedelta(days=1)
points, _ = forecast({"sokin": [r["amount"] for r in history]},
                     {"sokin": [r["units"] for r in history]}, today)
(preview / "forecast.json").write_text(json.dumps(dict(history=history[-42:], forecast=points), indent=2) + "\n")
