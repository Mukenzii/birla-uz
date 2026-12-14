import { Button } from "./primitives";

/** Immediate boolean setting, styled with the shared Birla control tokens. */
export function Switch({ checked, onChange, label, disabled = false, controls }: {
  checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean; controls?: string;
}) {
  return <Button type="button" role="switch" aria-checked={checked} aria-label={label}
    aria-controls={controls} disabled={disabled} className="ui-switch" onClick={() => onChange(!checked)}>
    <span className="ui-switch-thumb" aria-hidden="true" />
  </Button>;
}
