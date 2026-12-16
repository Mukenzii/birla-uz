import { t as translate } from "../i18n";
import { ChartTooltipFrame } from "@/components/ui/chart";
import {
  useId,
  type ComponentPropsWithRef,
  type HTMLAttributes,
  type ReactNode,
} from "react";

export function Button({
  variant,
  size,
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...props
}: ComponentPropsWithRef<"button"> & {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "text" | "danger" | "row" | "picker";
  size?: "sm" | "md" | "lg" | "icon";
  loading?: boolean;
}) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-variant={variant}
      data-size={size}
      className={`ui-button ${className}`}
    >
      {loading && <span className="ui-spinner" aria-hidden="true" />}
      {translate(children)}
    </button>
  );
}
export function ActionLink({className = "", children, ...props}: ComponentPropsWithRef<"a">) {
  return <a {...props} className={`ui-action-link ${className}`}>{translate(children)}</a>;
}
export function Input({
  className = "",
  ...props
}: ComponentPropsWithRef<"input">) {
  return <input {...props} className={`ui-input ${className}`} />;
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
export function Card({
  as: Tag = "section",
  className = "",
  ...props
}: HTMLAttributes<HTMLElement> & { as?: "section" | "div" | "article" }) {
  return <Tag {...props} className={`card ${className}`} />;
}
export function Heading({
  level = 2,
  className = "",
  ...props
}: HTMLAttributes<HTMLHeadingElement> & { level?: 1 | 2 | 3 }) {
  const Tag = `h${level}` as "h1" | "h2" | "h3";
  return <Tag {...props} className={`ui-heading ${className}`} />;
}
export function Text({
  tone = "default",
  size = "body",
  as: Tag = "p",
  className = "",
  ...props
}: HTMLAttributes<HTMLElement> & {
  tone?: "default" | "muted";
  size?: "body" | "label" | "caption";
  as?: "p" | "span";
}) {
  return (
    <Tag
      {...props}
      className={`ui-text ui-text-${size} ui-tone-${tone} ${className}`}
    />
  );
}
export function NumberValue({
  children,
  unit,
  size = "lg",
}: {
  children: ReactNode;
  unit?: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span className={`ui-number ui-number-${size}`}>
      {translate(children)}
      {unit && <small>{translate(unit)}</small>}
    </span>
  );
}
export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "success" | "warning" | "danger" | "info";
  children: ReactNode;
}) {
  return (
    <span className={`ui-badge ui-badge-${tone}`}>{translate(children)}</span>
  );
}
export function ChartTooltip({ children }: { children: ReactNode }) {
  return (
    <ChartTooltipFrame variant="birla">{translate(children)}</ChartTooltipFrame>
  );
}
