import { Button } from "./primitives";

/** A non-linear form wizard: native buttons retain Tab/Enter/Space navigation. */
export function StepNavigation({
  id,
  label,
  steps,
  value,
  onChange,
}: {
  id?: string;
  label: string;
  steps: { value: string; label: string; disabled?: boolean }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <nav id={id} className="ui-step-navigation" aria-label={label}>
      {steps.map((step, index) => (
        <Button
          variant="text"
          key={step.value}
          disabled={step.disabled}
          aria-current={value === step.value ? "step" : undefined}
          onClick={() => onChange(step.value)}
        >
          <span>{index + 1}</span>
          {step.label}
        </Button>
      ))}
    </nav>
  );
}
