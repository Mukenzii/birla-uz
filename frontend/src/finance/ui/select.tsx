import { DropdownMenu } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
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
}: {
  label: string;
  caption?: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  icon?: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const selected = options.find((o) => o.value === value)?.label || label;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button
          disabled={disabled}
          className={`store-trigger ${className}`}
          aria-label={`${label}: ${selected}`}
        >
          {icon}
          <span>{selected}</span>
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
          {caption || label}
        </DropdownMenu.Label>
        <DropdownMenu.RadioGroup value={value} onValueChange={onChange}>
          {options.map((o) => (
            <DropdownMenu.RadioItem
              className="store-option"
              value={o.value}
              key={o.value}
            >
              {icon}
              <span>{o.label}</span>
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
