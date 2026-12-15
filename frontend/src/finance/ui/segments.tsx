import { t as translate } from "../i18n";
import { Button } from "./primitives";
export function Segments<T extends string>({
  label,
  value,
  items,
  onChange,
  tabs = false,
  panelId,
  className = "",
}: {
  label: string;
  value: T;
  items: readonly (readonly [T, React.ReactNode])[];
  onChange: (v: T) => void;
  tabs?: boolean;
  panelId?: string;
  className?: string;
}) {
  return (
    <div
      className={`ui-segments tabs ${className}`}
      role={tabs ? "tablist" : "group"}
      aria-label={translate(label)}
    >
      {items.map(([v, title], index) => (
        <Button
          key={v}
          role={tabs ? "tab" : undefined}
          id={tabs ? `${v}-tab` : undefined}
          aria-controls={tabs ? panelId : undefined}
          aria-selected={tabs ? value === v : undefined}
          aria-pressed={tabs ? undefined : value === v}
          tabIndex={tabs && value !== v ? -1 : undefined}
          className={value === v ? "active" : ""}
          onClick={() => onChange(v)}
          onKeyDown={(e) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
              return;
            e.preventDefault();
            const next =
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? items.length - 1
                  : (index + (e.key === "ArrowRight" ? 1 : -1) + items.length) %
                    items.length;
            onChange(items[next][0]);
            e.currentTarget.parentElement
              ?.querySelectorAll<HTMLButtonElement>("button")
              [next]?.focus();
          }}
        >
          {translate(title)}
        </Button>
      ))}
    </div>
  );
}
