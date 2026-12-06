import { Store } from "lucide-react";
import { SHOPS } from "./data";
import { Select } from "./ui/select";
export { DatePicker, CustomCheckbox } from "./ui/controls";
export function StoreSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      label="Магазин"
      caption="Показать данные"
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
