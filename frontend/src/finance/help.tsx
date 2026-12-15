import { formatMessage } from "./i18n";
import { t as translate } from "./i18n";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, Search } from "@/icons";
import { Badge, Button, Card, Heading, Input } from "./ui/primitives";
import { ROUTES, goTo, isPageEnabled, type Page } from "./routes";
import { useSession } from "./session";
import { version } from "../../package.json";
import "./help.css";

// ---------------------------------------------------------------- shortcuts
// Alt+1…Alt+9, Alt+0 open the first ten pages from anywhere in the app (registered once at load).
const SHORTCUT_PAGES = ROUTES.filter((r) => r.nav).slice(0, 10);
const keyOf = (i: number) => String((i + 1) % 10);
function typing(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || typing(e.target)) return;
    const digit = e.code.match(/^Digit(\d)$/)?.[1];
    if (!digit) return;
    const route = SHORTCUT_PAGES[(Number(digit) + 9) % 10];
    if (!route) return;
    e.preventDefault();
    goTo(route.page);
  });
}

// ---------------------------------------------------------------- FAQ
type Faq = { q: string; a: string; group: string; page?: Page };
const FAQ: Faq[] = [
  {
    group: "Выплаты",
    q: "Как считается прогноз выплат?",
    a: "Подтверждённая часть: выручка − комиссия − логистика, срок — дата выдачи + 10 дней. Ожидаемая: открытые единицы × цена × процент выкупа × (1 − доля удержаний), срок — дата заказа + 13 дней.",
    page: "finance",
  },
  {
    group: "Выплаты",
    q: "Что такое «Доступно к выплате»?",
    a: "Часть выплаты по товарам, выданным покупателю более 10 дней назад. Остальное — «В ожидании».",
    page: "buyouts",
  },
  {
    group: "Выплаты",
    q: "Из чего состоят удержания?",
    a: "Комиссия Uzum, логистика, продвижение, хранение и прочие сборы. Выплата = выручка − удержания.",
    page: "buyouts",
  },
  {
    group: "Выкупы",
    q: "Как считается процент выкупа?",
    a: "Выкуплено ÷ (выкуплено + возвраты + отмены). Заказы в пути не учитываются.",
    page: "buyouts",
  },
  {
    group: "Выкупы",
    q: "Чем отличается «удержание» от выкупа?",
    a: "Удержание = выкуплено ÷ (выкуплено + возвраты): доля доставленных товаров, которые не вернули.",
    page: "buyouts",
  },
  {
    group: "Выкупы",
    q: "Как считается прибыль?",
    a: "Выплата − себестоимость − налог 1% от выручки. Товары без себестоимости отмечаются отдельно.",
    page: "buyouts",
  },
  {
    group: "Конкуренты",
    q: "Как оценивается выручка конкурента?",
    a: "Заказов в месяц × средняя цена, взвешенная по отзывам. Это оценка по публичным счётчикам, а не фактическая выручка.",
    page: "competitors",
  },
  {
    group: "Конкуренты",
    q: "Откуда берутся заказы в месяц?",
    a: "Рост счётчика заказов между двумя визитами (окно 20 ч – 8 дней) × 30. Если визитов мало — все заказы ÷ месяцы с регистрации.",
    page: "competitors",
  },
  {
    group: "Конкуренты",
    q: "Как определяется похожесть магазинов?",
    a: "45% категории, 35% совпадение названий товаров (TF-IDF), 20% близость цен. Без данных по подкатегориям: 30% разделы, 50% названия, 20% цены.",
    page: "competitors",
  },
  {
    group: "Конкуренты",
    q: "Кто считается главным конкурентом?",
    a: "Магазин с максимальной угрозой: похожесть² × √(выручка ÷ максимальная выручка среди кандидатов).",
    page: "competitors",
  },
  {
    group: "Данные",
    q: "Откуда берутся данные?",
    a: "Ваши заказы и расходы — из Seller API Uzum по токену подключения. Конкуренты — только из публичных страниц uzum.uz.",
    page: "stores",
  },
  {
    group: "Данные",
    q: "Как часто обновляются данные?",
    a: "Магазины на uzum.uz перепроверяются раз в 24 ч, товары — раз в 72 ч, каталог — раз в 7 дней. Ваш магазин синхронизируется за последние 90 дней по запросу.",
    page: "stores",
  },
  {
    group: "Данные",
    q: "Что показывает демо-режим?",
    a: "Сгенерированные данные без связи с реальными магазинами. Изменения недоступны.",
  },
  {
    group: "Аккаунт",
    q: "Как пригласить коллегу?",
    a: "Команда → Пригласить: введите номер Telegram и роль, отправьте ссылку в Telegram. Она действует 72 часа.",
    page: "team",
  },
  {
    group: "Аккаунт",
    q: "Чем отличаются роли?",
    a: "Владелец управляет командой и пространством. Редактор меняет данные. Аналитик только просматривает.",
    page: "team",
  },
  {
    group: "Аккаунт",
    q: "Как войти в Birla?",
    a: "Кнопка «Войти через Telegram» открывает бота Birla: подтвердите номер и нажмите «Войти». Сеансы — Настройки → Telegram.",
    page: "settings",
  },
  {
    group: "Аккаунт",
    q: "Какие уведомления присылает бот?",
    a: "Отчёты (почасовой, утренний, итоги дня и недели, план на день), заказы, склад, рынок и сбои синхронизации. Каждый тип включается отдельно в Настройки → Telegram или командой /settings в боте. «Ночью без звука» приглушает сообщения с 23:00 до 08:00.",
    page: "settings",
  },
];

