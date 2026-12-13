import { useEffect, useRef, useState } from "react";
import { Field } from "./ui/primitives";

// Keep the user's decimal separator while typing. Converting on each render
// erased a trailing separator ("2," / "2.") before the next digit was entered.
export function ListingNumberField({
  value,
  onValue,
  ...props
}: {
  value: number;
  onValue: (value: number) => void;
  label: string;
  hint?: string;
  required?: boolean;
}) {
  const [text, setText] = useState(value ? String(value) : "");
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value ? String(value) : "");
  }, [value]);
  return (
    <Field
      {...props}
      inputMode="decimal"
      value={text}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
      }}
      onChange={(e) => {
        const next = e.target.value;
        const normalized = next
          .replace(/[\s\u00a0\u202f]/g, "")
          .replace(",", ".");
        if (!/^\d*(?:\.\d*)?$/.test(normalized)) return;
        setText(next);
        onValue(Number(normalized) || 0);
      }}
    />
  );
}
