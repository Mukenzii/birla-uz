"""Birla AI forecast and advice.

The forecast and the rule-based advice are computed here from the synced Uzum orders and products.
ChatGPT-written advice is optional: it runs only when an OpenAI API key is set (BIRLA_OPENAI_API_KEY or
data/openai.key), only when the user asks for it, and only receives the aggregated summary built by
`summary()` (totals, trends and product titles; no buyer data). The key is never logged or returned.
"""
import json
import logging
import math
import os
import threading
import time
from collections import defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .analytics import stamp, today
from .birla_ops import _check, _load, _n, resolver
from .db import DATA, db
from . import images, forecast_history, forecast_model, store_forecast
from .security import current
from .birla_tools import selected_store

log = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/birla/forecast")

HISTORY_DAYS = 112    # includes chronological validation; model fits the latest 56 complete days
SHOWN_DAYS = 42       # days of history drawn next to the forecast
HORIZON = 30          # days ahead
LEAD_DAYS = 14        # stock to keep for delivery to the Uzum warehouse, on top of the next month of sales
RESTOCK_DAYS = 14     # warn when stock covers fewer days than this
OVERSTOCK_DAYS = 120  # stock covering more days than this risks paid storage
AI_MODEL = os.getenv("BIRLA_OPENAI_MODEL", "gpt-5.6")
AI_CONTEXT_VERSION = 3
AI_TTL = 6 * 3600     # saved advice is shown at once; older than this it is prepared again in the background
_ai_running = set()
_ai_lock = threading.Lock()


def _net(o):
    return max(0, _n(o.get("ordered")) - _n(o.get("cancelled")))


def _daily(orders, start, end):
    """Net ordered units and their value per day, zero-filled from start to end inclusive."""
    units, amount = defaultdict(int), defaultdict(int)
    for o in orders:
        d = o.get("day") or ""
        if start <= d <= end:
            n = _net(o)
            units[d] += n
            amount[d] += n * _n(o.get("price"))
    days, cur = [], date.fromisoformat(start)
    while cur.isoformat() <= end:
        k = cur.isoformat()
        days.append({"day": k, "units": units[k], "amount": amount[k]})
        cur += timedelta(days=1)
    return days


def project(series, horizon=HORIZON, first=None):
    """Recent day/week/month forecast with weekday seasonality and held-out bands."""
    return forecast_model.forecast(series, horizon, first or today() + timedelta(days=1))


def _named(p, card_size):
    """Product title, with the seller's variant code when its card has several SKUs ("… · Fotiman")."""
    title = p.get("title") or p.get("sku")
    variant = str(p.get("variant") or "").strip()
    several = p.get("product_id") is not None and card_size[(p.get("store_id"), p.get("product_id"))] > 1
    return f"{title} · {variant}" if variant and several else title


