import { t as translate } from "../i18n";
import { ChartTooltipFrame } from "@/components/ui/chart";
import {
  useId,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";

import { Button as BaseButton, NumberValue as BaseNumber, Badge as BaseBadge, Input } from "./surface";
export { Card, Heading, Input, Text } from "./surface";

export function Button({ children, ...props }: ComponentPropsWithRef<typeof BaseButton>) {
  return <BaseButton {...props}>{translate(children)}</BaseButton>;
}
export function ActionLink({className = "", children, ...props}: ComponentPropsWithRef<"a">) {
  return <a {...props} className={`ui-action-link ${className}`}>{translate(children)}</a>;
}
export function Textarea({
  className = "",
  rows = 3,
  ...props
}: ComponentPropsWithRef<"textarea">) {
  return (
    <textarea
      {...props}
      rows={rows}
      className={`ui-input ui-textarea ${className}`}
    />
  );
}
export function TextareaField({
  label,
  labelAction,
  hint,
  error,
  id: providedId,
  "aria-describedby": describedBy,
  ...props
}: ComponentPropsWithRef<"textarea"> & {
  label: string;
  labelAction?: ReactNode;
  hint?: string;
  error?: string;
}) {
  const uid = useId(),
    id = providedId || uid;
  const messageId = error || hint ? `${id}-message` : undefined;
  return (
    <div className="ui-field">
      {labelAction ? <div className="ui-field-label-row"><label htmlFor={id}>{translate(label)}</label>{labelAction}</div>
        : <label htmlFor={id}>{translate(label)}</label>}
      <Textarea
        {...props}
        id={id}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={
          [describedBy, messageId].filter(Boolean).join(" ") || undefined
        }
      />
      {(error || hint) && (
        <span
          id={messageId}
          className={error ? "ui-field-error" : "ui-field-hint"}
          role={error ? "alert" : undefined}
        >
          {translate(error || hint)}
        </span>
      )}
    </div>
  );
}
export function Field({
  label,
  labelAction,
  hint,
  error,
  id: providedId,
  ...props
}: ComponentPropsWithRef<"input"> & {
  label: string;
  labelAction?: ReactNode;
  hint?: string;
  error?: string;
}) {
  const uid = useId(),
    id = providedId || uid;
  return (
    <div className="ui-field">
      {labelAction ? <div className="ui-field-label-row"><label htmlFor={id}>{translate(label)}</label>{labelAction}</div>
        : <label htmlFor={id}>{translate(label)}</label>}
      <Input
        {...props}
        id={id}
        aria-invalid={!!error || undefined}
        aria-describedby={error || hint ? `${id}-message` : undefined}
      />
      {(error || hint) && (
        <span
          id={`${id}-message`}
          className={error ? "ui-field-error" : "ui-field-hint"}
          role={error ? "alert" : undefined}
        >
          {translate(error || hint)}
        </span>
      )}
    </div>
  );
}
export function NumberValue({ children, unit, ...props }: ComponentPropsWithRef<typeof BaseNumber>) {
  return <BaseNumber {...props} unit={translate(unit)}>{translate(children)}</BaseNumber>;
}
export function Badge({ children, ...props }: ComponentPropsWithRef<typeof BaseBadge>) {
  return <BaseBadge {...props}>{translate(children)}</BaseBadge>;
}
export function ChartTooltip({ children }: { children: ReactNode }) {
  return (
    <ChartTooltipFrame variant="birla">{translate(children)}</ChartTooltipFrame>
  );
}
