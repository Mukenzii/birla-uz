import { NumberValue, Text } from "./primitives";
import "./completion-meter.css";
/** Labelled determinate progress. Does not imply validation or approval. */
export function CompletionMeter({
  value,
  label,
  note,
}: {
  value: number;
  label: string;
  note: string;
}) {
  const percent = Number.isFinite(value)
    ? Math.max(0, Math.min(100, Math.round(value)))
    : 0;
  return (
    <div className="ui-completion-meter">
      <div>
        <Text>{label}</Text>
        <NumberValue size="sm" unit="%">
          {percent}
        </NumberValue>
      </div>
      <progress value={percent} max={100} aria-label={label} />
      <Text size="caption" tone="muted">
        {note}
      </Text>
    </div>
  );
}
