import { serverMessage as diagnosticText } from "./i18n";
import { dateFormatter } from "./locale";
import { t as uiText } from "./i18n";
import { useState } from "react";
import { CalendarDays, Download, Info } from "@/icons";
import { abcReport, type ABCGroup } from "./abc-data";
import { ORDERS, VARIANTS, AS_OF, DATA_START } from "./buyouts-data";
import { addDays } from "./data";
import { t, useLanguage } from "./i18n";
import { getLocale } from "./locale";
import { useSelectedShop } from "./store-scope";
import { useSession, DataStatus, SyncBanner } from "./session";
import { StoreSelect } from "./controls";
import { Button, Card, Heading, Text } from "./ui/primitives";
import { DatePicker } from "./ui/controls";
import { Select } from "./ui/select";
import { MetricCard } from "./ui/metric-card";
import { Modal } from "./ui/dialog";
import { downloadXlsx, tableSheet } from "./xlsx";
import { goTo } from "./routes";
import ABCTable, { type ABCSort } from "./abc-table";
import "./abc.css";

const GROUPS: ABCGroup[] = ["A", "B", "C"];
const names = {
  A: "A · Лидеры",
  B: "B · Средний вклад",
  C: "C · Небольшой вклад",
};
const periods = [
  { value: "7", label: "7 дней" },
  { value: "30", label: "30 дней" },
  { value: "90", label: "90 дней" },
  { value: "all", label: "Весь период" },
  { value: "custom", label: "Свои даты" },
];
export default function ABCPage() {
  useLanguage();
  const session = useSession();
  const [shop, setShop] = useSelectedShop();
  const [period, setPeriod] = useState("30"),
    [from, setFrom] = useState(addDays(AS_OF, -29)),
    [to, setTo] = useState(AS_OF);
  const [group, setGroup] = useState("all"),
    [search, setSearch] = useState(""),
    [sort, setSort] = useState<ABCSort>("revenue"),
    [ascending, setAscending] = useState(false),
    [page, setPage] = useState(0),
    [error, setError] = useState(""),
    [details, setDetails] = useState(false),
    [help, setHelp] = useState(false);
  const start =
    period === "custom"
      ? from
      : period === "all"
        ? DATA_START
        : addDays(AS_OF, 1 - Number(period));
  const end = period === "custom" ? to : AS_OF;
  const invalid = !start || !end || start > end;
  const rows = invalid ? [] : abcReport(ORDERS, VARIANTS, start, end, shop);
  const total = rows.reduce((sum, r) => sum + r.revenue, 0);
  const counts = GROUPS.map((key) => {
    const items = rows.filter((r) => r.group === key);
    return {
      key,
      count: items.length,
      revenue: items.reduce((sum, r) => sum + r.revenue, 0),
      units: items.reduce((sum, r) => sum + r.units, 0),
    };
  });
  const filtered = rows
    .filter(
      (r) =>
        (group === "all" || r.group === group) &&
        `${r.title} ${r.sku} ${r.shop}`
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase()),
    )
    .sort(
      (a, b) =>
        (sort === "title"
          ? a.title.localeCompare(b.title)
          : a[sort] - b[sort]) * (ascending ? 1 : -1) ||
        a.sku.localeCompare(b.sku),
    );
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / 20) - 1),
  );
  const nf = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 });
  const number = (n: number) => nf.format(n).replace(/[\u00a0 ]/g, "\u202f");
  const percent = (n: number) =>
    new Intl.NumberFormat(getLocale(), {
      style: "percent",
      maximumFractionDigits: 1,
    }).format(n);
  const money = (n: number) => `${number(n)} ${t("сум")}`;
  const formatDate = (date: string) =>
    date
      ? dateFormatter( {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(date + "T12:00:00Z"))
      : "—";
  function exportReport() {
    try {
      setError("");
      downloadXlsx(
        [
          tableSheet({
            name: "ABC",
            title: t("ABC-анализ"),
            meta: [
              [t("Период"), `${start} — ${end}`],
              [t("Магазин"), shop === "all" ? t("Все магазины") : shop],
              ["ABC", group],
              [t("Поиск"), search],
            ],
            money: [5],
            percent: [6, 7],
            head: [
              "ABC",
              "SKU",
              t("Товар"),
              t("Магазин"),
              t("Продано, шт."),
              t("Выручка"),
              t("Доля выручки"),
              t("Накопленная доля"),
            ],
            rows: filtered.map((r) => [
              r.group,
              r.sku,
              r.title,
              r.shop,
              r.units,
              r.revenue,
              r.share,
              r.cumulative,
            ]),
          }),
        ],
        `birla-abc-${start}-${end}.xlsx`,
      );
    } catch {
      setError(t("Не удалось создать файл. Попробуйте ещё раз."));
    }
  }
  return (
    <div className="ui-page abc-page">
      <Card className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{t("ABC-анализ")}</Heading>
            <Text tone="muted">
              {t("Узнайте, какие товары дают основную выручку.")}
            </Text>
          </div>
          <div className="abc-heading-actions">
            <Button variant="text" onClick={() => setHelp(true)}>
              <Info aria-hidden="true" />
              {t("Как это работает")}
            </Button>
            <Button
              variant="primary"
              disabled={!filtered.length}
              onClick={exportReport}
            >
              <Download aria-hidden="true" />
              {t("Скачать Excel")}
            </Button>
          </div>
        </div>
        <DataStatus banner />
        <SyncBanner />
      </Card>
      <Card className="abc-filters ui-page-filters">
        <div className="abc-filter-controls">
          <Select
            label={uiText("Период")}
            value={period}
            options={periods}
            icon={<CalendarDays />}
            onChange={(v) => {
              setPeriod(v);
              setPage(0);
            }}
          />
          <StoreSelect
            value={shop}
            onChange={(v) => {
              setShop(v);
              setPage(0);
            }}
          />
        </div>
        {period === "custom" ? (
          <div className="abc-dates">
            <div>
              <Text as="span" size="caption" tone="muted">
                {t("С")}
              </Text>
              <DatePicker
                label={uiText("Начало периода")}
                value={from}
                max={to}
                onChange={(v) => {
                  setFrom(v);
                  setPage(0);
                }}
              />
            </div>
            <div>
              <Text as="span" size="caption" tone="muted">
                {t("По")}
              </Text>
              <DatePicker
                label={uiText("Конец периода")}
                value={to}
                min={from}
                max={AS_OF}
                onChange={(v) => {
                  setTo(v);
                  setPage(0);
                }}
              />
            </div>
          </div>
        ) : (
          <Text tone="muted" size="label">
            {formatDate(start)} — {formatDate(end)}
          </Text>
        )}
      </Card>
      {invalid && (
        <Text role="alert">
          {t("Укажите корректный период: начало не позже окончания.")}
        </Text>
      )}
      {error && <Text role="alert">{diagnosticText(error)}</Text>}
      {session.mode === "live" && !session.hasData ? (
        <Card>
          <Heading level={2}>{t("Подключите магазин для ABC-анализа")}</Heading>
          <Text tone="muted">
            {t("Расчёт появится после загрузки ваших заказов Uzum.")}
          </Text>
          <Button onClick={() => goTo("stores")}>{t("Магазины")}</Button>
        </Card>
      ) : (
        <>
          <div className="ui-metric-grid ui-metric-grid--three">
            {counts.map((c) => (
              <MetricCard
                key={c.key}
                name={names[c.key]}
                value={percent(total ? c.revenue / total : 0)}
                unit={uiText("выручки")}
                note={`${number(c.count)} SKU · ${money(c.revenue)} · ${number(c.units)} ${t("шт.")}`}
              />
            ))}
          </div>
          <ABCTable
            rows={filtered}
            totalRows={rows.length}
            counts={counts}
            group={group}
            onGroup={(v) => {
              setGroup(v);
              setPage(0);
            }}
            search={search}
            onSearch={(v) => {
              setSearch(v);
              setPage(0);
            }}
            sort={sort}
            ascending={ascending}
            onSort={(v) => {
              setAscending(sort === v ? !ascending : v === "title");
              setSort(v);
              setPage(0);
            }}
            page={current}
            onPage={setPage}
            details={details}
            onDetails={setDetails}
            number={number}
            money={money}
            percent={percent}
          />
          <Text className="abc-footnote" tone="muted" size="caption">
            {t(
              "Выкупленные товары по дате заказа. Возвраты и отмены не входят в выручку.",
            )}
          </Text>
        </>
      )}
      <Modal
        open={help}
        onClose={() => setHelp(false)}
        title={uiText("Как считается ABC-анализ")}
      >
        <div className="abc-help">
          <Text>
            {t(
              "Товары отсортированы по выручке. A — первые 80%, B — следующие 15%, C — оставшиеся 5% и товары без продаж. Товар, пересекающий границу, остаётся в начатой группе, поэтому фактические доли могут отличаться.",
            )}
          </Text>
          <Text tone="muted">
            {t(
              "Поиск и фильтр группы не меняют классификацию. Магазин и период пересчитывают группы. Накопленная доля показана в исходном порядке по выручке. ABC оценивает выручку, а не прибыль.",
            )}
          </Text>
          {total === 0 && (
            <Text>
              {t("В этом периоде выручки нет: все товары отнесены к C.")}
            </Text>
          )}
        </div>
      </Modal>
    </div>
  );
}
