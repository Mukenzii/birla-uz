"""Scheduled Telegram reports and market alerts, in Asia/Tashkent time.

A reporter thread ticks every 30 seconds. Each report has a time window and is sent once
(telegram_sent keys), only to users who left that kind switched on. Sales reports wait for a
Uzum sync that finished after the period ended, so they never show a half-synced hour.

Money: revenue is price × units not cancelled; payout is revenue minus Uzum commission and
logistics; profit also subtracts the cost the user entered, and is shown only when every
sold SKU has a cost. Market alerts use public uzum.uz observations and stay silent until
there are two observations far enough apart to measure sales.
"""
import json
import html
import re
import logging
import os
from collections import defaultdict
from datetime import datetime, time as dtime, timedelta

from .analytics import TZ, today
from .db import db
from . import telegram_bot as tg
from . import notification_locale as nl

log = logging.getLogger("uvicorn.error")
TICK = 30
TOP = 3
RIVAL_DAYS_LEFT = 3       # rival stock that runs out within this many days
HIT_MIN_DAYS = 3          # a hit needs observations at least this many days apart
HIT_MIN_ORDERS = 10       # and at least this many new orders in between
money, esc, short, num = tg.money, tg.esc, tg.short, tg.num


# ------------------------------------------------------------------ data
def order_lines(tenant, first, last):
    with db() as c:
        return [json.loads(r[0]) for r in c.execute(
            "SELECT payload FROM records WHERE tenant_id=? AND kind='order' AND day BETWEEN ? AND ?",
            (tenant, first.isoformat(), last.isoformat()))]


def cost_lookup(tenant):
    """order line -> cost per unit, or None when the user has not entered one."""
    from .birla_ops import resolver
    with db() as c:
        costs = {r["sku"]: r["cost"] for r in c.execute("SELECT sku,cost FROM costs WHERE tenant_id=?", (tenant,))}
        products = [json.loads(r[0]) for r in c.execute("SELECT payload FROM records WHERE tenant_id=? AND kind='product'", (tenant,))]
    resolve = resolver(products)
    return lambda o: costs.get(resolve(o), costs.get(o.get("sku")))


def totals(lines, cost_of):
    t = {"orders": set(), "units": 0, "revenue": 0, "payout": 0, "profit": 0, "no_cost": set(),
         "cancelled": set(), "cancelled_sum": 0, "by_product": defaultdict(lambda: [0, 0])}
    for o in lines:
        qty, cancel, price = num(o.get("ordered")), num(o.get("cancelled")), num(o.get("price"))
        units = max(0, qty - cancel)
        oid = o.get("order_id") or o.get("id")
        if cancel:
            t["cancelled"].add(oid)
            t["cancelled_sum"] += price * cancel
        if not units:
            continue
        gross = price * units
        pay = gross - num(o.get("commission")) - num(o.get("logistics"))
        t["orders"].add(oid)
        t["units"] += units
        t["revenue"] += gross
        t["payout"] += pay
        cost = cost_of(o)
        if cost is None:
            t["no_cost"].add(o.get("sku"))
        else:
            t["profit"] += pay - cost * units
        row = t["by_product"][o.get("title") or o.get("sku")]
        row[0] += units
        row[1] += gross
    return t


def block(t):
    if not t["units"] and not t["cancelled"]:
        return ["Заказов не было."]
    out = [f"🛍 Товаров: <b>{money(t['units'])}</b> · заказов: {money(len(t['orders']))}",
           f"💵 Выручка: <b>{money(t['revenue'])} сум</b>",
           f"💰 К выплате: {money(t['payout'])} сум"]
    if t["units"] and not t["no_cost"]:
        out.append(f"💎 Прибыль: <b>{money(t['profit'])} сум</b>")
        out.append(f"📈 Маржа: {t['profit'] / t['revenue'] * 100:.1f}%" if t["revenue"] else "📈 Маржа: —")
    elif t["units"]:
        out.append(f"💎 Прибыль: укажите себестоимость ({len(t['no_cost'])} SKU)")
    if t["cancelled"]:
        out.append(f"❌ Отменено: {money(len(t['cancelled']))} ({money(t['cancelled_sum'])} сум)")
    return out


