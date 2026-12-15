import type { ComponentPropsWithRef } from "react";
import { Check } from "@/icons";

type CheckboxProps = Omit<ComponentPropsWithRef<"input">, "type" | "children">;

export function Checkbox(props: CheckboxProps) {
  return (
    <span className="ui-checkbox">
      <input {...props} type="checkbox" />
      <span aria-hidden="true"><Check variant="solid" /></span>
    </span>
  );
}