def forecast_data(tenant, store=""):
    end = today()
    start = end - timedelta(days=HISTORY_DAYS)
    last = (end - timedelta(days=1)).isoformat()  # today is still running, so it is drawn but not learnt from
    rows, names = _load(tenant, ["order", "product"], "", start.isoformat())
    all_orders = rows["order"]
    orders = [o for o in all_orders if not store or o.get("store_id") == store]
    products = [p for p in rows["product"] if not store or p.get("store_id") == store]
    # Never teach the model invented zero days before this store's first order.
    first_order = min((o.get("day") for o in orders if o.get("day")), default=end.isoformat())
    history_start = max(start.isoformat(), first_order)
    daily = _daily(orders, history_start, end.isoformat())
    # A day is only complete once each connected source has synced after it.
    with db() as c:
        successes = [r[0] for r in c.execute(
            "SELECT c.last_success FROM stores s JOIN connections c ON c.id=s.connection_id AND c.tenant_id=s.tenant_id "
            "WHERE s.tenant_id=?", (tenant,))]
    if successes:
        completed = min((s or "")[:10] for s in successes)
        last = min(last, (date.fromisoformat(completed)-timedelta(days=1)).isoformat()) if completed else ""
    learn = [r for r in daily if r["day"] <= last]
    ready = len(learn) >= 14 and any(r["units"] for r in learn)
    first = date.fromisoformat(last) + timedelta(days=1) if learn else end
    # All views share the same portfolio and cutoff so selected stores add up
    # exactly to the all-store forecast, including after integer rounding.
    portfolio_start = max(start.isoformat(), min((o.get("day") for o in all_orders if o.get("day")), default=end.isoformat()))
    portfolio_daily = _daily(all_orders, portfolio_start, last) if last and portfolio_start <= last else []
    grouped = defaultdict(list)
    for order in all_orders:
        grouped[order.get("store_id", "")].append(order)
    amounts, quantities = {}, {}
    for sid in sorted(set(names) | set(grouped)):
        source = grouped[sid]
        first_known = min((o.get("day") for o in source if o.get("day")), default=end.isoformat())
        days = _daily(source, portfolio_start, last) if portfolio_daily else []
        amounts[sid] = [r["amount"] if r["day"] >= first_known else None for r in days]
        quantities[sid] = [r["units"] if r["day"] >= first_known else None for r in days]
    portfolio_first = date.fromisoformat(last)+timedelta(days=1) if portfolio_daily else end
    amount, checks = store_forecast.forecast(amounts, quantities, portfolio_first, store, lead=(end-portfolio_first).days+2)
    trend = forecast_model.legacy_values([r["amount"] for r in learn], 1, first)[1]
    trend = round(trend,3) if trend is not None else None
    quality = {**checks["1"], "horizon": 2, "periods": checks}
    scoped = [store] if store else list(amounts)
    quality.update({"model": store_forecast.MODEL_VERSION, "trained_through": last if learn else None,
                    "history_days": len(learn), "stale": bool(learn and last < (end-timedelta(days=1)).isoformat()),
                    "stores": [{"id":sid, "name":names.get(sid,sid), "history_days":len(store_forecast.observed(quantities.get(sid, []))),
                                "method": "quantity_price" if len(store_forecast.observed(quantities.get(sid, []))) >= store_forecast.MATURE_DAYS else "short_history"}
                               for sid in scoped]})
    def reference(window):
        points = learn[-window:]
        return {"days": len(points), "units": sum(r["units"] for r in points), "amount": sum(r["amount"] for r in points)}
    reference_data = {"day": reference(1), "week": reference(7), "month": reference(30)}

    resolve = resolver(products)
    card_size = defaultdict(int)
    for p in products:
        card_size[(p.get("store_id"), p.get("product_id"))] += 1
    # Windows of whole days before today: d > *_from covers the last 28 / 14 / 7 days.
    recent_from = (end - timedelta(days=29)).isoformat()
    week_from = (end - timedelta(days=8)).isoformat()
    half_from = (end - timedelta(days=15)).isoformat()
    per_sku = defaultdict(lambda: {"u28": 0, "u7": 0, "u14": 0, "p14": 0, "amount": 0})
    for o in orders:
        d = o.get("day") or ""
        if d > last or d <= start.isoformat():
            continue
        s, n = per_sku[resolve(o)], _net(o)
        if d > recent_from:
            s["u28"] += n
            s["amount"] += n * _n(o.get("price"))
            if d > half_from:
                s["u14"] += n
            else:
                s["p14"] += n
            if d > week_from:
                s["u7"] += n
    skus = []
    for p in products:
        s = per_sku.get(p.get("sku"), {"u28": 0, "u7": 0, "u14": 0, "p14": 0, "amount": 0})
        per_day = 0.5 * s["u7"] / 7 + 0.5 * s["u28"] / 28
        left = _n(p.get("stock")) + _n(p.get("fbo"))
        if per_day <= 0 and left <= 0:
            continue
        days_left = left / per_day if per_day > 0 else None
        skus.append({
            "sku": p.get("sku"), "title": _named(p, card_size), "store": names.get(p.get("store_id"), ""),
            "image": images.thumb(p.get("image")), "stock": left, "fbo": _n(p.get("fbo")), "per_day": round(per_day, 2),
            "units_28": s["u28"], "amount_28": s["amount"],
            "days_left": round(days_left, 1) if days_left is not None else None,
            "runs_out": (end + timedelta(days=math.floor(days_left))).isoformat() if days_left is not None and days_left < 365 else None,
            "reorder": max(0, math.ceil(per_day * (HORIZON + LEAD_DAYS) - left)) if per_day > 0 else 0,
            "change": round(s["u14"] / s["p14"] - 1, 3) if s["p14"] >= 5 else None,
        })
    skus.sort(key=lambda x: (x["days_left"] is None, x["days_left"] if x["days_left"] is not None else 0, -x["units_28"]))

    def total(rows_, key, days):
        return sum(r[key] for r in rows_[:days])
    past30 = learn[-30:]
    totals = {
        "amount_7": total(amount, "value", 7), "amount_30": total(amount, "value", 30),
        "amount_30_low": total(amount, "low", 30), "amount_30_high": total(amount, "high", 30),
        "units_30": total(amount, "units", 30), "past_amount_30": sum(r["amount"] for r in past30),
        "past_units_30": sum(r["units"] for r in past30), "trend": trend,
        "restock": sum(1 for x in skus if x["days_left"] is not None and x["days_left"] < RESTOCK_DAYS),
    }
    generated_at = stamp()
    if ready:
        forecast_history.save(tenant, store, amount, end.isoformat(), generated_at)
    return {"generated_at": generated_at, "history": daily[-SHOWN_DAYS:], "forecast": amount, "totals": totals,
            "skus": skus, "advice": advice(skus, totals), "ready": ready,
            "quality": quality, "reference": reference_data,
            "comparison": forecast_history.comparison(tenant, store, end.isoformat())}


