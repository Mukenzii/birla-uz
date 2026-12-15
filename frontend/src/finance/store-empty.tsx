import { Store, ShoppingCart, SearchX, Globe, TrendingUp } from "@/icons";
import { t } from "./i18n";
import { goTo, type Page } from "./routes";
import { useSession, type Session } from "./session";
import { MY_STORE_KEY } from "./public-store";
import { Button, Card, Heading } from "./ui/primitives";
import "./store-empty.css";

const reports = {
  reviews: "Подключите магазин Uzum, чтобы работать с отзывами покупателей и настраивать ответы.",
  overview: "Подключите магазин Uzum, чтобы видеть продажи, прибыль и остатки на одном экране.",
  analytics: "Подключите магазин Uzum, чтобы сравнивать продажи по периодам и находить самые прибыльные товары.",
  products: "Подключите магазин Uzum, чтобы видеть остатки по каждому товару и добавлять себестоимость.",
  finance: "Подключите магазин Uzum, чтобы сверять выплаты, комиссии и расходы на услуги.",
  buyouts: "Подключите магазин Uzum, чтобы узнать, сколько заказов выкупили и какую прибыль они принесли.",
  returns: "Подключите магазин Uzum, чтобы видеть причины возвратов и товары, которые возвращают чаще всего.",
  abc: "Подключите магазин Uzum, чтобы узнать, какие товары приносят основную часть выручки.",
  forecast: "Подключите магазин Uzum, чтобы оценить будущие продажи и узнать, когда закончатся запасы.",
  "dead-stock": "Подключите магазин Uzum, чтобы найти товары без продаж и оценить стоимость их хранения.",
  warehouse: "Подключите магазин Uzum, чтобы проверить габариты товаров и расходы на хранение.",
  fbs: "Подключите магазин Uzum, чтобы отслеживать статусы заказов и сроки отгрузки.",
  supply: "Подключите магазин Uzum, чтобы рассчитать объём закупки по продажам и остаткам.",
  growth: "Подключите магазин Uzum, чтобы увидеть рекомендации по товарам и проверить карточки.",
} satisfies Partial<Record<Page, string>>;
type Report = keyof typeof reports;

export function needsStore(s: Session) {
  return s.mode === "live" && !s.hasData && s.connections.length === 0;
}

export function isReport(page: Page): page is Report {
  return page in reports;
}

export function showStoreStart(page: Report, s: Session) {
  if (page === "reviews") return s.mode === "live" && !s.connections.some(c => c.state !== "disabled");
  if (!needsStore(s) || page === "supply" || page === "growth") return false;
  return !["overview", "analytics", "products", "finance", "buyouts"].includes(page)
    || !localStorage.getItem(MY_STORE_KEY);
}

type Icon = typeof Store;
function Illustration({ icon: Icon }: { icon: Icon }) {
  return <div className="start-art" aria-hidden="true">
    <div className="start-sheet"><i /><i /><i /><i /><i /></div>
    <div className="start-symbol"><Icon /></div>
  </div>;
}

export function StoreStart({ page, title, icon }: { page: Report; title: string; icon?: Icon }) {
  const { user } = useSession();
  const embedded = page === "supply" || page === "growth";
  const owner = user?.role === "owner";
  return <Card className={embedded ? "store-start start-inline" : "store-start"}>
    <Illustration icon={icon ?? (page === "supply" ? ShoppingCart : TrendingUp)} />
    <Heading level={embedded ? 2 : 1}>{t(title)}</Heading>
    <p>{t(owner ? reports[page] : "Попросите владельца рабочего пространства подключить магазин Uzum. После синхронизации здесь появятся данные магазина.")}</p>
    <div className="start-actions">
      {owner && <Button variant="primary" onClick={() => goTo("stores")}><Store />{t("Подключить магазин")}</Button>}
      {!owner && <Button variant="secondary" onClick={() => goTo("help")}>{t("Помощь")}</Button>}
    </div>
  </Card>;
}

export function MarketEmpty({ reset }: { reset?: () => void }) {
  return <div className="store-start start-inline">
    <Illustration icon={reset ? SearchX : Globe} />
    <Heading level={2}>{t(reset ? "Ничего не найдено" : "Публичных данных пока нет")}</Heading>
    <p role="status">{t(reset ? "Измените запрос или сбросьте фильтры, чтобы увидеть все магазины." : "Здесь появятся данные о рынке Uzum. Подключать свой магазин для этого не нужно.")}</p>
    {reset && <Button variant="secondary" onClick={reset}>{t("Сбросить фильтры")}</Button>}
  </div>;
}
