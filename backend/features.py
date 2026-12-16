"""Reversible product scope, shared with the frontend build. No data migrations."""
import json
from pathlib import Path
from fastapi import HTTPException

FEATURES = json.loads((Path(__file__).resolve().parents[1] / "config" / "features.json").read_text())

def enabled(feature):
    return FEATURES[feature]

def require(feature):
    if not enabled(feature):
        raise HTTPException(404, "Этот раздел временно отключён.")

def notification_enabled(kind):
    return kind not in ("hits", "rivals") or enabled("marketResearch")

def workspace_feature(kind):
    if kind == "supply":
        return None
    if kind in ("favorite", "comparison"):
        return "marketResearch"
    if kind == "task":
        return "growth"
    return "businessPlanner"

def require_workspace(kind):
    feature = workspace_feature(kind)
    if feature:
        require(feature)

def disabled_api(path):
    # Shared catalog/own-shop discovery endpoints remain available for retained
    # product and store screens. These endpoints belong only to deferred tools.
    if path in ("/api/birla/competitors", "/api/birla/competitors/mine", "/api/birla/competitors/own", "/api/market", "/api/watch") and not enabled("marketResearch"):
        return "marketResearch"
    prefixes = {
        "/api/birla/uzum-news": "uzumNews",
        "/api/birla/forecast": "forecast",
        "/api/birla/market": "marketResearch",
        "/api/birla/growth/research": "marketResearch",
        "/api/birla/growth/own/signals": "growth",
        "/api/birla/growth/own/audit": "growth",
        "/api/birla/tools/dead-stock": "deadStock",
        "/api/birla/tools/losses": "claims",
        "/api/birla/tools/claims": "claims",
        "/api/birla/ops/warehouse": "warehouse",
        "/api/birla/account/team": "team",
        "/api/team": "team",
        "/api/invites": "team",
    }
    return next((feature for prefix, feature in prefixes.items()
                 if (path == prefix or path.startswith(prefix + "/")) and not enabled(feature)), None)
