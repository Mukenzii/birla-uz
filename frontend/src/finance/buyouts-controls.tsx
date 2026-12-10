import { formatMessage } from "./i18n";
import { t as translate } from "./i18n";
import { Button, Input } from "./ui/primitives";
import { useState } from "react";
import { DropdownMenu } from "radix-ui";
import { Check, ChevronDown, Search } from "@/icons";
import { Modal } from "./parts";
import { VARIANTS, effectiveCost, type Costs } from "./buyouts-data";

export { Select as Choice } from "./ui/select";
export { Segments } from "./ui/segments";
export function CostEditor({
  costs,
  onSave,
  onClose,
}: {
  costs: Costs;
  onSave: (v: Costs) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() =>
      Object.fromEntries(
        VARIANTS.map((v) => [v.id, String(effectiveCost(v.id, costs) ?? "")]),
      ),
    ),
    [search, setSearch] = useState("");
  const valid = Object.values(draft).every(
    (v) =>
      v.trim() === "" ||
      (/^\d+(\.\d{1,2})?$/.test(v) &&
        Number.isFinite(Number(v)) &&
        Number(v) >= 0 &&
        Number(v) <= 100000000),
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={translate("Себестоимость товаров")}
      className="buy-cost-modal"
    >
      <p className="modal-intro">{translate("Стоимость одной единицы в сумах. Изменения сохраняются только в этом браузере. Пустое поле означает, что себестоимость неизвестна.")}</p>
      <label className="search-input">
        <Search />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={translate("Поиск себестоимости")}
          placeholder={translate("Название или SKU")}
        />
      </label>
      <div className="buy-cost-list">
        {VARIANTS.filter((v) =>
          `${v.title} ${v.id}`.toLowerCase().includes(search.toLowerCase()),
        ).map((v) => (
          <label className="buy-cost-row" key={v.id}>
            <span>
              {translate(v.title)}
              <small>
                <span className="ui-sku">{translate(v.id)}</span> · <span className={v.variant.startsWith("SKU ") ? "ui-sku" : undefined}>{translate(v.variant)}</span>
              </small>
            </span>
            <Input
              aria-label={translate(formatMessage("Себестоимость {0}", v.id))}
              type="number"
              min="0"
              max="100000000"
              step="0.01"
              inputMode="decimal"
              value={draft[v.id]}
              onChange={(e) => setDraft({ ...draft, [v.id]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {!valid && (
        <p className="buy-warning" role="alert">{translate("Введите стоимость от 0 до 100 000 000 сум, не более двух знаков после запятой.")}</p>
      )}
      <div className="modal-actions">
        <Button onClick={onClose}>{translate("Отмена")}</Button>
        <Button
          className="primary"
          disabled={!valid}
          onClick={() =>
            onSave(
              Object.fromEntries(
                Object.entries(draft).map(([id, v]) => [
                  id,
                  v.trim() === "" ? null : Number(v),
                ]),
              ),
            )
          }
        >{translate("Сохранить")}</Button>
      </div>
    </Modal>
  );
}