def top(t, n=TOP, title="🔥 Лидеры"):
    rows = sorted(t["by_product"].items(), key=lambda x: -x[1][1])[:n]
    if not rows:
        return []
    return [f"\n{title}:"] + [f"{i}. {esc(short(name, 50))} — {money(u)} шт. · {money(s)} сум" for i, (name, (u, s)) in enumerate(rows, 1)]


def app_link(page):
    base = os.getenv("BIRLA_PUBLIC_URL", "").rstrip("/")
    return f"\n\n<a href=\"{esc(base)}/{page}\">Открыть в Birla</a>" if base.startswith("https://") else ""


def day_label(d):
    return d.strftime("%d.%m.%Y")


# ------------------------------------------------------------------ reports
def hourly_block(t):
    """Short, scannable summary; unavailable margins never look like zero profit."""
    out = [f"🛍 Товаров: <b>{money(t['units'])}</b>",
           f"💵 Выручка: <b>{money(t['revenue'])} сум</b>",
           f"💰 К выплате: <b>{money(t['payout'])} сум</b>"]
    if t['no_cost']:
        out += ["💎 Прибыль: <b>—</b>", "📈 Маржа: <b>—</b>",
                f"Нет себестоимости у {len(t['no_cost'])} SKU."]
    else:
        out.append(f"💎 Оценка прибыли: <b>{money(t['profit'])} сум</b>")
        margin = f"{t['profit'] / t['revenue'] * 100:.1f}%" if t['revenue'] else "—"
        out.append(f"📈 Маржа: <b>{margin}</b>")
    if t['cancelled']:
        out.append(f"❌ Отменено: <b>{money(len(t['cancelled']))}</b> ({money(t['cancelled_sum'])} сум)")
    return out


def hourly_text(tenant, day, hour):
    """The completed hour, then day-to-date. Silent when nothing happened."""
    lines = order_lines(tenant, day, day)
    cost_of = cost_lookup(tenant)
    hour_t = totals([o for o in lines if o.get("hour") == hour], cost_of)
    if not hour_t["units"] and not hour_t["cancelled"]:
        return None
    day_t = totals([o for o in lines if isinstance(o.get("hour"), int) and o["hour"] <= hour], cost_of)
    end = f"{(hour + 1) % 24:02d}:00"
    with db() as c:
        shops = list(tg.store_names(c, tenant).values())
    scope = shops[0] if len(shops) == 1 else "Все магазины"
    out = ["⚡️ <b>ЧАСОВОЙ ОТЧЁТ</b>", f"🏬 {esc(scope)}", "",
           f"🕐 <b>{hour:02d}:00–{end}</b>", ""] + hourly_block(hour_t)
    out += ["", f"📅 <b>С начала дня</b> · 00:00–{end}", ""] + hourly_block(day_t)
    return "\n".join(out)


def morning_text(tenant, day):
    t = totals([o for o in order_lines(tenant, day, day) if isinstance(o.get("hour"), int) and o["hour"] < 8], cost_lookup(tenant))
    return "\n".join(["🌅 <b>Утренний отчёт</b>", "🕐 00:00–08:00", ""] + block(t) + top(t))


