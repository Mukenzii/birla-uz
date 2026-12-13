import { useState } from "react";
import { api } from "./api";
import { Button, Card, Heading } from "./ui/primitives";
import { ToolState, useToolData, number } from "./tools-shared";
import { t } from "./i18n";
export default function ResearchDetail({
  id,
  onClose,
  writable,
}: {
  id: string;
  onClose: () => void;
  writable: boolean;
}) {
  const state = useToolData<{
    title: string;
    history: {
      observed_at: string;
      sell_price: number | null;
      available: number | null;
      reviews: number | null;
      source: string;
    }[];
  }>(`/api/public/products/${encodeURIComponent(id)}`);
  const [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  async function watch() {
    setBusy(true);
    try {
      await api("/api/watch", {
        method: "POST",
        body: { product_id: "product:" + id, enabled: true },
      });
      setNotice("Товар добавлен в наблюдение");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <div className="heading-row">
        <Heading level={2}>{state.data?.title || t("История товара")}</Heading>
        <Button onClick={onClose}>{t("Закрыть")}</Button>
      </div>
      <ToolState {...state} />
      {state.data && (
        <>
          <div className="tool-toolbar">
            <a
              href={`https://uzum.uz/ru/product/item-${encodeURIComponent(id)}`}
            >
              {t("Открыть на Uzum")}
            </a>
            <Button disabled={!writable} loading={busy} onClick={watch}>
              {t("Наблюдать за товаром")}
            </Button>
          </div>
          {notice && <p role="status">{t(notice)}</p>}
          {!state.data.history.length ? (
            <p>{t("История ещё не накоплена.")}</p>
          ) : (
            <div className="tool-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    {[
                      "Дата",
                      "Цена, сум",
                      "Доступно",
                      "Отзывы",
                      "Источник",
                    ].map((h) => (
                      <th key={h}>{t(h)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.data.history
                    .slice(-30)
                    .reverse()
                    .map((h, i) => (
                      <tr key={i}>
                        <td>{h.observed_at.slice(0, 10)}</td>
                        <td>{number(h.sell_price)}</td>
                        <td>{number(h.available)}</td>
                        <td>{number(h.reviews)}</td>
                        <td>
                          {h.source === "shop_listing"
                            ? "Витрина магазина"
                            : "Карточка товара"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
