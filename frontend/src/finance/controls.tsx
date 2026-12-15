import { t as translate } from "./i18n";
import { Store } from "@/icons";
import { SHOPS } from "./data";
import { Select } from "./ui/select";
export { DatePicker, CustomCheckbox } from "./ui/controls";
export function StoreSelect({
  value,
  onChange,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <Select
      className={className}
      label={translate("Магазин")}
      caption={translate("Показать данные")}
      value={value}
      onChange={onChange}
      icon={<Store />}
      options={[
        { value: "all", label: "Все магазины" },
        ...SHOPS.map((s) => ({ value: s, label: s })),
      ]}
    />
  );
}
