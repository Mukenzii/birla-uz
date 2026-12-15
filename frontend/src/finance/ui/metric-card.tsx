import { t as translate } from "../i18n";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "@/icons";
import { Card, Heading, NumberValue } from "./primitives";
export function MetricCard({
  name,
  value,
  unit,
  note,
  change,
  icon,
}: {
  name: string;
  value: string;
  unit?: string;
  note: string;
  change?: string;
  icon?: ReactNode;
}) {
  return (
    <Card as="article" className="ui-metric">
      <Heading level={2}>{translate(name)}</Heading>
      {icon ? (
        <div className="ui-metric-value">
          <span className="ui-metric-icon" aria-hidden="true">{translate(icon)}</span>
          <NumberValue unit={translate(unit)}>{translate(value)}</NumberValue>
        </div>
      ) : <NumberValue unit={translate(unit)}>{translate(value)}</NumberValue>}
      <p className="ui-metric-note">{translate(note)}</p>
      {change !== undefined && (
        <div className="ui-metric-comparison">
          <span>
            {change.startsWith("+") ? (
              <ArrowUp aria-hidden="true" />
            ) : change.startsWith("−") ? (
              <ArrowDown aria-hidden="true" />
            ) : null}
            {translate(change)}
          </span>
          <span>{translate("к прошлому периоду")}</span>
        </div>
      )}
    </Card>
  );
}
