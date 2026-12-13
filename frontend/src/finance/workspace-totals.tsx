import { Entry, metrics } from "./workspace-model";
import { t } from "./i18n";
import { getLocale } from "./locale";
export default function WorkspaceTotals({ rows }: { rows: Entry[] }) {
  const active = rows.filter((r) => r.status !== "cancelled");
  if (!active.length) return null;
  const kind = active[0].kind;
  const sum = (key: string) =>
    active.reduce((s, r) => s + Number(r.fields[key] || 0), 0);
  let values: Record<string, number | null> = {};
  if (kind === "campaign")
    values = {
      "Расход, сум": sum("spend"),
      "Выручка из рекламы, сум": sum("revenue"),
      "Заказы из рекламы": sum("orders"),
      ROAS: sum("spend") ? sum("revenue") / sum("spend") : null,
    };
  if (kind === "payout")
    values = {
      "Ожидается, сум": sum("amount"),
      "Получено, сум": sum("received"),
      "Осталось получить, сум": sum("amount") - sum("received"),
    };
  if (kind === "supply")
    values = {
      "Количество, шт.": sum("qty"),
      "Бюджет закупки, сум": active.reduce(
        (s, r) =>
          s + Number(r.fields.qty || 0) * Number(r.fields.unit_cost || 0),
        0,
      ),
    };
  if (kind === "promotion")
    values = {
      "План продаж, шт.": sum("units"),
      "Маржа на план, сум": active.reduce(
        (s, r) => s + (metrics(r)["Маржа на план, сум"] || 0),
        0,
      ),
    };
  if (!Object.keys(values).length) return null;
  return (
    <>
      <p className="tool-muted">
        {t("Итого по фильтру, без отменённых записей")}
      </p>
      <div className="work-metrics">
        {Object.entries(values).map(([k, v]) => (
          <div key={k}>
            <span>{t(k)}</span>
            <strong>
              {v == null
                ? "—"
                : new Intl.NumberFormat(getLocale(), {
                    maximumFractionDigits: 2,
                  }).format(v)}
            </strong>
          </div>
        ))}
      </div>
    </>
  );
}