def advice(skus, totals):
    """Rule-based advice. Texts are interface templates ({0}, {1}…) the frontend translates; values are data."""
    out = []
    selling = [x for x in skus if x["per_day"] > 0]
    for x in [x for x in selling if x["days_left"] is not None and x["days_left"] < RESTOCK_DAYS][:4]:
        out.append({"tone": "danger" if x["days_left"] < 7 else "warning", "code": "restock", "sku": x["sku"],
                    "product": x["title"], "title": "Пополните запас",
                    **({"text": "Нет в наличии · закажите ~{0} шт.", "values": [x["reorder"]]} if x["stock"] <= 0 else
                       {"text": "Хватит на {0} дн. · закажите ~{1} шт.", "values": [int(x["days_left"]), x["reorder"]]})})
    t = totals["trend"]
    if t is not None and t < 0.85:
        out.append({"tone": "danger", "code": "sales_down", "title": "Продажи падают",
                    "text": "{0}% к прошлым 4 неделям", "values": [round((t - 1) * 100)]})
    elif t is not None and t > 1.15:
        out.append({"tone": "success", "code": "sales_up", "title": "Продажи растут",
                    "text": "+{0}% к прошлым 4 неделям · проверьте запасы", "values": [round((t - 1) * 100)]})
    growing = sorted((x for x in selling if (x["change"] or 0) >= 0.5 and x["units_28"] >= 10),
                     key=lambda x: -x["change"])[:2]
    for x in growing:
        out.append({"tone": "success", "code": "sku_up", "sku": x["sku"], "product": x["title"], "title": "Спрос растёт",
                    "text": "+{0}% за 2 недели", "values": [round(x["change"] * 100)]})
    falling = sorted((x for x in selling if x["change"] is not None and x["change"] <= -0.4 and x["units_28"] >= 10),
                     key=lambda x: x["change"])[:2]
    for x in falling:
        out.append({"tone": "warning", "code": "sku_down", "sku": x["sku"], "product": x["title"], "title": "Спрос падает",
                    "text": "{0}% за 2 недели", "values": [round(x["change"] * 100)]})
    over = sorted((x for x in selling if x["fbo"] / x["per_day"] > OVERSTOCK_DAYS),
                  key=lambda x: -x["fbo"] / x["per_day"])[:2]
    for x in over:
        days = int(x["fbo"] / x["per_day"])
        out.append({"tone": "warning", "code": "overstock", "sku": x["sku"], "product": x["title"],
                    "title": "Излишек на складе Uzum",
                    "text": "{0} шт. · хватит больше чем на год" if days > 365 else "{0} шт. · хватит на {1} дн.",
                    "values": [x["fbo"]] if days > 365 else [x["fbo"], days]})
    dead = sorted((x for x in skus if x["per_day"] == 0 and x["fbo"] > 0), key=lambda x: -x["fbo"])[:2]
    for x in dead:
        out.append({"tone": "neutral", "code": "no_sales", "sku": x["sku"], "product": x["title"],
                    "title": "Нет продаж 4 недели", "text": "{0} шт. на складе Uzum", "values": [x["fbo"]]})
    return out


@router.get("")
def forecast(store: str = "", lang: str = "ru", shop: str = "", u=Depends(current)):
    _check(store)
    _check(shop)
    if shop:
        store = selected_store(u["tenant_id"], shop)
    data = forecast_data(u["tenant_id"], store)
    configured = bool(api_key())
    saved = _saved(u["tenant_id"], store)
    if configured and data["ready"] and (not saved or time.time() - saved["at"] >= AI_TTL):
        prepare_soon(u["tenant_id"], store)
    data["ai"] = {"configured": configured, "model": AI_MODEL, "preparing": (u["tenant_id"], store) in _ai_running,
                  "result": _localized(saved, lang)}
    return data


