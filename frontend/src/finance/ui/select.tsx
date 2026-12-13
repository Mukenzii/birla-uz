import { t as translate } from "../i18n";
import { DropdownMenu } from "radix-ui";
import { Check, ChevronDown } from "@/icons";
import type { ReactNode } from "react";
import { Button } from "./primitives";
export function Select({
  label,
  caption,
  value,
  options,
  onChange,
  icon,
  className = "",
  disabled = false,
  displayValue,
}: {
  label: string;
  caption?: string;
  value: string;
  options: { value: string; label: ReactNode }[];
  onChange: (value: string) => void;
  icon?: ReactNode;
  className?: string;
  disabled?: boolean;
  displayValue?: string;
}) {
  const selected = options.find((o) => o.value === value)?.label || label;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button
          disabled={disabled}
          className={`store-trigger ${className}`}
          aria-label={`${translate(label)}: ${translate(typeof selected === "string" ? selected : value)}`}
        >
          {translate(icon)}
          <span>{translate(displayValue || selected)}</span>
          <ChevronDown className="trigger-chevron" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        className="store-menu custom-popup"
        align="start"
        sideOffset={8}
        collisionPadding={12}
        loop
      >
        <DropdownMenu.Label className="menu-caption">
          {translate(caption || label)}
        </DropdownMenu.Label>
        <DropdownMenu.RadioGroup value={value} onValueChange={onChange}>
          {options.map((o) => (
            <DropdownMenu.RadioItem
              className="store-option"
              value={o.value}
              key={o.value}
            >
              {translate(icon)}
              <span>{translate(o.label)}</span>
              <DropdownMenu.ItemIndicator className="option-check">
                <Check />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}
