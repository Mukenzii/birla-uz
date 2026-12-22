import json, os, sqlite3, time
from pathlib import Path
from contextlib import contextmanager

ROOT = Path(__file__).resolve().parents[1]


def load_env(path):
    """Read KEY=value lines from the project's .env (git-ignored). Variables already set in the environment win."""
    try:
        lines = Path(path).read_text().splitlines()
    except OSError:
        return
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip().removeprefix("export ").strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        if key and value:
            os.environ.setdefault(key, value)


load_env(ROOT / ".env")
for _name, _value in list(os.environ.items()):      # settings from before the rename: FALAQ_X still works as BIRLA_X
    if _name.startswith("FALAQ_"):
        os.environ.setdefault("BIRLA_" + _name[6:], _value)
DATA = Path(os.getenv("BIRLA_DATA_DIR", str(ROOT / "data")))
DATA.mkdir(parents=True, exist_ok=True, mode=0o700)
DB = DATA / "analytics.sqlite3"

@contextmanager
def db():
    c = sqlite3.connect(DB, timeout=30)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")
    try:
        yield c
        c.commit()
    except Exception:
        c.rollback()
        raise
    finally:
        c.close()

def init():
    with db() as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.executescript("""
CREATE TABLE IF NOT EXISTS storefront_reports(
 id TEXT PRIMARY KEY, visitor TEXT NOT NULL, slug TEXT NOT NULL, created REAL NOT NULL,
 facts TEXT NOT NULL, plan_key TEXT NOT NULL, UNIQUE(visitor,slug));
CREATE INDEX IF NOT EXISTS storefront_expiry ON storefront_reports(created);
CREATE TABLE IF NOT EXISTS storefront_plans(
 key TEXT PRIMARY KEY, created REAL NOT NULL, plan TEXT);
CREATE INDEX IF NOT EXISTS storefront_plan_time ON storefront_plans(created);
CREATE TABLE IF NOT EXISTS storefront_requests(source TEXT NOT NULL, at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tenants(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS members(tenant_id TEXT REFERENCES tenants(id),user_id TEXT REFERENCES users(id),role TEXT NOT NULL,PRIMARY KEY(tenant_id,user_id));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id),tenant_id TEXT REFERENCES tenants(id),expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS referral_codes(
 user_id TEXT PRIMARY KEY REFERENCES users(id),code TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS referrals(
 user_id TEXT PRIMARY KEY REFERENCES users(id),referrer_id TEXT NOT NULL REFERENCES users(id),
 registered_at TEXT NOT NULL,CHECK(user_id<>referrer_id));
CREATE INDEX IF NOT EXISTS referred_by ON referrals(referrer_id);
CREATE TABLE IF NOT EXISTS subscription_trials(
 user_id TEXT PRIMARY KEY REFERENCES users(id),started_at REAL NOT NULL,valid_until REAL NOT NULL);
CREATE TABLE IF NOT EXISTS subscription_grants(
 user_id TEXT PRIMARY KEY REFERENCES users(id),granted_by TEXT NOT NULL REFERENCES users(id),
 plan TEXT NOT NULL CHECK(plan IN ('standard','business')),valid_from REAL NOT NULL,valid_until REAL NOT NULL,
 CHECK(valid_until>valid_from));
CREATE TABLE IF NOT EXISTS subscription_orders(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),tenant_id TEXT NOT NULL REFERENCES tenants(id),
 referrer_id TEXT REFERENCES users(id),plan TEXT NOT NULL,extra INTEGER NOT NULL DEFAULT 0,
 currency TEXT NOT NULL DEFAULT 'UZS',list_price INTEGER NOT NULL,discount INTEGER NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0 AND amount=list_price-discount),
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','paid','cancelled')),
 created_at REAL NOT NULL,paid_at REAL,valid_from REAL,valid_until REAL,
 payment_ref TEXT UNIQUE,reviewed_by TEXT REFERENCES users(id));
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_subscription ON subscription_orders(user_id) WHERE state='pending';
CREATE INDEX IF NOT EXISTS orders_by_user ON subscription_orders(user_id,state,valid_until);
CREATE INDEX IF NOT EXISTS orders_by_referrer ON subscription_orders(referrer_id,state);
CREATE VIEW IF NOT EXISTS subscription_periods AS
 SELECT user_id,plan,valid_from,valid_until FROM subscription_orders WHERE state='paid'
 UNION ALL SELECT user_id,plan,valid_from,valid_until FROM subscription_grants
 UNION ALL SELECT user_id,'trial',started_at,valid_until FROM subscription_trials;
CREATE TABLE IF NOT EXISTS subscription_changes(
 id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), actor_id TEXT NOT NULL REFERENCES users(id),
 action TEXT NOT NULL CHECK(action IN ('assign','change','extend','cancel')), changed_at REAL NOT NULL,
 valid_from REAL NOT NULL, plan TEXT CHECK(plan IN ('trial','standard','business')), valid_until REAL,
 CHECK((action='cancel' AND plan IS NULL AND valid_until IS NULL) OR
       (action!='cancel' AND plan IS NOT NULL AND valid_until IS NOT NULL AND valid_until>valid_from)));
CREATE INDEX IF NOT EXISTS changes_by_user ON subscription_changes(user_id,id);
CREATE TABLE IF NOT EXISTS referral_rewards(
 buyer_id TEXT PRIMARY KEY REFERENCES users(id),owner_id TEXT NOT NULL REFERENCES users(id),
 earned_order TEXT NOT NULL UNIQUE REFERENCES subscription_orders(id),
 redeemed_order TEXT UNIQUE REFERENCES subscription_orders(id),CHECK(buyer_id<>owner_id));
CREATE INDEX IF NOT EXISTS rewards_by_owner ON referral_rewards(owner_id,redeemed_order);
CREATE TABLE IF NOT EXISTS subscription_notices(
 order_id TEXT NOT NULL REFERENCES subscription_orders(id),chat_id INTEGER NOT NULL,
 sent INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,next_try REAL NOT NULL DEFAULT 0,
 PRIMARY KEY(order_id,chat_id));
CREATE TABLE IF NOT EXISTS trial_expiry_notices(
 user_id TEXT NOT NULL REFERENCES users(id),valid_from REAL NOT NULL,
 sent INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,next_try REAL NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,valid_from));
CREATE TABLE IF NOT EXISTS uzum_news(
 id TEXT PRIMARY KEY, tenant_id TEXT REFERENCES tenants(id) ON DELETE CASCADE,
 topic TEXT NOT NULL, source TEXT NOT NULL, content TEXT NOT NULL,
 published_at TEXT, updated_at TEXT NOT NULL, revision INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS news_scope ON uzum_news(tenant_id,published_at);
CREATE TABLE IF NOT EXISTS news_watch(
 source TEXT PRIMARY KEY, snapshot TEXT NOT NULL DEFAULT '', checked TEXT,
 failed INTEGER NOT NULL DEFAULT 0, due REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS news_changes(
 id TEXT PRIMARY KEY, source TEXT NOT NULL, evidence TEXT NOT NULL,
 detected TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', due REAL NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS news_pending ON news_changes(state,due);
CREATE TABLE IF NOT EXISTS attempts(ip TEXT,at REAL);
CREATE TABLE IF NOT EXISTS marketplace_connections(tenant_id TEXT NOT NULL REFERENCES tenants(id),market TEXT NOT NULL,id TEXT NOT NULL UNIQUE,name TEXT NOT NULL,secret TEXT NOT NULL,PRIMARY KEY(tenant_id,market));
CREATE TABLE IF NOT EXISTS uzum_listing_progress(tenant_id TEXT NOT NULL,draft_id TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(tenant_id,draft_id));
CREATE TABLE IF NOT EXISTS listing_drafts(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES tenants(id),market TEXT NOT NULL,payload TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'draft',revision INTEGER NOT NULL DEFAULT 1,updated REAL NOT NULL,message TEXT NOT NULL DEFAULT '',external_id TEXT NOT NULL DEFAULT '',task_id TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS listing_drafts_scope ON listing_drafts(tenant_id,updated);
CREATE TABLE IF NOT EXISTS connections(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES tenants(id),name TEXT NOT NULL,secret TEXT NOT NULL,state TEXT DEFAULT 'pending',last_success TEXT,error TEXT,next_run REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS stores(id TEXT,tenant_id TEXT NOT NULL,connection_id TEXT REFERENCES connections(id),name TEXT NOT NULL,PRIMARY KEY(tenant_id,id));
CREATE TABLE IF NOT EXISTS records(tenant_id TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,store_id TEXT NOT NULL,day TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(tenant_id,kind,id));
CREATE INDEX IF NOT EXISTS records_scope ON records(tenant_id,kind,day,store_id);
CREATE TABLE IF NOT EXISTS costs(tenant_id TEXT,sku TEXT,cost INTEGER NOT NULL,PRIMARY KEY(tenant_id,sku));
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,connection_id TEXT,state TEXT NOT NULL,started_at TEXT NOT NULL,finished_at TEXT,message TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_job ON jobs(connection_id) WHERE state='running';
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,tenant_id TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY,at TEXT NOT NULL,contact TEXT NOT NULL,shop TEXT,shops TEXT,platforms TEXT);
CREATE TABLE IF NOT EXISTS invites(token TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL,expires REAL NOT NULL,used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS reviews(id TEXT,tenant_id TEXT,rating INTEGER,product TEXT,text TEXT,draft TEXT DEFAULT '',state TEXT DEFAULT 'new',PRIMARY KEY(tenant_id,id));
CREATE TABLE IF NOT EXISTS birla_claims(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,sku TEXT NOT NULL,store_id TEXT NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(tenant_id,sku));
CREATE TABLE IF NOT EXISTS birla_workspace(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,kind TEXT NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,actor TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS birla_workspace_tenant_kind ON birla_workspace(tenant_id,kind);
CREATE TABLE IF NOT EXISTS birla_cost_history(id INTEGER PRIMARY KEY,tenant_id TEXT NOT NULL,sku TEXT NOT NULL,before_cost INTEGER,after_cost INTEGER NOT NULL,at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS birla_cost_insert AFTER INSERT ON costs BEGIN
INSERT INTO birla_cost_history(tenant_id,sku,before_cost,after_cost,at) VALUES(NEW.tenant_id,NEW.sku,NULL,NEW.cost,strftime('%Y-%m-%dT%H:%M:%SZ','now')); END;
CREATE TRIGGER IF NOT EXISTS birla_cost_update AFTER UPDATE OF cost ON costs WHEN OLD.cost<>NEW.cost BEGIN
INSERT INTO birla_cost_history(tenant_id,sku,before_cost,after_cost,at) VALUES(NEW.tenant_id,NEW.sku,OLD.cost,NEW.cost,strftime('%Y-%m-%dT%H:%M:%SZ','now')); END;
CREATE TABLE IF NOT EXISTS uzum_employee(tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),secret TEXT NOT NULL,phone TEXT NOT NULL,shops TEXT NOT NULL,selected TEXT NOT NULL DEFAULT '[]',enabled INTEGER NOT NULL DEFAULT 0,since REAL NOT NULL DEFAULT 0,ratings TEXT NOT NULL DEFAULT '[4,5]',language TEXT NOT NULL DEFAULT 'ru',error TEXT NOT NULL DEFAULT '',checked REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS uzum_review_queue(tenant_id TEXT NOT NULL REFERENCES tenants(id),id TEXT NOT NULL,shop TEXT NOT NULL,product TEXT NOT NULL,rating INTEGER NOT NULL,body TEXT NOT NULL,created REAL NOT NULL,state TEXT NOT NULL DEFAULT 'pending',answer TEXT NOT NULL DEFAULT '',message TEXT NOT NULL DEFAULT '',updated REAL NOT NULL,PRIMARY KEY(tenant_id,id));
CREATE TABLE IF NOT EXISTS review_telegram_events(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES tenants(id),review_id TEXT NOT NULL,chat_id INTEGER NOT NULL,version TEXT NOT NULL,payload TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,next_try REAL NOT NULL DEFAULT 0,created REAL NOT NULL,UNIQUE(tenant_id,review_id,chat_id,version));
CREATE TABLE IF NOT EXISTS review_telegram_drafts(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES review_telegram_events(id),chat_id INTEGER NOT NULL,prompt_id INTEGER,answer TEXT NOT NULL DEFAULT '',state TEXT NOT NULL DEFAULT 'writing',expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS birla_review_settings(tenant_id TEXT PRIMARY KEY,payload TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telegram_links(tenant_id TEXT NOT NULL,user_id TEXT NOT NULL,chat_id INTEGER NOT NULL,chat_name TEXT,linked_at TEXT NOT NULL,orders INTEGER NOT NULL DEFAULT 1,statuses INTEGER NOT NULL DEFAULT 1,stock INTEGER NOT NULL DEFAULT 1,sync INTEGER NOT NULL DEFAULT 1,settings TEXT,PRIMARY KEY(tenant_id,user_id,chat_id));
CREATE TABLE IF NOT EXISTS telegram_codes(code TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,user_id TEXT NOT NULL,expires REAL NOT NULL);
-- Phone numbers confirmed by sharing the Telegram contact (contact.user_id == sender id).
CREATE TABLE IF NOT EXISTS telegram_accounts(phone TEXT PRIMARY KEY,tg_user_id INTEGER UNIQUE NOT NULL,chat_id INTEGER NOT NULL,name TEXT,verified_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telegram_sent(tenant_id TEXT NOT NULL,key TEXT NOT NULL,at REAL NOT NULL,PRIMARY KEY(tenant_id,key));
CREATE TABLE IF NOT EXISTS birla_own_shops(tenant_id TEXT NOT NULL,seller_slug TEXT NOT NULL,slug TEXT NOT NULL,mine INTEGER NOT NULL,PRIMARY KEY(tenant_id,seller_slug,slug));
CREATE TABLE IF NOT EXISTS birla_dim_history(id INTEGER PRIMARY KEY,tenant_id TEXT NOT NULL,sku TEXT NOT NULL,title TEXT,field TEXT NOT NULL,before TEXT,after TEXT,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS birla_forecast_history(tenant_id TEXT NOT NULL,store TEXT NOT NULL,day TEXT NOT NULL,generated_at TEXT NOT NULL,amount INTEGER NOT NULL,units INTEGER NOT NULL,low INTEGER NOT NULL,high INTEGER NOT NULL,store_ids TEXT NOT NULL,PRIMARY KEY(tenant_id,store,day));
CREATE TABLE IF NOT EXISTS birla_ai_advice(tenant_id TEXT NOT NULL,store TEXT NOT NULL,at REAL NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(tenant_id,store));
CREATE INDEX IF NOT EXISTS birla_dim_history_tenant ON birla_dim_history(tenant_id,at);
CREATE TABLE IF NOT EXISTS watches(tenant_id TEXT,product_id TEXT,PRIMARY KEY(tenant_id,product_id));
-- Shared public-market dataset: observations of public Uzum pages only. Never tenant data.
CREATE TABLE IF NOT EXISTS pub_state(key TEXT PRIMARY KEY,value TEXT);
CREATE TABLE IF NOT EXISTS pub_sitemaps(url TEXT PRIMARY KEY,kind TEXT NOT NULL,status TEXT NOT NULL,found INTEGER,fetched_at TEXT,error TEXT);
CREATE TABLE IF NOT EXISTS pub_targets(kind TEXT NOT NULL,entity_id TEXT NOT NULL,url TEXT NOT NULL,priority INTEGER NOT NULL DEFAULT 5,
  next_run REAL NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,last_error TEXT,
  last_success TEXT,discovered_at TEXT NOT NULL,source TEXT NOT NULL,PRIMARY KEY(kind,entity_id));
CREATE INDEX IF NOT EXISTS pub_targets_due ON pub_targets(kind,next_run);
CREATE INDEX IF NOT EXISTS pub_targets_status ON pub_targets(kind,status);
CREATE TABLE IF NOT EXISTS pub_shops(slug TEXT PRIMARY KEY,id INTEGER,title TEXT,rating REAL,reviews INTEGER,orders INTEGER,
  total_products INTEGER,official INTEGER,brand INTEGER,registered_at TEXT,observed_at TEXT,categories TEXT,status TEXT,
  median_price INTEGER,orders_delta INTEGER,window_days REAL,orders_per_day REAL,revenue_per_day_est INTEGER);
CREATE INDEX IF NOT EXISTS pub_shops_orders ON pub_shops(orders);
CREATE TABLE IF NOT EXISTS pub_shop_obs(slug TEXT NOT NULL,observed_at TEXT NOT NULL,rating REAL,reviews INTEGER,orders INTEGER,
  total_products INTEGER,median_price INTEGER,listed INTEGER,PRIMARY KEY(slug,observed_at));
CREATE TABLE IF NOT EXISTS pub_products(id TEXT PRIMARY KEY,title TEXT,shop_slug TEXT,shop_title TEXT,shop_id INTEGER,category_id INTEGER,
  category TEXT,category_path TEXT,rating REAL,reviews INTEGER,orders_counter INTEGER,available INTEGER,min_price INTEGER,
  max_price INTEGER,full_price INTEGER,photo TEXT,stock_type TEXT,observed_at TEXT,source TEXT,status TEXT,archived INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS pub_products_shop ON pub_products(shop_slug);
CREATE INDEX IF NOT EXISTS pub_products_category ON pub_products(category_id);
CREATE TABLE IF NOT EXISTS pub_shop_coverage(slug TEXT PRIMARY KEY,scope TEXT NOT NULL,status TEXT NOT NULL,
  expected INTEGER,loaded INTEGER NOT NULL,products INTEGER NOT NULL,pages INTEGER NOT NULL,reason TEXT,
  observed_at TEXT NOT NULL,orders_lower_bound INTEGER);
CREATE TABLE IF NOT EXISTS pub_listing_variants(shop_slug TEXT NOT NULL,variant_key TEXT NOT NULL,product_id TEXT NOT NULL,
  sku_id INTEGER,sku_group_id INTEGER,title TEXT,sell_price INTEGER,full_price INTEGER,rating REAL,reviews INTEGER,
  available INTEGER,stock_type TEXT,photo TEXT,observed_at TEXT NOT NULL,PRIMARY KEY(shop_slug,variant_key));
CREATE INDEX IF NOT EXISTS pub_listing_product ON pub_listing_variants(product_id);
CREATE TABLE IF NOT EXISTS pub_product_obs(product_id TEXT NOT NULL,observed_at TEXT NOT NULL,source TEXT NOT NULL,sell_price INTEGER,
  max_price INTEGER,full_price INTEGER,available INTEGER,rating REAL,reviews INTEGER,orders_counter INTEGER,skus TEXT,
  PRIMARY KEY(product_id,observed_at,source));
""")
        if "telegram_phone" not in {r[1] for r in c.execute("PRAGMA table_info(invites)")}:
            c.execute("ALTER TABLE invites ADD COLUMN telegram_phone TEXT")
        # One sign-in attempt, confirmed inside the Telegram bot. `browser` is the hash of a cookie only the browser
        # that started it holds, so the t.me link alone cannot claim the session. Short-lived: recreated if its shape changed.
        if "browser" not in {r[1] for r in c.execute("PRAGMA table_info(login_requests)")}:
            c.execute("DROP TABLE IF EXISTS login_requests")
        c.execute("""CREATE TABLE IF NOT EXISTS login_requests(nonce TEXT PRIMARY KEY,browser TEXT NOT NULL,agent TEXT,chat_id INTEGER,
                     tg_user_id INTEGER,user_id TEXT,state TEXT NOT NULL DEFAULT 'new',expires REAL NOT NULL,ip TEXT)""")
        if "invite_token" not in {r[1] for r in c.execute("PRAGMA table_info(login_requests)")}:
            c.execute("ALTER TABLE login_requests ADD COLUMN invite_token TEXT")
        if "referrer_id" not in {r[1] for r in c.execute("PRAGMA table_info(login_requests)")}:
            c.execute("ALTER TABLE login_requests ADD COLUMN referrer_id TEXT REFERENCES users(id)")
        # Telegram sign-in: users are found by phone; sessions get an id, time and device for the session list.
        if "phone" not in {r[1] for r in c.execute("PRAGMA table_info(users)")}:
            c.execute("ALTER TABLE users ADD COLUMN phone TEXT")
        c.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_phone ON users(phone) WHERE phone IS NOT NULL")
        scols = {r[1] for r in c.execute("PRAGMA table_info(sessions)")}
        for col in ("sid TEXT", "created REAL", "agent TEXT"):
            if col.split()[0] not in scols:
                c.execute(f"ALTER TABLE sessions ADD COLUMN {col}")
        c.execute("UPDATE sessions SET sid=lower(hex(randomblob(8))) WHERE sid IS NULL")
        # Telegram notification switches beyond the four original columns, as JSON {kind: bool, "quiet": bool}.
        if "telegram_notify" not in {r[1] for r in c.execute("PRAGMA table_info(uzum_employee)")}:
            c.execute("ALTER TABLE uzum_employee ADD COLUMN telegram_notify INTEGER NOT NULL DEFAULT 1")
        if "older" not in {r[1] for r in c.execute("PRAGMA table_info(uzum_employee)")}:
            # Owner opt-in: also auto-answer reviews left before automation was enabled.
            c.execute("ALTER TABLE uzum_employee ADD COLUMN older INTEGER NOT NULL DEFAULT 0")
        if "settings" not in {r[1] for r in c.execute("PRAGMA table_info(telegram_links)")}:
            c.execute("ALTER TABLE telegram_links ADD COLUMN settings TEXT")
        # One login may connect several Telegram chats (people sharing an account), each with its own switches.
        pk = [r[1] for r in sorted(c.execute("PRAGMA table_info(telegram_links)"), key=lambda r: r[5]) if r[5]]
        if pk == ["tenant_id", "user_id"]:
            c.execute("ALTER TABLE telegram_links RENAME TO telegram_links_old")
            c.execute("""CREATE TABLE telegram_links(tenant_id TEXT NOT NULL,user_id TEXT NOT NULL,chat_id INTEGER NOT NULL,
                         chat_name TEXT,linked_at TEXT NOT NULL,orders INTEGER NOT NULL DEFAULT 1,statuses INTEGER NOT NULL DEFAULT 1,
                         stock INTEGER NOT NULL DEFAULT 1,sync INTEGER NOT NULL DEFAULT 1,settings TEXT,PRIMARY KEY(tenant_id,user_id,chat_id))""")
            c.execute("""INSERT INTO telegram_links(tenant_id,user_id,chat_id,chat_name,linked_at,orders,statuses,stock,sync,settings)
                         SELECT tenant_id,user_id,chat_id,chat_name,linked_at,orders,statuses,stock,sync,settings FROM telegram_links_old""")
            c.execute("DROP TABLE telegram_links_old")
        if "check_after" not in {r[1] for r in c.execute("PRAGMA table_info(listing_drafts)")}:
            c.execute("ALTER TABLE listing_drafts ADD COLUMN check_after REAL NOT NULL DEFAULT 0")
        cols = {r[1] for r in c.execute("PRAGMA table_info(connections)")}
        if "progress" not in cols:
            c.execute("ALTER TABLE connections ADD COLUMN progress TEXT")
        # A sync that was running when the server stopped will never finish: release it so it can run again.
        c.execute("UPDATE jobs SET state='error',finished_at=started_at,message='Прервано перезапуском сервера.' "
                  "WHERE state='running'")
        c.execute("UPDATE connections SET state=CASE WHEN last_success IS NULL THEN 'pending' ELSE 'ready' END,"
                  "progress=NULL,next_run=0 WHERE state='running'")
        for table in ("pub_products", "pub_product_obs"):
            fields = {row[1] for row in c.execute(f"PRAGMA table_info({table})")}
            if "orders_lower_bound" not in fields:
                c.execute(f"ALTER TABLE {table} ADD COLUMN orders_lower_bound INTEGER")
                # Historical public counters have no evidence of exact precision.
                c.execute(f"UPDATE {table} SET orders_lower_bound=orders_counter,orders_counter=NULL")
        # Existing installations keep their data; the cooldown also survives
        # restarts and disabling/re-enabling a connection.
        columns = {row[1] for row in c.execute("PRAGMA table_info(connections)")}
        if "retry_until" not in columns:
            c.execute("ALTER TABLE connections ADD COLUMN retry_until REAL NOT NULL DEFAULT 0")
        if "last_full" not in columns:
            c.execute("ALTER TABLE connections ADD COLUMN last_full REAL NOT NULL DEFAULT 0")
        c.execute("""UPDATE connections SET state='waiting',retry_until=MAX(COALESCE(next_run,0),?),
                     error='Uzum временно ограничил частоту запросов. Синхронизация повторится автоматически после паузы.'
                     WHERE state='error' AND error LIKE 'Uzum HTTP 429.%'""", (time.time(),))
        # Orders saved before the cancel/return split: Uzum puts a cancelled line's units in amountReturns with
        # amount 0, so it was stored as a return. Not issued = cancelled, issued = returned. Idempotent.
        for rid, tenant, payload in c.execute(
                "SELECT id,tenant_id,payload FROM records WHERE kind='order' AND json_extract(payload,'$.status')='CANCELED' AND ("
                "(json_extract(payload,'$.issued') IS NULL AND json_extract(payload,'$.returned')>0) OR "
                "(json_extract(payload,'$.issued') IS NOT NULL AND json_extract(payload,'$.cancelled')>0) OR "
                "json_extract(payload,'$.ordered')<json_extract(payload,'$.cancelled')+json_extract(payload,'$.returned'))").fetchall():
            o = json.loads(payload)
            units = max(o.get("ordered") or 0, o.get("returned") or 0, o.get("cancelled") or 0)
            o["ordered"] = units
            o["cancelled"], o["returned"] = (0, units) if o.get("issued") else (units, 0)
            c.execute("UPDATE records SET payload=? WHERE tenant_id=? AND kind='order' AND id=?", (json.dumps(o), tenant, rid))
    os.chmod(DB, 0o600)