# ------------------------------------------------------------------ ChatGPT advice
def api_key():
    value = os.getenv("BIRLA_OPENAI_API_KEY", "").strip()
    if value:
        return value
    try:
        return (DATA / "openai.key").read_text().strip()
    except OSError:
        return ""


def summary(data, limit=15):
    """The only data ChatGPT sees: aggregated totals, the daily forecast and the busiest products."""
    t = data["totals"]
    # Include urgent low-stock products even when they are not top sellers.
    ordered = sorted(data["skus"], key=lambda x: (
        not (x["days_left"] is not None and x["days_left"] < RESTOCK_DAYS),
        x["days_left"] if x["days_left"] is not None and x["days_left"] < RESTOCK_DAYS else 0,
        -x["amount_28"]))
    selected = ordered[:limit]
    return {
        "currency": "UZS",
        "products_omitted": max(0, len(ordered)-len(selected)),
        "last_30_days": {"order_value": t["past_amount_30"], "units": t["past_units_30"]},
        "trend_last_4_weeks_vs_previous_4": t["trend"],
        "forecast_next_30_days": {"order_value": t["amount_30"], "low": t["amount_30_low"], "high": t["amount_30_high"],
                                  "units": t["units_30"]},
        "products": [{"title": x["title"], "store": x["store"], "sales_per_day": x["per_day"], "stock": x["stock"],
                      "stock_days": x["days_left"], "sales_change_2_weeks": x["change"], "reorder_units": x["reorder"]}
                     for x in selected],
    }


SYSTEM = (
    "You are a sales analyst for a seller on the Uzum marketplace in Uzbekistan. You get an aggregated summary of "
    "the seller's last weeks of orders, a 30-day forecast and their products' stock. Give concrete, practical "
    "advice for the next month: what to restock and how much, what to promote or discount, what is at risk. "
    "Base every point on the numbers given, mention the product by name where it applies, and do not invent data. "
    "The products list prioritizes stock risks and may omit other products. Never generalize a recommendation to "
    "unlisted products or say all other products need no replenishment. Prioritize out-of-stock and low-stock items. "
    "Forecasts are estimates, not guaranteed sales. "
    "Write 3 to 6 points. Each title is a short imperative (at most 8 words); each text is one or two sentences. "
    "Write every point in three languages with the same meaning: Russian (ru_title, ru_text), English (en_title, en_text), and Uzbek in Latin script (uz_title, uz_text). "
    "Keep product names exactly as given."
)
SCHEMA = {
    "type": "object",
    "properties": {"items": {"type": "array", "items": {
        "type": "object",
        "properties": {"ru_title": {"type": "string"}, "ru_text": {"type": "string"},
                       "en_title": {"type": "string"}, "en_text": {"type": "string"},
                       "uz_title": {"type": "string"}, "uz_text": {"type": "string"},
                       "tone": {"type": "string", "enum": ["danger", "warning", "success", "neutral"]}},
        "required": ["ru_title", "ru_text", "en_title", "en_text", "uz_title", "uz_text", "tone"], "additionalProperties": False}}},
    "required": ["items"], "additionalProperties": False,
}


def client():
    """An OpenAI client bound to this app's own key, so it never picks up other credentials in the environment."""
    import openai
    return openai.OpenAI(api_key=api_key(), base_url="https://api.openai.com/v1", timeout=120.0)


def ask_ai(data):
    """One request, all three languages: switching the page language never asks ChatGPT again."""
    import openai
    try:
        response = client().chat.completions.create(
            model=AI_MODEL, max_completion_tokens=6000,
            response_format={"type": "json_schema", "json_schema": {"name": "advice", "strict": True, "schema": SCHEMA}},
            messages=[{"role": "system", "content": SYSTEM},
                      {"role": "user", "content": "Answer in Russian, English and Uzbek (Latin script).\n\n" + json.dumps(summary(data), ensure_ascii=False)}],
        )
    except openai.AuthenticationError:
        raise HTTPException(502, "Ключ OpenAI не подходит.")
    except openai.RateLimitError:
        raise HTTPException(429, "ChatGPT перегружен. Попробуйте позже.")
    except (openai.APIStatusError, openai.APIConnectionError) as e:
        log.warning("ChatGPT advice failed: %s", type(e).__name__)
        raise HTTPException(502, "ChatGPT не ответил. Попробуйте позже.")
    message = response.choices[0].message if response.choices else None
    if message is None or getattr(message, "refusal", None):
        raise HTTPException(502, "ChatGPT не дал совет.")
    try:
        items = json.loads(message.content or "")["items"]
    except (ValueError, KeyError, TypeError):
        raise HTTPException(502, "ChatGPT не ответил. Попробуйте позже.")
    return [{"ru": {"title": str(i["ru_title"])[:120], "text": str(i["ru_text"])[:600]},
             "en": {"title": str(i["en_title"])[:120], "text": str(i["en_text"])[:600]},
             "uz": {"title": str(i["uz_title"])[:120], "text": str(i["uz_text"])[:600]},
             "tone": i["tone"] if i.get("tone") in ("danger", "warning", "success", "neutral") else "neutral"}
            for i in items[:6]]