const titleOf = (page: Page) => ROUTES.find((r) => r.page === page)?.title ?? page;
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е");

export default function HelpPage() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const found = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    return FAQ.map((f, i) => ({ ...f, i })).filter((f) => {
      const text = norm(`${f.group} ${f.q} ${f.a}`);
      return (!f.page || isPageEnabled(f.page)) && words.every((w) => text.includes(w));
    });
  }, [q]);
  const groups = [...new Set(found.map((f) => f.group))];

  return (
    <div className="ui-page help-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Помощь")}</Heading>
            <p>{translate("Как считаются показатели и где их найти")}</p>
          </div>
        </div>
      </Card>

      <Card as="section" className="help-section">
        <div className="help-head">
          <Heading level={2}>{translate("Вопросы и ответы")}</Heading>
          <div className="help-search">
            <Search aria-hidden="true" />
            <Input
              type="search"
              aria-label={translate("Поиск по вопросам")}
              placeholder={translate("Выплаты, выкуп, выручка…")}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setOpen(null);
              }}
            />
          </div>
        </div>
        {found.length === 0 && <p className="help-empty">{translate("Ничего не найдено")}</p>}
        {groups.map((g) => (
          <div key={g} className="help-group">
            <Heading level={3}>{translate(g)}</Heading>
            <ul className="help-faq">
              {found
                .filter((f) => f.group === g)
                .map((f) => {
                  const expanded = open === f.i || q.trim().length > 0;
                  return (
                    <li key={f.i} className={expanded ? "open" : ""}>
                      <Button
                        variant="text"
                        className="help-question"
                        aria-expanded={expanded}
                        aria-controls={`faq-${f.i}`}
                        onClick={() => setOpen(open === f.i ? null : f.i)}
                      >
                        {translate(f.q)}
                      </Button>
                      {expanded && (
                        <div id={`faq-${f.i}`} className="help-answer">
                          <p>{translate(f.a)}</p>
                          {f.page && (
                            <Button variant="outline" size="sm" onClick={() => goTo(f.page!)}>
                              {translate(titleOf(f.page))}
                              <ArrowUpRight />
                            </Button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}
      </Card>

      <div className="ui-card-grid help-grid">
        <Card as="section" className="help-section">
          <div className="help-head">
            <Heading level={2}>{translate("Быстрый переход")}</Heading>
          </div>
          <ul className="help-shortcuts">
            {SHORTCUT_PAGES.map((r, i) => (
              <li key={r.page}>
                <span className="help-kbd" aria-label={translate(formatMessage("Alt плюс {0}", keyOf(i)))}>
                  <kbd>Alt</kbd>
                  <kbd>{translate(keyOf(i))}</kbd>
                </span>
                <span className="help-route">
                  <span>{translate(r.title)}</span>
                  <code>{translate(r.path)}</code>
                </span>
                <Button variant="outline" size="sm" onClick={() => goTo(r.page)}>{translate("Открыть")}</Button>
              </li>
            ))}
          </ul>
        </Card>
        <AppInfo />
      </div>
    </div>
  );
}

function AppInfo() {
  const session = useSession();
  const [health, setHealth] = useState<"ok" | "down" | "checking">("checking");
  useEffect(() => {
    let live = true;
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => live && setHealth(d?.status === "ok" ? "ok" : "down"))
      .catch(() => live && setHealth("down"));
    return () => {
      live = false;
    };
  }, []);
  const rows: [string, ReactNode][] = [
    ["Приложение", "Birla"],
    ["Версия", version],
    ["Режим", session.mode === "demo" ? <Badge tone="warning">{translate("Демо")}</Badge> : <Badge tone="success">{translate("Рабочий")}</Badge>],
    [
      "Сервер",
      health === "checking" ? (
        <Badge>{translate("Проверка")}</Badge>
      ) : health === "ok" ? (
        <Badge tone="success">{translate("Доступен")}</Badge>
      ) : (
        <Badge tone="danger">{translate("Недоступен")}</Badge>
      ),
    ],
    ["Пользователь", session.user?.email ?? "—"],
  ];
  return (
    <Card as="section" className="help-section">
      <div className="help-head">
        <Heading level={2}>{translate("О приложении")}</Heading>
      </div>
      <dl className="help-info">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{translate(k)}</dt>
            <dd>{translate(v)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
