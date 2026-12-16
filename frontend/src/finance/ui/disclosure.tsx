import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "@/icons";
import { Button } from "./primitives";
/** Shared disclosure: Button typography/focus with content removed from tab order when closed. */
export function Disclosure({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="ui-disclosure">
      <Button
        variant="text"
        size="sm"
        className="ui-disclosure-trigger"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span>{label}</span>
        <ChevronDown aria-hidden="true" />
      </Button>
      {open && (
        <div id={id} className="ui-disclosure-content">
          {children}
        </div>
      )}
    </div>
  );
}