def daily_text(tenant, day):
    cost_of = cost_lookup(tenant)
    t = totals(order_lines(tenant, day, day), cost_of)
    issued = [o for o in order_lines(tenant, day - timedelta(days=60), day) if o.get("issued") == day.isoformat() and num(o.get("sold"))]
    issued_rev = sum(num(o.get("sold")) * num(o.get("price")) for o in issued)
    issued_pay = issued_rev - sum(num(o.get("commission")) + num(o.get("logistics")) for o in issued)
    with db() as c:
        spent = defaultdict(int)
        for (payload,) in c.execute("SELECT payload FROM records WHERE tenant_id=? AND kind='expense' AND day=?", (tenant, day.isoformat())):
            e = json.loads(payload)
            spent[e.get("category") or "Прочее"] += num(e.get("amount"))
    out = [f"📊 <b>Итоги дня — {day_label(day)}</b>", "", "📥 <b>Принято</b>"] + block(t)
    out += ["", "📤 <b>Выдано покупателям</b>"]
    out += ([f"🛍 Заказов: {money(len({o.get('order_id') for o in issued}))} · товаров: {money(sum(num(o.get('sold')) for o in issued))}",
             f"💵 Выручка: {money(issued_rev)} сум", f"💰 К выплате: {money(issued_pay)} сум"] if issued else ["Выдач не было."])
    spent = {k: v for k, v in spent.items() if v}
    if spent:
        out += ["", f"💸 <b>Расходы: {money(sum(spent.values()))} сум</b>"]
        out += [f"🔻 {esc(k)}: {money(v)} сум" for k, v in sorted(spent.items(), key=lambda x: -x[1])]
    out += top(t)
    return "\n".join(out) + app_link("analytics")


def plan_text(tenant):
    from .birla_ops import actions_data
    actions = actions_data(tenant)["actions"]
    if not actions:
        return "🗒 <b>План на день</b>\n\n✅ Срочных задач нет."
    mark = {"danger": "Срочно", "warning": "Важно", "neutral": ""}
    out = ["🗒 <b>План на день</b>", ""]
    for i, a in enumerate(actions, 1):
        out.append(f"{i}. {mark.get(a['tone'], '•')} <b>{esc(a['title'])}</b> — {esc(a.get('value') or '')}")
        for item in (a.get("items") or [])[:TOP]:
            out.append(f"   · {esc(short(item, 60))}")
    return "\n".join(out) + app_link("overview")


def evening_text(tenant, day):
    from .birla_ops import actions_data
    t = totals(order_lines(tenant, day, day), cost_lookup(tenant))
    actions = actions_data(tenant)["actions"]
    out = [f"🌙 <b>Итоги дня — {day_label(day)}</b>", ""] + block(t) + top(t)
    if actions:
        out += ["", f"🗒 <b>На завтра: {len(actions)}</b>"] + [f"{i}. {esc(a['title'])} — {esc(a.get('value') or '')}"
                                                            for i, a in enumerate(actions[:TOP], 1)]
    return "\n".join(out)


def weekly_text(tenant, end=None):
    end = end or today()
    cost_of = cost_lookup(tenant)
    lines = order_lines(tenant, end - timedelta(days=13), end)
    cur = totals([o for o in lines if o["day"] >= (end - timedelta(days=6)).isoformat()], cost_of)
    prev = totals([o for o in lines if o["day"] < (end - timedelta(days=6)).isoformat()], cost_of)
    out = [f"📅 <b>Итоги недели</b> · {(end - timedelta(days=6)).strftime('%d.%m')}–{end.strftime('%d.%m')}", ""] + block(cur)
    if prev["revenue"]:
        change = (cur["revenue"] - prev["revenue"]) / prev["revenue"] * 100
        out.append(f"{'📈' if change >= 0 else '📉'} К прошлой неделе: {change:+.0f}% ({money(prev['revenue'])} сум)")
    out += top(cur, 5, "🏆 Топ недели")
    return "\n".join(out) + app_link("analytics")


# ------------------------------------------------------------------ market alerts (public uzum.uz data)
def my_public(tenant):
    """My products as they appear on uzum.uz: id -> public row, plus my shop slugs."""
    with db() as c:
        ids = {str(json.loads(r[0]).get("product_id")) for r in c.execute(
            "SELECT payload FROM records WHERE tenant_id=? AND kind='product'", (tenant,))} - {"None", ""}
        if not ids:
            return {}, set()
        marks = ",".join("?" * len(ids))
        rows = {r["id"]: dict(r) for r in c.execute(
            f"SELECT id,title,shop_slug,min_price,category_path FROM pub_products WHERE id IN ({marks})", tuple(ids))}
    return rows, {r["shop_slug"] for r in rows.values() if r["shop_slug"]}


