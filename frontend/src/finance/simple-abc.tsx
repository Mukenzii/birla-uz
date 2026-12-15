import { useState } from "react";
import { Search, ChevronLeft, ChevronRight } from "@/icons";
import { abcReport, type ABCGroup } from "./abc-data";
import { ORDERS, VARIANTS, AS_OF } from "./buyouts-data";
import { addDays } from "./data";
import { t, useLanguage, formatMessage } from "./i18n";
import { getLocale } from "./locale";
import { useSelectedShop } from "./store-scope";
import { useSession, DataStatus, SyncBanner } from "./session";
import { StoreSelect } from "./controls";
import { Badge, Button, Card, Heading, Input, Text } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { MetricCard } from "./ui/metric-card";
import { goTo } from "./routes";
import "./abc.css";

const PAGE_SIZE = 15;
const GROUPS = [
  ["A", "A · Лидеры", "Товары, которые дают основную выручку"],
  ["B", "B · Средний вклад", "Товары со средним вкладом в выручку"],
  ["C", "C · Небольшой вклад", "Товары с малой выручкой или без продаж"],
] as const;

export default function SimpleABC() {
  useLanguage();
  const session = useSession();
  const [shop, setShop] = useSelectedShop();
  const [period, setPeriod] = useState<"7" | "30" | "90">("30");
  const [group, setGroup] = useState<"all" | ABCGroup>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const rows = abcReport(ORDERS, VARIANTS, addDays(AS_OF, 1 - Number(period)), AS_OF, shop);
  const total = rows.reduce((sum, row) => sum + row.revenue, 0);
  const query = search.trim().toLocaleLowerCase();
  const filtered = rows.filter(row => (group === "all" || row.group === group)
    && (!query || `${row.title} ${row.sku}`.toLocaleLowerCase().includes(query)));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const number = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 });
  const percent = (value: number) => new Intl.NumberFormat(getLocale(), { style: "percent", maximumFractionDigits: 1 }).format(value);

  return <div className="ui-page abc-page">
    <Card className="page-heading">
      <div className="heading-row">
        <div><Heading level={1}>{t("ABC-анализ")}</Heading><Text tone="muted">{t("Какие товары приносят основную выручку — по выкупленным заказам.")}</Text></div>
        <DataStatus banner />
      </div>
      <SyncBanner />
    </Card>
    {session.mode === "live" && !session.hasData ? <Card className="abc-results">
      <Heading level={2}>{t("Подключите магазин для ABC-анализа")}</Heading>
      <Text tone="muted">{t("Для расчёта нужны ваши товары и история выкупленных заказов.")}</Text>
      <Button variant="primary" onClick={() => goTo("stores")}>{t("Магазины и подключения")}</Button>
    </Card> : <>
      <Card className="abc-filters ui-page-filters">
        <Segments<"7" | "30" | "90"> label={t("Период ABC")} value={period} items={[["7", "7 дней"], ["30", "30 дней"], ["90", "90 дней"]]}
          onChange={value => { setPeriod(value); setPage(0); }} />
        <StoreSelect value={shop} onChange={value => { setShop(value); setPage(0); }} />
      </Card>
      <section className="ui-metric-grid ui-metric-grid--three" aria-label={t("Группы ABC")}>
        {GROUPS.map(([key, name, note]) => {
          const members = rows.filter(row => row.group === key);
          const revenue = members.reduce((sum, row) => sum + row.revenue, 0);
          return <MetricCard key={key} name={t(name)} value={number.format(members.length)} unit="SKU"
            note={`${total ? percent(revenue / total) : "—"} · ${t(note)}`} />;
        })}
      </section>
      <Card className="abc-results">
        <div className="abc-results-controls">
          <Segments<"all" | ABCGroup> label={t("Группа ABC")} value={group} onChange={value => { setGroup(value); setPage(0); }}
            items={[["all", "Все товары"], ["A", "A"], ["B", "B"], ["C", "C"]]} />
          <label className="search-input"><Search aria-hidden="true" /><Input type="search" aria-label={t("Поиск товаров ABC")}
            placeholder={t("Название или SKU")} value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>
        </div>
        <Text size="label" tone="muted">{t("A — первые 80% выручки, B — следующие 15%, C — остальные товары. Группы рассчитаны до фильтрации и поиска.")}</Text>
        {!total && <Text tone="muted">{t("За этот период нет выкупленных продаж. Пока все товары относятся к C.")}</Text>}
        <div className="table-scroll">
          <table className="abc-table" aria-label={t("Товары по группам ABC")}>
            <thead><tr><th>{t("Товар")}</th><th>{t("Группа")}</th><th className="abc-numeric">{t("Продано, шт.")}</th><th className="abc-numeric">{t("Выручка, сум")}</th><th className="abc-numeric">{t("Доля выручки")}</th></tr></thead>
            <tbody>{filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map(row => <tr key={row.sku}>
              <td className="abc-product"><strong>{row.title}</strong><span>{row.shop}</span></td>
              <td><Badge>{row.group}</Badge></td><td className="abc-numeric">{number.format(row.units)}</td>
              <td className="abc-numeric">{number.format(row.revenue)}</td><td className="abc-numeric">{total ? percent(row.share) : "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {!filtered.length && <Text tone="muted">{t("Товары не найдены")}</Text>}
        <div className="abc-pagination">
          <Text size="label" tone="muted">{formatMessage("Товаров: {0}", filtered.length)}</Text>
          <div><Button variant="secondary" aria-label={t("Предыдущая страница")} disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft /></Button>
            <Text size="label">{current + 1} / {pages}</Text>
            <Button variant="secondary" aria-label={t("Следующая страница")} disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}><ChevronRight /></Button></div>
        </div>
      </Card>
    </>}
  </div>;
}