def _saved(tenant, store):
    """The last advice prepared for this workspace and store, from the database (it survives restarts)."""
    with db() as c:
        row = c.execute("SELECT at,payload FROM birla_ai_advice WHERE tenant_id=? AND store=?", (tenant, store)).fetchone()
    saved = {"at": row[0], **json.loads(row[1])} if row else None
    return saved if saved and saved.get("forecast_model") == store_forecast.MODEL_VERSION and saved.get("advice_version") == AI_CONTEXT_VERSION else None


def _localized(saved, lang):
    if not saved:
        return None
    lang = lang if lang in ("ru", "en", "uz") else "ru"
    return {"items": [{"title": i[lang]["title"], "text": i[lang]["text"], "tone": i["tone"]} for i in saved["items"]],
            "generated_at": saved["generated_at"], "model": saved["model"]}


def generate(tenant, store="", fresh=False):
    """Prepare advice unless a recent one is saved; returns the saved record. Raises HTTPException."""
    key = (tenant, store)
    with _ai_lock:
        saved = _saved(tenant, store)
        if saved and time.time() - saved["at"] < (60 if fresh else AI_TTL):
            return saved
        if key in _ai_running:
            raise HTTPException(409, "Совет уже готовится.")
        _ai_running.add(key)
    try:
        data = forecast_data(tenant, store)
        if not data["ready"]:
            raise HTTPException(409, "Недостаточно данных для совета.")
        record = {"items": ask_ai(data), "generated_at": stamp(), "model": AI_MODEL, "forecast_model": store_forecast.MODEL_VERSION, "advice_version": AI_CONTEXT_VERSION}
        with db() as c:
            c.execute("INSERT OR REPLACE INTO birla_ai_advice VALUES(?,?,?,?)", (tenant, store, time.time(), json.dumps(record)))
        return {"at": time.time(), **record}
    finally:
        with _ai_lock:
            _ai_running.discard(key)


def prepare_soon(tenant, store=""):
    """Prepare advice in the background (after a sync, or when the saved one is old) so the page never waits."""
    if not api_key() or (tenant, store) in _ai_running:
        return

    def run():
        try:
            generate(tenant, store)
        except HTTPException as e:
            if e.status_code != 409:
                log.warning("Background ChatGPT advice failed: %s", e.detail)
        except Exception:  # never let a background job crash the server
            log.exception("Background ChatGPT advice failed")
    threading.Thread(target=run, daemon=True).start()


class AiRequest(BaseModel):
    store: str = ""
    shop: str = ""
    lang: str = "ru"
    fresh: bool = False


@router.post("/ai")
def ai(body: AiRequest, u=Depends(current)):
    _check(body.store)
    _check(body.shop)
    store = selected_store(u["tenant_id"], body.shop) if body.shop else body.store
    if not api_key():
        raise HTTPException(409, "ChatGPT не подключён.")
    return _localized(generate(u["tenant_id"], store, body.fresh), body.lang)


def capture_forecasts(tenant):
    """Persist forecasts even if no browser is open and ChatGPT is not configured."""
    with db() as c:
        stores = [r[0] for r in c.execute('SELECT id FROM stores WHERE tenant_id=?', (tenant,))]
    for store in ['', *stores]:
        forecast_data(tenant, store)


def history_worker(stop):
    # Initial capture on startup, then hourly. Successful syncs also capture immediately.
    while not stop.is_set():
        with db() as c:
            tenants = [r[0] for r in c.execute("SELECT DISTINCT tenant_id FROM records WHERE kind='order'")]
        for tenant in tenants:
            if stop.is_set(): return
            try:
                capture_forecasts(tenant)
            except Exception:
                log.exception('Forecast history capture failed')
        if stop.wait(3600): return