def velocity(ids):
    """id -> (available now, sold per day, orders gained, days) from the first and last public observation."""
    ids = list(ids)
    obs = defaultdict(list)
    with db() as c:
        for i in range(0, len(ids), 500):
            part = ids[i:i + 500]
            for r in c.execute(f"SELECT product_id,observed_at,available,orders_counter FROM pub_product_obs WHERE product_id IN ({','.join('?' * len(part))})", part):
                obs[r[0]].append((r[1], r[2], r[3]))
    out = {}
    for pid, rows in obs.items():
        rows.sort()
        (t0, a0, o0), (t1, a1, o1) = rows[0], rows[-1]
        try:
            days = (datetime.fromisoformat(t1) - datetime.fromisoformat(t0)).total_seconds() / 86400
        except ValueError:
            continue
        if days < 1:
            continue
        gained = max(0, num(o1) - num(o0)) if o0 is not None and o1 is not None else 0
        sold = max(0, num(a0) - num(a1)) if a0 is not None and a1 is not None else 0
        out[pid] = (a1, max(sold, gained) / days, gained, days)
    return out


def rivals_text(tenant):
    from .birla_market import rivals_data
    mine, _ = my_public(tenant)
    pairs = []
    for pid, me in mine.items():
        try:
            for r in rivals_data(pid, limit=5)["rivals"]:
                pairs.append((str(r["id"]), r, me))
        except Exception:
            continue
    speed = velocity({rid for rid, _, _ in pairs})
    found, seen = [], set()
    for rid, r, me in pairs:
        if rid in seen or rid not in speed:
            continue
        left, per_day, _, _ = speed[rid]
        if not left or per_day <= 0 or left / per_day > RIVAL_DAYS_LEFT:
            continue
        seen.add(rid)
        found.append((rid, r, me, left, per_day))
    week = today().strftime("%G-%V")
    due = set(tg.fresh(tenant, [f"rival:{rid}:{week}" for rid, *_ in found]))
    found = [x for x in found if f"rival:{x[0]}:{week}" in due][:5]
    if not found:
        return None
    out = ["🎯 <b>У конкурентов заканчивается товар</b>"]
    for i, (rid, r, me, left, per_day) in enumerate(found, 1):
        days = left / per_day
        out += [f"\n{i}. {esc(short(r.get('title'), 60))}",
                f"   {esc(r.get('shop') or r.get('shop_slug') or '')} · {money(r.get('price'))} сум",
                f"   ⏳ Осталось {money(left)} шт., продаёт ~{per_day:.1f} в день → {'сегодня' if days < 1 else f'через ~{days:.0f} дн.'}",
                f"   Ваш аналог: {esc(short(me['title'], 50))} — {money(me['min_price'])} сум"]
    return "\n".join(out)


