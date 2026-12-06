import { ArrowDown, ArrowUp } from "lucide-react";
import { Card, Heading, NumberValue } from "./primitives";
export function MetricCard({
  name,
  value,
  unit,
  note,
  change,
}: {
  name: string;
  value: string;
  unit?: string;
  note: string;
  change?: string;
}) {
  return (
    <Card as="article" className="ui-metric">
      <Heading level={2}>{name}</Heading>
      <NumberValue unit={unit}>{value}</NumberValue>
      <p className="ui-metric-note">{note}</p>
      {change !== undefined && (
        <div className="ui-metric-comparison">
          <span>
            {change.startsWith("+") ? (
              <ArrowUp aria-hidden="true" />
            ) : change.startsWith("−") ? (
              <ArrowDown aria-hidden="true" />
            ) : null}
            {change}
          </span>
          <span>к прошлому периоду</span>
        </div>
      )}
    </Card>
  );
}