def hits_text(tenant):
    mine, shops = my_public(tenant)
    paths = {m["category_path"] for m in mine.values() if m["category_path"]}
    if not paths:
        return None
    with db() as c:
        marks = ",".join("?" * len(paths))
        rows = {r["id"]: dict(r) for r in c.execute(
            f"SELECT id,title,shop_slug,shop_title,min_price,category FROM pub_products WHERE status='ok' AND category_path IN ({marks})",
            tuple(paths)) if r["shop_slug"] not in shops}
    speed = velocity(rows)
    found = [(pid, gained, days) for pid, (_, _, gained, days) in speed.items() if days >= HIT_MIN_DAYS and gained >= HIT_MIN_ORDERS]
    found.sort(key=lambda x: -x[1] / x[2])
    week = today().strftime("%G-%V")
    due = set(tg.fresh(tenant, [f"hit:{pid}:{week}" for pid, _, _ in found[:10]]))
    found = [x for x in found[:10] if f"hit:{x[0]}:{week}" in due][:TOP]
    if not found:
        return None
    out = ["🔥 <b>Хиты в ваших категориях</b>"]
    for i, (pid, gained, days) in enumerate(found, 1):
        p = rows[pid]
        out += [f"\n{i}. {esc(short(p['title'], 60))}",
                f"   {esc(p.get('shop_title') or p['shop_slug'] or '')} · {money(p['min_price'])} сум · +{money(gained)} заказов за {days:.0f} дн.",
                f"   https://uzum.uz/ru/product/{esc(pid)}"]
    return "\n".join(out)


# ------------------------------------------------------------------ schedule
def last_sync(tenant):
    with db() as c:
        value = c.execute("SELECT MAX(last_success) FROM connections WHERE tenant_id=?", (tenant,)).fetchone()[0]
    try:
        return datetime.fromisoformat(value) if value else None
    except ValueError:
        return None


def at(day, h, m=0):
    return datetime.combine(day, dtime(h, m), TZ)


def forget(tenant, key):
    with db() as c:
        c.execute("DELETE FROM telegram_sent WHERE tenant_id=? AND key=?", (tenant, key))


def photo_caption(text):
    """Keep the formatted report in one photo caption (Telegram's 1024-unit limit)."""
    def plain(value):
        return html.unescape(re.sub(r"<[^>]+>", "", value))
    def fits(value):
        return len(plain(value).encode("utf-16-le")) // 2 <= 1024
    if fits(text):
        return text
    # Rankings already appear in the image; preserve the financial summary first.
    for marker in ("\n🔥", "\n🏆", "\n🗒", "\n\n<a href="):
        text = text.split(marker, 1)[0]
    if fits(text):
        return text
    # Rare, unusually long expense/shop descriptions: never send broken HTML,
    # split the report into messages, or exceed Telegram's caption limit.
    value = plain(text).encode("utf-16-le")[:2046].decode("utf-16-le", errors="ignore")
    return html.escape(value.rstrip() + "…")


def deliver(tenant, chat, key, text, silent=False, image_build=None):
    """A report is one message: photo + formatted caption, or text for non-sales alerts."""
    part_key = f"{key}:photo" if image_build else f"{key}:text"
    if not tg.fresh(tenant, [part_key]):
        return
    try:
        if image_build:
            lang = (tg.chat_prefs(chat) or {}).get("language", "ru")
            context = nl.language.set(lang)
            try:
                image = image_build()
            finally:
                nl.language.reset(context)
            ok = tg.send_photo(chat, image, silent=silent, caption=photo_caption(nl.message(text, lang)))
        else:
            ok = tg.send(chat, text, silent=silent)
        if not ok:
            raise RuntimeError("Report delivery failed")
    except Exception:
        forget(tenant, part_key)
        raise


def image_builder(tenant, kind, day, hour=None):
    # Render at most once per tick for all recipients; not retained across tenants.
    images = {}
    def build():
        lang = nl.language.get()
        if lang not in images:
            from .report_image import build as render
            images[lang] = render(tenant, kind, day, hour)
        return images[lang]
    return build


def send_once(tenant, kind, key, build, night_report=False, report_at=None, image_build=None):
    """Hourly delivery is per-chat, with one photo-caption message per period."""
    with db() as c:
        if c.execute("SELECT 1 FROM telegram_sent WHERE tenant_id=? AND key=?", (tenant, key)).fetchone():
            return  # an older backend already broadcast this hour
    text = None
    for chat, prefs in tg.recipients(tenant, kind, delivery=True):
        quiet = prefs["quiet"] and tg.quiet_at(prefs)
        if kind == "hourly" and prefs["quiet"] and (quiet or tg.quiet_at(prefs, report_at)):
            continue
        chat_key = f"{key}:{chat}"
        if not tg.fresh(tenant, [chat_key]):
            continue
        try:
            if text is None:
                text = build()
            if text:
                deliver(tenant, chat, chat_key, text, silent=quiet, image_build=image_build)
        except Exception:
            forget(tenant, chat_key)
            log.exception("Hourly report delivery failed")


def due(tenant, now):
    d = now.date()
    synced = last_sync(tenant)
    # Hourly: the last full hour, once a sync finished after it ended.
    end = now.replace(minute=0, second=0, microsecond=0)
    start = end - timedelta(hours=1)
    if now.minute >= 5 and synced and synced >= end:
        send_once(tenant, "hourly", f"hourly:{start:%Y-%m-%dT%H}", lambda: hourly_text(tenant, start.date(), start.hour),
                  night_report=tg.night(start.hour), report_at=start,
                  image_build=image_builder(tenant, "hourly", start.date(), start.hour))
    builders = {
        "morning": lambda: morning_text(tenant, d),
        "daily": lambda: daily_text(tenant, d - timedelta(days=1)),
        "plan": lambda: plan_text(tenant),
        "evening": lambda: evening_text(tenant, d),
        "weekly": lambda: weekly_text(tenant, d),
        "rivals": lambda: rivals_text(tenant),
        "hits": lambda: hits_text(tenant),
    }
    # Each chat has its own due time and delivery key. Changing one person's
    # schedule never sends the report to another chat or duplicates today's copy.
    cache = {}
    image_builders = {kind: image_builder(tenant, kind, d - timedelta(days=1) if kind == "daily" else d)
                      for kind in ("morning", "daily", "evening", "weekly")}
    from .features import notification_enabled
    for kind, build in builders.items():
        if not notification_enabled(kind): continue
        # Respect reports already broadcast by the old global scheduler today.
        legacy_key = (f"daily:{d - timedelta(days=1)}" if kind == "daily" else
                      f"weekly:{d:%G-%V}" if kind == "weekly" and d.weekday() == 6 else f"{kind}:{d}")
        with db() as c:
            if c.execute("SELECT 1 FROM telegram_sent WHERE tenant_id=? AND key=?", (tenant, legacy_key)).fetchone():
                continue
        for chat, prefs in tg.recipients(tenant, kind, delivery=True):
            schedule = prefs["schedules"][kind]
            h, m = map(int, schedule["time"].split(":"))
            target = at(d, h, m)
            if d.weekday() not in schedule["days"] or not target <= now < min(target + timedelta(hours=3), at(d + timedelta(days=1), 0)):
                continue
            # Yesterday must be fully imported; a morning snapshot waits for
            # a refresh after the user's chosen time.
            if kind == "daily" and (not synced or synced < at(d, 0)):
                continue
            if kind == "morning" and (not synced or synced < target):
                continue
            key = f"report:{chat}:{kind}:{d}"
            if not tg.fresh(tenant, [key]):
                continue
            try:
                if kind not in cache:
                    cache[kind] = build()
                text = cache[kind]
                if text:
                    deliver(tenant, chat, key, text, silent=prefs["quiet"] and tg.quiet_at(prefs, now),
                            image_build=image_builders.get(kind))
            except Exception:
                # A failed build/send must not permanently consume this chat's slot.
                with db() as c:
                    c.execute("DELETE FROM telegram_sent WHERE tenant_id=? AND key=?", (tenant, key))
                log.exception("Scheduled report failed for %s", kind)


def tick(now=None):
    now = now or datetime.now(TZ)
    with db() as c:
        tenants = [r[0] for r in c.execute("SELECT DISTINCT tenant_id FROM telegram_links")]
    for tenant in tenants:
        try:
            due(tenant, now)
        except Exception:
            log.exception("Telegram report failed")


def reporter(stop):
    while not stop.wait(TICK):
        if tg.token():
            tick()
